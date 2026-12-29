import { NextRequest, NextResponse } from "next/server";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import {
  hasServerTreasuryAccess,
} from "@/lib/supabase";
import { notifyAdmins, uploadReceiptDataUrl } from "@/lib/treasuryServer";
import {
  getRegistrationDeadlineMeta,
  normalizeSegmentCost,
  type CompetitionSegment,
} from "@/lib/competitionTypes";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const competitionId = String(body?.competitionId || "").trim();
    const segmentId = String(body?.segmentId || "default").trim();
    const fullName = String(body?.fullName || "").trim();
    const whatsapp = String(body?.whatsapp || "").trim();
    const email = String(body?.email || "").trim();
    const institution = String(body?.institution || "").trim();
    const teamName = String(body?.teamName || "").trim();
    const notes = String(body?.notes || "").trim();
    const formResponses = body?.formResponses && typeof body.formResponses === "object" ? body.formResponses : {};
    const customFieldLabels = body?.customFieldLabels && typeof body.customFieldLabels === "object" ? body.customFieldLabels : undefined;
    const paymentMethod = body?.paymentMethod === "Cash" ? "Cash" : body?.paymentMethod === "bKash" ? "bKash" : null;
    const trxId = String(body?.trxId || "").trim();

    if (!competitionId || !fullName || !whatsapp) {
      return NextResponse.json(
        { ok: false, error: "Competition, Full Name, and WhatsApp number are required." },
        { status: 400 }
      );
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const compSnap = await getDoc(doc(db, "competitions", competitionId));
    if (!compSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Competition not found." }, { status: 404 });
    }
    const compData = compSnap.data() as any;
    if (compData.visibility === "members_only") {
      return NextResponse.json(
        { ok: false, error: "This competition is restricted to RoboBee club members." },
        { status: 403 }
      );
    }
    if (compData.status === "Coming Soon") {
      return NextResponse.json(
        { ok: false, error: "This competition is coming soon. Registration has not opened yet." },
        { status: 409 }
      );
    }
    if (compData.status === "Completed") {
      return NextResponse.json(
        { ok: false, error: "Registration is closed for this completed event." },
        { status: 409 }
      );
    }
    const deadlineMeta = getRegistrationDeadlineMeta(compData.registrationDeadline, compData.status);
    if (deadlineMeta?.expired) {
      return NextResponse.json(
        { ok: false, error: "The registration deadline for this competition has passed." },
        { status: 409 }
      );
    }

    const segments: CompetitionSegment[] = Array.isArray(compData.segments) ? compData.segments : [];
    const chosenSeg =
      segments.find((s) => s.id === segmentId) ||
      segments[0] || { id: "default", name: compData.name || "General Entry", fee: compData.fee || 0, maxParticipants: compData.maxParticipants || 30 };

    // Slot capacity check
    const [memSnap, pubSnap] = await Promise.all([
      getDocs(query(collection(db, "competition_participants"), where("competitionId", "==", competitionId))),
      getDocs(query(collection(db, "public_competition_registrations"), where("competitionId", "==", competitionId))),
    ]);
    const occupied =
      memSnap.docs.filter((d) => {
        const p = d.data() as any;
        return p.segmentId === chosenSeg.id && p.status !== "rejected";
      }).length +
      pubSnap.docs.filter((d) => {
        const r = d.data() as any;
        return r.segmentId === chosenSeg.id && r.status !== "rejected";
      }).length;

    if (occupied >= Number(chosenSeg.maxParticipants || 30)) {
      return NextResponse.json(
        { ok: false, error: `The ${chosenSeg.name} category is currently full.` },
        { status: 409 }
      );
    }

    const cost = normalizeSegmentCost(chosenSeg);
    let receiptPath: string | null = null;
    if (hasServerTreasuryAccess && body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
      receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "competitions").catch(() => null);
    }

    const docRef = await addDoc(collection(db, "public_competition_registrations"), {
      competitionId,
      competitionName: compData.name || "Competition",
      segmentId: chosenSeg.id,
      segmentName: chosenSeg.name,
      fee: cost.totalFeeBdt,
      participationFeeBdt: cost.participationFeeBdt,
      partsFeeBdt: cost.partsFeeBdt,
      otherFeeBdt: cost.otherFeeBdt,
      fullName,
      applicantName: fullName,
      whatsapp,
      phone: whatsapp,
      email,
      location: institution,
      institution,
      teamName,
      experience: notes,
      notes,
      paymentMethod: paymentMethod || (trxId ? "bKash" : null),
      trxId: trxId || null,
      paymentStatus: trxId ? "pending_verification" : "unpaid",
      formResponses,
      ...(customFieldLabels && Object.keys(customFieldLabels).length > 0 ? { customFieldLabels } : {}),
      agreedToTerms: true,
      submittedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      status: "pending",
    });

    // Mirror into isolated Supabase Competition Pool
    if (hasServerTreasuryAccess) {
      let { data: ledger } = await supabaseAdmin
        .from("competition_ledgers")
        .select("*")
        .eq("competition_id", competitionId)
        .maybeSingle();

      if (!ledger) {
        const compYear = /^\d{4}/.test(String(compData.date || ""))
          ? Number(String(compData.date).slice(0, 4))
          : new Date().getFullYear();
        const { data: created } = await supabaseAdmin
          .from("competition_ledgers")
          .insert({
            competition_id: competitionId,
            title: String(compData.name || "Competition"),
            mode: compData.mode === "hosted" ? "hosted" : "delegation",
            status: "active",
            fiscal_year: compYear,
          })
          .select("*")
          .single();
        ledger = created;
      }

      if (ledger) {
        await supabaseAdmin.from("competition_contributions").insert({
          ledger_id: ledger.id,
          competition_id: competitionId,
          participant_type: "public",
          participant_ref_id: docRef.id,
          participant_name: fullName,
          participant_email: email || null,
          participant_phone: whatsapp,
          segment_id: chosenSeg.id,
          segment_name: chosenSeg.name,
          participation_fee_bdt: cost.participationFeeBdt,
          parts_fee_bdt: cost.partsFeeBdt,
          other_fee_bdt: cost.otherFeeBdt,
          custom_adjustment_bdt: 0,
          total_due_bdt: cost.totalFeeBdt,
          amount_paid_bdt: 0,
          method: paymentMethod || (trxId ? "bKash" : null),
          trx_id: trxId || null,
          receipt_path: receiptPath,
          status: trxId ? "pending_verification" : "unpaid",
        });
      }
    }

    await notifyAdmins({
      title: `New Public Registration: ${fullName}`,
      message: `${fullName} registered for ${compData.name} (${chosenSeg.name}) — WhatsApp: ${whatsapp}${trxId ? ` · bKash TrxID: ${trxId}` : ""}`,
      type: "public_competition_registration",
      link: "/dashboard/admin/competitions",
      senderEmail: email || null,
      senderName: fullName,
      sendPush: true,
    });

    return NextResponse.json({
      ok: true,
      registrationId: docRef.id,
      totalDueBdt: cost.totalFeeBdt,
    });
  } catch (err: any) {
    console.error("[public-register] error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to submit registration." },
      { status: 500 }
    );
  }
}
