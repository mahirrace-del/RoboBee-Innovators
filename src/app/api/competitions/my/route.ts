import { NextRequest, NextResponse } from "next/server";
import { collection, getDocs } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import {
  assertSupabaseServiceRole,
  requireMemberAuth,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    // Non-PII aggregate slot counts only across members & public entrants
    const [memberSnap, publicSnap, myContribRes] = await Promise.all([
      getDocs(collection(db, "competition_participants")),
      getDocs(collection(db, "public_competition_registrations")),
      supabaseAdmin
        .from("competition_contributions")
        .select("*")
        .eq("user_uid", caller.uid)
        .eq("participant_type", "member"),
    ]);

    const slotCounts: Record<string, Record<string, number>> = {};
    const inc = (compId?: string, segId?: string) => {
      if (!compId) return;
      const s = segId || "default";
      if (!slotCounts[compId]) slotCounts[compId] = {};
      slotCounts[compId][s] = (slotCounts[compId][s] || 0) + 1;
    };

    for (const d of memberSnap.docs) {
      const p = d.data() as any;
      if (p.status !== "rejected") {
        inc(p.competitionId, p.segmentId);
      }
    }
    for (const d of publicSnap.docs) {
      const r = d.data() as any;
      if (r.status !== "rejected") {
        inc(r.competitionId, r.segmentId);
      }
    }

    const contribs = myContribRes.data || [];
    const signedUrls = await signReceiptUrls(contribs.map((c) => c.receipt_path));

    return NextResponse.json({
      ok: true,
      slotCounts,
      contributions: contribs.map((c) => ({
        ...c,
        participation_fee_bdt: Number(c.participation_fee_bdt || 0),
        parts_fee_bdt: Number(c.parts_fee_bdt || 0),
        other_fee_bdt: Number(c.other_fee_bdt || 0),
        custom_adjustment_bdt: Number(c.custom_adjustment_bdt || 0),
        total_due_bdt: Number(c.total_due_bdt || 0),
        amount_paid_bdt: Number(c.amount_paid_bdt || 0),
        receipt_signed_url: c.receipt_path ? signedUrls[c.receipt_path] || null : null,
      })),
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load competition status." },
      { status }
    );
  }
}
