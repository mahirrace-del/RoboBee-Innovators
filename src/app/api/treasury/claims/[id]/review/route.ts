import { NextRequest, NextResponse } from "next/server";
import { addDoc, collection, doc, getDocs, increment, serverTimestamp, updateDoc } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { normalizeInventoryCategory } from "@/lib/portalRelations";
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

    // APPROVE -> Post expense to Competition Pool (if competition-funded) OR Main Lab Treasury
    const fundingTarget: "competition" | "lab" =
      body?.fundingTarget === "competition" || body?.fundingTarget === "lab"
        ? body.fundingTarget
        : claim.competition_id && claim.funding_target !== "lab"
        ? "competition"
        : "lab";

    const trackInventory = Boolean(body?.trackInventory);
    const qty = Math.max(1, Math.floor(Number(body?.partQuantity ?? claim.part_quantity ?? 1)));
    const amountTotal = Number(claim.amount_bdt);
    const unitPrice = Math.round((amountTotal / qty) * 100) / 100;

    let ledgerRow: any = null;
    let competitionExpenseId: string | null = null;
    let sourceLabel = "Main Lab Fund";

    if (fundingTarget === "competition" && claim.competition_id) {
      let { data: ledger } = await supabaseAdmin
        .from("competition_ledgers")
        .select("id")
        .eq("competition_id", claim.competition_id)
        .maybeSingle();
      if (!ledger?.id) {
        const year = Number(
          new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date())
        );
        const { data: created, error: cErr } = await supabaseAdmin
          .from("competition_ledgers")
          .insert({
            competition_id: claim.competition_id,
            title: claim.competition_name || "Competition",
            mode: "delegation",
            status: "active",
            fiscal_year: year,
          })
          .select("id")
          .single();
        if (cErr) throw cErr;
        ledger = created;
      }

      if (amountTotal > 0) {
        const { data: ceRow, error: ceErr } = await supabaseAdmin
          .from("competition_expenses")
          .insert({
            ledger_id: ledger.id,
            competition_id: claim.competition_id,
            category: "parts_hardware",
            title: `${claim.title} (Claim: ${claim.submitted_by_name})`,
            amount_bdt: amountTotal,
            paid_via: "Reimbursement",
            txn_ref: claim.receipt_ref || null,
            receipt_path: claim.receipt_path || null,
            spent_date: new Date().toISOString(),
            notes: claim.notes || reviewNote,
            status: "posted",
            recorded_by_uid: caller.uid,
            recorded_by_name: caller.name,
          })
          .select("*")
          .single();
        if (ceErr) throw ceErr;
        competitionExpenseId = ceRow.id;
      }
      sourceLabel = `Competition Pool (${claim.competition_name || "Event"})`;
    } else {
      const { accounts } = await getAccountsAndCategories();
      const payoutAccount =
        accounts.find((a) => a.id === body?.payoutAccountId) ||
        accounts.find((a) => a.account_type === "cash") ||
        accounts[0];

      if (!payoutAccount) {
        return NextResponse.json({ ok: false, error: "No treasury wallet configured." }, { status: 400 });
      }

      const { data: lr, error: ledErr } = await supabaseAdmin
        .from("ledger_transactions")
        .insert({
          direction: "expense",
          account_id: payoutAccount.id,
          category_id: claim.category_id,
          amount_bdt: amountTotal,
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
      ledgerRow = lr;
      sourceLabel = payoutAccount.name;
    }

    // Optional hardware tracking in Inventory + Allocations + Emergency BOM line
    if (trackInventory) {
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      const partName = String(body?.inventoryPartName || claim.inventory_item_name || claim.title).trim();
      const cat = normalizeInventoryCategory(claim.part_category || "General");
      const invSnap = await getDocs(collection(db, "inventory"));
      const matched = invSnap.docs.find(
        (d) => String(d.data()?.name || "").trim().toLowerCase() === partName.toLowerCase()
      );
      let invId: string;
      if (matched) {
        invId = matched.id;
        await updateDoc(doc(db, "inventory", matched.id), {
          price: unitPrice > 0 ? unitPrice : Number(matched.data()?.price || 0),
        });
      } else {
        const createdInv = await addDoc(collection(db, "inventory"), {
          name: partName,
          category: cat,
          price: unitPrice,
          quantity: 0,
          minThreshold: 0,
          specs: `Emergency claim by ${claim.submitted_by_name}`,
          locationBin: "Main Lab Rack",
          addedBy: caller.uid,
          addedAt: serverTimestamp(),
        });
        invId = createdInv.id;
      }

      let bomItemId: string | null = null;
      if (claim.bom_id) {
        const { data: bItem } = await supabaseAdmin
          .from("project_bom_items")
          .insert({
            bom_id: claim.bom_id,
            source_type: "emergency_claim",
            inventory_item_id: invId,
            part_name: partName,
            category: cat,
            vendor: `Claim: ${claim.submitted_by_name}`,
            quantity: qty,
            est_unit_price_bdt: unitPrice,
            actual_unit_price_bdt: unitPrice,
            status: "purchased",
            receipt_path: claim.receipt_path || null,
            competition_expense_id: competitionExpenseId,
            ledger_transaction_id: ledgerRow?.id || null,
            expense_claim_id: claim.id,
          })
          .select("id")
          .single();
        bomItemId = bItem?.id || null;
      }

      await supabaseAdmin.from("inventory_allocations").insert({
        inventory_item_id: invId,
        part_name: partName,
        category: cat,
        bom_id: claim.bom_id || null,
        bom_item_id: bomItemId,
        project_title: claim.bom_title || claim.competition_name || claim.title,
        competition_id: claim.competition_id || null,
        competition_name: claim.competition_name || null,
        quantity_allocated: qty,
        quantity_returned: 0,
        status: "in_project",
        allocated_by_uid: caller.uid,
        allocated_by_name: caller.name,
      });
    }

    await supabaseAdmin
      .from("expense_claims")
      .update({
        status: "approved",
        funding_target: fundingTarget,
        payout_account_id: ledgerRow?.account_id || null,
        ledger_transaction_id: ledgerRow?.id || null,
        competition_expense_id: competitionExpenseId,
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
      afterJson: {
        fundingTarget,
        ledgerId: ledgerRow?.id || null,
        competitionExpenseId,
        sourceLabel,
        amountBdt: claim.amount_bdt,
      },
    });

    await notifyUser({
      userId: claim.submitted_by_uid,
      recipientName: claim.submitted_by_name,
      title: `Expense Claim Approved: ${formatBdt(claim.amount_bdt)}`,
      message: `Your claim "${claim.title}" was approved and deducted from ${sourceLabel}.`,
      type: "expense_approved",
      link: "/dashboard/finance?tab=claims",
      senderEmail: caller.email,
      senderName: caller.name,
    });

    return NextResponse.json({
      ok: true,
      status: "approved",
      fundingTarget,
      competitionExpenseId,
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
