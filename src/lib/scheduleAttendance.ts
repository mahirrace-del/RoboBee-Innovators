import { ALL_ROBOTICS_LESSONS, RoboticsLesson, CourseTier, getLessonById } from "@/lib/curriculumData";
import { db } from "@/lib/firebase";
import { doc, setDoc, updateDoc, serverTimestamp, deleteDoc } from "firebase/firestore";

export type SessionStatus = "upcoming" | "active" | "completed";
export type AttendanceStatus = "present" | "late" | "excused" | "absent";

export interface AttendanceEntry {
  status: AttendanceStatus;
  note?: string;
  updatedAt?: string;
  method?: "admin" | "self";
}

export interface AttendanceSummary {
  present: number;
  late: number;
  excused: number;
  absent: number;
  totalStudents: number;
}

export interface ScheduledClassSession {
  id: string;
  lessonId: string;
  lessonCode: string;
  title: string;
  courseTier: CourseTier;
  date: string;
  time?: string;
  durationMinutes?: number;
  status: SessionStatus;
  instructor?: string;
  location?: string;
  attendees: string[];
  attendanceMap?: Record<string, AttendanceEntry>;
  attendanceSummary?: AttendanceSummary;
  notes?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface MemberAttendanceSummary {
  userId: string;
  name: string;
  email?: string;
  role?: string;
  avatar?: string;
  attendedSessionsCount: number;
  totalCompletedSessionsCount: number;
  attendancePercentage: number;
  attendedClassIds: string[];
  missedClassIds: string[];
}

const SERVICE_ACCOUNT_EMAILS = new Set(["robobee.agent@robobeeinnovators.org"]);
const SERVICE_ACCOUNT_UIDS = new Set(["LFfKFwMtLlOME2g39Foevsiq4c93"]);

export function isServiceAccount(email?: string | null, uid?: string | null): boolean {
  const normEmail = String(email || "").trim().toLowerCase();
  return (
    (Boolean(normEmail) && SERVICE_ACCOUNT_EMAILS.has(normEmail)) ||
    (Boolean(uid) && SERVICE_ACCOUNT_UIDS.has(String(uid)))
  );
}

export function isHeldSession(session: { status?: string }): boolean {
  return session.status === "completed" || session.status === "active";
}

export function isValidAttendanceStatus(value: unknown): value is AttendanceStatus {
  return value === "present" || value === "late" || value === "excused" || value === "absent";
}

/**
 * Checks whether a specific member (by uid and/or email) is listed in a raw attendees array.
 */
export function isMemberPresentInSession(
  attendees: string[] | undefined,
  memberId: string,
  memberEmail?: string
): boolean {
  if (!Array.isArray(attendees) || attendees.length === 0) return false;
  const emailLower = memberEmail ? memberEmail.trim().toLowerCase() : null;
  return attendees.some((a) => {
    if (!a) return false;
    if (a === memberId) return true;
    if (emailLower && String(a).trim().toLowerCase() === emailLower) return true;
    return false;
  });
}

/**
 * Returns the canonical attendance status for a member in a session.
 * Prefers the structured `attendanceMap[memberId]` and falls back to legacy `attendees`.
 */
export function getMemberAttendanceStatus(
  session: Pick<ScheduledClassSession, "attendees" | "attendanceMap">,
  memberId: string,
  memberEmail?: string
): AttendanceStatus {
  const mapped = session.attendanceMap?.[memberId]?.status;
  if (isValidAttendanceStatus(mapped)) {
    return mapped;
  }
  return isMemberPresentInSession(session.attendees, memberId, memberEmail) ? "present" : "absent";
}

/**
 * Given a session (with optional attendanceMap and legacy attendees array) and a list of members,
 * resolves a strictly deduplicated array of canonical member.id strings whose status is
 * "present" or "late" so 1 student = at most 1 present count.
 */
export function resolveUniquePresentMemberIds(
  attendees: string[] | undefined,
  members: Array<{ id: string; email?: string }>,
  attendanceMap?: Record<string, AttendanceEntry>
): string[] {
  const presentSet = new Set<string>();

  if (!members || members.length === 0) {
    if (attendanceMap && typeof attendanceMap === "object") {
      for (const [uid, entry] of Object.entries(attendanceMap)) {
        if (entry?.status === "present" || entry?.status === "late") {
          presentSet.add(uid);
        }
      }
    }
    if (Array.isArray(attendees)) {
      for (const raw of attendees) {
        if (raw) presentSet.add(String(raw));
      }
    }
    return Array.from(presentSet);
  }

  for (const member of members) {
    const status = getMemberAttendanceStatus({ attendees: attendees || [], attendanceMap }, member.id, member.email);
    if (status === "present" || status === "late") {
      presentSet.add(member.id);
    }
  }

  return Array.from(presentSet);
}

/**
 * Computes present/late/excused/absent breakdown for a given session and roster.
 */
export function computeSessionAttendanceSummary(
  session: Pick<ScheduledClassSession, "attendees" | "attendanceMap">,
  roster: Array<{ id: string; email?: string }>
): AttendanceSummary {
  let present = 0;
  let late = 0;
  let excused = 0;
  let absent = 0;

  for (const member of roster) {
    const status = getMemberAttendanceStatus(session, member.id, member.email);
    if (status === "present") present++;
    else if (status === "late") late++;
    else if (status === "excused") excused++;
    else absent++;
  }

  return {
    present,
    late,
    excused,
    absent,
    totalStudents: roster.length,
  };
}

/**
 * Given a session, returns the full curriculum lesson object if found.
 */
export function getLessonForSession(session: { lessonId?: string }): RoboticsLesson | undefined {
  if (!session.lessonId) return undefined;
  return getLessonById(session.lessonId);
}

/**
 * Calculates schedule metrics:
 * - activeSession: session currently marked 'active'
 * - completedSessions: sessions marked 'completed'
 * - upcomingSessions: sessions marked 'upcoming'
 * - nextSession: immediate next upcoming session
 * - lastCompletedSession: the most recent completed class
 */
export function calculateScheduleProgression(sessions: ScheduledClassSession[]) {
  const sorted = [...sessions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const activeSession = sorted.find((s) => s.status === "active") || null;
  const completedSessions = sorted.filter((s) => s.status === "completed");
  const upcomingSessions = sorted.filter((s) => s.status === "upcoming");

  const lastCompletedSession =
    completedSessions.length > 0 ? completedSessions[completedSessions.length - 1] : null;

  const nextSession = upcomingSessions.length > 0 ? upcomingSessions[0] : null;

  let suggestedNextLesson: RoboticsLesson =
    ALL_ROBOTICS_LESSONS.find((l) => l.id === "je-m1-c01") || ALL_ROBOTICS_LESSONS[0];
  if (lastCompletedSession?.lessonId) {
    const lastIdx = ALL_ROBOTICS_LESSONS.findIndex((l) => l.id === lastCompletedSession.lessonId);
    if (lastIdx >= 0 && lastIdx < ALL_ROBOTICS_LESSONS.length - 1) {
      suggestedNextLesson = ALL_ROBOTICS_LESSONS[lastIdx + 1];
    }
  } else if (completedSessions.length > 0) {
    const completedLessonIds = new Set(completedSessions.map((s) => s.lessonId));
    const firstUncompleted = ALL_ROBOTICS_LESSONS.find((l) => !completedLessonIds.has(l.id));
    if (firstUncompleted) suggestedNextLesson = firstUncompleted;
  }

  return {
    sorted,
    activeSession,
    completedSessions,
    upcomingSessions,
    nextSession,
    lastCompletedSession,
    suggestedNextLesson,
  };
}

/**
 * Calculates a specific member's attendance records across all held (completed or active) sessions.
 * Upcoming scheduled sessions are excluded so percentages never look falsely low.
 */
export function getMemberAttendanceRecord(
  sessions: ScheduledClassSession[],
  userId: string,
  userEmail?: string
): {
  attendedCount: number;
  presentCount: number;
  lateCount: number;
  excusedCount: number;
  totalHeld: number;
  percentage: number;
  history: Array<{
    session: ScheduledClassSession;
    lesson?: RoboticsLesson;
    attended: boolean;
    status: AttendanceStatus;
  }>;
} {
  const relevantSessions = sessions.filter((s) => isHeldSession(s));
  let presentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;

  const history = relevantSessions.map((session) => {
    const status = getMemberAttendanceStatus(session, userId, userEmail);
    const attended = status === "present" || status === "late";
    if (status === "present") presentCount++;
    else if (status === "late") lateCount++;
    else if (status === "excused") excusedCount++;

    return {
      session,
      lesson: getLessonForSession(session),
      attended,
      status,
    };
  });

  const attendedCount = presentCount + lateCount;
  const totalHeld = relevantSessions.length;
  const percentage = totalHeld > 0 ? Math.round((attendedCount / totalHeld) * 100) : 100;

  return {
    attendedCount,
    presentCount,
    lateCount,
    excusedCount,
    totalHeld,
    percentage,
    history,
  };
}

/**
 * Returns default date string for the upcoming Friday at 15:30 (RoboBee physical schedule).
 */
export function getDefaultNextClassDate(): { dateStr: string; timeStr: string; dateTimeLocal: string } {
  const d = new Date();
  const day = d.getDay();
  const daysUntilFriday = (5 - day + 7) % 7 || 7;
  d.setDate(d.getDate() + daysUntilFriday);
  d.setHours(15, 30, 0, 0);

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const date = String(d.getDate()).padStart(2, "0");
  const dateStr = `${year}-${month}-${date}`;
  const timeStr = "15:30";
  const dateTimeLocal = `${dateStr}T${timeStr}`;

  return { dateStr, timeStr, dateTimeLocal };
}

/**
 * Legacy client helper retained for compatibility. New UI saves atomically via
 * PATCH /api/attendance/sessions/[id].
 */
export async function saveSessionAttendance(
  sessionId: string,
  sessionInfo: {
    lessonId?: string;
    lessonCode?: string;
    title?: string;
    date: string;
  },
  presentMemberIds: string[],
  allMembers: Array<{ id: string; email?: string; name?: string }>
): Promise<string[]> {
  const sessionRef = doc(db, "sessions", sessionId);
  const canonicalIds = resolveUniquePresentMemberIds(presentMemberIds, allMembers);
  const canonicalSet = new Set(canonicalIds);

  await updateDoc(sessionRef, {
    attendees: canonicalIds,
    updatedAt: serverTimestamp(),
  });

  try {
    for (const member of allMembers) {
      const attId = `${sessionId}_${member.id}`;
      const attRef = doc(db, "attendance", attId);
      if (canonicalSet.has(member.id)) {
        await setDoc(
          attRef,
          {
            userId: member.id,
            userEmail: member.email || "",
            sessionId,
            classId: sessionInfo.lessonId || sessionId,
            className: sessionInfo.title || "Robotics Class",
            date: sessionInfo.date,
            status: "present",
            verifiedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await deleteDoc(attRef).catch(() => {});
      }
    }
  } catch (err) {
    console.warn("Could not sync secondary attendance subcollection:", err);
  }

  return canonicalIds;
}
