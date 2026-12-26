"use client";

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Lock, Star } from "lucide-react";
import {
  CURRICULUM_COURSES,
  CourseTrackId,
  CurriculumClass,
  CurriculumMonth,
  getClassById,
} from "@/lib/curriculumData";
import {
  getMemberAllowedCourses,
  hasMemberAllClassesAccess,
  isClassUnlockedForMember,
  isMemberAccessPaused,
  subscribeUnlockedClasses,
} from "@/lib/curriculumAccess";
import { subscribeCurriculumProgress } from "@/lib/curriculumQuestions";
import { ProtectedSlideViewer } from "@/components/curriculum/ProtectedSlideViewer";
import { useAuth } from "@/context/AuthContext";
import styles from "./curriculum.module.css";

type PinTone = "maroon" | "gold" | "muted";

function TeardropPin({
  label,
  tone,
  isProjectDay,
  isCompleted,
  isLocked,
}: {
  label: string;
  tone: PinTone;
  isProjectDay?: boolean;
  isCompleted?: boolean;
  isLocked?: boolean;
}) {
  const fillColor =
    tone === "maroon" ? "#9e2a45" : tone === "gold" ? "#f59e0b" : "#c5bdb3";
  const ringColor =
    tone === "maroon" ? "#f9e3e7" : tone === "gold" ? "#fef3c7" : "#efebe5";
  const numColor =
    tone === "maroon" ? "#6b0f24" : tone === "gold" ? "#78350f" : "#70675f";

  return (
    <div className={styles.pinWrap} aria-hidden="true">
      <svg
        className={styles.pinSvg}
        width="50"
        height="60"
        viewBox="0 0 50 60"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <ellipse cx="25" cy="56" rx="11" ry="3" fill="rgba(41, 36, 33, 0.08)" />
        <path
          d="M25 2C13.954 2 5 10.954 5 22C5 34.4 20.6 50.8 23.95 54.15C24.53 54.73 25.47 54.73 26.05 54.15C29.4 50.8 45 34.4 45 22C45 10.954 36.046 2 25 2Z"
          fill={fillColor}
        />
        <circle cx="25" cy="22" r="13.5" fill="#FFFFFF" stroke={ringColor} strokeWidth="2.5" />
        {!isLocked && (
          <text
            x="25"
            y="26.5"
            textAnchor="middle"
            fill={numColor}
            fontSize="13.5"
            fontWeight="800"
            fontFamily="inherit"
          >
            {label}
          </text>
        )}
      </svg>

      {isLocked && (
        <span
          style={{
            position: "absolute",
            top: 14,
            left: "50%",
            transform: "translateX(-50%)",
            color: "#70675f",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Lock size={13} strokeWidth={2.4} />
        </span>
      )}

      {!isLocked && isCompleted && (
        <span className={styles.pinCheckBadge} title="All slides viewed">
          <Check size={10} strokeWidth={3} />
        </span>
      )}

      {!isLocked && !isCompleted && isProjectDay && (
        <span className={styles.pinStarBadge} title="Project Day">
          <Star size={10} fill="#ffffff" strokeWidth={2} />
        </span>
      )}
    </div>
  );
}

function WindingArrow({ direction, active }: { direction: "up" | "down"; active: boolean }) {
  const stroke = active ? "#d38c9b" : "#d8cfc4";
  return (
    <>
      <div className={styles.connectorDesktop} aria-hidden="true">
        <svg width="58" height="92" viewBox="0 0 58 92" fill="none">
          {direction === "up" ? (
            <>
              <path
                d="M3 75 C 24 75, 28 17, 51 17"
                stroke={stroke}
                strokeWidth="2.2"
                strokeDasharray="5 5"
                strokeLinecap="round"
              />
              <path
                d="M46 12 L 53 17 L 46 22"
                stroke={stroke}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : (
            <>
              <path
                d="M3 17 C 24 17, 28 75, 51 75"
                stroke={stroke}
                strokeWidth="2.2"
                strokeDasharray="5 5"
                strokeLinecap="round"
              />
              <path
                d="M46 70 L 53 75 L 46 80"
                stroke={stroke}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}
        </svg>
      </div>
      <div className={styles.connectorMobile} aria-hidden="true">
        <svg width="24" height="28" viewBox="0 0 24 28" fill="none">
          <path
            d="M12 2 V 23"
            stroke={stroke}
            strokeWidth="2.2"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
          <path
            d="M7 19 L 12 25 L 17 19"
            stroke={stroke}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </>
  );
}

function MemberCurriculumPathwayInner() {
  const { user, userData, role } = useAuth();
  const isAdmin = role === "admin";
  const searchParams = useSearchParams();

  const [selectedCourseId, setSelectedCourseId] = useState<CourseTrackId>("junior_explorers");
  const [selectedMonthNumber, setSelectedMonthNumber] = useState<number | null>(null);
  const [activeClass, setActiveClass] = useState<CurriculumClass | null>(null);
  const [initialSlideNum, setInitialSlideNum] = useState<number>(1);
  const [viewedByClass, setViewedByClass] = useState<Record<string, number[]>>({});
  const [unlockedClassIds, setUnlockedClassIds] = useState<string[]>([]);

  useEffect(() => {
    const unsub = subscribeUnlockedClasses((ids) => setUnlockedClassIds(ids));
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user?.uid) return;
    const unsub = subscribeCurriculumProgress(user.uid, (map) => setViewedByClass(map));
    return () => unsub();
  }, [user?.uid]);

  const unlockedSet = useMemo(() => new Set(unlockedClassIds), [unlockedClassIds]);

  const hasAllClassesOverride = useMemo(
    () => hasMemberAllClassesAccess(userData, role),
    [userData, role]
  );

  const allowedCourses = useMemo(
    () => getMemberAllowedCourses(userData, role),
    [userData, role]
  );

  // Auto-select the member's first unlocked live course if the default track is locked for them
  useEffect(() => {
    if (isAdmin || allowedCourses.length === 0) return;
    if (!allowedCourses.includes(selectedCourseId)) {
      const firstAccessible = CURRICULUM_COURSES.find(
        (c) => allowedCourses.includes(c.id) && c.status === "live"
      ) || CURRICULUM_COURSES.find((c) => allowedCourses.includes(c.id));
      if (firstAccessible) {
        setSelectedCourseId(firstAccessible.id);
        setSelectedMonthNumber(null);
      }
    }
  }, [isAdmin, allowedCourses, selectedCourseId]);

  // Support deep links like /dashboard/curriculum?class=je-m1-c03&slide=7 (only if authorized & unlocked)
  useEffect(() => {
    const clsParam = searchParams.get("class") || searchParams.get("lesson");
    const slideParam = Number(searchParams.get("slide") || "1");
    if (!clsParam) return;
    const found = getClassById(clsParam);
    if (found) {
      const courseAllowed = isAdmin || allowedCourses.includes(found.courseId);
      const classUnlocked = isClassUnlockedForMember(
        found.id,
        unlockedSet,
        userData,
        role
      );
      setSelectedCourseId(found.courseId);
      if (courseAllowed) {
        setSelectedMonthNumber(found.monthNumber);
        if (found.status === "live" && found.slideCount > 0 && classUnlocked) {
          setInitialSlideNum(Number.isFinite(slideParam) && slideParam >= 1 ? slideParam : 1);
          setActiveClass(found);
        }
      }
    }
  }, [searchParams, isAdmin, allowedCourses, unlockedSet, userData, role]);

  const currentCourse = useMemo(
    () => CURRICULUM_COURSES.find((c) => c.id === selectedCourseId) || CURRICULUM_COURSES[1],
    [selectedCourseId]
  );

  const isCurrentCourseAllowed = isAdmin || allowedCourses.includes(currentCourse.id);
  const accessPaused = isMemberAccessPaused(userData, role);

  const selectedMonth: CurriculumMonth | null = useMemo(() => {
    if (selectedMonthNumber === null || !isCurrentCourseAllowed) return null;
    return currentCourse.months.find((m) => m.monthNumber === selectedMonthNumber) || null;
  }, [currentCourse, selectedMonthNumber, isCurrentCourseAllowed]);

  const handleSelectCourse = (courseId: CourseTrackId) => {
    setSelectedCourseId(courseId);
    setSelectedMonthNumber(null);
  };

  const openClassSlides = (cls: CurriculumClass, slideNum = 1) => {
    if (cls.status !== "live" || cls.slideCount === 0) return;
    if (
      !isAdmin &&
      (!allowedCourses.includes(cls.courseId) ||
        !isClassUnlockedForMember(cls.id, unlockedSet, userData, role))
    ) {
      return;
    }
    setInitialSlideNum(slideNum);
    setActiveClass(cls);
  };

  return (
    <div className={styles.page}>
      {/* Compact Header */}
      <section className={styles.heroCard}>
        <span className={styles.heroEyebrow}>LEARNING ROADMAP</span>
        <h1 className={styles.heroTitle}>Classes</h1>
        <p className={styles.heroDesc}>
          Pick your track, follow the unlocked path, and click any open class to study the slides.
        </p>
      </section>

      {accessPaused && (
        <div
          style={{
            background: "#fff8eb",
            border: "1px solid #f0d7a0",
            borderLeft: "4px solid #9c6f18",
            borderRadius: "12px",
            padding: "0.95rem 1.25rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            color: "#5c4212",
          }}
        >
          <div>
            <strong>Class Access Temporarily Paused</strong>
            <div style={{ fontSize: "0.86rem", marginTop: "0.2rem" }}>
              Your lesson slides are paused right now. Please check your lab dues or contact RoboBee Lab to restore access.
            </div>
          </div>
          <a
            href="/dashboard/finance"
            style={{
              background: "#84243a",
              color: "#ffffff",
              padding: "0.5rem 0.95rem",
              borderRadius: "8px",
              fontSize: "0.84rem",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Check My Fees &rarr;
          </a>
        </div>
      )}

      {/* 4-Step Progression Selector: Little Makers -> Robotics Foundations -> Intermediate Robotics -> Advanced Robotics */}
      <section aria-label="Course progression">
        <div className={styles.trackProgression}>
          {CURRICULUM_COURSES.map((course, idx) => {
            const isSelected = course.id === currentCourse.id;
            const isLive = course.status === "live";
            const hasAccess = isAdmin || allowedCourses.includes(course.id);

            return (
              <Fragment key={course.id}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectCourse(course.id)}
                  className={`${styles.trackCard} ${isSelected ? styles.trackCardActive : ""}`}
                >
                  <div className={styles.trackTop}>
                    <span className={styles.levelBadge}>{course.levelBadge}</span>
                    {!isLive ? (
                      <span className={styles.badgeUpcoming}>Soon</span>
                    ) : hasAccess ? (
                      <span className={styles.badgeLive}>{isAdmin ? "Live" : "Unlocked"}</span>
                    ) : (
                      <span className={styles.badgeLocked}>
                        <Lock size={11} />
                        <span>Locked</span>
                      </span>
                    )}
                  </div>
                  <div className={styles.trackName}>{course.name}</div>
                  <div className={styles.trackNote}>{course.entryNote}</div>
                </button>

                {idx < CURRICULUM_COURSES.length - 1 && (
                  <div className={styles.trackStepArrow} aria-hidden="true">
                    <ArrowRight size={16} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      </section>

      {/* Path Navigation Bar */}
      <nav className={styles.pathBar} aria-label="Roadmap navigation">
        {selectedMonth ? (
          <div className={styles.pathBarActive}>
            <button
              type="button"
              className={styles.backPathBtn}
              onClick={() => setSelectedMonthNumber(null)}
            >
              <ArrowLeft size={15} />
              <span>Back to {currentCourse.name} path</span>
            </button>

            <span className={styles.currentStopPill}>
              {String(selectedMonth.monthNumber).padStart(2, "0")} · {selectedMonth.shortTitle}
            </span>

            <span className={styles.stageHint}>
              {isAdmin
                ? "Admin view: click any class stop to preview slides"
                : hasAllClassesOverride
                ? "All classes unlocked for your account — click any class stop to open slides"
                : "Click an unlocked class stop to open slides"}
            </span>
          </div>
        ) : (
          <span className={styles.stageHint}>
            {isCurrentCourseAllowed
              ? `Select a stop on the ${currentCourse.name} path`
              : `${currentCourse.name} is currently locked for your account`}
          </span>
        )}
      </nav>

      {/* =================================================================== */}
      {/* LEVEL 1: WINDING COURSE-SET ROADMAP (OR LOCKED COURSE GATE)         */}
      {/* =================================================================== */}
      {!selectedMonth && (
        <section className={styles.roadmapStage} aria-label="Course sets roadmap">
          {!isCurrentCourseAllowed && currentCourse.status === "live" ? (
            <div className={styles.emptyStage}>
              <div className={styles.lockedGateIcon}>
                <Lock size={22} />
              </div>
              <p>
                <strong>{currentCourse.name}</strong> is locked for your account. Your RoboBee
                instructor will grant course access when you enroll in this track.
              </p>
            </div>
          ) : (
            <div className={styles.roadmapFlow}>
              {currentCourse.months.map((month, idx) => {
                const isLive = month.status === "live";
                const globalUnlockedInMonth = month.classes.filter(
                  (c) => c.status === "live" && unlockedSet.has(c.id)
                ).length;
                const memberUnlockedInMonth = month.classes.filter(
                  (c) =>
                    c.status === "live" &&
                    isClassUnlockedForMember(c.id, unlockedSet, userData, role)
                ).length;
                const canEnterMonth = isAdmin
                  ? true
                  : isCurrentCourseAllowed && isLive && memberUnlockedInMonth > 0;
                const isLower = idx % 2 === 0;
                const tone: PinTone = !isLive || !canEnterMonth
                  ? "muted"
                  : isLower
                  ? "maroon"
                  : "gold";
                const numLabel = String(month.monthNumber).padStart(2, "0");

                return (
                  <Fragment key={month.id}>
                    <div
                      className={`${styles.nodeSlot} ${
                        isLower ? styles.nodeSlotLower : styles.nodeSlotUpper
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canEnterMonth}
                        onClick={() => setSelectedMonthNumber(month.monthNumber)}
                        className={`${styles.roadmapNode} ${
                          tone === "maroon"
                            ? styles.roadmapNodeMaroon
                            : tone === "gold"
                            ? styles.roadmapNodeGold
                            : styles.roadmapNodeMuted
                        }`}
                      >
                        <TeardropPin
                          label={numLabel}
                          tone={tone}
                          isLocked={isLive && !canEnterMonth}
                        />
                        <div className={styles.nodeBox}>
                          <span className={styles.nodeTitle}>{month.shortTitle}</span>
                          {!isLive ? (
                            <span className={styles.nodeSoon}>Soon</span>
                          ) : !canEnterMonth ? (
                            <span className={styles.nodeSoon}>Locked</span>
                          ) : isAdmin && month.classes.length > 0 ? (
                            <span className={styles.nodeSoon}>
                              {globalUnlockedInMonth}/{month.classes.length} Open
                            </span>
                          ) : null}
                        </div>
                      </button>
                    </div>

                    {idx < currentCourse.months.length - 1 && (
                      <WindingArrow
                        direction={isLower ? "up" : "down"}
                        active={canEnterMonth}
                      />
                    )}
                  </Fragment>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* LEVEL 2: WINDING CLASS ROADMAP INSIDE SELECTED COURSE SET           */}
      {/* =================================================================== */}
      {selectedMonth && (
        <section className={styles.roadmapStage} aria-label="Classes roadmap">
          {selectedMonth.classes.length === 0 ? (
            <div className={styles.emptyStage}>
              <p>
                Classes for <strong>{selectedMonth.shortTitle}</strong> are being prepared and will
                appear along this path soon.
              </p>
              <button
                type="button"
                className={styles.backPathBtn}
                onClick={() => setSelectedMonthNumber(null)}
              >
                <ArrowLeft size={15} />
                <span>Return to {currentCourse.name} path</span>
              </button>
            </div>
          ) : (
            <div className={styles.roadmapFlow}>
              {selectedMonth.classes.map((cls, idx) => {
                const isPublished = cls.status === "live" && cls.slideCount > 0;
                const isGloballyUnlocked = unlockedSet.has(cls.id);
                const isUnlockedForMember = isClassUnlockedForMember(
                  cls.id,
                  unlockedSet,
                  userData,
                  role
                );
                const canOpen = isPublished && (isAdmin || isUnlockedForMember);
                const isLower = idx % 2 === 0;
                const tone: PinTone = !canOpen ? "muted" : isLower ? "maroon" : "gold";
                const numLabel = String(cls.classNumber).padStart(2, "0");
                const viewedCount = (viewedByClass[cls.id] || []).length;
                const isCompleted = canOpen && viewedCount >= cls.slideCount;

                return (
                  <Fragment key={cls.id}>
                    <div
                      className={`${styles.nodeSlot} ${
                        isLower ? styles.nodeSlotLower : styles.nodeSlotUpper
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!canOpen}
                        onClick={() => openClassSlides(cls, 1)}
                        className={`${styles.roadmapNode} ${
                          tone === "maroon"
                            ? styles.roadmapNodeMaroon
                            : tone === "gold"
                            ? styles.roadmapNodeGold
                            : styles.roadmapNodeMuted
                        }`}
                      >
                        <TeardropPin
                          label={numLabel}
                          tone={tone}
                          isProjectDay={cls.isProjectDay}
                          isCompleted={isCompleted}
                          isLocked={isPublished && !canOpen}
                        />
                        <div className={styles.nodeBox}>
                          <span className={styles.nodeTitle}>{cls.shortTitle}</span>
                          {!isPublished ? (
                            <span className={styles.nodeSoon}>Soon</span>
                          ) : !canOpen ? (
                            <span className={styles.nodeSoon}>Locked</span>
                          ) : isAdmin && !isGloballyUnlocked ? (
                            <span className={styles.nodeSoon}>Locked for Students</span>
                          ) : null}
                        </div>
                      </button>
                    </div>

                    {idx < selectedMonth.classes.length - 1 && (
                      <WindingArrow direction={isLower ? "up" : "down"} active={canOpen} />
                    )}
                  </Fragment>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* LEVEL 3: PROTECTED VIEW-ONLY SLIDE DECK VIEWER (WITH SCROLL ZOOM)   */}
      {/* =================================================================== */}
      {activeClass && (
        <ProtectedSlideViewer
          classData={activeClass}
          initialSlide={initialSlideNum}
          viewedSlides={viewedByClass[activeClass.id] || []}
          onClose={() => setActiveClass(null)}
        />
      )}
    </div>
  );
}

export default function MemberCurriculumPathwayPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: "#70675f" }}>Loading roadmap…</div>}>
      <MemberCurriculumPathwayInner />
    </Suspense>
  );
}
