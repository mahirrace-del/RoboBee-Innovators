import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  logAudit,
  requireMemberAuth,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import type { CompetitionPoolSummaryLite, ProjectBom, ProjectBomItem } from "@/lib/bomTypes";

export const runtime = "nodejs";

function toNum(v: any): number {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

export async function GET(req: NextRequest) {
  try {
    await requireMemberAuth(req);
    assertSupabaseServiceRole();

    const competitionIdFilter = req.nextUrl.searchParams.get("competitionId") || "";

    let bomQuery = supabaseAdmin
      .from("project_boms")
      .select("*")
      .order("updated_at", { ascending: false });

    if (competitionIdFilter) {
      bomQuery = bomQuery.eq("competition_id", competitionIdFilter);
    }

    const [bomsRes, itemsRes, allocsRes, ledgersRes, contribsRes, expensesRes] = await Promise.all([
      bomQuery,
      supabaseAdmin.from("project_bom_items").select("*").order("created_at", { ascending: true }),
      supabaseAdmin
        .from("inventory_allocations")
        .select("*")
        .order("created_at", { ascending: false }),
      supabaseAdmin.from("competition_ledgers").select("id, competition_id, title, status"),
      supabaseAdmin
        .from("competition_contributions")
        .select("competition_id, amount_paid_bdt, status"),
      supabaseAdmin
        .from("competition_expenses")
        .select("competition_id, amount_bdt, status"),
    ]);

    if (bomsRes.error) throw bomsRes.error;
    if (itemsRes.error) throw itemsRes.error;
    if (allocsRes.error) throw allocsRes.error;

    const rawItems = itemsRes.data || [];
    const signedUrls = await signReceiptUrls(rawItems.map((i) => i.receipt_path));

    const itemsByBom = new Map<string, ProjectBomItem[]>();
    for (const row of rawItems) {
      const normalized: ProjectBomItem = {
        ...row,
        quantity: Number(row.quantity || 1),
        est_unit_price_bdt: toNum(row.est_unit_price_bdt),
        actual_unit_price_bdt:
          row.actual_unit_price_bdt === null || row.actual_unit_price_bdt === undefined
            ? null
            : toNum(row.actual_unit_price_bdt),
        receipt_signed_url: row.receipt_path ? signedUrls[row.receipt_path] || null : null,
      };
      const arr = itemsByBom.get(row.bom_id) || [];
      arr.push(normalized);
      itemsByBom.set(row.bom_id, arr);
    }

    const boms: ProjectBom[] = (bomsRes.data || []).map((b) => {
      const items = itemsByBom.get(b.id) || [];
      let estToBuy = 0;
      let actualSpent = 0;
      let shelfCount = 0;
      let toBuyCount = 0;

      for (const it of items) {
        if (it.source_type === "inventory") {
          shelfCount += 1;
        } else {
          if (["to_buy", "requested", "approved"].includes(it.status)) {
            estToBuy += it.est_unit_price_bdt * it.quantity;
            toBuyCount += 1;
          }
          if (it.actual_unit_price_bdt !== null && ["purchased", "returned_to_shelf", "consumed"].includes(it.status)) {
            actualSpent += it.actual_unit_price_bdt * it.quantity;
          }
        }
      }

      return {
        ...b,
        items,
        est_to_buy_bdt: estToBuy,
        actual_spent_bdt: actualSpent,
        shelf_items_count: shelfCount,
        to_buy_count: toBuyCount,
      };
    });

    const competitionPools: Record<string, CompetitionPoolSummaryLite> = {};
    for (const l of ledgersRes.data || []) {
      competitionPools[l.competition_id] = {
        competitionId: l.competition_id,
        title: l.title,
        status: l.status,
        totalCollectedBdt: 0,
        totalSpentBdt: 0,
        netBalanceBdt: 0,
      };
    }
    for (const c of contribsRes.data || []) {
      if (c.status === "waived") continue;
      if (!competitionPools[c.competition_id]) {
        competitionPools[c.competition_id] = {
          competitionId: c.competition_id,
          title: "Competition",
          status: "active",
          totalCollectedBdt: 0,
          totalSpentBdt: 0,
          netBalanceBdt: 0,
        };
      }
      competitionPools[c.competition_id].totalCollectedBdt += toNum(c.amount_paid_bdt);
    }
    for (const e of expensesRes.data || []) {
      if (e.status === "voided") continue;
      if (!competitionPools[e.competition_id]) {
        competitionPools[e.competition_id] = {
          competitionId: e.competition_id,
          title: "Competition",
          status: "active",
          totalCollectedBdt: 0,
          totalSpentBdt: 0,
          netBalanceBdt: 0,
        };
      }
      competitionPools[e.competition_id].totalSpentBdt += toNum(e.amount_bdt);
    }
    for (const key of Object.keys(competitionPools)) {
      const p = competitionPools[key];
      p.netBalanceBdt = p.totalCollectedBdt - p.totalSpentBdt;
    }

    const pendingQueueCount = boms.filter((b) => b.status === "requested" || b.status === "approved").length;

    return NextResponse.json({
      ok: true,
      boms,
      allocations: (allocsRes.data || []).map((a) => ({
        ...a,
        quantity_allocated: Number(a.quantity_allocated || 0),
        quantity_returned: Number(a.quantity_returned || 0),
      })),
      competitionPools,
      pendingQueueCount,
    });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /token|auth/i.test(err?.message || "")
        ? 401
        : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load project BOMs." },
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
    if (!title) {
      return NextResponse.json({ ok: false, error: "BOM title is required." }, { status: 400 });
    }

    const fundingSource = body?.fundingSource === "competition" ? "competition" : "lab";
    const competitionId = fundingSource === "competition" ? String(body?.competitionId || "").trim() || null : null;
    if (fundingSource === "competition" && !competitionId) {
      return NextResponse.json(
        { ok: false, error: "Select a competition for a competition-funded BOM." },
        { status: 400 }
      );
    }

    const { data: created, error } = await supabaseAdmin
      .from("project_boms")
      .insert({
        title,
        funding_source: fundingSource,
        competition_id: competitionId,
        competition_name: competitionId ? String(body?.competitionName || "").trim() || null : null,
        segment_id: competitionId ? String(body?.segmentId || "").trim() || null : null,
        segment_name: competitionId ? String(body?.segmentName || "").trim() || null : null,
        task_id: String(body?.taskId || "").trim() || null,
        task_title: String(body?.taskTitle || "").trim() || null,
        status: "draft",
        notes: String(body?.notes || "").trim() || null,
        created_by_uid: caller.uid,
        created_by_name: caller.name,
      })
      .select("*")
      .single();

    if (error) throw error;

    await logAudit({
      entityType: "project_bom",
      entityId: created.id,
      action: "bom_created",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: created,
    });

    return NextResponse.json({
      ok: true,
      bom: {
        ...created,
        items: [],
        est_to_buy_bdt: 0,
        actual_spent_bdt: 0,
        shelf_items_count: 0,
        to_buy_count: 0,
      },
    });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /token|auth/i.test(err?.message || "")
        ? 401
        : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to create BOM." },
      { status }
    );
  }
}
