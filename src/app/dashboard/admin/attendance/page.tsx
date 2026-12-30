"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, onSnapshot } from "firebase/firestore";
import {
  ALL_ROBOTICS_LESSONS,
  COURSE_SPACES,
  RoboticsLesson,
  getLessonById,
} from "@/lib/curriculumData";
import {
  AttendanceEntry,
  AttendanceStatus,
  ScheduledClassSession,
  SessionStatus,
  calculateScheduleProgression,
  computeSessionAttendanceSummary,
  getDefaultNextClassDate,
  getLessonForSession,
  getMemberAttendanceStatus,
  isHeldSession,
} from "@/lib/scheduleAttendance";
import { ProtectedSlideViewer } from "@/components/curriculum/ProtectedSlideViewer";
import { subscribeUnlockedClasses, toggleClassUnlock } from "@/lib/curriculumAccess";
import { treasuryFetch } from "@/lib/treasuryClient";
import styles from "./admin-attendance.module.css";
import {
  Calendar,
  CheckCircle,
  Clock,
  Lock,
  MapPin,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Unlock,
  Users,
} from "lucide-react";

interface RosterPerson {
  id: string;
  name: string;
  username: string;
  email: string;
  role: string;
  memberCode?: string;
}

function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getRelativePastFriday(daysOffset = 0): string {
  const d = new Date();
  const day = d.getDay();
  const diffToLastFriday = day >= 5 ? day - 5 : day + 2;
  d.setDate(d.getDate() - (diffToLastFriday === 0 ? 7 : diffToLastFriday) + daysOffset);
  return formatLocalDate(d);
}

