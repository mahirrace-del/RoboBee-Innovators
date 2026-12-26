import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  logAudit,
  notifyUser,
  requireAdminOrPerm,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import { formatBdt } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_finance");
    assertSupabaseServiceRole();
    const { id } = await context.params;
    const body = await req.json();
    const action = body?.action === "approve" || body?.action === "reject" ? body.action : null;
    const reviewNote = String(body?.reviewNote || "").trim() || null;

    if (!action) {
      return NextResponse.json({ ok: false, error: "Valid action ('approve' | 'reject') required." }, { status: 400 });
    }

    const { data: claim, error: fetchErr } = await supabaseAdmin
      .from("expense_claims")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchErr || !claim) {
      return NextResponse.json({ ok: false, error: "Expense claim not found." }, { status: 404 });
    }
    if (claim.status !== "pending") {
      return NextResponse.json({ ok: false, error: `Claim already ${claim.status}.` }, { status: 409 });
    }

    if (action === "reject") {
      await supabaseAdmin
        .from("expense_claims")
        .update({
          status: "rejected",
          reviewed_by_uid: caller.uid,
          reviewed_by_name: caller.name,
          review_note: reviewNote,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", id);

      await logAudit({
        entityType: "expense_claim",
        entityId: id,
        memberUid: claim.submitted_by_uid,
        action: "expense_claim_rejected",
        actorUid: caller.uid,
        actorName: caller.name,
        reason: reviewNote,
      });

      await notifyUser({
        userId: claim.submitted_by_uid,
        recipientName: claim.submitted_by_name,
        title: `Expense Claim Declined: ${claim.title}`,
        message: reviewNote
          ? `Your claim for ${formatBdt(claim.amount_bdt)} was declined: ${reviewNote}`
          : `Your claim for ${formatBdt(claim.amount_bdt)} was declined by Admin.`,
        type: "expense_rejected",
        link: "/dashboard/finance?tab=claims",
        senderEmail: caller.email,
        senderName: caller.name,
      });

      return NextResponse.json({ ok: true, status: "rejected" });
    }

    // APPROVE -> Post expense transaction to immutable ledger
    const { accounts } = await getAccountsAndCategories();
    const payoutAccount =
      accounts.find((a) => a.id === body?.payoutAccountId) ||
      accounts.find((a) => a.account_type === "cash") ||
      accounts[0];

    if (!payoutAccount) {
      return NextResponse.json({ ok: false, error: "No treasury wallet configured." }, { status: 400 });
    }

    const { data: ledgerRow, error: ledErr } = await supabaseAdmin
      .from("ledger_transactions")
      .insert({
        direction: "expense",
        account_id: payoutAccount.id,
        category_id: claim.category_id,
        amount_bdt: Number(claim.amount_bdt),
        title: claim.title,
        txn_date: new Date().toISOString(),
        method: payoutAccount.account_type === "mobile_money" ? "bKash" : payoutAccount.account_type === "bank" ? "Bank" : "Cash",
        txn_ref: claim.receipt_ref || null,
        member_uid: claim.submitted_by_uid,
        member_name: claim.submitted_by_name,
        competition_id: claim.competition_id || null,
        competition_name: claim.competition_name || null,
        inventory_item_id: claim.inventory_item_id || null,
        inventory_item_name: claim.inventory_item_name || null,
        receipt_path: claim.receipt_path || null,
        notes: claim.notes || reviewNote,
        status: "posted",
        created_by_uid: claim.submitted_by_uid,
        created_by_name: claim.submitted_by_name,
        approved_by_uid: caller.uid,
        approved_by_name: caller.name,
      })
      .select("*")
      .single();

    if (ledErr) throw ledErr;

    await supabaseAdmin
      .from("expense_claims")
      .update({
        status: "approved",
        payout_account_id: payoutAccount.id,
        ledger_transaction_id: ledgerRow.id,
        reviewed_by_uid: caller.uid,
        reviewed_by_name: caller.name,
        review_note: reviewNote,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", id);

    await logAudit({
      entityType: "expense_claim",
      entityId: id,
      memberUid: claim.submitted_by_uid,
      action: "expense_claim_approved",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: { ledgerId: ledgerRow.id, wallet: payoutAccount.name, amountBdt: claim.amount_bdt },
    });

    await notifyUser({
      userId: claim.submitted_by_uid,
      recipientName: claim.submitted_by_name,
      title: `Expense Claim Approved: ${formatBdt(claim.amount_bdt)}`,
      message: `Your claim "${claim.title}" was approved and posted via ${payoutAccount.name}.`,
      type: "expense_approved",
      link: "/dashboard/finance?tab=claims",
      senderEmail: caller.email,
      senderName: caller.name,
    });

    return NextResponse.json({
      ok: true,
      status: "approved",
      transaction: ledgerRow,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to review expense claim." },
      { status }
    );
  }
}
