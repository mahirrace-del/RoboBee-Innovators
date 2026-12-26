import { NextRequest, NextResponse } from "next/server";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  getFiscalYearsState,
  logAudit,
  notifyUser,
  requireAdminOrPerm,
  signReceiptUrls,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { normalizeSegmentCost, type CompetitionSegment } from "@/lib/competitionTypes";

export const runtime = "nodejs";

async function ensureCompetitionLedgerAndSync(compId: string) {
  await ensureAgentAdminAuth();
  const db = getAgentDb();

  const compSnap = await getDoc(doc(db, "competitions", compId));
  if (!compSnap.exists()) {
    throw new Error("Competition not found.");
  }
  const compData = compSnap.data() as any;
  const segments: CompetitionSegment[] = Array.isArray(compData.segments) ? compData.segments : [];
  const segById = new Map(segments.map((s) => [s.id, s]));
  const compTitle = String(compData.name || "Competition");
  const compMode = compData.mode === "hosted" ? "hosted" : "delegation";
  const compYear = /^\d{4}/.test(String(compData.date || ""))
    ? Number(String(compData.date).slice(0, 4))
    : Number(
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date())
      );

  // Upsert / get competition ledger row
  let { data: ledger } = await supabaseAdmin
    .from("competition_ledgers")
    .select("*")
    .eq("competition_id", compId)
    .maybeSingle();

  if (!ledger) {
    const { data: created, error: cErr } = await supabaseAdmin
      .from("competition_ledgers")
      .insert({
        competition_id: compId,
        title: compTitle,
        mode: compMode,
        status: "active",
        fiscal_year: compYear,
      })
      .select("*")
      .single();
    if (cErr) throw cErr;
    ledger = created;
  } else if (ledger.title !== compTitle || ledger.mode !== compMode) {
    const { data: upd } = await supabaseAdmin
      .from("competition_ledgers")
      .update({ title: compTitle, mode: compMode, updated_at: new Date().toISOString() })
      .eq("id", ledger.id)
      .select("*")
      .single();
    if (upd) ledger = upd;
  }

  // Fetch existing contributions & Firestore participants/public regs
  const [existingContribRes, memberPartsSnap, publicRegsSnap] = await Promise.all([
    supabaseAdmin
      .from("competition_contributions")
      .select("*")
      .eq("competition_id", compId),
    getDocs(query(collection(db, "competition_participants"), where("competitionId", "==", compId))),
    getDocs(query(collection(db, "public_competition_registrations"), where("competitionId", "==", compId))),
  ]);

  if (existingContribRes.error) throw existingContribRes.error;
  const existingKeys = new Set(
    (existingContribRes.data || []).map((c) => `${c.participant_type}:${c.participant_ref_id}`)
  );

  const inserts: any[] = [];

  for (const d of memberPartsSnap.docs) {
    const p = d.data() as any;
    if (p.status === "rejected") continue;
    const key = `member:${d.id}`;
    if (existingKeys.has(key)) continue;

    const seg = segById.get(p.segmentId);
    const norm = normalizeSegmentCost(seg || { fee: Number(p.fee || 0) });
    const isVerifiedLegacy = p.paymentStatus === "verified";
    const isPendingLegacy = p.paymentStatus === "pending_verification";

    inserts.push({
      ledger_id: ledger.id,
      competition_id: compId,
      participant_type: "member",
      participant_ref_id: d.id,
      user_uid: p.userId || null,
      participant_name: String(p.formResponses?.fullName || p.fullName || p.userEmail || "Club Member"),
      participant_email: p.userEmail || p.email || p.formResponses?.email || null,
      participant_phone: p.contactNumber || p.formResponses?.contactNumber || null,
      segment_id: p.segmentId || null,
      segment_name: p.segmentName || seg?.name || "General",
      participation_fee_bdt: norm.participationFeeBdt,
      parts_fee_bdt: norm.partsFeeBdt,
      other_fee_bdt: norm.otherFeeBdt,
      custom_adjustment_bdt: 0,
      total_due_bdt: norm.totalFeeBdt,
      amount_paid_bdt: isVerifiedLegacy ? norm.totalFeeBdt : 0,
      method: p.method || (isVerifiedLegacy ? "Cash" : null),
      trx_id: p.txnId || null,
      status: isVerifiedLegacy ? "verified" : isPendingLegacy ? "pending_verification" : "unpaid",
      verified_by_name: isVerifiedLegacy ? "Legacy Sync" : null,
      verified_at: isVerifiedLegacy ? new Date().toISOString() : null,
    });
  }

  for (const d of publicRegsSnap.docs) {
    const r = d.data() as any;
    if (r.status === "rejected") continue;
    const key = `public:${d.id}`;
    if (existingKeys.has(key)) continue;

    const seg = segById.get(r.segmentId);
    const norm = normalizeSegmentCost(seg || { fee: Number(r.fee || 0) });

    inserts.push({
      ledger_id: ledger.id,
      competition_id: compId,
      participant_type: "public",
      participant_ref_id: d.id,
      user_uid: null,
      participant_name: String(r.fullName || r.applicantName || "Public Applicant"),
      participant_email: r.email || null,
      participant_phone: r.whatsapp || r.phone || null,
      segment_id: r.segmentId || null,
      segment_name: r.segmentName || seg?.name || "General",
      participation_fee_bdt: norm.participationFeeBdt,
      parts_fee_bdt: norm.partsFeeBdt,
      other_fee_bdt: norm.otherFeeBdt,
      custom_adjustment_bdt: 0,
      total_due_bdt: norm.totalFeeBdt,
      amount_paid_bdt: 0,
      method: r.paymentMethod || null,
      trx_id: r.trxId || null,
      status: r.trxId ? "pending_verification" : "unpaid",
    });
  }

  if (inserts.length > 0) {
    const { error: insErr } = await supabaseAdmin
      .from("competition_contributions")
      .upsert(inserts, { onConflict: "competition_id,participant_type,participant_ref_id", ignoreDuplicates: true });
    if (insErr) throw insErr;
  }

  return { ledger, compData, db };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminOrPerm(req, ["manage_competitions", "manage_finance"]);
    assertSupabaseServiceRole();
    const { id: compId } = await context.params;

    const { ledger } = await ensureCompetitionLedgerAndSync(compId);

    const [{ accounts }, contribRes, expenseRes, settleRes] = await Promise.all([
      getAccountsAndCategories(),
      supabaseAdmin
        .from("competition_contributions")
        .select("*")
        .eq("ledger_id", ledger.id)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("competition_expenses")
        .select("*")
        .eq("ledger_id", ledger.id)
        .order("spent_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("competition_settlements")
        .select("*")
        .eq("ledger_id", ledger.id)
        .order("created_at", { ascending: false }),
    ]);

    if (contribRes.error) throw contribRes.error;
    if (expenseRes.error) throw expenseRes.error;
    if (settleRes.error) throw settleRes.error;

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const settleTxIds = (settleRes.data || [])
      .map((s) => s.ledger_transaction_id)
      .filter((x): x is string => Boolean(x));

    const receiptNoMap = new Map<string, string>();
    if (settleTxIds.length > 0) {
      const { data: txRows } = await supabaseAdmin
        .from("ledger_transactions")
        .select("id, receipt_no")
        .in("id", settleTxIds);
      (txRows || []).forEach((t) => {
        if (t.receipt_no) receiptNoMap.set(t.id, t.receipt_no);
      });
    }

    const signedUrls = await signReceiptUrls([
      ...(contribRes.data || []).map((c) => c.receipt_path),
      ...(expenseRes.data || []).map((e) => e.receipt_path),
    ]);

    const contributions = (contribRes.data || []).map((c) => ({
      ...c,
      participation_fee_bdt: Number(c.participation_fee_bdt || 0),
      parts_fee_bdt: Number(c.parts_fee_bdt || 0),
      other_fee_bdt: Number(c.other_fee_bdt || 0),
      custom_adjustment_bdt: Number(c.custom_adjustment_bdt || 0),
      total_due_bdt: Number(c.total_due_bdt || 0),
      amount_paid_bdt: Number(c.amount_paid_bdt || 0),
      receipt_signed_url: c.receipt_path ? signedUrls[c.receipt_path] || null : null,
    }));

    const expenses = (expenseRes.data || []).map((e) => ({
      ...e,
      amount_bdt: Number(e.amount_bdt || 0),
      receipt_signed_url: e.receipt_path ? signedUrls[e.receipt_path] || null : null,
    }));

    const settlements = (settleRes.data || []).map((s) => ({
      ...s,
      total_collected_bdt: Number(s.total_collected_bdt || 0),
      total_spent_bdt: Number(s.total_spent_bdt || 0),
      net_amount_bdt: Number(s.net_amount_bdt || 0),
      wallet_name: s.wallet_id ? accMap.get(s.wallet_id)?.name || null : null,
      receipt_no: s.ledger_transaction_id ? receiptNoMap.get(s.ledger_transaction_id) || null : null,
    }));

    return NextResponse.json({
      ok: true,
      ledger,
      contributions,
      expenses,
      settlements,
      accounts,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load competition financial pool." },
      { status }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_competitions", "manage_finance"]);
    assertSupabaseServiceRole();
    const { id: compId } = await context.params;
    const body = await req.json();
    const action = String(body?.action || "");

    const { ledger, db } = await ensureCompetitionLedgerAndSync(compId);

    if (action !== "reopen" && ledger.status === "settled") {
      return NextResponse.json(
        { ok: false, error: "This competition sub-ledger is settled and locked." },
        { status: 409 }
      );
    }

    if (action === "verify_contribution" || action === "record_payment") {
      const contributionId = String(body?.contributionId || "");
      const { data: contrib, error: cErr } = await supabaseAdmin
        .from("competition_contributions")
        .select("*")
        .eq("id", contributionId)
        .eq("ledger_id", ledger.id)
        .single();
      if (cErr || !contrib) {
        return NextResponse.json({ ok: false, error: "Participant record not found." }, { status: 404 });
      }

      const paidAmount =
        body?.amountPaidBdt !== undefined
          ? Math.max(0, Number(body.amountPaidBdt))
          : Number(contrib.total_due_bdt || 0);
      const method = String(body?.method || contrib.method || "Cash").trim();
      const trxId = body?.trxId !== undefined ? String(body.trxId || "").trim() || null : contrib.trx_id;
      const notes = body?.notes !== undefined ? String(body.notes || "").trim() || null : contrib.notes;
      const totalDue = Number(contrib.total_due_bdt || 0);
      const nextStatus = paidAmount >= totalDue ? "verified" : paidAmount > 0 ? "partial" : "unpaid";

      let receiptPath = contrib.receipt_path;
      if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
        receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "competitions");
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from("competition_contributions")
        .update({
          amount_paid_bdt: paidAmount,
          method,
          trx_id: trxId,
          receipt_path: receiptPath,
          notes,
          status: nextStatus,
          verified_by_uid: caller.uid,
          verified_by_name: caller.name,
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", contrib.id)
        .select("*")
        .single();
      if (updErr) throw updErr;

      // Keep Firestore status in sync
      if (contrib.participant_type === "member") {
        await updateDoc(doc(db, "competition_participants", contrib.participant_ref_id), {
          paymentStatus: nextStatus === "verified" ? "verified" : nextStatus === "partial" ? "pending_verification" : "unpaid",
          method,
          txnId: trxId || "",
          amountPaidBdt: paidAmount,
        }).catch(() => {});
        if (contrib.user_uid) {
          await notifyUser({
            userId: contrib.user_uid,
            recipientEmail: contrib.participant_email,
            recipientName: contrib.participant_name,
            title: nextStatus === "verified" ? "Competition Fee Verified" : "Competition Payment Updated",
            message: `Your payment of ৳${paidAmount.toLocaleString("en-US")} for ${ledger.title} (${contrib.segment_name || "General"}) has been marked ${nextStatus}.`,
            type: "competition_payment_verified",
            link: "/dashboard/competitions",
            senderEmail: caller.email,
            senderName: caller.name,
          });
        }
      } else {
        await updateDoc(doc(db, "public_competition_registrations", contrib.participant_ref_id), {
          paymentStatus: nextStatus,
          paymentMethod: method,
          trxId: trxId || "",
          amountPaidBdt: paidAmount,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, contribution: updated });
    }

    if (action === "reject_payment") {
      const contributionId = String(body?.contributionId || "");
      const note = String(body?.notes || "Payment could not be verified.").trim();
      const { data: contrib } = await supabaseAdmin
        .from("competition_contributions")
        .select("*")
        .eq("id", contributionId)
        .eq("ledger_id", ledger.id)
        .single();
      if (!contrib) {
        return NextResponse.json({ ok: false, error: "Participant record not found." }, { status: 404 });
      }
      await supabaseAdmin
        .from("competition_contributions")
        .update({ status: "unpaid", notes: note, updated_at: new Date().toISOString() })
        .eq("id", contrib.id);

      if (contrib.participant_type === "member") {
        await updateDoc(doc(db, "competition_participants", contrib.participant_ref_id), {
          paymentStatus: "unpaid",
        }).catch(() => {});
        if (contrib.user_uid) {
          await notifyUser({
            userId: contrib.user_uid,
            recipientEmail: contrib.participant_email,
            recipientName: contrib.participant_name,
            title: "Competition Payment Needs Attention",
            message: `Your payment submission for ${ledger.title} could not be verified: ${note}`,
            type: "competition_payment_rejected",
            link: "/dashboard/competitions",
            senderEmail: caller.email,
            senderName: caller.name,
          });
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "adjust_fee") {
      const contributionId = String(body?.contributionId || "");
      const { data: contrib } = await supabaseAdmin
        .from("competition_contributions")
        .select("*")
        .eq("id", contributionId)
        .eq("ledger_id", ledger.id)
        .single();
      if (!contrib) {
        return NextResponse.json({ ok: false, error: "Participant record not found." }, { status: 404 });
      }

      const regFee = body?.participationFeeBdt !== undefined ? Math.max(0, Number(body.participationFeeBdt)) : Number(contrib.participation_fee_bdt || 0);
      const partsFee = body?.partsFeeBdt !== undefined ? Math.max(0, Number(body.partsFeeBdt)) : Number(contrib.parts_fee_bdt || 0);
      const otherFee = body?.otherFeeBdt !== undefined ? Math.max(0, Number(body.otherFeeBdt)) : Number(contrib.other_fee_bdt || 0);
      const adj = body?.customAdjustmentBdt !== undefined ? Number(body.customAdjustmentBdt) : Number(contrib.custom_adjustment_bdt || 0);
      const adjNote = String(body?.adjustmentNote || "").trim() || null;
      const totalDue = Math.max(0, regFee + partsFee + otherFee + adj);
      const paid = Number(contrib.amount_paid_bdt || 0);
      const nextStatus =
        contrib.status === "waived"
          ? "waived"
          : paid >= totalDue && totalDue > 0
          ? "verified"
          : paid > 0
          ? "partial"
          : contrib.status === "pending_verification"
          ? "pending_verification"
          : "unpaid";

      const { data: updated, error: updErr } = await supabaseAdmin
        .from("competition_contributions")
        .update({
          participation_fee_bdt: regFee,
          parts_fee_bdt: partsFee,
          other_fee_bdt: otherFee,
          custom_adjustment_bdt: adj,
          adjustment_note: adjNote,
          total_due_bdt: totalDue,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", contrib.id)
        .select("*")
        .single();
      if (updErr) throw updErr;

      if (contrib.participant_type === "member") {
        await updateDoc(doc(db, "competition_participants", contrib.participant_ref_id), {
          fee: totalDue,
          participationFeeBdt: regFee,
          partsFeeBdt: partsFee,
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, contribution: updated });
    }

    if (action === "waive_fee") {
      const contributionId = String(body?.contributionId || "");
      const reason = String(body?.notes || "Fee waived by admin").trim();
      await supabaseAdmin
        .from("competition_contributions")
        .update({
          status: "waived",
          notes: reason,
          updated_at: new Date().toISOString(),
        })
        .eq("id", contributionId)
        .eq("ledger_id", ledger.id);
      return NextResponse.json({ ok: true });
    }

    if (action === "add_expense") {
      const title = String(body?.title || "").trim();
      const amountBdt = Number(body?.amountBdt || 0);
      const category = ["parts_hardware", "official_reg", "fabrication", "transport_food", "other"].includes(body?.category)
        ? body.category
        : "parts_hardware";
      if (!title) {
        return NextResponse.json({ ok: false, error: "Expense title is required." }, { status: 400 });
      }
      if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
        return NextResponse.json({ ok: false, error: "Expense amount must be greater than 0 BDT." }, { status: 400 });
      }

      let receiptPath: string | null = null;
      if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
        receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "competitions");
      }

      const { data: expense, error: eErr } = await supabaseAdmin
        .from("competition_expenses")
        .insert({
          ledger_id: ledger.id,
          competition_id: compId,
          category,
          title,
          vendor: String(body?.vendor || "").trim() || null,
          amount_bdt: amountBdt,
          paid_via: String(body?.paidVia || "Cash").trim(),
          txn_ref: String(body?.txnRef || "").trim() || null,
          receipt_path: receiptPath,
          spent_date: body?.spentDate ? new Date(body.spentDate).toISOString() : new Date().toISOString(),
          notes: String(body?.notes || "").trim() || null,
          status: "posted",
          recorded_by_uid: caller.uid,
          recorded_by_name: caller.name,
        })
        .select("*")
        .single();
      if (eErr) throw eErr;

      return NextResponse.json({ ok: true, expense });
    }

    if (action === "void_expense") {
      const expenseId = String(body?.expenseId || "");
      const voidReason = String(body?.voidReason || "").trim();
      if (!expenseId || voidReason.length < 3) {
        return NextResponse.json(
          { ok: false, error: "Provide a brief reason (3+ chars) to void this expense." },
          { status: 400 }
        );
      }
      await supabaseAdmin
        .from("competition_expenses")
        .update({ status: "voided", void_reason: voidReason })
        .eq("id", expenseId)
        .eq("ledger_id", ledger.id);
      return NextResponse.json({ ok: true });
    }

    if (action === "settle") {
      const walletId = String(body?.walletId || "").trim();
      const notes = String(body?.notes || "").trim() || null;

      const [{ fiscalYears, activeYear }, { accounts, categories }, contribRes, expenseRes] =
        await Promise.all([
          getFiscalYearsState(),
          getAccountsAndCategories(),
          supabaseAdmin.from("competition_contributions").select("amount_paid_bdt").eq("ledger_id", ledger.id),
          supabaseAdmin.from("competition_expenses").select("amount_bdt, status").eq("ledger_id", ledger.id),
        ]);

      const totalCollected = (contribRes.data || []).reduce((s, c) => s + Number(c.amount_paid_bdt || 0), 0);
      const totalSpent = (expenseRes.data || [])
        .filter((e) => e.status === "posted")
        .reduce((s, e) => s + Number(e.amount_bdt || 0), 0);
      const net = totalCollected - totalSpent;

      const settlementType =
        net > 0 ? "surplus_transfer" : net < 0 ? "deficit_subsidy" : "even_close";

      const targetFy = fiscalYears.find((f) => f.year === activeYear);
      if (targetFy && targetFy.status === "closed") {
        return NextResponse.json(
          { ok: false, error: `Active fiscal year FY ${activeYear} is closed.` },
          { status: 409 }
        );
      }

      let ledgerTxId: string | null = null;
      let resolvedWalletId: string | null = null;

      if (Math.abs(net) > 0.01) {
        const wallet = accounts.find((a) => a.id === walletId) || accounts[0];
        if (!wallet) {
          return NextResponse.json({ ok: false, error: "Select a valid Main Lab Treasury wallet." }, { status: 400 });
        }
        resolvedWalletId = wallet.id;

        const direction = net > 0 ? "income" : "expense";
        const catSlug = net > 0 ? "competition_surplus" : "competition_subsidy";
        const catFallback = net > 0 ? "competition_income" : "competition_travel";
        const cat =
          categories.find((c) => c.slug === catSlug) ||
          categories.find((c) => c.slug === catFallback) ||
          categories.find((c) => c.direction === direction);

        const title =
          net > 0
            ? `Competition Net Surplus — ${ledger.title}`
            : `Competition Lab Subsidy — ${ledger.title}`;

        const { data: tx, error: txErr } = await supabaseAdmin
          .from("ledger_transactions")
          .insert({
            direction,
            account_id: wallet.id,
            category_id: cat?.id || null,
            amount_bdt: Math.abs(net),
            title,
            txn_date: new Date().toISOString(),
            method: wallet.account_type === "mobile_money" ? "bKash" : wallet.account_type === "bank" ? "Bank" : "Cash",
            competition_id: compId,
            competition_name: ledger.title,
            notes:
              notes ||
              `Settled competition pool: Collected ৳${totalCollected.toLocaleString("en-US")} − Spent ৳${totalSpent.toLocaleString("en-US")} = Net ${net >= 0 ? "+" : ""}৳${net.toLocaleString("en-US")}`,
            status: "posted",
            is_founder_confidential: false,
            created_by_uid: caller.uid,
            created_by_name: caller.name,
            approved_by_uid: caller.uid,
            approved_by_name: caller.name,
          })
          .select("*")
          .single();
        if (txErr) throw txErr;
        ledgerTxId = tx.id;
      }

      const { data: settlement, error: sErr } = await supabaseAdmin
        .from("competition_settlements")
        .insert({
          ledger_id: ledger.id,
          competition_id: compId,
          settlement_type: settlementType,
          total_collected_bdt: totalCollected,
          total_spent_bdt: totalSpent,
          net_amount_bdt: Math.abs(net),
          wallet_id: resolvedWalletId,
          ledger_transaction_id: ledgerTxId,
          notes,
          settled_by_uid: caller.uid,
          settled_by_name: caller.name,
        })
        .select("*")
        .single();
      if (sErr) throw sErr;

      await supabaseAdmin
        .from("competition_ledgers")
        .update({
          status: "settled",
          settled_at: new Date().toISOString(),
          settled_by_uid: caller.uid,
          settled_by_name: caller.name,
          settlement_tx_id: ledgerTxId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", ledger.id);

      await logAudit({
        entityType: "competition_ledger",
        entityId: ledger.id,
        action: "competition_settled",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { settlementType, totalCollected, totalSpent, net, ledgerTxId },
      });

      return NextResponse.json({ ok: true, settlement, ledgerTransactionId: ledgerTxId });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to update competition pool." },
      { status }
    );
  }
}
