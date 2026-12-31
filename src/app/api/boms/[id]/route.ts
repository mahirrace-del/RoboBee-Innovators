import { NextRequest, NextResponse } from "next/server";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { normalizeInventoryCategory } from "@/lib/portalRelations";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  logAudit,
  notifyAdmins,
  notifyUser,
  requireAdminOrPerm,
  requireMemberAuth,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { formatBdt } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

async function ensureCompetitionLedgerId(compId: string, fallbackTitle: string): Promise<string> {
  const { data: existing } = await supabaseAdmin
    .from("competition_ledgers")
    .select("id")
    .eq("competition_id", compId)
    .maybeSingle();
  if (existing?.id) return existing.id;

  const currentYear = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date())
  );
  const { data: created, error } = await supabaseAdmin
    .from("competition_ledgers")
    .insert({
      competition_id: compId,
      title: fallbackTitle || "Competition",
      mode: "delegation",
      status: "active",
      fiscal_year: currentYear,
    })
    .select("id")
    .single();
  if (error) throw error;
  return created.id;
}

async function isStoreManager(req: NextRequest): Promise<boolean> {
  try {
    await requireAdminOrPerm(req, ["manage_store", "manage_finance"]);
    return true;
  } catch {
    return false;
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const { id } = await context.params;
    const body = await req.json();

    const patch: Record<string, any> = {};
    if (body?.title !== undefined) patch.title = String(body.title).trim();
    if (body?.notes !== undefined) patch.notes = String(body.notes).trim() || null;
    if (body?.expectedArrivalDate !== undefined) {
      patch.expected_arrival_date = body.expectedArrivalDate || null;
    }
    if (body?.status !== undefined) {
      const allowed = ["draft", "requested", "approved", "procured", "completed"];
      if (allowed.includes(body.status)) patch.status = body.status;
    }

    const { data: updated, error } = await supabaseAdmin
      .from("project_boms")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;

    await logAudit({
      entityType: "project_bom",
      entityId: id,
      action: "bom_updated",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: patch,
    });

    return NextResponse.json({ ok: true, bom: updated });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Failed to update BOM." }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_store", "manage_finance", "manage_competitions"]);
    assertSupabaseServiceRole();
    const { id } = await context.params;

    // Restore any active 'from_shelf' inventory allocations before deleting
    const { data: activeAllocs } = await supabaseAdmin
      .from("inventory_allocations")
      .select("*")
      .eq("bom_id", id)
      .eq("status", "in_project");

    if (activeAllocs && activeAllocs.length > 0) {
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      for (const alloc of activeAllocs) {
        const unreturned = Math.max(0, Number(alloc.quantity_allocated) - Number(alloc.quantity_returned));
        if (unreturned > 0 && alloc.inventory_item_id) {
          // Only restore shelf stock for items pulled straight from shelf
          const { data: bItem } = alloc.bom_item_id
            ? await supabaseAdmin
                .from("project_bom_items")
                .select("source_type")
                .eq("id", alloc.bom_item_id)
                .maybeSingle()
            : { data: null };
          if (bItem?.source_type === "inventory") {
            const ref = doc(db, "inventory", alloc.inventory_item_id);
            const snap = await getDoc(ref);
            if (snap.exists()) {
              await updateDoc(ref, { quantity: increment(unreturned) });
            }
          }
        }
        await supabaseAdmin
          .from("inventory_allocations")
          .update({ status: "returned_to_shelf", quantity_returned: alloc.quantity_allocated })
          .eq("id", alloc.id);
      }
    }

    const { error } = await supabaseAdmin.from("project_boms").delete().eq("id", id);
    if (error) throw error;

    await logAudit({
      entityType: "project_bom",
      entityId: id,
      action: "bom_deleted",
      actorUid: caller.uid,
      actorName: caller.name,
    });

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const status = /access|token/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json({ ok: false, error: err?.message || "Failed to delete BOM." }, { status });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const { id: bomId } = await context.params;
    const body = await req.json();
    const action = String(body?.action || "");

    const { data: bom, error: bomErr } = await supabaseAdmin
      .from("project_boms")
      .select("*")
      .eq("id", bomId)
      .single();

    if (bomErr || !bom) {
      return NextResponse.json({ ok: false, error: "Project BOM not found." }, { status: 404 });
    }

    // 1. Add component from live Lab Inventory (atomic decrement + allocation tracking)
    if (action === "add_from_inventory") {
      const inventoryItemId = String(body?.inventoryItemId || "").trim();
      const qty = Math.max(1, Math.floor(Number(body?.quantity || 1)));
      if (!inventoryItemId) {
        return NextResponse.json({ ok: false, error: "Inventory item is required." }, { status: 400 });
      }

      await ensureAgentAdminAuth();
      const db = getAgentDb();
      const invRef = doc(db, "inventory", inventoryItemId);
      const invSnap = await getDoc(invRef);
      if (!invSnap.exists()) {
        return NextResponse.json({ ok: false, error: "Inventory item not found." }, { status: 404 });
      }
      const invData = invSnap.data() as any;
      const onShelf = Number(invData.quantity || 0);
      if (qty > onShelf) {
        return NextResponse.json(
          { ok: false, error: `Only ${onShelf} available on shelf for ${invData.name}.` },
          { status: 409 }
        );
      }

      await updateDoc(invRef, { quantity: increment(-qty) });

      const category = normalizeInventoryCategory(invData.category);
      const { data: item, error: itemErr } = await supabaseAdmin
        .from("project_bom_items")
        .insert({
          bom_id: bomId,
          source_type: "inventory",
          inventory_item_id: inventoryItemId,
          part_name: String(invData.name || "Lab Part"),
          category,
          vendor: "Lab Shelf",
          quantity: qty,
          est_unit_price_bdt: Number(invData.price || 0),
          actual_unit_price_bdt: 0,
          status: "from_shelf",
          notes: String(body?.notes || "").trim() || null,
        })
        .select("*")
        .single();
      if (itemErr) {
        await updateDoc(invRef, { quantity: increment(qty) }).catch(() => {});
        throw itemErr;
      }

      await supabaseAdmin.from("inventory_allocations").insert({
        inventory_item_id: inventoryItemId,
        part_name: String(invData.name || "Lab Part"),
        category,
        bom_id: bomId,
        bom_item_id: item.id,
        project_title: bom.title,
        competition_id: bom.competition_id || null,
        competition_name: bom.competition_name || null,
        segment_name: bom.segment_name || null,
        quantity_allocated: qty,
        quantity_returned: 0,
        status: "in_project",
        allocated_by_uid: caller.uid,
        allocated_by_name: caller.name,
      });

      return NextResponse.json({ ok: true, item });
    }

    // 2. Inline Admin shelf stock adjustment (- / +)
    if (action === "adjust_shelf_stock") {
      if (!(await isStoreManager(req))) {
        return NextResponse.json({ ok: false, error: "Store Manager or Admin access required." }, { status: 403 });
      }
      const inventoryItemId = String(body?.inventoryItemId || "").trim();
      const delta = Math.floor(Number(body?.delta || 0));
      if (!inventoryItemId || delta === 0) {
        return NextResponse.json({ ok: false, error: "Valid item and delta required." }, { status: 400 });
      }
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      const invRef = doc(db, "inventory", inventoryItemId);
      const snap = await getDoc(invRef);
      if (!snap.exists()) {
        return NextResponse.json({ ok: false, error: "Inventory item not found." }, { status: 404 });
      }
      const nextQty = Math.max(0, Number(snap.data()?.quantity || 0) + delta);
      await updateDoc(invRef, { quantity: nextQty });
      return NextResponse.json({ ok: true, quantity: nextQty });
    }

    // 3. Add market item to buy
    if (action === "add_market_item") {
      const partName = String(body?.partName || "").trim();
      if (!partName) {
        return NextResponse.json({ ok: false, error: "Part name is required." }, { status: 400 });
      }
      const qty = Math.max(1, Math.floor(Number(body?.quantity || 1)));
      const estPrice = Math.max(0, Number(body?.estUnitPriceBdt || 0));
      const category = normalizeInventoryCategory(body?.category || "General");

      const { data: item, error } = await supabaseAdmin
        .from("project_bom_items")
        .insert({
          bom_id: bomId,
          source_type: "market",
          part_name: partName,
          category,
          vendor: String(body?.vendor || "").trim() || null,
          quantity: qty,
          est_unit_price_bdt: estPrice,
          status: bom.status === "approved" ? "approved" : bom.status === "requested" ? "requested" : "to_buy",
          notes: String(body?.notes || "").trim() || null,
        })
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, item });
    }

    // 4. Update BOM item
    if (action === "update_item") {
      const itemId = String(body?.itemId || "").trim();
      const patch: Record<string, any> = {};
      if (body?.partName !== undefined) patch.part_name = String(body.partName).trim();
      if (body?.category !== undefined) patch.category = normalizeInventoryCategory(body.category);
      if (body?.vendor !== undefined) patch.vendor = String(body.vendor).trim() || null;
      if (body?.quantity !== undefined) patch.quantity = Math.max(1, Math.floor(Number(body.quantity)));
      if (body?.estUnitPriceBdt !== undefined) patch.est_unit_price_bdt = Math.max(0, Number(body.estUnitPriceBdt));
      if (body?.notes !== undefined) patch.notes = String(body.notes).trim() || null;

      const { data: updated, error } = await supabaseAdmin
        .from("project_bom_items")
        .update(patch)
        .eq("id", itemId)
        .eq("bom_id", bomId)
        .select("*")
        .single();
      if (error) throw error;
      return NextResponse.json({ ok: true, item: updated });
    }

    // 5. Remove BOM item (restore shelf stock if it came from lab shelf)
    if (action === "remove_item") {
      const itemId = String(body?.itemId || "").trim();
      const { data: existing, error: fErr } = await supabaseAdmin
        .from("project_bom_items")
        .select("*")
        .eq("id", itemId)
        .eq("bom_id", bomId)
        .single();
      if (fErr || !existing) {
        return NextResponse.json({ ok: false, error: "BOM item not found." }, { status: 404 });
      }

      if (existing.source_type === "inventory" && existing.inventory_item_id && existing.status === "from_shelf") {
        await ensureAgentAdminAuth();
        const db = getAgentDb();
        const ref = doc(db, "inventory", existing.inventory_item_id);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, { quantity: increment(Number(existing.quantity || 1)) });
        }
        await supabaseAdmin
          .from("inventory_allocations")
          .update({ status: "returned_to_shelf", quantity_returned: existing.quantity })
          .eq("bom_item_id", itemId);
      }

      await supabaseAdmin.from("project_bom_items").delete().eq("id", itemId);
      return NextResponse.json({ ok: true });
    }

    // 6. Request procurement approval
    if (action === "request_procurement") {
      const { data: items } = await supabaseAdmin
        .from("project_bom_items")
        .select("*")
        .eq("bom_id", bomId)
        .eq("status", "to_buy");

      if (!items || items.length === 0) {
        return NextResponse.json({ ok: false, error: "No 'To Buy' items to request." }, { status: 400 });
      }

      const estTotal = items.reduce((s, i) => s + Number(i.est_unit_price_bdt || 0) * Number(i.quantity || 1), 0);

      await supabaseAdmin
        .from("project_bom_items")
        .update({ status: "requested" })
        .eq("bom_id", bomId)
        .eq("status", "to_buy");

      await supabaseAdmin
        .from("project_boms")
        .update({ status: "requested" })
        .eq("id", bomId);

      await notifyAdmins({
        title: `BOM Approval Needed: ${bom.title}`,
        message: `${caller.name} requested ${items.length} item(s) (~${formatBdt(estTotal)})${bom.competition_name ? ` for ${bom.competition_name}` : ""}.`,
        type: "bom_requested",
        link: "/dashboard/bom?tab=queue",
        senderEmail: caller.email,
        senderName: caller.name,
        sendPush: true,
      });

      return NextResponse.json({ ok: true, status: "requested" });
    }

    // 7. Approve procurement & set expected arrival date
    if (action === "approve_procurement") {
      if (!(await isStoreManager(req))) {
        return NextResponse.json({ ok: false, error: "Store Manager or Admin access required." }, { status: 403 });
      }
      const expectedArrivalDate = String(body?.expectedArrivalDate || "").trim() || null;

      await supabaseAdmin
        .from("project_bom_items")
        .update({
          status: "approved",
          expected_arrival_date: expectedArrivalDate,
        })
        .eq("bom_id", bomId)
        .in("status", ["requested", "to_buy"]);

      await supabaseAdmin
        .from("project_boms")
        .update({
          status: "approved",
          expected_arrival_date: expectedArrivalDate,
          approved_by_uid: caller.uid,
          approved_by_name: caller.name,
          approved_at: new Date().toISOString(),
        })
        .eq("id", bomId);

      if (bom.created_by_uid && bom.created_by_uid !== "legacy-migration") {
        await notifyUser({
          userId: bom.created_by_uid,
          recipientName: bom.created_by_name,
          title: `BOM Approved: ${bom.title}`,
          message: expectedArrivalDate
            ? `Procurement approved. Expected arrival: ${expectedArrivalDate}.`
            : `Your BOM procurement request has been approved.`,
          type: "bom_approved",
          link: "/dashboard/bom",
          senderEmail: caller.email,
          senderName: caller.name,
        });
      }

      return NextResponse.json({ ok: true, status: "approved", expectedArrivalDate });
    }

    // 8. Record actual purchase with receipt -> posts to Competition Pool or Main Lab Ledger + auto-tracks Inventory & Allocations
    if (action === "record_purchase") {
      if (!(await isStoreManager(req))) {
        return NextResponse.json({ ok: false, error: "Store Manager or Admin access required." }, { status: 403 });
      }

      const purchasedRows: Array<{
        itemId: string;
        actualUnitPriceBdt: number;
        qtyPurchased?: number;
        extraShelfQty?: number;
      }> = Array.isArray(body?.items) ? body.items : [];

      if (purchasedRows.length === 0) {
        return NextResponse.json({ ok: false, error: "Select at least one purchased item." }, { status: 400 });
      }

      let receiptPath: string | null = null;
      if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
        receiptPath = await uploadReceiptDataUrl(
          body.receiptDataUrl,
          bom.funding_source === "competition" ? "competitions" : "ledger"
        );
      }

      const paidVia = String(body?.paidVia || "Cash").trim();
      const vendor = String(body?.vendor || "").trim() || null;
      const txnRef = String(body?.txnRef || "").trim() || null;
      const overrideActualTotal =
        body?.actualTotalBdt !== undefined && Number(body.actualTotalBdt) >= 0
          ? Number(body.actualTotalBdt)
          : null;

      const { data: bomItems } = await supabaseAdmin
        .from("project_bom_items")
        .select("*")
        .eq("bom_id", bomId);
      const itemMap = new Map((bomItems || []).map((i) => [i.id, i]));

      const resolvedLines = purchasedRows
        .map((r) => {
          const item = itemMap.get(r.itemId);
          if (!item) return null;
          const qty = Math.max(1, Math.floor(Number(r.qtyPurchased ?? item.quantity)));
          const extraShelfQty = Math.max(0, Math.floor(Number(r.extraShelfQty || 0)));
          const unitPrice = Math.max(0, Number(r.actualUnitPriceBdt ?? item.est_unit_price_bdt ?? 0));
          return { item, qty, extraShelfQty, unitPrice, lineTotal: (qty + extraShelfQty) * unitPrice };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (resolvedLines.length === 0) {
        return NextResponse.json({ ok: false, error: "No matching BOM items found." }, { status: 400 });
      }

      const computedTotal = resolvedLines.reduce((s, l) => s + l.lineTotal, 0);
      const grandTotal = overrideActualTotal !== null && overrideActualTotal > 0 ? overrideActualTotal : computedTotal;
      const summaryNames = resolvedLines.map((l) => `${l.qty}x ${l.item.part_name}`).join(", ");
      const expTitle = `BOM Purchase (${bom.title}): ${summaryNames.slice(0, 110)}`;

      let competitionExpenseId: string | null = null;
      let ledgerTransactionId: string | null = null;

      if (bom.funding_source === "competition" && bom.competition_id && grandTotal > 0) {
        const ledgerId = await ensureCompetitionLedgerId(bom.competition_id, bom.competition_name || bom.title);
        const { data: compExp, error: ceErr } = await supabaseAdmin
          .from("competition_expenses")
          .insert({
            ledger_id: ledgerId,
            competition_id: bom.competition_id,
            category: "parts_hardware",
            title: expTitle,
            vendor,
            amount_bdt: grandTotal,
            paid_via: paidVia,
            txn_ref: txnRef,
            receipt_path: receiptPath,
            spent_date: new Date().toISOString(),
            notes: String(body?.notes || "").trim() || `BOM: ${bom.title}`,
            status: "posted",
            recorded_by_uid: caller.uid,
            recorded_by_name: caller.name,
          })
          .select("id")
          .single();
        if (ceErr) throw ceErr;
        competitionExpenseId = compExp.id;
      } else if (grandTotal > 0) {
        const { accounts, categories } = await getAccountsAndCategories();
        const payoutAccount =
          accounts.find((a) => a.id === body?.payoutAccountId) ||
          accounts.find((a) => a.account_type === "cash") ||
          accounts[0];
        const hwCat =
          categories.find((c) => c.slug === "hardware_sensors" || /hardware|parts|component/i.test(c.name)) ||
          categories.find((c) => c.direction === "expense");

        if (payoutAccount) {
          const { data: txRow, error: txErr } = await supabaseAdmin
            .from("ledger_transactions")
            .insert({
              direction: "expense",
              account_id: payoutAccount.id,
              category_id: hwCat?.id || null,
              amount_bdt: grandTotal,
              title: expTitle,
              txn_date: new Date().toISOString(),
              method: paidVia,
              txn_ref: txnRef,
              receipt_path: receiptPath,
              notes: String(body?.notes || "").trim() || `BOM: ${bom.title}`,
              status: "posted",
              created_by_uid: caller.uid,
              created_by_name: caller.name,
              approved_by_uid: caller.uid,
              approved_by_name: caller.name,
            })
            .select("id")
            .single();
          if (txErr) throw txErr;
          ledgerTransactionId = txRow.id;
        }
      }

      // Sync to Firestore inventory (shelf incremented only by extraShelfQty; project qty tracked in inventory_allocations!)
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      const invSnap = await getDocs(collection(db, "inventory"));
      const existingInv = invSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

      for (const line of resolvedLines) {
        const targetLower = line.item.part_name.trim().toLowerCase();
        const matched = existingInv.find(
          (inv) => String(inv.name || "").trim().toLowerCase() === targetLower
        );
        let invId: string;

        if (matched) {
          invId = matched.id;
          const upd: Record<string, any> = {
            price: line.unitPrice > 0 ? line.unitPrice : Number(matched.price || 0),
          };
          if (line.extraShelfQty > 0) {
            upd.quantity = increment(line.extraShelfQty);
          }
          await updateDoc(doc(db, "inventory", matched.id), upd);
        } else {
          const createdInv = await addDoc(collection(db, "inventory"), {
            name: line.item.part_name.trim(),
            category: normalizeInventoryCategory(line.item.category),
            price: line.unitPrice,
            quantity: line.extraShelfQty,
            minThreshold: 0,
            specs: `Procured for ${bom.title}${vendor ? ` (${vendor})` : ""}`,
            locationBin: "Main Lab Rack",
            addedBy: caller.uid,
            addedAt: serverTimestamp(),
          });
          invId = createdInv.id;
          existingInv.push({ id: invId, name: line.item.part_name.trim(), price: line.unitPrice });
        }

        const { error: updItemErr } = await supabaseAdmin
          .from("project_bom_items")
          .update({
            status: "purchased",
            inventory_item_id: invId,
            quantity: line.qty,
            actual_unit_price_bdt: line.unitPrice,
            vendor: vendor || line.item.vendor || null,
            receipt_path: receiptPath || line.item.receipt_path || null,
            competition_expense_id: competitionExpenseId,
            ledger_transaction_id: ledgerTransactionId,
          })
          .eq("id", line.item.id);
        if (updItemErr) throw updItemErr;

        const { error: allocErr } = await supabaseAdmin.from("inventory_allocations").insert({
          inventory_item_id: invId,
          part_name: line.item.part_name,
          category: normalizeInventoryCategory(line.item.category),
          bom_id: bomId,
          bom_item_id: line.item.id,
          project_title: bom.title,
          competition_id: bom.competition_id || null,
          competition_name: bom.competition_name || null,
          segment_name: bom.segment_name || null,
          quantity_allocated: line.qty,
          quantity_returned: 0,
          status: "in_project",
          allocated_by_uid: caller.uid,
          allocated_by_name: caller.name,
        });
        if (allocErr) throw allocErr;
      }

      // Check if any to_buy/requested/approved items remain
      const { data: remaining } = await supabaseAdmin
        .from("project_bom_items")
        .select("id")
        .eq("bom_id", bomId)
        .in("status", ["to_buy", "requested", "approved"]);

      if (!remaining || remaining.length === 0) {
        const { error: bomUpdErr } = await supabaseAdmin
          .from("project_boms")
          .update({ status: "procured" })
          .eq("id", bomId);
        if (bomUpdErr) throw bomUpdErr;
      }

      await logAudit({
        entityType: "project_bom",
        entityId: bomId,
        action: "bom_purchase_recorded",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: {
          fundingSource: bom.funding_source,
          competitionExpenseId,
          ledgerTransactionId,
          grandTotal,
          itemCount: resolvedLines.length,
        },
      });

      return NextResponse.json({
        ok: true,
        grandTotal,
        fundingSource: bom.funding_source,
        competitionExpenseId,
        ledgerTransactionId,
      });
    }

    // 9. Post-project / Post-competition harvest: return reusable parts to Lab Shelf or mark consumed
    if (action === "harvest_parts") {
      if (!(await isStoreManager(req))) {
        return NextResponse.json({ ok: false, error: "Store Manager or Admin access required." }, { status: 403 });
      }
      const decisions: Array<{
        allocationId: string;
        returnQty: number;
        markConsumed?: boolean;
      }> = Array.isArray(body?.decisions) ? body.decisions : [];

      await ensureAgentAdminAuth();
      const db = getAgentDb();

      for (const dec of decisions) {
        const { data: alloc } = await supabaseAdmin
          .from("inventory_allocations")
          .select("*")
          .eq("id", dec.allocationId)
          .single();
        if (!alloc || alloc.status !== "in_project") continue;

        const remaining = Math.max(0, Number(alloc.quantity_allocated) - Number(alloc.quantity_returned));
        const returnQty = Math.min(remaining, Math.max(0, Math.floor(Number(dec.returnQty || 0))));

        if (returnQty > 0 && alloc.inventory_item_id) {
          const ref = doc(db, "inventory", alloc.inventory_item_id);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await updateDoc(ref, { quantity: increment(returnQty) });
          }
        }

        const totalReturned = Number(alloc.quantity_returned) + returnQty;
        const nextStatus = dec.markConsumed || returnQty === 0
          ? "consumed"
          : totalReturned >= Number(alloc.quantity_allocated)
          ? "returned_to_shelf"
          : "consumed";

        await supabaseAdmin
          .from("inventory_allocations")
          .update({
            quantity_returned: totalReturned,
            status: nextStatus,
          })
          .eq("id", alloc.id);

        if (alloc.bom_item_id) {
          await supabaseAdmin
            .from("project_bom_items")
            .update({ status: nextStatus === "returned_to_shelf" ? "returned_to_shelf" : "consumed" })
            .eq("id", alloc.bom_item_id);
        }
      }

      if (body?.markBomCompleted) {
        await supabaseAdmin.from("project_boms").update({ status: "completed" }).eq("id", bomId);
      }

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /token|auth/i.test(err?.message || "")
        ? 401
        : 500;
    return NextResponse.json({ ok: false, error: err?.message || "BOM action failed." }, { status });
  }
}
