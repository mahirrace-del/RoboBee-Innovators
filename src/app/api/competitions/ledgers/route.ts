import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  requireAdminOrPerm,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import type { CompetitionLedgerSummary } from "@/lib/competitionTypes";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, ["manage_competitions", "manage_finance"]);
    assertSupabaseServiceRole();

    const [ledgersRes, contribsRes, expensesRes] = await Promise.all([
      supabaseAdmin.from("competition_ledgers").select("*"),
      supabaseAdmin
        .from("competition_contributions")
        .select("competition_id, participation_fee_bdt, parts_fee_bdt, other_fee_bdt, total_due_bdt, amount_paid_bdt, status"),
      supabaseAdmin
        .from("competition_expenses")
        .select("competition_id, amount_bdt, status"),
    ]);

    if (ledgersRes.error) throw ledgersRes.error;
    if (contribsRes.error) throw contribsRes.error;
    if (expensesRes.error) throw expensesRes.error;

    const summaries: Record<string, CompetitionLedgerSummary> = {};

    for (const l of ledgersRes.data || []) {
      summaries[l.competition_id] = {
        competitionId: l.competition_id,
        ledgerId: l.id,
        status: l.status,
        fiscalYear: Number(l.fiscal_year || new Date().getFullYear()),
        totalExpectedBdt: 0,
        totalCollectedBdt: 0,
        totalParticipationCollectedBdt: 0,
        totalPartsCollectedBdt: 0,
        totalOtherCollectedBdt: 0,
        totalSpentBdt: 0,
        netBalanceBdt: 0,
        paidCount: 0,
        pendingCount: 0,
        unpaidCount: 0,
        participantCount: 0,
        settlementTxId: l.settlement_tx_id || null,
        settledAt: l.settled_at || null,
      };
    }

    for (const c of contribsRes.data || []) {
      const s = summaries[c.competition_id];
      if (!s) continue;
      s.participantCount += 1;
      if (c.status !== "waived") {
        s.totalExpectedBdt += Number(c.total_due_bdt || 0);
      }
      s.totalCollectedBdt += Number(c.amount_paid_bdt || 0);
      if (c.status === "verified") {
        s.paidCount += 1;
        s.totalParticipationCollectedBdt += Number(c.participation_fee_bdt || 0);
        s.totalPartsCollectedBdt += Number(c.parts_fee_bdt || 0);
        s.totalOtherCollectedBdt += Number(c.other_fee_bdt || 0);
      } else if (c.status === "pending_verification") {
        s.pendingCount += 1;
      } else if (c.status === "unpaid" || c.status === "partial") {
        s.unpaidCount += 1;
      }
    }

    for (const e of expensesRes.data || []) {
      if (e.status !== "posted") continue;
      const s = summaries[e.competition_id];
      if (!s) continue;
      s.totalSpentBdt += Number(e.amount_bdt || 0);
    }

    for (const key of Object.keys(summaries)) {
      summaries[key].netBalanceBdt =
        summaries[key].totalCollectedBdt - summaries[key].totalSpentBdt;
    }

    return NextResponse.json({ ok: true, summaries });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load competition ledger summaries." },
      { status }
    );
  }
}
