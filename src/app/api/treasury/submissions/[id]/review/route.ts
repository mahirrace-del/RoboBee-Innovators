import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  logAudit,
  notifyUser,
  requireAdminOrPerm,
  resolveAccountForMethod,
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

    const { data: sub, error: fetchErr } = await supabaseAdmin
      .from("payment_submissions")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchErr || !sub) {
      return NextResponse.json({ ok: false, error: "Payment submission not found." }, { status: 404 });
    }
    if (sub.status !== "pending") {
      return NextResponse.json({ ok: false, error: `Submission already ${sub.status}.` }, { status: 409 });
    }

    const { data: prof } = await supabaseAdmin
      .from("member_fee_profiles")
      .select("*")
      .eq("member_uid", sub.member_uid)
      .maybeSingle();

    const invoiceIds: string[] = Array.isArray(sub.invoice_ids) ? sub.invoice_ids : [];
    const { data: invs } = await supabaseAdmin
      .from("member_invoices")
      .select("*")
      .in("id", invoiceIds.length > 0 ? invoiceIds : ["00000000-0000-0000-0000-000000000000"]);
    const targetInvoices = invs || [];
    const labelList = targetInvoices.map((i) => i.title).join(", ") || "Membership Fee";

    if (action === "reject") {
      await supabaseAdmin
        .from("payment_submissions")
        .update({
          status: "rejected",
          reviewed_by_uid: caller.uid,
          reviewed_by_name: caller.name,
          review_note: reviewNote,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", id);

      // Revert pending_verification invoices back to unpaid/partial
      for (const inv of targetInvoices) {
        if (inv.status === "pending_verification") {
          const revertStatus = Number(inv.amount_paid_bdt) > 0 ? "partial" : "unpaid";
          await supabaseAdmin
            .from("member_invoices")
            .update({ status: revertStatus, updated_at: new Date().toISOString() })
            .eq("id", inv.id);
        }
      }

      await logAudit({
        entityType: "payment_submission",
        entityId: id,
        memberUid: sub.member_uid,
        action: "payment_rejected",
        actorUid: caller.uid,
        actorName: caller.name,
        reason: reviewNote,
      });

      await notifyUser({
        userId: sub.member_uid,
        recipientEmail: prof?.member_email,
        recipientName: prof?.member_name,
        title: "Payment Needs Attention",
        message: reviewNote
          ? `Your ${sub.method} payment (${formatBdt(sub.amount_bdt)}) was declined: ${reviewNote}`
          : `Your ${sub.method} payment (${formatBdt(sub.amount_bdt)}) could not be verified. Please double-check the Transaction ID and resubmit.`,
        type: "payment_rejected",
        link: "/dashboard/finance",
        senderEmail: caller.email,
        senderName: caller.name,
      });

      return NextResponse.json({ ok: true, status: "rejected" });
    }

    // APPROVE
    const { accounts, categories } = await getAccountsAndCategories();
    const accountId =
      body?.accountId && accounts.some((a) => a.id === body.accountId)
        ? body.accountId
        : resolveAccountForMethod(accounts, sub.method)?.id;

    if (!accountId) {
      return NextResponse.json({ ok: false, error: "Treasury account not found." }, { status: 400 });
    }

    const primaryType = targetInvoices[0]?.invoice_type || "monthly";
    const catSlug =
      primaryType === "enrollment"
        ? "enrollment_fees"
        : primaryType === "monthly"
        ? "monthly_dues"
        : primaryType === "workshop"
        ? "workshop_revenue"
        : primaryType === "competition"
        ? "competition_income"
        : "other_income";
    const categoryId = categories.find((c) => c.slug === catSlug)?.id || null;

    const { data: ledgerRow, error: ledErr } = await supabaseAdmin
      .from("ledger_transactions")
      .insert({
        direction: "income",
        account_id: accountId,
        category_id: categoryId,
        amount_bdt: Number(sub.amount_bdt),
        title: `${prof?.member_name || "Member"} — ${labelList}`,
        txn_date: new Date().toISOString(),
        method: sub.method,
        txn_ref: sub.txn_ref,
        member_uid: sub.member_uid,
        member_name: prof?.member_name || "Member",
        invoice_ids: invoiceIds,
        receipt_path: sub.receipt_path,
        notes: sub.notes || reviewNote,
        status: "posted",
        created_by_uid: sub.member_uid,
        created_by_name: prof?.member_name || "Member",
        approved_by_uid: caller.uid,
        approved_by_name: caller.name,
      })
      .select("*")
      .single();

    if (ledErr) {
      if (ledErr.code === "23505") {
        return NextResponse.json(
          { ok: false, error: `Transaction ID "${sub.txn_ref}" is already posted in the ledger.` },
          { status: 409 }
        );
      }
      throw ledErr;
    }

    // Apply payment to linked invoices
    let remaining = Number(sub.amount_bdt);
    for (const inv of targetInvoices) {
      if (remaining <= 0) break;
      const balance = Math.max(0, Number(inv.amount_due_bdt) - Number(inv.amount_paid_bdt));
      const apply = Math.min(remaining, balance > 0 ? balance : remaining);
      const newPaid = Number(inv.amount_paid_bdt) + apply;
      remaining -= apply;
      await supabaseAdmin
        .from("member_invoices")
        .update({
          amount_paid_bdt: newPaid,
          status: newPaid >= Number(inv.amount_due_bdt) ? "paid" : "partial",
          updated_at: new Date().toISOString(),
        })
        .eq("id", inv.id);
    }

    await supabaseAdmin
      .from("payment_submissions")
      .update({
        status: "verified",
        reviewed_by_uid: caller.uid,
        reviewed_by_name: caller.name,
        review_note: reviewNote,
        reviewed_at: new Date().toISOString(),
        ledger_transaction_id: ledgerRow.id,
      })
      .eq("id", id);

    await logAudit({
      entityType: "payment_submission",
      entityId: id,
      memberUid: sub.member_uid,
      action: "payment_verified",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: { ledgerId: ledgerRow.id, receiptNo: ledgerRow.receipt_no, amountBdt: sub.amount_bdt },
    });

    await notifyUser({
      userId: sub.member_uid,
      recipientEmail: prof?.member_email,
      recipientName: prof?.member_name,
      title: `Payment Verified: ${formatBdt(sub.amount_bdt)}`,
      message: `Thank you! Your ${sub.method} payment for ${labelList} is verified (Receipt ${ledgerRow.receipt_no}).`,
      type: "payment_verified",
      link: "/dashboard/finance",
      senderEmail: caller.email,
      senderName: caller.name,
      metadata: { ledgerId: ledgerRow.id, receiptNo: ledgerRow.receipt_no },
    });

    return NextResponse.json({
      ok: true,
      status: "verified",
      transaction: ledgerRow,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to review payment submission." },
      { status }
    );
  }
}
