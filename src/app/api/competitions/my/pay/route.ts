import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import {
  assertSupabaseServiceRole,
  notifyAdmins,
  requireMemberAuth,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { normalizeSegmentCost, type CompetitionSegment } from "@/lib/competitionTypes";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const body = await req.json();

    const participantDocId = String(body?.participantDocId || "").trim();
    const competitionId = String(body?.competitionId || "").trim();
    const method = body?.method === "Cash" ? "Cash" : "bKash";
    const trxId = String(body?.trxId || "").trim();
    const notes = String(body?.notes || "").trim() || null;

    if (!participantDocId || !competitionId) {
      return NextResponse.json({ ok: false, error: "Participant record is required." }, { status: 400 });
    }
    if (method === "bKash" && trxId.length < 4) {
      return NextResponse.json({ ok: false, error: "Please enter a valid bKash Transaction ID (TrxID)." }, { status: 400 });
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const partRef = doc(db, "competition_participants", participantDocId);
    const partSnap = await getDoc(partRef);
    if (!partSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Registration record not found." }, { status: 404 });
    }
    const part = partSnap.data() as any;
    if (part.userId !== caller.uid) {
      return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
    }

    const compSnap = await getDoc(doc(db, "competitions", competitionId));
    const compData = compSnap.exists() ? (compSnap.data() as any) : {};
    const compTitle = String(compData.name || part.competitionName || "Competition");
    const segments: CompetitionSegment[] = Array.isArray(compData.segments) ? compData.segments : [];
    const seg = segments.find((s) => s.id === part.segmentId);
    const norm = normalizeSegmentCost(seg || { fee: Number(part.fee || 0) });

    let receiptPath: string | null = null;
    if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
      receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "competitions");
    }

    // Ensure competition ledger exists
    let { data: ledger } = await supabaseAdmin
      .from("competition_ledgers")
      .select("*")
      .eq("competition_id", competitionId)
      .maybeSingle();

    if (!ledger) {
      const compYear = /^\d{4}/.test(String(compData.date || ""))
        ? Number(String(compData.date).slice(0, 4))
        : new Date().getFullYear();
      const { data: created, error: lErr } = await supabaseAdmin
        .from("competition_ledgers")
        .insert({
          competition_id: competitionId,
          title: compTitle,
          mode: compData.mode === "hosted" ? "hosted" : "delegation",
          status: "active",
          fiscal_year: compYear,
        })
        .select("*")
        .single();
      if (lErr) throw lErr;
      ledger = created;
    }

    const { data: existing } = await supabaseAdmin
      .from("competition_contributions")
      .select("*")
      .eq("competition_id", competitionId)
      .eq("participant_type", "member")
      .eq("participant_ref_id", participantDocId)
      .maybeSingle();

    if (existing) {
      await supabaseAdmin
        .from("competition_contributions")
        .update({
          method,
          trx_id: trxId || null,
          receipt_path: receiptPath || existing.receipt_path,
          notes: notes || existing.notes,
          status: "pending_verification",
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
    } else {
      await supabaseAdmin.from("competition_contributions").insert({
        ledger_id: ledger.id,
        competition_id: competitionId,
        participant_type: "member",
        participant_ref_id: participantDocId,
        user_uid: caller.uid,
        participant_name: String(part.formResponses?.fullName || part.fullName || caller.name),
        participant_email: part.userEmail || caller.email,
        participant_phone: part.contactNumber || part.formResponses?.contactNumber || null,
        segment_id: part.segmentId || null,
        segment_name: part.segmentName || seg?.name || "General",
        participation_fee_bdt: norm.participationFeeBdt,
        parts_fee_bdt: norm.partsFeeBdt,
        other_fee_bdt: norm.otherFeeBdt,
        custom_adjustment_bdt: 0,
        total_due_bdt: norm.totalFeeBdt,
        amount_paid_bdt: 0,
        method,
        trx_id: trxId || null,
        receipt_path: receiptPath,
        notes,
        status: "pending_verification",
      });
    }

    // Mirror status in Firestore
    await updateDoc(partRef, {
      paymentStatus: "pending_verification",
      method,
      txnId: trxId || "",
    });

    await notifyAdmins({
      title: `Competition Payment: ${caller.name}`,
      message: `${caller.name} submitted ${method} payment${trxId ? ` (TrxID: ${trxId})` : ""} for ${compTitle} — ${part.segmentName || "General"}.`,
      type: "competition_payment_submitted",
      link: "/dashboard/admin/competitions",
      senderEmail: caller.email,
      senderName: caller.name,
      sendPush: true,
    });

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to submit competition payment." },
      { status }
    );
  }
}
