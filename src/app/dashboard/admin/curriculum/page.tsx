"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CheckCircle2,
  Eye,
  HelpCircle,
  Layers,
  Lock,
  MessageSquare,
  RotateCcw,
  Shield,
  Trash2,
  Unlock,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  CURRICULUM_COURSES,
  CourseTrack,
  CurriculumClass,
  getAllClassesFlat,
  getClassById,
  getLiveClasses,
} from "@/lib/curriculumData";
import {
  setUnlockedClassIds,
  subscribeUnlockedClasses,
  toggleClassUnlock,
} from "@/lib/curriculumAccess";
import {
  SlideQuestion,
  deleteSlideQuestion,
  reopenSlideQuestion,
  resolveSlideQuestion,
  subscribeAllSlideQuestions,
} from "@/lib/curriculumQuestions";
import { ProtectedSlideViewer } from "@/components/curriculum/ProtectedSlideViewer";
import styles from "./adminCurriculum.module.css";

export default function AdminCurriculumHubPage() {
  const { role, userData, canManage } = useAuth();
  const hasAccess = role === "admin" || canManage("manage_curriculum");

  const [activeTab, setActiveTab] = useState<"questions" | "catalog">("questions");
  const [questions, setQuestions] = useState<SlideQuestion[]>([]);
  const [statusFilter, setStatusFilter] = useState<"open" | "solved" | "all">("open");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [unlockedClassIds, setUnlockedClassIdsState] = useState<string[]>([]);
  const [unlockBusyId, setUnlockBusyId] = useState<string | null>(null);

  // Live slide projector overlay (jumps directly to the student's exact slide!)
  const [projectorState, setProjectorState] = useState<{
    classData: CurriculumClass;
    slideNum: number;
  } | null>(null);

  useEffect(() => {
    if (!hasAccess) return;
    const unsubQ = subscribeAllSlideQuestions((items) => setQuestions(items));
    const unsubUnlock = subscribeUnlockedClasses((ids) => setUnlockedClassIdsState(ids));
    return () => {
      unsubQ();
      unsubUnlock();
    };
  }, [hasAccess]);

  const unlockedSet = useMemo(() => new Set(unlockedClassIds), [unlockedClassIds]);

  const liveClasses = useMemo(() => getLiveClasses(), []);
  const allClasses = useMemo(() => getAllClassesFlat(), []);
  const totalLiveSlides = useMemo(
    () => liveClasses.reduce((sum, c) => sum + c.slideCount, 0),
    [liveClasses]
  );

  const openCount = useMemo(() => questions.filter((q) => q.status === "open").length, [questions]);
  const solvedCount = useMemo(() => questions.filter((q) => q.status === "solved").length, [questions]);

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (statusFilter !== "all" && q.status !== statusFilter) return false;
      if (classFilter !== "all" && q.classId !== classFilter) return false;
      return true;
    });
  }, [questions, statusFilter, classFilter]);

  if (!hasAccess) {
    return (
      <div className={styles.page}>
        <div className={styles.emptyCard}>
          <Lock size={34} color="#6b0f24" />
          <h3>Admin / Mentor Access Required</h3>
          <p>Only RoboBee mentors and admins can manage the curriculum and student slide questions.</p>
        </div>
      </div>
    );
  }

  const handleSolve = async (q: SlideQuestion) => {
    setBusyId(q.id);
    try {
      const reply = (replyDrafts[q.id] ?? "").trim() || "Discussed and solved live in class!";
      await resolveSlideQuestion(q.id, reply, userData?.name || "Mahir Rahman");
      setReplyDrafts((prev) => ({ ...prev, [q.id]: "" }));
    } finally {
      setBusyId(null);
    }
  };

  const openSlideForQuestion = (q: SlideQuestion) => {
    const cls = getClassById(q.classId);
    if (cls && cls.status === "live" && cls.slideCount > 0) {
      setProjectorState({ classData: cls, slideNum: q.slideNumber });
    }
  };

  const actorName = userData?.name || "Mahir Rahman";

  const handleToggleClassUnlock = async (classId: string) => {
    setUnlockBusyId(classId);
    try {
      await toggleClassUnlock(classId, unlockedClassIds, actorName);
    } finally {
      setUnlockBusyId(null);
    }
  };

  const handleUnlockNextInCourse = async (course: CourseTrack) => {
    const courseLiveClasses = course.months
      .flatMap((m) => m.classes)
      .filter((c) => c.status === "live");
    const nextLocked = courseLiveClasses.find((c) => !unlockedSet.has(c.id));
    if (!nextLocked) return;
    setUnlockBusyId(`course_${course.id}`);
    try {
      await setUnlockedClassIds([...unlockedClassIds, nextLocked.id], actorName);
    } finally {
      setUnlockBusyId(null);
    }
  };

  const handleSetAllInCourse = async (course: CourseTrack, unlock: boolean) => {
    const courseLiveIds = course.months
      .flatMap((m) => m.classes)
      .filter((c) => c.status === "live")
      .map((c) => c.id);
    if (courseLiveIds.length === 0) return;
    if (!unlock && !window.confirm(`Lock all ${courseLiveIds.length} classes in ${course.name} for members?`)) {
      return;
    }
    setUnlockBusyId(`course_${course.id}`);
    try {
      const courseIdSet = new Set(courseLiveIds);
      const nextIds = unlock
        ? [...unlockedClassIds, ...courseLiveIds]
        : unlockedClassIds.filter((id) => !courseIdSet.has(id));
      await setUnlockedClassIds(nextIds, actorName);
    } finally {
      setUnlockBusyId(null);
    }
  };

  return (
    <div className={styles.page}>
      {/* Header */}
      <section className={styles.headerCard}>
        <div>
          <span className={styles.kicker}>
            <Shield size={13} />
            <span>Admin Portal • Curriculum &amp; Next-Class Q&amp;A Queue</span>
          </span>
          <h1 className={styles.title}>Curriculum Control &amp; Student Slide Questions</h1>
          <p className={styles.subtitle}>
            Every question a student asks on any slide appears here with the exact Class and Slide Number.
            Open the slide directly on your projector in the next class, solve it live, and mark it resolved!
          </p>
        </div>
      </section>

      {/* Summary Stats */}
      <section className={styles.statsRow}>
        <div className={`${styles.statCard} ${openCount > 0 ? styles.statCardAlert : ""}`}>
          <span className={styles.statValue}>{openCount}</span>
          <span className={styles.statLabel}>Open for Next Class</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue} style={{ color: "#15803d" }}>{solvedCount}</span>
          <span className={styles.statLabel}>Solved in Class</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{unlockedClassIds.length} / {liveClasses.length}</span>
          <span className={styles.statLabel}>Classes Unlocked for Members</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{totalLiveSlides}</span>
          <span className={styles.statLabel}>View-Only Slides Active</span>
        </div>
      </section>

      {/* Tabs & Filters */}
      <div className={styles.tabsBar}>
        <div className={styles.tabGroup}>
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === "questions" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("questions")}
          >
            <HelpCircle size={16} />
            <span>Student Slide Questions</span>
            {openCount > 0 && <span className={styles.tabBadge}>{openCount}</span>}
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${activeTab === "catalog" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("catalog")}
          >
            <Layers size={16} />
            <span>Courses &amp; Class Unlocks</span>
          </button>
        </div>

        {activeTab === "questions" && (
          <div className={styles.filterRow}>
            <select
              className={styles.selectInput}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "open" | "solved" | "all")}
              aria-label="Filter by question status"
            >
              <option value="open">Open for Next Class ({openCount})</option>
              <option value="solved">Solved ({solvedCount})</option>
              <option value="all">All Questions ({questions.length})</option>
            </select>

            <select
              className={styles.selectInput}
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Filter by class"
            >
              <option value="all">All Classes</option>
              {allClasses
                .filter((c) => c.status === "live")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    Month {c.monthNumber} • {c.code}: {c.shortTitle}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: NEXT-CLASS STUDENT QUESTION INBOX                            */}
      {/* =================================================================== */}
      {activeTab === "questions" && (
        <section className={styles.questionGrid}>
          {filteredQuestions.length === 0 ? (
            <div className={styles.emptyCard}>
              <MessageSquare size={32} color="#9ca3af" />
              <h3>
                {statusFilter === "open"
                  ? "No pending student questions right now!"
                  : "No matching student questions found."}
              </h3>
              <p>
                When students study slides in the Member Portal and click <strong>Ask Question</strong> on any slide,
                their notes will queue right here for your next class.
              </p>
            </div>
          ) : (
            filteredQuestions.map((q) => {
              const cls = getClassById(q.classId);
              const isSolved = q.status === "solved";
              return (
                <article
                  key={q.id}
                  className={`${styles.qCard} ${isSolved ? styles.qCardSolved : ""}`}
                >
                  <div className={styles.qTopRow}>
                    <div className={styles.qTags}>
                      <span className={styles.classTag}>
                        Month {q.monthNumber} • CLASS {String(q.classNumber).padStart(2, "0")}
                      </span>
                      <span className={styles.slideTag}>
                        Slide {String(q.slideNumber).padStart(2, "0")}: {q.slideTitle}
                      </span>
                      <span className={isSolved ? styles.statusSolved : styles.statusOpen}>
                        {isSolved ? "Solved ✓" : "Queued for Next Class"}
                      </span>
                    </div>

                    {cls && cls.status === "live" && (
                      <button
                        type="button"
                        className={styles.projectSlideBtn}
                        onClick={() => openSlideForQuestion(q)}
                      >
                        <Eye size={15} />
                        <span>Open Slide {String(q.slideNumber).padStart(2, "0")} Live</span>
                      </button>
                    )}
                  </div>

                  <div className={styles.qStudentLine}>
                    Asked by <strong>{q.studentName}</strong> ({q.studentEmail}) • {q.classTitle}
                  </div>

                  <p className={styles.qBody}>{q.question}</p>

                  {!isSolved ? (
                    <div className={styles.replyRow}>
                      <input
                        type="text"
                        className={styles.replyInput}
                        value={replyDrafts[q.id] || ""}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Optional answer / note to share with the student (or leave blank for 'Solved live in class!')"
                      />
                      <button
                        type="button"
                        className={styles.solveBtn}
                        disabled={busyId === q.id}
                        onClick={() => handleSolve(q)}
                      >
                        <CheckCircle2 size={15} />
                        <span>{busyId === q.id ? "Saving…" : "Mark Solved in Class"}</span>
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        onClick={() => deleteSlideQuestion(q.id)}
                        title="Delete question"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : (
                    <div className={styles.solvedBox}>
                      <div>
                        <strong>Mentor Resolution ({q.solvedBy || "Mahir Rahman"}):</strong>{" "}
                        {q.mentorReply || "Solved live in class."}
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => reopenSlideQuestion(q.id)}
                        >
                          <RotateCcw size={13} />
                          <span>Reopen</span>
                        </button>
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          onClick={() => deleteSlideQuestion(q.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 2: COURSES, MONTHS & VIEW-ONLY CLASSROOM DECKS                  */}
      {/* =================================================================== */}
      {activeTab === "catalog" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              padding: "12px 16px",
              borderRadius: 12,
              background: "#faf8f4",
              border: "1px solid #e5dccf",
              fontSize: "0.86rem",
              color: "#3f3f46",
            }}
          >
            <span>
              Class unlocks below apply <strong>globally</strong> to all members in the mutual
              zone. To unlock all classes (or specific classes) for one individual member only,
              go to <strong>Members &amp; RBAC → Access &amp; Roles</strong>.
            </span>
            <Link
              href="/dashboard/members"
              className={styles.projectSlideBtn}
              style={{ textDecoration: "none", whiteSpace: "nowrap" }}
            >
              Manage Per-Member Access &rarr;
            </Link>
          </div>
          {CURRICULUM_COURSES.map((course) => (
            <section key={course.id} className={styles.courseSection}>
              <div className={styles.courseHead}>
                <div>
                  <h2>
                    <BookOpen size={18} style={{ display: "inline", verticalAlign: "-3px", marginRight: 7, color: "#6b0f24" }} />
                    {course.name} · {course.levelBadge}
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: "0.84rem", color: "#52525b" }}>
                    {course.durationLabel} •{" "}
                    {course.status === "live"
                      ? `${course.months.flatMap((m) => m.classes).filter((c) => c.status === "live" && unlockedSet.has(c.id)).length} of ${course.months.flatMap((m) => m.classes).filter((c) => c.status === "live").length} classes unlocked for members`
                      : "Track Ready (No Content Uploaded Yet)"}
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {course.status === "live" && (
                    <>
                      <button
                        type="button"
                        className={styles.solveBtn}
                        disabled={
                          unlockBusyId === `course_${course.id}` ||
                          !course.months.flatMap((m) => m.classes).some((c) => c.status === "live" && !unlockedSet.has(c.id))
                        }
                        onClick={() => handleUnlockNextInCourse(course)}
                      >
                        <Unlock size={13} />
                        <span>Unlock Next Class</span>
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={unlockBusyId === `course_${course.id}`}
                        onClick={() => handleSetAllInCourse(course, true)}
                      >
                        Unlock All
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={unlockBusyId === `course_${course.id}`}
                        onClick={() => handleSetAllInCourse(course, false)}
                      >
                        Lock All
                      </button>
                    </>
                  )}
                  <span className={course.status === "live" ? styles.statusSolved : styles.statusOpen}>
                    {course.status === "live" ? "Live Track" : "Upcoming Track"}
                  </span>
                </div>
              </div>

              <div className={styles.monthGrid}>
                {course.months.map((month) => (
                  <div key={month.id} className={styles.monthMiniCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <strong style={{ color: "#18181b", fontSize: "0.94rem" }}>
                        {month.label}: {month.shortTitle}
                      </strong>
                      <span className={month.status === "live" ? styles.statusSolved : styles.statusOpen}>
                        {month.status === "live" ? "LIVE" : "Ready Soon"}
                      </span>
                    </div>

                    {month.classes.length === 0 ? (
                      <span style={{ fontSize: "0.8rem", color: "#71717a" }}>
                        Pathway slot configured — slides will appear here once uploaded.
                      </span>
                    ) : (
                      month.classes.map((cls) => {
                        const clsOpenQs = questions.filter(
                          (q) => q.classId === cls.id && q.status === "open"
                        ).length;
                        const isClassUnlocked = unlockedSet.has(cls.id);
                        return (
                          <div key={cls.id} className={styles.classMiniRow}>
                            <div>
                              <strong>{cls.code}:</strong> {cls.shortTitle}{" "}
                              <span style={{ color: "#71717a" }}>
                                ({cls.status === "live" ? `${cls.slideCount} slides` : "Upcoming"})
                              </span>
                              {clsOpenQs > 0 && (
                                <span
                                  style={{
                                    marginLeft: 8,
                                    padding: "1px 7px",
                                    borderRadius: 999,
                                    background: "#fef3c7",
                                    color: "#92400e",
                                    fontWeight: 800,
                                    fontSize: "0.7rem",
                                  }}
                                >
                                  {clsOpenQs} Q
                                </span>
                              )}
                            </div>

                            {cls.status === "live" && cls.slideCount > 0 ? (
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <button
                                  type="button"
                                  disabled={unlockBusyId === cls.id}
                                  onClick={() => handleToggleClassUnlock(cls.id)}
                                  className={isClassUnlocked ? styles.statusSolved : styles.statusOpen}
                                  style={{
                                    border: isClassUnlocked ? "1px solid #86efac" : "1px solid #f59e0b",
                                    cursor: "pointer",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "4px 9px",
                                  }}
                                  title={
                                    isClassUnlocked
                                      ? "Unlocked for authorized members (click to lock)"
                                      : "Locked for members until physical class happens (click to unlock)"
                                  }
                                >
                                  {isClassUnlocked ? <Unlock size={12} /> : <Lock size={12} />}
                                  <span>{isClassUnlocked ? "Unlocked" : "Locked — Unlock"}</span>
                                </button>
                                <button
                                  type="button"
                                  className={styles.projectSlideBtn}
                                  onClick={() => setProjectorState({ classData: cls, slideNum: 1 })}
                                >
                                  <Eye size={13} />
                                  <span>Present</span>
                                </button>
                              </div>
                            ) : (
                              <span style={{ fontSize: "0.74rem", color: "#71717a", fontWeight: 600 }}>
                                Queued
                              </span>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Fullscreen View-Only Slide Projector */}
      {projectorState && (
        <ProtectedSlideViewer
          classData={projectorState.classData}
          initialSlide={projectorState.slideNum}
          onClose={() => setProjectorState(null)}
        />
      )}
    </div>
  );
}
