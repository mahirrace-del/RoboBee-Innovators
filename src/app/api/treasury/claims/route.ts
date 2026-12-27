import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  logAudit,
  notifyAdmins,
  requireMemberAuth,
  signReceiptUrls,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { formatBdt } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();

    const scope = req.nextUrl.searchParams.get("scope") || "mine";
    const statusFilter = req.nextUrl.searchParams.get("status") || "all";

    const isAdminScope = scope === "all" && caller.role === "admin";
    let q = supabaseAdmin
      .from("expense_claims")
      .select("*")
      .order("created_at", { ascending: false });

    if (!isAdminScope) {
      q = q.eq("submitted_by_uid", caller.uid);
    }
    if (["pending", "approved", "rejected"].includes(statusFilter)) {
      q = q.eq("status", statusFilter);
    }

    const [{ categories }, res] = await Promise.all([
      getAccountsAndCategories(),
      q,
    ]);
    if (res.error) throw res.error;

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const rows = res.data || [];
    const signedUrls = await signReceiptUrls(rows.map((r) => r.receipt_path));

    const claims = rows.map((c) => ({
      ...c,
      amount_bdt: Number(c.amount_bdt || 0),
      category_name: catMap.get(c.category_id)?.name || "Lab Expense",
      receipt_signed_url: c.receipt_path ? signedUrls[c.receipt_path] || null : null,
    }));

    return NextResponse.json({
      ok: true,
      claims,
      claimableCategories: categories.filter(
        (c) => c.direction === "expense" && c.member_claimable
      ),
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load expense claims." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const body = await req.json();

    const title = String(body?.title || "").trim();
    const amountBdt = Number(body?.amountBdt || 0);
    const categoryId = String(body?.categoryId || "").trim();

    if (!title) {
      return NextResponse.json({ ok: false, error: "Expense title is required." }, { status: 400 });
    }
    if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
      return NextResponse.json({ ok: false, error: "Amount must be greater than 0 BDT." }, { status: 400 });
    }

    const { categories } = await getAccountsAndCategories();
    const chosenCat = categories.find(
      (c) => c.id === categoryId && c.direction === "expense" && (caller.role === "admin" || c.member_claimable)
    );
    if (!chosenCat) {
      return NextResponse.json({ ok: false, error: "Please choose a valid expense category." }, { status: 400 });
    }

    let receiptPath: string | null = null;
    if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
      receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "claims");
    }

    const fundingTarget = body?.competitionId ? (body?.fundingTarget === "lab" ? "lab" : "competition") : "lab";
    const partQuantity = Math.max(1, Math.floor(Number(body?.partQuantity || 1)));

    const { data: inserted, error } = await supabaseAdmin
      .from("expense_claims")
      .insert({
        submitted_by_uid: caller.uid,
        submitted_by_name: caller.name,
        title,
        category_id: chosenCat.id,
        amount_bdt: amountBdt,
        competition_id: body?.competitionId || null,
        competition_name: body?.competitionName || null,
        inventory_item_id: body?.inventoryItemId || null,
        inventory_item_name: body?.inventoryItemName || null,
        bom_id: body?.bomId || null,
        bom_title: body?.bomTitle || null,
        part_quantity: partQuantity,
        part_category: body?.partCategory || null,
        funding_target: fundingTarget,
        receipt_path: receiptPath,
        receipt_ref: String(body?.receiptRef || "").trim() || null,
        notes: String(body?.notes || "").trim() || null,
        status: "pending",
      })
      .select("*")
      .single();

    if (error) throw error;

    await logAudit({
      entityType: "expense_claim",
      entityId: inserted.id,
      memberUid: caller.uid,
      action: "expense_claim_submitted",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: inserted,
    });

    await notifyAdmins({
      title: `New Expense Claim: ${formatBdt(amountBdt)}`,
      message: `${caller.name} submitted "${title}" (${chosenCat.name}). Review it in Treasury & Ledger.`,
      type: "expense_submitted",
      link: "/dashboard/admin/finance?tab=approvals",
      senderEmail: caller.email,
      senderName: caller.name,
      sendPush: true,
    });

    return NextResponse.json({
      ok: true,
      claim: { ...inserted, amount_bdt: Number(inserted.amount_bdt), category_name: chosenCat.name },
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to submit expense claim." },
      { status }
    );
  }
}
