import { NextRequest, NextResponse } from "next/server";
import {
  addDoc,
  collection,
  doc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { requireAdminOrPerm } from "@/lib/treasuryServer";
import { ALL_ROBOTICS_LESSONS, CourseTier } from "@/lib/curriculumData";
import {
  AttendanceEntry,
  ScheduledClassSession,
  SessionStatus,
  isServiceAccount,
} from "@/lib/scheduleAttendance";

export const runtime = "nodejs";

function normalizeTimestamp(val: unknown): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object" && typeof (val as { toDate?: () => Date }).toDate === "function") {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return "";
    }
  }
  return "";
}

function normalizeSession(id: string, data: Record<string, any>): ScheduledClassSession {
  const rawMap =
    data.attendanceMap && typeof data.attendanceMap === "object" ? data.attendanceMap : {};
  const attendanceMap: Record<string, AttendanceEntry> = {};
  for (const [uid, entry] of Object.entries(rawMap)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, any>;
    const status =
      e.status === "present" || e.status === "late" || e.status === "excused" || e.status === "absent"
        ? e.status
        : "absent";
    attendanceMap[uid] = {
      status,
      ...(e.note ? { note: String(e.note) } : {}),
      ...(e.updatedAt ? { updatedAt: String(e.updatedAt) } : {}),
      ...(e.method === "admin" || e.method === "self" ? { method: e.method } : {}),
    };
  }

  return {
    id,
    lessonId: String(data.lessonId || ""),
    lessonCode: String(data.lessonCode || "CLASS"),
    title: String(data.title || "Robotics Class Session"),
    courseTier: (data.courseTier || "beginner") as CourseTier,
    date: String(data.date || ""),
    time: String(data.time || "15:30"),
    durationMinutes: Number(data.durationMinutes || 60),
    status: (data.status === "active" || data.status === "completed" ? data.status : "upcoming") as SessionStatus,
    instructor: String(data.instructor || "RoboBee Faculty"),
    location: String(data.location || "RoboBee Lab"),
    attendees: Array.isArray(data.attendees) ? data.attendees.filter(Boolean).map(String) : [],
    attendanceMap,
    notes: String(data.notes || ""),
    updatedAt: normalizeTimestamp(data.updatedAt),
  };
}

function sortSessionsDesc(list: ScheduledClassSession[]): ScheduledClassSession[] {
  return [...list].sort((a, b) => {
    const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
    if (dateCmp !== 0) return dateCmp;
    return String(b.lessonCode || "").localeCompare(String(a.lessonCode || ""));
  });
}

