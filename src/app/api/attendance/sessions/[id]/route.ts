import { NextRequest, NextResponse } from "next/server";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { requireAdminOrPerm } from "@/lib/treasuryServer";
import {
  AttendanceEntry,
  AttendanceStatus,
  SessionStatus,
  isServiceAccount,
  isValidAttendanceStatus,
} from "@/lib/scheduleAttendance";

export const runtime = "nodejs";

function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_attendance");
    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const { id } = await context.params;
    const sessionId = String(id || "").trim();
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Invalid session ID." }, { status: 400 });
    }

    const sessionRef = doc(db, "sessions", sessionId);
    const snap = await getDoc(sessionRef);
    if (!snap.exists()) {
      return NextResponse.json({ ok: false, error: "Session not found." }, { status: 404 });
    }

    const existing = snap.data() as Record<string, any>;
    const body = await req.json().catch(() => ({}));
    const action = body?.action === "save_attendance" ? "save_attendance" : "update_meta";

    if (action === "update_meta") {
      const updates: Record<string, any> = { updatedAt: serverTimestamp() };
      let nextStatus: SessionStatus =
        existing.status === "active" || existing.status === "completed"
          ? existing.status
          : "upcoming";

      if (typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())) {
        updates.date = body.date.trim();
        if (
          !body?.status &&
          updates.date < getTodayStr() &&
          existing.status === "upcoming"
        ) {
          nextStatus = "completed";
          updates.status = "completed";
        }
      }

      if (typeof body?.time === "string" && body.time.trim()) {
        updates.time = body.time.trim();
      }
      if (body?.status === "upcoming" || body?.status === "active" || body?.status === "completed") {
        nextStatus = body.status;
        updates.status = body.status;
      }
      if (typeof body?.title === "string" && body.title.trim()) {
        updates.title = body.title.trim();
      }
      if (typeof body?.location === "string") {
        updates.location = body.location.trim();
      }
      if (typeof body?.notes === "string") {
        updates.notes = body.notes.trim();
      }
      if (typeof body?.durationMinutes === "number" && Number.isFinite(body.durationMinutes)) {
        updates.durationMinutes = Math.max(15, Math.min(480, Math.round(body.durationMinutes)));
      }

      const batch = writeBatch(db);
      batch.update(sessionRef, updates);
      await batch.commit();

      return NextResponse.json({
        ok: true,
        session: {
          id: sessionId,
          ...existing,
          ...updates,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        },
      });
    }

    // action === "save_attendance"
    const rawRecords = body?.records && typeof body.records === "object" ? body.records : {};
    const usersSnap = await getDocs(collection(db, "users"));
    const nowIso = new Date().toISOString();

    const validUsers: Array<{ id: string; email?: string; role?: string }> = usersSnap.docs
      .map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          id: d.id,
          email: typeof data.email === "string" ? data.email : undefined,
          role: typeof data.role === "string" ? data.role : undefined,
        };
      })
      .filter((u) => !isServiceAccount(u.email, u.id) && (u.role === "member" || u.role === "admin"));

    const existingMap =
      existing.attendanceMap && typeof existing.attendanceMap === "object"
        ? (existing.attendanceMap as Record<string, AttendanceEntry>)
        : {};

    const nextMap: Record<string, AttendanceEntry> = {};
    const nextAttendees: string[] = [];
    const summary = {
      present: 0,
      late: 0,
      excused: 0,
      absent: 0,
      totalStudents: 0,
    };

    const batch = writeBatch(db);

    for (const user of validUsers) {
      const incoming = (rawRecords as Record<string, any>)[user.id];
      let status: AttendanceStatus;
      let note = "";

      if (incoming && typeof incoming === "object" && isValidAttendanceStatus(incoming.status)) {
        status = incoming.status;
        note = typeof incoming.note === "string" ? incoming.note.trim().slice(0, 240) : "";
      } else if (existingMap[user.id] && isValidAttendanceStatus(existingMap[user.id].status)) {
        status = existingMap[user.id].status;
        note = existingMap[user.id].note || "";
      } else {
        const emailLower = String(user.email || "").trim().toLowerCase();
        const legacyHit =
          Array.isArray(existing.attendees) &&
          existing.attendees.some(
            (a: string) =>
              a === user.id || (emailLower && String(a || "").trim().toLowerCase() === emailLower)
          );
        status = legacyHit ? "present" : "absent";
      }

      if (user.role === "member") {
        summary.totalStudents++;
        if (status === "present") summary.present++;
        else if (status === "late") summary.late++;
        else if (status === "excused") summary.excused++;
        else summary.absent++;
      }

      if (status === "present" || status === "late") {
        nextAttendees.push(user.id);
      }

      if (status !== "absent" || note) {
        nextMap[user.id] = {
          status,
          ...(note ? { note } : {}),
          method: incoming?.method === "self" ? "self" : "admin",
          updatedAt: nowIso,
        };
      }

      const attRef = doc(db, "attendance", `${sessionId}_${user.id}`);
      if (status === "present" || status === "late" || status === "excused") {
        batch.set(
          attRef,
          {
            userId: user.id,
            userEmail: String(user.email || "").trim().toLowerCase(),
            sessionId,
            classId: String(existing.lessonId || sessionId),
            className: String(existing.title || "Robotics Class"),
            date: String(existing.date || ""),
            status,
            note,
            verifiedBy: caller.uid,
            verifiedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        batch.delete(attRef);
      }
    }

    const sessionUpdates: Record<string, any> = {
      attendees: nextAttendees,
      attendanceMap: nextMap,
      updatedAt: serverTimestamp(),
    };
    if (typeof body?.notes === "string") {
      sessionUpdates.notes = body.notes.trim().slice(0, 1000);
    }
    if (body?.status === "upcoming" || body?.status === "active" || body?.status === "completed") {
      sessionUpdates.status = body.status;
    }

    batch.update(sessionRef, sessionUpdates);
    await batch.commit();

    return NextResponse.json({
      ok: true,
      summary,
      session: {
        id: sessionId,
        ...existing,
        ...sessionUpdates,
        updatedAt: nowIso,
      },
    });
  } catch (err: any) {
    const msg = err?.message || "Failed to update session attendance.";
    const status = /token|auth|admin|permission|privilege/i.test(msg) ? 401 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminOrPerm(req, "manage_attendance");
    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const { id } = await context.params;
    const sessionId = String(id || "").trim();
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Invalid session ID." }, { status: 400 });
    }

    const attSnap = await getDocs(
      query(collection(db, "attendance"), where("sessionId", "==", sessionId))
    );

    const batch = writeBatch(db);
    batch.delete(doc(db, "sessions", sessionId));
    for (const d of attSnap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();

    return NextResponse.json({ ok: true, deletedId: sessionId });
  } catch (err: any) {
    const msg = err?.message || "Failed to delete session.";
    const status = /token|auth|admin|permission|privilege/i.test(msg) ? 401 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
