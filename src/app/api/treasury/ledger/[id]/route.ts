import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  isFounderIdentity,
  logAudit,
  requireAdminOrPerm,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_finance");
    assertSupabaseServiceRole();
    const { id } = await context.params;
    const body = await req.json();

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from("ledger_transactions")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ ok: false, error: "Transaction not found." }, { status: 404 });
    }

    if (existing.is_founder_confidential && !isFounderIdentity(caller.email, caller.uid)) {
      return NextResponse.json({ ok: false, error: "Transaction not found." }, { status: 404 });
    }

    if (body?.action === "void") {
      if (existing.status === "voided") {
        return NextResponse.json({ ok: false, error: "Transaction is already voided." }, { status: 409 });
      }
      const voidReason = String(body?.voidReason || "").trim();
      if (voidReason.length < 3) {
        return NextResponse.json(
          { ok: false, error: "Please enter a brief reason (at least 3 characters) to void this entry." },
          { status: 400 }
        );
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from("ledger_transactions")
        .update({
          status: "voided",
          void_reason: voidReason,
          voided_by_uid: caller.uid,
          voided_at: new Date().toISOString(),
        })
        .eq("id", id)
        .select("*")
        .single();

      if (updErr) throw updErr;

      // Revert any linked member invoices back to unpaid if this was a fee payment
      const linkedInvoiceIds: string[] = Array.isArray(existing.invoice_ids) ? existing.invoice_ids : [];
      if (linkedInvoiceIds.length > 0 && existing.direction === "income") {
        await supabaseAdmin
          .from("member_invoices")
          .update({
            amount_paid_bdt: 0,
            status: "unpaid",
            updated_at: new Date().toISOString(),
          })
          .in("id", linkedInvoiceIds)
          .eq("status", "paid");
      }

      // Revert linked Founder Vault entry & loan balance if voided by Founder
      if (existing.is_founder_confidential && existing.founder_entry_id) {
        const { data: fvEntry } = await supabaseAdmin
          .from("founder_vault_entries")
          .select("*")
          .eq("id", existing.founder_entry_id)
          .maybeSingle();
        if (fvEntry && fvEntry.status === "posted") {
          await supabaseAdmin
            .from("founder_vault_entries")
            .update({ status: "voided", void_reason: voidReason, voided_at: new Date().toISOString() })
            .eq("id", fvEntry.id);
          if (fvEntry.loan_id) {
            const { data: loan } = await supabaseAdmin
              .from("founder_loans")
              .select("*")
              .eq("id", fvEntry.loan_id)
              .maybeSingle();
            if (loan) {
              if (fvEntry.entry_type === "loan_to_founder" || fvEntry.entry_type === "loan_from_founder") {
                await supabaseAdmin
                  .from("founder_loans")
                  .update({ status: "voided", remaining_bdt: 0, updated_at: new Date().toISOString() })
                  .eq("id", loan.id);
              } else {
                const newRepaid = Math.max(0, Number(loan.repaid_bdt || 0) - Number(fvEntry.amount_bdt || 0));
                const newRemaining = Math.max(0, Number(loan.principal_bdt || 0) - newRepaid);
                await supabaseAdmin
                  .from("founder_loans")
                  .update({
                    repaid_bdt: newRepaid,
                    remaining_bdt: newRemaining,
                    status: newRepaid <= 0 ? "open" : newRemaining <= 0 ? "settled" : "partial",
                    updated_at: new Date().toISOString(),
                  })
                  .eq("id", loan.id);
              }
            }
          }
        }
      }

      await logAudit({
        entityType: "ledger",
        entityId: id,
        memberUid: existing.member_uid || null,
        action: "transaction_voided",
        actorUid: caller.uid,
        actorName: caller.name,
        beforeJson: existing,
        afterJson: updated,
        reason: voidReason,
        isFounderConfidential: Boolean(existing.is_founder_confidential),
      });

      return NextResponse.json({ ok: true, transaction: updated });
    }

    // Metadata-only edit (amounts/accounts stay immutable — void & re-record to change amounts)
    const updates: Record<string, any> = {};
    if (typeof body?.title === "string" && body.title.trim()) updates.title = body.title.trim();
    if (body?.categoryId) updates.category_id = body.categoryId;
    if (body?.notes !== undefined) updates.notes = String(body.notes || "").trim() || null;
    if (body?.competitionId !== undefined) updates.competition_id = body.competitionId || null;
    if (body?.competitionName !== undefined) updates.competition_name = body.competitionName || null;
    if (body?.txnDate) updates.txn_date = new Date(body.txnDate).toISOString();

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ ok: false, error: "No editable fields provided." }, { status: 400 });
    }

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("ledger_transactions")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (updErr) throw updErr;

    await logAudit({
      entityType: "ledger",
      entityId: id,
      memberUid: existing.member_uid || null,
      action: "transaction_metadata_edited",
      actorUid: caller.uid,
      actorName: caller.name,
      beforeJson: existing,
      afterJson: updated,
    });

    return NextResponse.json({ ok: true, transaction: updated });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to update transaction." },
      { status }
    );
  }
}