function getInitials(name: string): string {
  const parts = String(name || "M").trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

export default function AdminAttendancePage() {
  const { role, canManage, userData } = useAuth();
  const canAccess = role === "admin" || canManage("manage_attendance");

  const [sessions, setSessions] = useState<ScheduledClassSession[]>([]);
  const [students, setStudents] = useState<RosterPerson[]>([]);
  const [admins, setAdmins] = useState<RosterPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"sessions" | "matrix">("sessions");
  const [unlockedClassIds, setUnlockedClassIds] = useState<string[]>([]);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Filters on Session List
  const [statusFilter, setStatusFilter] = useState<"all" | SessionStatus>("all");
  const [sessionSearch, setSessionSearch] = useState("");

  // Matrix Filters
  const [includeAdminsInMatrix, setIncludeAdminsInMatrix] = useState(false);
  const [matrixSearch, setMatrixSearch] = useState("");

  // Schedule Class Form
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>(
    () => ALL_ROBOTICS_LESSONS[0]?.id || "je-m1-c01"
  );
  const [customTitle, setCustomTitle] = useState("");
  const [newDate, setNewDate] = useState(() => getDefaultNextClassDate().dateStr);
  const [newTime, setNewTime] = useState(() => getDefaultNextClassDate().timeStr);
  const [newStatus, setNewStatus] = useState<SessionStatus>("upcoming");
  const [location, setLocation] = useState("RoboBee Lab (Kids Den Int. Preschool)");
  const [isCreating, setIsCreating] = useState(false);
  const [isAutoScheduling, setIsAutoScheduling] = useState(false);

  // Inline Date/Time Editing & Delete Confirm
  const [editingDateSessionId, setEditingDateSessionId] = useState<string | null>(null);
  const [editDateValue, setEditDateValue] = useState("");
  const [editTimeValue, setEditTimeValue] = useState("15:30");
  const [savingMetaId, setSavingMetaId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Slide-Over Attendance Drawer State
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [draftNotes, setDraftNotes] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [includeAdminsInRoster, setIncludeAdminsInRoster] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [isSavingAttendance, setIsSavingAttendance] = useState(false);

  // Projector Slide Deck Modal
  const [projectorLesson, setProjectorLesson] = useState<RoboticsLesson | null>(null);

  const todayStr = formatLocalDate(new Date());

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
  }, []);

  // Load sessions + clean student/admin rosters from server API
  const refreshAttendanceData = useCallback(async () => {
    if (!canAccess) return;
    try {
      const res = await treasuryFetch<{
        ok: boolean;
        sessions: ScheduledClassSession[];
        students: RosterPerson[];
        admins: RosterPerson[];
      }>("/api/attendance/sessions");
      if (res?.ok) {
        setSessions(Array.isArray(res.sessions) ? res.sessions : []);
        setStudents(Array.isArray(res.students) ? res.students : []);
        setAdmins(Array.isArray(res.admins) ? res.admins : []);
      }
    } catch (err: any) {
      showToast("error", err?.message || "Could not load attendance data.");
    } finally {
      setLoading(false);
    }
  }, [canAccess, showToast]);

  useEffect(() => {
    if (!canAccess) return;
    refreshAttendanceData();

    // Real-time session updates (read-only listener so live check-ins show up instantly)
    const unsubSessions = onSnapshot(
      collection(db, "sessions"),
      (snap) => {
        const list: ScheduledClassSession[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, any>;
            return {
              id: d.id,
              lessonId: String(data.lessonId || ""),
              lessonCode: String(data.lessonCode || "CLASS"),
              title: String(data.title || "Robotics Class Session"),
              courseTier: data.courseTier || "beginner",
              date: String(data.date || ""),
              time: String(data.time || "15:30"),
              durationMinutes: Number(data.durationMinutes || 60),
              status:
                data.status === "active" || data.status === "completed"
                  ? data.status
                  : ("upcoming" as SessionStatus),
              instructor: String(data.instructor || "RoboBee Faculty"),
              location: String(data.location || "RoboBee Lab"),
              attendees: Array.isArray(data.attendees) ? data.attendees : [],
              attendanceMap:
                data.attendanceMap && typeof data.attendanceMap === "object"
                  ? (data.attendanceMap as Record<string, AttendanceEntry>)
                  : {},
              notes: String(data.notes || ""),
            };
          })
          .sort((a, b) => {
            const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
            if (dateCmp !== 0) return dateCmp;
            return String(b.lessonCode || "").localeCompare(String(a.lessonCode || ""));
          });
        setSessions(list);
      },
      () => {}
    );

    const unsubUnlock = subscribeUnlockedClasses((ids) => setUnlockedClassIds(ids));

    return () => {
      unsubSessions();
      unsubUnlock();
    };
  }, [canAccess, refreshAttendanceData]);

  const activeSession = useMemo(
    () => (activeSessionId ? sessions.find((s) => s.id === activeSessionId) || null : null),
    [activeSessionId, sessions]
  );

  // Close drawer on Escape
  useEffect(() => {
    if (!activeSessionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveSessionId(null);
        setIsDirty(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSessionId]);

  // Progression calculations
  const progression = useMemo(() => {
    const currentSessions = sessions.filter((session) => {
      if (session.status !== "upcoming") return true;
      const sessionDay = session.date.slice(0, 10);
      return !/^\d{4}-\d{2}-\d{2}$/.test(sessionDay) || sessionDay >= todayStr;
    });
    return calculateScheduleProgression(currentSessions);
  }, [sessions, todayStr]);

  // Default scheduler dropdown to next suggested syllabus lesson
  useEffect(() => {
    if (
      progression.suggestedNextLesson &&
      !sessions.some((s) => s.lessonId === selectedLessonId)
    ) {
      setSelectedLessonId(progression.suggestedNextLesson.id);
    }
  }, [progression.suggestedNextLesson, sessions, selectedLessonId]);

  const heldSessions = useMemo(
    () => sessions.filter((s) => isHeldSession(s)),
    [sessions]
  );

  const avgStudentAttendancePct = useMemo(() => {
    if (heldSessions.length === 0 || students.length === 0) return null;
    let totalAttended = 0;
    const totalPossible = heldSessions.length * students.length;
    for (const s of heldSessions) {
      const sum = computeSessionAttendanceSummary(s, students);
      totalAttended += sum.present + sum.late;
    }
    return totalPossible > 0 ? Math.round((totalAttended / totalPossible) * 100) : 0;
  }, [heldSessions, students]);

  const currentSelectedLesson = useMemo(
    () =>
      selectedLessonId === "custom"
        ? null
        : ALL_ROBOTICS_LESSONS.find((l) => l.id === selectedLessonId) || null,
    [selectedLessonId]
  );

  // Filtered session list
  const visibleSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (sessionSearch.trim()) {
        const q = sessionSearch.trim().toLowerCase();
        return (
          s.title.toLowerCase().includes(q) ||
          s.lessonCode.toLowerCase().includes(q) ||
          s.date.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sessions, statusFilter, sessionSearch]);

  // Open Attendance Slide-Over Drawer for a session
  const handleOpenAttendance = useCallback(
    (session: ScheduledClassSession) => {
      const allKnown = [...students, ...admins];
      const nextDraft: Record<string, AttendanceStatus> = {};
      for (const person of allKnown) {
        nextDraft[person.id] = getMemberAttendanceStatus(session, person.id, person.email);
      }
      setDraftStatuses(nextDraft);
      setDraftNotes(session.notes || "");
      setMemberSearchQuery("");
      setIsDirty(false);
      setActiveSessionId(session.id);
    },
    [students, admins]
  );

  const rosterPeople = useMemo(
    () => (includeAdminsInRoster ? [...students, ...admins] : students),
    [includeAdminsInRoster, students, admins]
  );

  const filteredRosterPeople = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    if (!q) return rosterPeople;
    return rosterPeople.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
    );
  }, [rosterPeople, memberSearchQuery]);

  // Live drawer counts strictly for students
  const drawerStudentSummary = useMemo(() => {
    let present = 0;
    let late = 0;
    let excused = 0;
    let absent = 0;
    for (const s of students) {
      const st = draftStatuses[s.id] || "absent";
      if (st === "present") present++;
      else if (st === "late") late++;
      else if (st === "excused") excused++;
      else absent++;
    }
    return { present, late, excused, absent, total: students.length };
  }, [students, draftStatuses]);

  const handleSetMemberStatus = (memberId: string, status: AttendanceStatus) => {
    setDraftStatuses((prev) => ({ ...prev, [memberId]: status }));
    setIsDirty(true);
  };

  const handleBatchSetStatus = (status: AttendanceStatus) => {
    setDraftStatuses((prev) => {
      const next = { ...prev };
      for (const person of rosterPeople) {
        next[person.id] = status;
      }
      return next;
    });
    setIsDirty(true);
  };

  const handleSaveAttendance = async (markCompleted = false) => {
    if (!activeSession) return;
    setIsSavingAttendance(true);
    try {
      const records: Record<string, { status: AttendanceStatus }> = {};
      for (const person of [...students, ...admins]) {
        records[person.id] = {
          status: draftStatuses[person.id] || "absent",
        };
      }
      const nextStatus: SessionStatus | undefined = markCompleted ? "completed" : undefined;

      const res = await treasuryFetch<{
        ok: boolean;
        summary: { present: number; late: number; excused: number; totalStudents: number };
      }>(`/api/attendance/sessions/${encodeURIComponent(activeSession.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "save_attendance",
          records,
          notes: draftNotes,
          ...(nextStatus ? { status: nextStatus } : {}),
        }),
      });

      if (res?.ok) {
        const s = res.summary;
        const attendedTotal = (s?.present || 0) + (s?.late || 0);
        showToast(
          "success",
          `Saved attendance for ${activeSession.lessonCode}: ${attendedTotal}/${s?.totalStudents || students.length} students present${markCompleted ? " (marked completed)" : ""}.`
        );
        setIsDirty(false);
        setActiveSessionId(null);
        await refreshAttendanceData();
      }
    } catch (err: any) {
      showToast("error", err?.message || "Failed to save attendance.");
    } finally {
      setIsSavingAttendance(false);
    }
  };

  // Schedule Class via API
  const handleScheduleClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDate) return;
    setIsCreating(true);
    try {
      const payload = currentSelectedLesson
        ? {
            action: "create",
            lessonId: currentSelectedLesson.id,
            lessonCode: currentSelectedLesson.code,
            title: currentSelectedLesson.title,
            courseTier: currentSelectedLesson.courseId,
            durationMinutes: currentSelectedLesson.durationMinutes,
            date: newDate,
            time: newTime,
            status: newStatus,
            location,
          }
        : {
            action: "create",
            lessonId: "",
            lessonCode: "SPECIAL",
            title: customTitle.trim() || "Robotics Workshop Session",
            courseTier: "beginner",
            durationMinutes: 60,
            date: newDate,
            time: newTime,
            status: newStatus,
            location,
          };

      const res = await treasuryFetch<{ ok: boolean; session: ScheduledClassSession }>(
        "/api/attendance/sessions",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );

      if (res?.ok && res.session) {
        if (currentSelectedLesson) {
          const currIdx = ALL_ROBOTICS_LESSONS.findIndex((l) => l.id === currentSelectedLesson.id);
          if (currIdx >= 0 && currIdx < ALL_ROBOTICS_LESSONS.length - 1) {
            setSelectedLessonId(ALL_ROBOTICS_LESSONS[currIdx + 1].id);
          }
        }
        setCustomTitle("");
        setIsScheduleOpen(false);
        await refreshAttendanceData();

        if (newStatus === "completed" || newDate <= todayStr) {
          handleOpenAttendance(res.session);
          showToast("success", `Recorded ${res.session.lessonCode} — mark student attendance now.`);
        } else {
          showToast("success", `Scheduled ${res.session.lessonCode}: ${res.session.title} on ${newDate}.`);
        }
      }
    } catch (err: any) {
      showToast("error", err?.message || "Failed to schedule class session.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleAutoScheduleNext4 = async () => {
    setIsAutoScheduling(true);
    try {
      const res = await treasuryFetch<{ ok: boolean; createdCount: number }>(
        "/api/attendance/sessions",
        {
          method: "POST",
          body: JSON.stringify({ action: "auto_schedule_next_4" }),
        }
      );
      if (res?.ok) {
        await refreshAttendanceData();
        showToast("success", `Scheduled the next ${res.createdCount} Friday classes automatically.`);
      }
    } catch (err: any) {
      showToast("error", err?.message || "Failed to auto-schedule sessions.");
    } finally {
      setIsAutoScheduling(false);
    }
  };

  const handleUpdateSessionMeta = async (
    sessionId: string,
    updates: { date?: string; time?: string; status?: SessionStatus }
  ) => {
    setSavingMetaId(sessionId);
    try {
      const res = await treasuryFetch<{ ok: boolean }>(
        `/api/attendance/sessions/${encodeURIComponent(sessionId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action: "update_meta", ...updates }),
        }
      );
      if (res?.ok) {
        setEditingDateSessionId(null);
        await refreshAttendanceData();
        showToast(
          "success",
          updates.status
            ? `Session marked ${updates.status}.`
            : "Session date and time updated."
        );
      }
    } catch (err: any) {
      showToast("error", err?.message || "Failed to update session.");
    } finally {
      setSavingMetaId(null);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setDeletingId(sessionId);
    try {
      const res = await treasuryFetch<{ ok: boolean }>(
        `/api/attendance/sessions/${encodeURIComponent(sessionId)}`,
        { method: "DELETE" }
      );
      if (res?.ok) {
        if (activeSessionId === sessionId) {
          setActiveSessionId(null);
          setIsDirty(false);
        }
        setConfirmDeleteId(null);
        await refreshAttendanceData();
        showToast("success", "Session and its linked attendance records were deleted.");
      }
    } catch (err: any) {
      showToast("error", err?.message || "Failed to delete session.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDateInputChange = (dateVal: string) => {
    setNewDate(dateVal);
    if (dateVal && dateVal < todayStr) {
      setNewStatus("completed");
    } else if (dateVal && dateVal > todayStr && newStatus === "completed") {
      setNewStatus("upcoming");
    }
  };

  const handleLaunchProjector = (lessonId?: string) => {
    if (!lessonId) return;
    const lesson = getLessonById(lessonId);
    if (lesson) setProjectorLesson(lesson);
  };

  // Matrix rows
  const matrixPeople = useMemo(() => {
    const base = includeAdminsInMatrix ? [...students, ...admins] : students;
    const q = matrixSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
    );
  }, [includeAdminsInMatrix, students, admins, matrixSearch]);

  if (!canAccess) {
    return (
      <div style={{ padding: "3rem", textAlign: "center", color: "#991b1b" }}>
        <h2>Permission Denied</h2>
        <p>You need Administrator or Attendance Management privileges to access this area.</p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>
            <Calendar size={26} color="#9c6f18" />
            Class Schedule &amp; Attendance
          </h1>
          <p className={styles.subtitle}>
            Schedule robotics sessions, track student attendance cleanly (Present, Late, Excused, Absent), and unlock lesson slides right after class.
          </p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            onClick={handleAutoScheduleNext4}
            disabled={isAutoScheduling}
            className={styles.projectorBtn}
          >
            <Sparkles size={15} color="#9c6f18" />
            {isAutoScheduling ? "Scheduling..." : "Auto-Schedule Next 4 Fridays"}
          </button>
          <button
            type="button"
            onClick={() => setIsScheduleOpen((open) => !open)}
            className={styles.takeBtn}
            aria-expanded={isScheduleOpen}
            aria-controls="class-schedule-form"
          >
            <Plus size={15} />
            {isScheduleOpen ? "Close Scheduler" : "Schedule Class"}
          </button>
        </div>
      </div>

      {/* Inline Toast */}
      {toast && (
        <div
          role="status"
          className={`${styles.toast} ${toast.type === "success" ? styles.toastSuccess : styles.toastError}`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            className={styles.toastClose}
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            &times;
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className={styles.tabsBar}>
        <button
          type="button"
          onClick={() => setActiveTab("sessions")}
          className={`${styles.tabBtn} ${activeTab === "sessions" ? styles.tabBtnActive : ""}`}
        >
          <Calendar size={15} />
          Class Sessions ({sessions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("matrix")}
          className={`${styles.tabBtn} ${activeTab === "matrix" ? styles.tabBtnActive : ""}`}
        >
          <Users size={15} />
          Attendance Matrix ({students.length} Students)
        </button>
      </div>

      {/* TAB 1: SESSIONS */}
      {activeTab === "sessions" && (
        <>
          {/* 3-Column KPI Spotlight Row */}
          <div className={styles.spotlightRow}>
            {/* Card 1: Live Session */}
            {progression.activeSession ? (
              <div className={`${styles.spotlightCard} ${styles.spotlightActive}`}>
                <div>
                  <div className={styles.spotlightTop}>
                    <span className={styles.badgeLive}>
                      <span className={styles.livePulseDot} />
                      Live in Session
                    </span>
                    <span className={styles.spotlightDateChip}>
                      <Clock size={12} /> {progression.activeSession.time || "15:30"}
                    </span>
                  </div>
                  <div style={{ marginTop: "0.55rem" }}>
                    <span className={styles.lessonTag}>{progression.activeSession.lessonCode}</span>
                  </div>
                  <h3 className={styles.spotlightTitle}>{progression.activeSession.title}</h3>
                  <p className={styles.spotlightDesc}>
                    {progression.activeSession.location || "RoboBee Lab"}
                  </p>
                </div>

                <div className={styles.spotlightFooterActions}>
                  <button
                    type="button"
                    onClick={() => handleOpenAttendance(progression.activeSession!)}
                    className={styles.takeBtn}
                    style={{ flex: 1, justifyContent: "center" }}
                  >
                    <Users size={15} />
                    Take Attendance
                  </button>
                  {progression.activeSession.lessonId && (
                    <button
                      type="button"
                      onClick={() => handleLaunchProjector(progression.activeSession!.lessonId)}
                      className={styles.projectorBtn}
                    >
                      <Tv size={14} /> Slides
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSessionMeta(progression.activeSession!.id, {
                        status: "completed",
                      })
                    }
                    className={styles.statusToggleBtn}
                  >
                    Complete
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.spotlightCard}>
                <div>
                  <div className={styles.spotlightTop}>
                    <span className={styles.attendanceBoxLabel}>Lab Status</span>
                  </div>
                  <h3 className={styles.spotlightTitle}>No Live Class Running</h3>
                  <p className={styles.spotlightDesc}>
                    Click <strong>Start</strong> on an upcoming session to open live student self check-in.
                  </p>
                </div>
              </div>
            )}

            {/* Card 2: Next Scheduled Class */}
            <div className={styles.spotlightCard}>
              <div>
                <div className={styles.spotlightTop}>
                  <span className={styles.badgeUpcoming}>
                    <Clock size={12} /> Next Scheduled
                  </span>
                  {progression.nextSession && (
                    <span className={styles.spotlightDateChip}>
                      <Calendar size={12} /> {progression.nextSession.date}
                    </span>
                  )}
                </div>

                {progression.nextSession ? (
                  <>
                    <div style={{ marginTop: "0.55rem" }}>
                      <span className={styles.lessonTag}>{progression.nextSession.lessonCode}</span>
                    </div>
                    <h3 className={styles.spotlightTitle}>{progression.nextSession.title}</h3>
                    <p className={styles.spotlightDesc}>
                      {getLessonForSession(progression.nextSession)?.promise ||
                        "Scheduled robotics lab session."}
                    </p>
                  </>
                ) : (
                  <>
                    <div style={{ marginTop: "0.55rem" }}>
                      <span className={styles.lessonTag}>
                        {progression.suggestedNextLesson.code}
                      </span>
                    </div>
                    <h3 className={styles.spotlightTitle}>
                      {progression.suggestedNextLesson.title}
                    </h3>
                    <p className={styles.spotlightDesc}>
                      Next lesson in sequence — schedule a date when ready.
                    </p>
                  </>
                )}
              </div>

              {progression.nextSession && (
                <div className={styles.spotlightFooterActions}>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateSessionMeta(progression.nextSession!.id, { status: "active" })
                    }
                    className={styles.takeBtn}
                    style={{ flex: 1, justifyContent: "center" }}
                  >
                    <Play size={14} /> Start Live Class
                  </button>
                  {progression.nextSession.lessonId && (
                    <button
                      type="button"
                      onClick={() => handleLaunchProjector(progression.nextSession!.lessonId)}
                      className={styles.projectorBtn}
                    >
                      <Tv size={14} /> Slides
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Card 3: Curriculum & Attendance Summary */}
            <div className={styles.spotlightCard}>
              <div>
                <div className={styles.spotlightTop}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      color: "#059669",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                    }}
                  >
                    <CheckCircle size={14} /> Curriculum Progress
                  </span>
                  {avgStudentAttendancePct !== null && (
                    <span className={`${styles.summaryPill} ${styles.pillPresent}`}>
                      {avgStudentAttendancePct}% Avg Attendance
                    </span>
                  )}
                </div>

                <div style={{ marginTop: "0.55rem" }}>
                  <div className={styles.spotlightBigNum}>
                    {progression.completedSessions.length} / {ALL_ROBOTICS_LESSONS.length}
                  </div>
                  <p className={styles.spotlightDesc} style={{ marginTop: "0.3rem" }}>
                    Completed classes across {students.length} enrolled students.
                  </p>
                </div>
              </div>

              {progression.lastCompletedSession && (
                <div
                  style={{
                    padding: "0.55rem 0.75rem",
                    background: "#faf7f2",
                    border: "1px solid #ece4d9",
                    borderRadius: "8px",
                    fontSize: "0.8rem",
                    color: "#5c5047",
                  }}
                >
                  <strong>Last Completed:</strong> {progression.lastCompletedSession.lessonCode} &bull;{" "}
                  {progression.lastCompletedSession.date}
                </div>
              )}
            </div>
          </div>

          {/* Collapsible Schedule Class Form */}
          {isScheduleOpen && (
            <div id="class-schedule-form" className={styles.formCard}>
              <h2
                style={{
                  fontSize: "1.18rem",
                  fontWeight: 800,
                  color: "#231917",
                  margin: "0 0 0.3rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.45rem",
                }}
              >
                <Plus size={18} color="#9c6f18" />
                Schedule a Class from Curriculum
              </h2>
              <p className={styles.spotlightDesc} style={{ marginBottom: "1rem" }}>
                Pick an upcoming date or backdate a class that already took place in the lab.
              </p>

              <div className={styles.presetRow}>
                {[
                  {
                    label: "Last Friday",
                    date: getRelativePastFriday(0),
                    status: "completed" as SessionStatus,
                  },
                  {
                    label: "Yesterday",
                    date: (() => {
                      const d = new Date();
                      d.setDate(d.getDate() - 1);
                      return formatLocalDate(d);
                    })(),
                    status: "completed" as SessionStatus,
                  },
                  { label: "Today", date: todayStr, status: "active" as SessionStatus },
                  {
                    label: "Next Friday",
                    date: getDefaultNextClassDate().dateStr,
                    status: "upcoming" as SessionStatus,
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setNewDate(preset.date);
                      setNewStatus(preset.status);
                    }}
                    className={`${styles.presetBtn} ${newDate === preset.date ? styles.presetBtnActive : ""}`}
                  >
                    {preset.label} ({preset.date})
                  </button>
                ))}
              </div>

              <form onSubmit={handleScheduleClass}>
                <div className={styles.inputGroup}>
                  <label htmlFor="schedule-lesson-select" className={styles.inputLabel}>
                    Select Curriculum Lesson
                  </label>
                  <select
                    id="schedule-lesson-select"
                    value={selectedLessonId}
                    onChange={(e) => setSelectedLessonId(e.target.value)}
                    className={styles.inputField}
                  >
                    {COURSE_SPACES.map((cs) => {
                      const tierLessons = ALL_ROBOTICS_LESSONS.filter(
                        (l) => l.courseId === cs.id
                      );
                      return (
                        <optgroup
                          key={cs.id}
                          label={`${cs.title} (${tierLessons.length} Classes)`}
                        >
                          {tierLessons.map((lesson) => (
                            <option key={lesson.id} value={lesson.id}>
                              {lesson.code}: {lesson.title} ({lesson.durationMinutes}m)
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                    <option value="custom">Custom Workshop / Special Session</option>
                  </select>
                </div>

                {selectedLessonId === "custom" && (
                  <div className={styles.inputGroup}>
                    <label htmlFor="schedule-custom-title" className={styles.inputLabel}>
                      Custom Session Title
                    </label>
                    <input
                      id="schedule-custom-title"
                      type="text"
                      required
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="e.g. Robot Challenge Mock Round"
                      className={styles.inputField}
                    />
                  </div>
                )}

                {currentSelectedLesson && (
                  <div className={styles.lessonPreview}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "0.4rem",
                        marginBottom: "0.25rem",
                      }}
                    >
                      <span style={{ fontWeight: 800, color: "#7c5611", fontSize: "0.86rem" }}>
                        {currentSelectedLesson.code} &bull; {currentSelectedLesson.title}
                      </span>
                      <span style={{ fontSize: "0.78rem", color: "#64584f", fontWeight: 600 }}>
                        {currentSelectedLesson.durationMinutes} min
                      </span>
                    </div>
                    <p style={{ fontSize: "0.82rem", color: "#5c5047", margin: 0, lineHeight: 1.4 }}>
                      {currentSelectedLesson.promise}
                    </p>
                  </div>
                )}

                <div className={styles.formGrid}>
                  <div>
                    <label htmlFor="schedule-date" className={styles.inputLabel}>
                      Date (Past or Future)
                    </label>
                    <input
                      id="schedule-date"
                      type="date"
                      required
                      value={newDate}
                      onChange={(e) => handleDateInputChange(e.target.value)}
                      className={styles.inputField}
                    />
                  </div>

                  <div>
                    <label htmlFor="schedule-time" className={styles.inputLabel}>
                      Time
                    </label>
                    <input
                      id="schedule-time"
                      type="time"
                      required
                      value={newTime}
                      onChange={(e) => setNewTime(e.target.value)}
                      className={styles.inputField}
                    />
                  </div>

                  <div>
                    <label htmlFor="schedule-status" className={styles.inputLabel}>
                      Session Status
                    </label>
                    <select
                      id="schedule-status"
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as SessionStatus)}
                      className={styles.inputField}
                    >
                      <option value="upcoming">Upcoming (Scheduled)</option>
                      <option value="active">Active (Live Now)</option>
                      <option value="completed">Completed (Already Held)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="schedule-location" className={styles.inputLabel}>
                      Location / Room
                    </label>
                    <input
                      id="schedule-location"
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className={styles.inputField}
                    />
                  </div>
                </div>

                {newDate && newDate < todayStr && (
                  <div
                    style={{
                      padding: "0.65rem 0.9rem",
                      borderRadius: "8px",
                      background: "#ecfdf5",
                      border: "1px solid #a7f3d0",
                      color: "#065f46",
                      fontSize: "0.82rem",
                      fontWeight: 600,
                      marginBottom: "1rem",
                    }}
                  >
                    Earlier date selected ({newDate}) — this session saves as{" "}
                    <strong>Completed</strong> and opens the attendance drawer right away.
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isCreating}
                  className={styles.takeBtn}
                  style={{ width: "100%", justifyContent: "center", padding: "0.78rem" }}
                >
                  {isCreating
                    ? "Saving Session..."
                    : newStatus === "completed" || newDate <= todayStr
                    ? "+ Record Session & Open Attendance"
                    : "+ Schedule Class Session"}
                </button>
              </form>
            </div>
          )}

          {/* Sessions Filter Bar & Full-Width Card List */}
          <div className={styles.listHeaderRow}>
            <h2 className={styles.sectionHeading}>
              <Calendar size={18} color="#9c6f18" />
              All Scheduled Sessions ({visibleSessions.length})
            </h2>

            <div className={styles.filterBar}>
              {(["all", "active", "upcoming", "completed"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`${styles.filterPill} ${statusFilter === st ? styles.filterPillActive : ""}`}
                >
                  {st === "all"
                    ? "All"
                    : st === "active"
                    ? "Live"
                    : st === "upcoming"
                    ? "Upcoming"
                    : "Completed"}
                </button>
              ))}

              <div className={styles.searchWrap}>
                <Search
                  size={14}
                  color="#7c6f64"
                  style={{
                    position: "absolute",
                    left: "0.75rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  type="text"
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  placeholder="Search class or date..."
                  className={styles.inputField}
                  style={{ paddingLeft: "2.15rem", paddingTop: "0.45rem", paddingBottom: "0.45rem" }}
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className={styles.emptyState}>Loading class sessions and student roster...</div>
          ) : visibleSessions.length === 0 ? (
            <div className={styles.emptyState}>
              No matching sessions found. Click <strong>Schedule Class</strong> or{" "}
              <strong>Auto-Schedule Next 4 Fridays</strong> to add one.
            </div>
          ) : (
            <div className={styles.sessionList}>
              {visibleSessions.map((session) => {
                const isActive = session.status === "active";
                const isCompleted = session.status === "completed";
                const isSelected = activeSessionId === session.id;
                const summary = computeSessionAttendanceSummary(session, students);
                const attendedCount = summary.present + summary.late;
                const pct =
                  summary.totalStudents > 0
                    ? Math.round((attendedCount / summary.totalStudents) * 100)
                    : 0;
                const slidesOpen = Boolean(
                  session.lessonId && unlockedClassIds.includes(session.lessonId)
                );

                return (
                  <div
                    key={session.id}
                    className={`${styles.sessionCard} ${isActive ? styles.sessionActive : ""} ${
                      isSelected ? styles.sessionSelected : ""
                    }`}
                  >
                    {/* Top Row: Session Info + Attendance Summary Box */}
                    <div className={styles.sessionTopRow}>
                      <div className={styles.sessionInfo}>
                        <div className={styles.sessionBadges}>
                          <span className={styles.lessonTag}>{session.lessonCode}</span>
                          <span
                            className={
                              isActive
                                ? styles.badgeLive
                                : isCompleted
                                ? styles.badgeCompleted
                                : styles.badgeUpcoming
                            }
                          >
                            {isActive ? "Live" : session.status}
                          </span>
                        </div>

                        <h3 className={styles.sessionTitle}>{session.title}</h3>

                        <div className={styles.sessionMeta}>
                          <span className={styles.metaItem}>
                            <Calendar size={13} /> {session.date}
                          </span>
                          <span className={styles.metaItem}>
                            <Clock size={13} /> {session.time || "15:30"} ({session.durationMinutes}m)
                          </span>
                          {session.location && (
                            <span className={styles.metaItem}>
                              <MapPin size={13} /> {session.location}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className={styles.attendanceBox}>
                        <div className={styles.attendanceBoxTop}>
                          <span className={styles.attendanceBoxLabel}>Students Present</span>
                          <span className={styles.attendanceBoxCount}>
                            {attendedCount} / {summary.totalStudents}
                          </span>
                        </div>
                        <div className={styles.progressTrack}>
                          <div
                            className={styles.progressFill}
                            style={{
                              width: `${pct}%`,
                              background:
                                attendedCount === 0
                                  ? "#d6cdc0"
                                  : pct >= 75
                                  ? "#059669"
                                  : "#d97706",
                            }}
                          />
                        </div>
                        {(summary.late > 0 || summary.excused > 0) && (
                          <div className={styles.attendanceMiniMeta}>
                            {summary.late > 0 && <span>{summary.late} Late</span>}
                            {summary.excused > 0 && <span>{summary.excused} Excused</span>}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Inline Date/Time Editor */}
                    {editingDateSessionId === session.id && (
                      <div className={styles.inlineEditBar}>
                        <input
                          type="date"
                          value={editDateValue}
                          onChange={(e) => setEditDateValue(e.target.value)}
                          className={styles.inputField}
                          style={{ width: "auto", padding: "0.4rem 0.65rem" }}
                          aria-label="Edit session date"
                        />
                        <input
                          type="time"
                          value={editTimeValue}
                          onChange={(e) => setEditTimeValue(e.target.value)}
                          className={styles.inputField}
                          style={{ width: "auto", padding: "0.4rem 0.65rem" }}
                          aria-label="Edit session time"
                        />
                        <button
                          type="button"
                          disabled={savingMetaId === session.id}
                          onClick={() =>
                            handleUpdateSessionMeta(session.id, {
                              date: editDateValue,
                              time: editTimeValue,
                            })
                          }
                          className={styles.takeBtn}
                          style={{ padding: "0.42rem 0.85rem" }}
                        >
                          {savingMetaId === session.id ? "Saving..." : "Save Date"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDateSessionId(null)}
                          className={styles.statusToggleBtn}
                          style={{ padding: "0.42rem 0.75rem" }}
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {/* Bottom Action Bar — Always Inside Card Borders */}
                    <div className={styles.sessionActionsBar}>
                      <div className={styles.actionGroupLeft}>
                        <button
                          type="button"
                          onClick={() => handleOpenAttendance(session)}
                          className={styles.takeBtn}
                        >
                          <Users size={14} />
                          {attendedCount > 0 || summary.excused > 0
                            ? "Edit Attendance"
                            : "Take Attendance"}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingDateSessionId(session.id);
                            setEditDateValue(session.date || todayStr);
                            setEditTimeValue(session.time || "15:30");
                          }}
                          className={styles.statusToggleBtn}
                        >
                          Change Date
                        </button>

                        {session.lessonId && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                toggleClassUnlock(
                                  session.lessonId,
                                  unlockedClassIds,
                                  userData?.name || "Admin"
                                )
                              }
                              className={styles.statusToggleBtn}
                              style={{
                                color: slidesOpen ? "#065f46" : "#8a6214",
                                borderColor: slidesOpen ? "#86efac" : "#e5cf99",
                                background: slidesOpen ? "#ecfdf5" : "#fffcf3",
                              }}
                            >
                              {slidesOpen ? <Unlock size={13} /> : <Lock size={13} />}
                              {slidesOpen ? "Slides Open" : "Unlock Slides"}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleLaunchProjector(session.lessonId)}
                              className={styles.projectorBtn}
                            >
                              <Tv size={14} />
                              Slides
                            </button>
                          </>
                        )}
                      </div>

                      <div className={styles.actionGroupRight}>
                        {session.status === "upcoming" && (
                          <button
                            type="button"
                            disabled={savingMetaId === session.id}
                            onClick={() =>
                              handleUpdateSessionMeta(session.id, { status: "active" })
                            }
                            className={styles.statusToggleBtn}
                          >
                            <Play size={13} /> Start
                          </button>
                        )}
                        {session.status === "active" && (
                          <button
                            type="button"
                            disabled={savingMetaId === session.id}
                            onClick={() =>
                              handleUpdateSessionMeta(session.id, { status: "completed" })
                            }
                            className={styles.statusToggleBtn}
                            style={{ color: "#065f46", borderColor: "#86efac" }}
                          >
                            <CheckCircle size={13} /> Complete
                          </button>
                        )}
                        {session.status === "completed" && (
                          <button
                            type="button"
                            disabled={savingMetaId === session.id}
                            onClick={() =>
                              handleUpdateSessionMeta(session.id, { status: "upcoming" })
                            }
                            className={styles.statusToggleBtn}
                          >
                            Reopen
                          </button>
                        )}

                        {confirmDeleteId === session.id ? (
                          <>
                            <button
                              type="button"
                              disabled={deletingId === session.id}
                              onClick={() => handleDeleteSession(session.id)}
                              className={styles.delConfirmBtn}
                            >
                              {deletingId === session.id ? "Deleting..." : "Confirm Delete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className={styles.statusToggleBtn}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(session.id)}
                            className={styles.delBtn}
                            aria-label={`Delete ${session.lessonCode}`}
                            title="Delete Session"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: STUDENT ATTENDANCE MATRIX */}
      {activeTab === "matrix" && (
        <div className={styles.matrixTableWrapper}>
          <div className={styles.matrixToolbar}>
            <div>
              <h2 className={styles.sectionHeading}>
                <Users size={18} color="#9c6f18" />
                Student Attendance Matrix
              </h2>
              <p className={styles.spotlightDesc} style={{ marginTop: "0.25rem" }}>
                Attendance rate is calculated strictly across{" "}
                <strong>{heldSessions.length} held sessions</strong> (upcoming Fridays are excluded).
                Click any session column to edit its roster.
              </p>
            </div>

            <div className={styles.filterBar}>
              <label className={styles.adminToggleLabel}>
                <input
                  type="checkbox"
                  checked={includeAdminsInMatrix}
                  onChange={(e) => setIncludeAdminsInMatrix(e.target.checked)}
                />
                Include Admins ({admins.length})
              </label>

              <div className={styles.searchWrap}>
                <Search
                  size={14}
                  color="#7c6f64"
                  style={{
                    position: "absolute",
                    left: "0.75rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  type="text"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="Filter student..."
                  className={styles.inputField}
                  style={{ paddingLeft: "2.15rem", paddingTop: "0.42rem", paddingBottom: "0.42rem" }}
                />
              </div>
            </div>
          </div>

          {matrixPeople.length === 0 ? (
            <div className={styles.emptyState}>No matching members found.</div>
          ) : (
            <table className={styles.matrixTable}>
              <thead>
                <tr>
                  <th className={styles.matrixHeaderSticky}>Student</th>
                  <th>Rate (Held)</th>
                  <th>Attended</th>
                  {sessions.map((s) => (
                    <th key={s.id} style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        onClick={() => handleOpenAttendance(s)}
                        className={styles.matrixSessionBtn}
                        title={`Edit attendance for ${s.lessonCode}: ${s.title} (${s.date})`}
                      >
                        <div style={{ fontSize: "0.72rem", fontWeight: 800 }}>
                          {s.lessonCode || "CLASS"}
                        </div>
                        <div style={{ fontSize: "0.66rem", color: "#706359", fontWeight: 600 }}>
                          {s.date.slice(5).replace("-", "/")}
                        </div>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixPeople.map((person) => {
                  let attendedHeld = 0;
                  for (const s of heldSessions) {
                    const st = getMemberAttendanceStatus(s, person.id, person.email);
                    if (st === "present" || st === "late") attendedHeld++;
                  }
                  const pct =
                    heldSessions.length > 0
                      ? Math.round((attendedHeld / heldSessions.length) * 100)
                      : 100;

                  return (
                    <tr key={person.id}>
                      <td className={styles.matrixHeaderSticky}>
                        <div style={{ fontWeight: 700, color: "#231917", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                          {person.name}
                          {person.role === "admin" && (
                            <span className={styles.roleMiniTag}>Admin</span>
                          )}
                        </div>
                        <div style={{ fontSize: "0.73rem", color: "#706359" }}>
                          @{person.username || person.email.split("@")[0]}
                        </div>
                      </td>
                      <td>
                        <span
                          style={{
                            fontWeight: 800,
                            color:
                              heldSessions.length === 0
                                ? "#706359"
                                : pct >= 80
                                ? "#065f46"
                                : pct >= 50
                                ? "#92400e"
                                : "#991b1b",
                          }}
                        >
                          {heldSessions.length === 0 ? "—" : `${pct}%`}
                        </span>
                      </td>
                      <td style={{ color: "#4f443c", fontWeight: 600 }}>
                        {attendedHeld} / {heldSessions.length}
                      </td>
                      {sessions.map((s) => {
                        const st = getMemberAttendanceStatus(s, person.id, person.email);
                        const held = isHeldSession(s);
                        if (!held && st === "absent") {
                          return (
                            <td key={s.id} style={{ textAlign: "center" }}>
                              <span className={`${styles.cellBadge} ${styles.cellUpcoming}`} title="Upcoming">
                                —
                              </span>
                            </td>
                          );
                        }
                        const badgeCls =
                          st === "present"
                            ? styles.cellP
                            : st === "late"
                            ? styles.cellL
                            : st === "excused"
                            ? styles.cellE
                            : styles.cellA;
                        const label =
                          st === "present" ? "P" : st === "late" ? "L" : st === "excused" ? "E" : "A";
                        return (
                          <td key={s.id} style={{ textAlign: "center" }}>
                            <span className={`${styles.cellBadge} ${badgeCls}`} title={st}>
                              {label}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* FIXED RIGHT SLIDE-OVER ATTENDANCE ROSTER DRAWER */}
      {activeSession && (
        <div
          className={styles.drawerBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Attendance roster for ${activeSession.title}`}
          onClick={() => {
            setActiveSessionId(null);
            setIsDirty(false);
          }}
        >
          <div className={styles.drawerPanel} onClick={(e) => e.stopPropagation()}>
            {/* Drawer Header */}
            <div className={styles.drawerHeader}>
              <div className={styles.drawerHeaderTop}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                    <span className={styles.lessonTag}>{activeSession.lessonCode}</span>
                    <span className={styles.spotlightDateChip}>
                      <Calendar size={11} /> {activeSession.date}
                    </span>
                  </div>
                  <h2 className={styles.drawerTitle}>{activeSession.title}</h2>
                </div>
                <button
                  type="button"
                  className={styles.drawerCloseBtn}
                  onClick={() => {
                    setActiveSessionId(null);
                    setIsDirty(false);
                  }}
                  aria-label="Close attendance drawer"
                >
                  &times;
                </button>
              </div>

              <div className={styles.summaryPillsRow}>
                <span className={`${styles.summaryPill} ${styles.pillPresent}`}>
                  Present: {drawerStudentSummary.present}
                </span>
                <span className={`${styles.summaryPill} ${styles.pillLate}`}>
                  Late: {drawerStudentSummary.late}
                </span>
                <span className={`${styles.summaryPill} ${styles.pillExcused}`}>
                  Excused: {drawerStudentSummary.excused}
                </span>
                <span className={`${styles.summaryPill} ${styles.pillAbsent}`}>
                  Absent: {drawerStudentSummary.absent}
                </span>
              </div>
            </div>

            {/* Drawer Controls */}
            <div className={styles.drawerControls}>
              <div className={styles.drawerControlRow}>
                <div style={{ display: "flex", gap: "0.45rem" }}>
                  <button
                    type="button"
                    onClick={() => handleBatchSetStatus("present")}
                    className={styles.statusToggleBtn}
                    style={{
                      color: "#065f46",
                      borderColor: "#86efac",
                      background: "#ecfdf5",
                      padding: "0.38rem 0.72rem",
                      fontSize: "0.78rem",
                    }}
                  >
                    All Present
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchSetStatus("absent")}
                    className={styles.statusToggleBtn}
                    style={{
                      color: "#991b1b",
                      borderColor: "#fecaca",
                      background: "#fef2f2",
                      padding: "0.38rem 0.72rem",
                      fontSize: "0.78rem",
                    }}
                  >
                    All Absent
                  </button>
                </div>

                <label className={styles.adminToggleLabel}>
                  <input
                    type="checkbox"
                    checked={includeAdminsInRoster}
                    onChange={(e) => setIncludeAdminsInRoster(e.target.checked)}
                  />
                  Include Admins ({admins.length})
                </label>
              </div>

              <div style={{ position: "relative" }}>
                <Search
                  size={14}
                  color="#7c6f64"
                  style={{
                    position: "absolute",
                    left: "0.78rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    pointerEvents: "none",
                  }}
                />
                <input
                  type="text"
                  placeholder="Search member name or username..."
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  className={styles.inputField}
                  style={{ paddingLeft: "2.2rem", paddingTop: "0.52rem", paddingBottom: "0.52rem" }}
                />
              </div>
            </div>

            {/* Scrollable Roster Rows */}
            <div className={styles.drawerBody}>
              {filteredRosterPeople.length === 0 ? (
                <div className={styles.emptyState}>No matching members found.</div>
              ) : (
                filteredRosterPeople.map((person) => {
                  const status: AttendanceStatus = draftStatuses[person.id] || "absent";
                  const rowCls =
                    status === "present"
                      ? styles.memberRowPresent
                      : status === "late"
                      ? styles.memberRowLate
                      : status === "excused"
                      ? styles.memberRowExcused
                      : "";
                  const avatarCls =
                    status === "present"
                      ? styles.avatarPresent
                      : status === "late"
                      ? styles.avatarLate
                      : status === "excused"
                      ? styles.avatarExcused
                      : styles.avatarAbsent;

                  return (
                    <div key={person.id} className={`${styles.memberRow} ${rowCls}`}>
                      <div className={styles.memberIdentity}>
                        <div className={`${styles.avatarCircle} ${avatarCls}`}>
                          {getInitials(person.name)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className={styles.memberName}>
                            <span>{person.name}</span>
                            {person.role === "admin" && (
                              <span className={styles.roleMiniTag}>Admin</span>
                            )}
                          </div>
                          <div className={styles.memberHandle}>
                            @{person.username || person.email.split("@")[0]}
                          </div>
                        </div>
                      </div>

                      <div className={styles.statusSegment} role="group" aria-label={`Status for ${person.name}`}>
                        {(
                          [
                            { key: "present", label: "Present", cls: styles.segPresentActive },
                            { key: "late", label: "Late", cls: styles.segLateActive },
                            { key: "excused", label: "Excused", cls: styles.segExcusedActive },
                            { key: "absent", label: "Absent", cls: styles.segAbsentActive },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => handleSetMemberStatus(person.id, opt.key)}
                            className={`${styles.segBtn} ${status === opt.key ? opt.cls : ""}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Session Notes */}
              <div style={{ marginTop: "0.75rem" }}>
                <label htmlFor="session-notes-input" className={styles.inputLabel}>
                  Session Notes (Optional)
                </label>
                <textarea
                  id="session-notes-input"
                  value={draftNotes}
                  onChange={(e) => {
                    setDraftNotes(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Topics covered, hardware notes, or follow-ups..."
                  className={styles.inputField}
                  style={{ minHeight: "72px", resize: "vertical" }}
                />
              </div>
            </div>

            {/* Sticky Save Footer */}
            <div className={styles.drawerFooter}>
              {isDirty && (
                <div className={styles.dirtyBanner}>
                  Unsaved changes — click Save Attendance to apply atomically.
                </div>
              )}
              <div className={styles.drawerFooterActions}>
                <button
                  type="button"
                  disabled={isSavingAttendance}
                  onClick={() => handleSaveAttendance(false)}
                  className={styles.takeBtn}
                  style={{ flex: 1, justifyContent: "center", padding: "0.76rem" }}
                >
                  {isSavingAttendance
                    ? "Saving..."
                    : `Save Attendance (${drawerStudentSummary.present + drawerStudentSummary.late}/${drawerStudentSummary.total})`}
                </button>
                {activeSession.status !== "completed" && (
                  <button
                    type="button"
                    disabled={isSavingAttendance}
                    onClick={() => handleSaveAttendance(true)}
                    className={styles.projectorBtn}
                    style={{ justifyContent: "center", padding: "0.76rem 0.95rem" }}
                  >
                    Save &amp; Complete
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* View-Only Slide Deck Modal */}
      {projectorLesson && projectorLesson.classData.status === "live" && (
        <ProtectedSlideViewer
          classData={projectorLesson.classData}
          onClose={() => setProjectorLesson(null)}
        />
      )}
    </div>
  );
}
