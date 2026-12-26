import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  ensureMemberFeeProfile,
  logAudit,
  notifyAdmins,
  requireMemberAuth,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { formatBdt } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const body = await req.json();

    const invoiceIds: string[] = Array.isArray(body?.invoiceIds)
      ? body.invoiceIds.filter((x: unknown): x is string => typeof x === "string" && x.length > 0)
      : [];
    const method = body?.method === "Cash" || body?.method === "Bank" ? body.method : "bKash";
    const txnRef = String(body?.txnRef || "").trim() || null;
    const notes = String(body?.notes || "").trim() || null;

    if (invoiceIds.length === 0) {
      return NextResponse.json({ ok: false, error: "Select at least one unpaid fee to submit." }, { status: 400 });
    }
    if (method === "bKash" && (!txnRef || txnRef.length < 4)) {
      return NextResponse.json({ ok: false, error: "Please enter a valid bKash Transaction ID." }, { status: 400 });
    }

    await ensureMemberFeeProfile(caller.uid, { name: caller.name, email: caller.email, role: caller.role });

    // Load and validate selected invoices belong to this member
    const { data: invs, error: invErr } = await supabaseAdmin
      .from("member_invoices")
      .select("*")
      .eq("member_uid", caller.uid)
      .in("id", invoiceIds);

    if (invErr) throw invErr;
    const payableInvs = (invs || []).filter((i) => i.status === "unpaid" || i.status === "partial");
    if (payableInvs.length === 0) {
      return NextResponse.json({ ok: false, error: "No payable unpaid invoices selected." }, { status: 400 });
    }

    const totalDue = payableInvs.reduce(
      (sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)),
      0
    );
    const amountBdt = Number(body?.amountBdt || totalDue);
    if (amountBdt <= 0) {
      return NextResponse.json({ ok: false, error: "Payment amount must be greater than 0." }, { status: 400 });
    }

    // Check duplicate txnRef in already-posted ledger
    if (txnRef) {
      const { data: dupLedger } = await supabaseAdmin
        .from("ledger_transactions")
        .select("id")
        .eq("method", method)
        .ilike("txn_ref", txnRef)
        .eq("status", "posted")
        .maybeSingle();

      if (dupLedger) {
        return NextResponse.json(
          { ok: false, error: `This ${method} Transaction ID ("${txnRef}") has already been verified and recorded.` },
          { status: 409 }
        );
      }
    }

    let receiptPath: string | null = null;
    if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
      receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "submissions");
    }

    const { data: submission, error: subErr } = await supabaseAdmin
      .from("payment_submissions")
      .insert({
        member_uid: caller.uid,
        invoice_ids: payableInvs.map((i) => i.id),
        amount_bdt: amountBdt,
        method,
        txn_ref: txnRef,
        receipt_path: receiptPath,
        notes,
        status: "pending",
      })
      .select("*")
      .single();

    if (subErr) {
      if (subErr.code === "23505") {
        return NextResponse.json(
          { ok: false, error: `This ${method} Transaction ID ("${txnRef}") was already submitted.` },
          { status: 409 }
        );
      }
      throw subErr;
    }

    // Mark selected invoices pending_verification so they aren't accidentally double-paid
    await supabaseAdmin
      .from("member_invoices")
      .update({ status: "pending_verification", updated_at: new Date().toISOString() })
      .in("id", payableInvs.map((i) => i.id));

    await logAudit({
      entityType: "payment_submission",
      entityId: submission.id,
      memberUid: caller.uid,
      action: "payment_submitted_by_member",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: { amountBdt, method, txnRef, invoiceIds: payableInvs.map((i) => i.id) },
    });

    await notifyAdmins({
      title: `Payment Submitted: ${formatBdt(amountBdt)}`,
      message: `${caller.name} submitted ${method}${txnRef ? ` (${txnRef})` : ""} for ${payableInvs.map((i) => i.title).join(", ")}.`,
      type: "payment_submitted",
      link: "/dashboard/admin/finance?tab=approvals",
      senderEmail: caller.email,
      senderName: caller.name,
      sendPush: true,
    });

    return NextResponse.json({
      ok: true,
      submission: { ...submission, amount_bdt: Number(submission.amount_bdt) },
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to submit payment." },
      { status }
    );
  }
}
