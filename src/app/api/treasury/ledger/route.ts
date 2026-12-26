import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  getFiscalYearsState,
  isFounderIdentity,
  logAudit,
  requireAdminOrPerm,
  resolveAccountForMethod,
  signReceiptUrls,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_finance");
    const isFounder = isFounderIdentity(caller.email, caller.uid);
    assertSupabaseServiceRole();

    const sp = req.nextUrl.searchParams;
    const includeConfidential = isFounder && sp.get("includeConfidential") === "true";
    const search = (sp.get("search") || "").trim().toLowerCase();
    const direction = sp.get("direction") || "all";
    const accountId = sp.get("accountId") || "";
    const categoryId = sp.get("categoryId") || "";
    const status = sp.get("status") || "all";
    const month = sp.get("month") || "";
    const yearParam = (sp.get("year") || "").trim().toLowerCase();
    const dateFrom = sp.get("dateFrom") || "";
    const dateTo = sp.get("dateTo") || "";
    const competitionId = sp.get("competitionId") || "";

    const [{ accounts, categories }, queryRes] = await Promise.all([
      getAccountsAndCategories(),
      (() => {
        let q = supabaseAdmin
          .from("ledger_transactions")
          .select("*")
          .order("txn_date", { ascending: false })
          .order("created_at", { ascending: false });

        if (direction !== "all" && ["income", "expense", "transfer"].includes(direction)) {
          q = q.eq("direction", direction);
        }
        if (accountId) {
          q = q.or(`account_id.eq.${accountId},to_account_id.eq.${accountId}`);
        }
        if (categoryId) {
          q = q.eq("category_id", categoryId);
        }
        if (status === "posted" || status === "voided") {
          q = q.eq("status", status);
        }
        if (dateFrom) {
          q = q.gte("txn_date", `${dateFrom}T00:00:00.000Z`);
        }
        if (dateTo) {
          q = q.lte("txn_date", `${dateTo}T23:59:59.999Z`);
        }
        if (competitionId) {
          q = q.eq("competition_id", competitionId);
        }
        if (!includeConfidential) {
          q = q.eq("is_founder_confidential", false);
        }
        return q;
      })(),
    ]);

    if (queryRes.error) throw queryRes.error;

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    let rows = (queryRes.data || []).map((t) => ({
      ...t,
      amount_bdt: Number(t.amount_bdt || 0),
      account_name: accMap.get(t.account_id)?.name || "Account",
      to_account_name: t.to_account_id ? accMap.get(t.to_account_id)?.name || null : null,
      category_name: t.is_founder_confidential
        ? "Founder Vault"
        : t.category_id
        ? catMap.get(t.category_id)?.name || null
        : null,
    }));

    if (/^\d{4}$/.test(yearParam)) {
      const yr = Number(yearParam);
      rows = rows.filter(
        (t) => Number(t.fiscal_year || String(t.txn_date || "").slice(0, 4)) === yr
      );
    }

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      rows = rows.filter((t) => String(t.txn_date || "").slice(0, 7) === month);
    }

    if (search) {
      rows = rows.filter((t) =>
        [
          t.title,
          t.receipt_no,
          t.member_name,
          t.txn_ref,
          t.notes,
          t.category_name,
          t.account_name,
          t.competition_name,
          t.project_name,
          t.created_by_name,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(search))
      );
    }

    const signedUrls = await signReceiptUrls(rows.map((r) => r.receipt_path));
    const enriched = rows.map((r) => ({
      ...r,
      receipt_signed_url: r.receipt_path ? signedUrls[r.receipt_path] || null : null,
    }));

    return NextResponse.json({
      ok: true,
      transactions: enriched,
      accounts,
      categories,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load ledger." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_finance", "manage_store"]);
    assertSupabaseServiceRole();

    const body = await req.json();
    const direction = body?.direction === "income" || body?.direction === "transfer" ? body.direction : "expense";
    const title = String(body?.title || "").trim();
    const amountBdt = Number(body?.amountBdt ?? body?.amount ?? 0);
    const method = String(body?.method || "Cash").trim();
    const txnRef = String(body?.txnRef || "").trim() || null;
    const txnDate = body?.txnDate ? new Date(body.txnDate).toISOString() : new Date().toISOString();
    const txnYear = Number(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date(txnDate))
    );
    const { fiscalYears } = await getFiscalYearsState();
    const matchedFy = fiscalYears.find((f) => f.year === txnYear);
    if (matchedFy && matchedFy.status === "closed") {
      return NextResponse.json(
        {
          ok: false,
          error: `FY ${txnYear} books are closed. Pick a date in an open fiscal year or reopen FY ${txnYear} in Fiscal Year Settings.`,
        },
        { status: 409 }
      );
    }

    if (!title) {
      return NextResponse.json({ ok: false, error: "Title / description is required." }, { status: 400 });
    }
    if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
      return NextResponse.json({ ok: false, error: "Amount must be greater than 0 BDT." }, { status: 400 });
    }

    const { accounts, categories } = await getAccountsAndCategories();
    const accountId =
      body?.accountId && accounts.some((a) => a.id === body.accountId)
        ? body.accountId
        : resolveAccountForMethod(accounts, method)?.id;

    if (!accountId) {
      return NextResponse.json({ ok: false, error: "No active treasury account found." }, { status: 400 });
    }

    let toAccountId: string | null = null;
    if (direction === "transfer") {
      toAccountId = String(body?.toAccountId || "").trim() || null;
      if (!toAccountId || toAccountId === accountId || !accounts.some((a) => a.id === toAccountId)) {
        return NextResponse.json(
          { ok: false, error: "Choose a valid destination wallet different from the source wallet." },
          { status: 400 }
        );
      }
    }

    let categoryId: string | null = null;
    if (direction !== "transfer") {
      if (body?.categoryId && categories.some((c) => c.id === body.categoryId)) {
        categoryId = body.categoryId;
      } else if (body?.categoryName) {
        const match = categories.find(
          (c) => c.name.toLowerCase() === String(body.categoryName).toLowerCase()
        );
        categoryId = match?.id || null;
      }
      if (!categoryId) {
        const fallback = categories.find(
          (c) => c.direction === direction && c.slug === (direction === "income" ? "other_income" : "other_expenses")
        );
        categoryId = fallback?.id || categories.find((c) => c.direction === direction)?.id || null;
      }
    }

    let receiptPath: string | null = null;
    if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
      receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "ledger");
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("ledger_transactions")
      .insert({
        direction,
        account_id: accountId,
        to_account_id: toAccountId,
        category_id: categoryId,
        amount_bdt: amountBdt,
        title,
        txn_date: txnDate,
        method,
        txn_ref: txnRef,
        competition_id: body?.competitionId || null,
        competition_name: body?.competitionName || null,
        project_id: body?.projectId || null,
        project_name: body?.projectName || null,
        part_request_id: body?.partRequestId || null,
        inventory_item_id: body?.inventoryItemId || null,
        inventory_item_name: body?.inventoryItemName || null,
        receipt_path: receiptPath,
        notes: String(body?.notes || "").trim() || null,
        status: "posted",
        created_by_uid: caller.uid,
        created_by_name: caller.name,
        approved_by_uid: caller.uid,
        approved_by_name: caller.name,
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { ok: false, error: `Transaction reference "${txnRef}" is already recorded in the ledger.` },
          { status: 409 }
        );
      }
      throw error;
    }

    await logAudit({
      entityType: "ledger",
      entityId: inserted.id,
      action: direction === "transfer" ? "wallet_transfer_posted" : `${direction}_posted`,
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: inserted,
    });

    return NextResponse.json({
      ok: true,
      transaction: { ...inserted, amount_bdt: Number(inserted.amount_bdt) },
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to record ledger entry." },
      { status }
    );
  }
}
