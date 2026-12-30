import { NextRequest, NextResponse } from "next/server";
import { arrayUnion, doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { requireMemberAuth } from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    if (caller.role !== "member" && caller.role !== "admin") {
      return NextResponse.json(
        { ok: false, error: "Only active RoboBee members can check into a session." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const sessionId = String(body?.sessionId || "").trim();
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Session ID is required." }, { status: 400 });
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const sessionRef = doc(db, "sessions", sessionId);
    const snap = await getDoc(sessionRef);
    if (!snap.exists()) {
      return NextResponse.json({ ok: false, error: "Class session not found." }, { status: 404 });
    }

    const session = snap.data() as Record<string, any>;
    if (session.status !== "active") {
      return NextResponse.json(
        { ok: false, error: "Check-in is only open while the class is live in session." },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const attRef = doc(db, "attendance", `${sessionId}_${caller.uid}`);

    const batch = writeBatch(db);
    batch.update(sessionRef, {
      attendees: arrayUnion(caller.uid),
      [`attendanceMap.${caller.uid}`]: {
        status: "present",
        method: "self",
        updatedAt: nowIso,
      },
      updatedAt: serverTimestamp(),
    });

    batch.set(
      attRef,
      {
        userId: caller.uid,
        userEmail: caller.email,
        sessionId,
        classId: String(session.lessonId || sessionId),
        className: String(session.title || "Robotics Class"),
        date: String(session.date || ""),
        status: "present",
        method: "self",
        verifiedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();

    return NextResponse.json({ ok: true, status: "present" });
  } catch (err: any) {
    const msg = err?.message || "Failed to check in.";
    const status = /token|auth/i.test(msg) ? 401 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