function normalizeUserRecord(id: string, data: Record<string, any>) {
  return {
    id,
    name: String(data.name || data.displayName || data.email || "Member").trim(),
    username: String(data.username || "").trim(),
    email: String(data.email || "").trim().toLowerCase(),
    role: String(data.role || "member"),
    memberCode: String(data.memberCode || "").trim(),
  };
}

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, "manage_attendance");
    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const [sessionsSnap, usersSnap] = await Promise.all([
      getDocs(collection(db, "sessions")),
      getDocs(collection(db, "users")),
    ]);

    const sessions = sortSessionsDesc(
      sessionsSnap.docs.map((d) => normalizeSession(d.id, d.data() as Record<string, any>))
    );

    const students: ReturnType<typeof normalizeUserRecord>[] = [];
    const admins: ReturnType<typeof normalizeUserRecord>[] = [];

    for (const d of usersSnap.docs) {
      const data = d.data() as Record<string, any>;
      if (isServiceAccount(data.email, d.id)) continue;
      if (data.role === "member") {
        students.push(normalizeUserRecord(d.id, data));
      } else if (data.role === "admin") {
        admins.push(normalizeUserRecord(d.id, data));
      }
    }

    const byName = (a: { name: string }, b: { name: string }) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    students.sort(byName);
    admins.sort(byName);

    return NextResponse.json({
      ok: true,
      sessions,
      students,
      admins,
    });
  } catch (err: any) {
    const msg = err?.message || "Failed to load attendance sessions.";
    const status = /token|auth|admin|permission|privilege/i.test(msg) ? 401 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, "manage_attendance");
    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const body = await req.json().catch(() => ({}));
    const action = body?.action === "auto_schedule_next_4" ? "auto_schedule_next_4" : "create";

    if (action === "auto_schedule_next_4") {
      const sessionsSnap = await getDocs(collection(db, "sessions"));
      const scheduledLessonIds = new Set(
        sessionsSnap.docs.map((d) => String(d.data()?.lessonId || "")).filter(Boolean)
      );
      const unscheduledLessons = ALL_ROBOTICS_LESSONS.filter(
        (l) => !scheduledLessonIds.has(l.id)
      );

      if (unscheduledLessons.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            error: `All ${ALL_ROBOTICS_LESSONS.length} curriculum lessons are already scheduled.`,
          },
          { status: 400 }
        );
      }

      const toSchedule = unscheduledLessons.slice(0, 4);
      const existingDates = sessionsSnap.docs
        .map((d) => String(d.data()?.date || "").slice(0, 10))
        .filter((dt) => /^\d{4}-\d{2}-\d{2}$/.test(dt))
        .sort();

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const day = today.getDay();
      const daysUntilFriday = (5 - day + 7) % 7 || 7;
      const startFriday = new Date(today);
      startFriday.setDate(today.getDate() + daysUntilFriday);

      // Start after any already-scheduled future Friday so auto-schedule never double-books the same day
      const bookedSet = new Set(existingDates);
      const candidate = new Date(startFriday);

      const batch = writeBatch(db);
      const createdSessions: ScheduledClassSession[] = [];

      for (const lesson of toSchedule) {
        let dateStr = "";
        for (let guard = 0; guard < 52; guard++) {
          const y = candidate.getFullYear();
          const m = String(candidate.getMonth() + 1).padStart(2, "0");
          const dNum = String(candidate.getDate()).padStart(2, "0");
          const formatted = `${y}-${m}-${dNum}`;
          candidate.setDate(candidate.getDate() + 7);
          if (!bookedSet.has(formatted)) {
            dateStr = formatted;
            bookedSet.add(formatted);
            break;
          }
        }

        const ref = doc(collection(db, "sessions"));
        const payload = {
          lessonId: lesson.id,
          lessonCode: lesson.code,
          title: lesson.title,
          courseTier: lesson.courseId,
          date: dateStr,
          time: "15:30",
          durationMinutes: lesson.durationMinutes,
          status: "upcoming" as SessionStatus,
          instructor: "RoboBee Faculty",
          location: "RoboBee Lab (Kids Den Int. Preschool)",
          attendees: [],
          attendanceMap: {},
          notes: "",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(ref, payload);
        createdSessions.push(normalizeSession(ref.id, payload));
      }

      await batch.commit();

      return NextResponse.json({
        ok: true,
        createdCount: createdSessions.length,
        sessions: createdSessions,
      });
    }

    // Standard single session creation
    const date = String(body?.date || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ ok: false, error: "Please provide a valid YYYY-MM-DD date." }, { status: 400 });
    }
    const time = String(body?.time || "15:30").trim() || "15:30";
    const status: SessionStatus =
      body?.status === "active" || body?.status === "completed" ? body.status : "upcoming";
    const lessonId = String(body?.lessonId || "").trim();
    const matchedLesson = lessonId
      ? ALL_ROBOTICS_LESSONS.find((l) => l.id === lessonId)
      : undefined;

    const title = String(matchedLesson?.title || body?.title || "Robotics Workshop Session").trim();
    const lessonCode = String(matchedLesson?.code || body?.lessonCode || "SPECIAL").trim();
    const courseTier = (matchedLesson?.courseId || body?.courseTier || "beginner") as CourseTier;
    const durationMinutes = Number(matchedLesson?.durationMinutes || body?.durationMinutes || 60);
    const location = String(body?.location || "RoboBee Lab (Kids Den Int. Preschool)").trim();
    const notes = String(body?.notes || "").trim();

    const payload = {
      lessonId: matchedLesson ? matchedLesson.id : "",
      lessonCode,
      title,
      courseTier,
      date,
      time,
      durationMinutes,
      status,
      instructor: String(body?.instructor || "RoboBee Faculty"),
      location,
      attendees: [],
      attendanceMap: {},
      notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const docRef = await addDoc(collection(db, "sessions"), payload);
    return NextResponse.json({
      ok: true,
      session: normalizeSession(docRef.id, payload),
    });
  } catch (err: any) {
    const msg = err?.message || "Failed to schedule session.";
    const status = /token|auth|admin|permission|privilege/i.test(msg) ? 401 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
