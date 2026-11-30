"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  HelpCircle,
  Layers,
  Lock,
  Sparkles,
  Trophy,
} from "lucide-react";
import {
  CURRICULUM_COURSES,
  CourseTrackId,
  CurriculumClass,
  CurriculumMonth,
  getClassById,
} from "@/lib/curriculumData";
import { subscribeCurriculumProgress } from "@/lib/curriculumQuestions";
import { ProtectedSlideViewer } from "@/components/curriculum/ProtectedSlideViewer";
import { useAuth } from "@/context/AuthContext";
import styles from "./curriculum.module.css";

function MemberCurriculumPathwayInner() {
  const { user } = useAuth();
  const searchParams = useSearchParams();

  const [selectedCourseId, setSelectedCourseId] = useState<CourseTrackId>("junior_explorers");
  const [selectedMonthNumber, setSelectedMonthNumber] = useState<number | null>(null);
  const [activeClass, setActiveClass] = useState<CurriculumClass | null>(null);
  const [initialSlideNum, setInitialSlideNum] = useState<number>(1);
  const [viewedByClass, setViewedByClass] = useState<Record<string, number[]>>({});

  // Subscribe to student's viewed-slide progress in Firestore
  useEffect(() => {
    if (!user?.uid) return;
    const unsub = subscribeCurriculumProgress(user.uid, (map) => setViewedByClass(map));
    return () => unsub();
  }, [user?.uid]);

  // Support deep links like /dashboard/curriculum?class=je-m1-c03&slide=7
  useEffect(() => {
    const clsParam = searchParams.get("class") || searchParams.get("lesson");
    const slideParam = Number(searchParams.get("slide") || "1");
    if (!clsParam) return;
    const found = getClassById(clsParam);
    if (found) {
      setSelectedCourseId(found.courseId);
      setSelectedMonthNumber(found.monthNumber);
      if (found.status === "live" && found.slideCount > 0) {
        setInitialSlideNum(Number.isFinite(slideParam) && slideParam >= 1 ? slideParam : 1);
        setActiveClass(found);
      }
    }
  }, [searchParams]);

  const currentCourse = useMemo(
    () => CURRICULUM_COURSES.find((c) => c.id === selectedCourseId) || CURRICULUM_COURSES[0],
    [selectedCourseId]
  );

  const selectedMonth: CurriculumMonth | null = useMemo(() => {
    if (selectedMonthNumber === null) return null;
    return currentCourse.months.find((m) => m.monthNumber === selectedMonthNumber) || null;
  }, [currentCourse, selectedMonthNumber]);

  const liveStats = useMemo(() => {
    const allClasses = currentCourse.months.flatMap((m) => m.classes);
    const liveClasses = allClasses.filter((c) => c.status === "live" && c.slideCount > 0);
    const totalSlides = liveClasses.reduce((sum, c) => sum + c.slideCount, 0);
    const viewedSlides = liveClasses.reduce((sum, c) => sum + (viewedByClass[c.id]?.length || 0), 0);
    return { liveCount: liveClasses.length, totalSlides, viewedSlides };
  }, [currentCourse, viewedByClass]);

  const handleSelectCourse = (courseId: CourseTrackId) => {
    setSelectedCourseId(courseId);
    setSelectedMonthNumber(null);
  };

  const openClassSlides = (cls: CurriculumClass, slideNum = 1) => {
    if (cls.status !== "live" || cls.slideCount === 0) return;
    setInitialSlideNum(slideNum);
    setActiveClass(cls);
  };

  return (
    <div className={styles.page}>
      {/* Hero Banner */}
      <section className={styles.heroCard}>
        <div className={styles.heroLeft}>
          <span className={styles.heroEyebrow}>
            <BookOpen size={13} />
            <span>Member-Only Robotics Learning Pathway</span>
          </span>
          <h1 className={styles.heroTitle}>{currentCourse.name} Pathway</h1>
          <p className={styles.heroDesc}>{currentCourse.tagline}</p>
        </div>

        <div className={styles.heroStats}>
          <div className={styles.statChip}>
            <span className={styles.statVal}>{liveStats.liveCount}</span>
            <span className={styles.statLabel}>Live Classes</span>
          </div>
          <div className={styles.statChip}>
            <span className={styles.statVal}>{liveStats.totalSlides}</span>
            <span className={styles.statLabel}>View-Only Slides</span>
          </div>
          <div className={styles.statChip}>
            <span className={styles.statVal}>
              {liveStats.totalSlides > 0 ? Math.round((liveStats.viewedSlides / liveStats.totalSlides) * 100) : 0}%
            </span>
            <span className={styles.statLabel}>Your Progress</span>
          </div>
        </div>
      </section>

      {/* Course Track Selector (Junior Explorers Live + Little Makers & Senior Builders Options Ready) */}
      <section className={styles.trackRow} aria-label="Course Tracks">
        {CURRICULUM_COURSES.map((course) => {
          const isSelected = course.id === currentCourse.id;
          return (
            <button
              key={course.id}
              type="button"
              onClick={() => handleSelectCourse(course.id)}
              className={`${styles.trackCard} ${isSelected ? styles.trackCardActive : ""}`}
            >
              <div className={styles.trackTop}>
                <span className={styles.trackName}>{course.name}</span>
                <span className={course.status === "live" ? styles.badgeLive : styles.badgeUpcoming}>
                  {course.status === "live" ? "Month 1 Live" : "Ready • Soon"}
                </span>
              </div>
              <div className={styles.trackMeta}>
                {course.gradeBand} • {course.ageRange}
              </div>
              <div className={styles.trackMeta} style={{ color: "#71717a", fontWeight: 500 }}>
                {course.durationLabel}
              </div>
            </button>
          );
        })}
      </section>

      {/* View-Only Study & Question Info Strip */}
      <div className={styles.viewOnlyInfoBar}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Eye size={16} />
          <span>
            <strong>View-Only Slide Study:</strong> Click any month → click a class → study slides page by page.
            Slides cannot be downloaded or edited.
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#6b0f24" }}>
          <HelpCircle size={15} />
          <span>Have a doubt on any slide? Tap <strong>Ask Question</strong> inside the slide viewer for next class!</span>
        </div>
      </div>

      {/* Breadcrumb Trail */}
      <nav className={styles.pathBreadcrumb} aria-label="Pathway Breadcrumb">
        <div className={styles.crumbTrail}>
          <button type="button" className={styles.crumbBtn} onClick={() => setSelectedMonthNumber(null)}>
            <Layers size={15} />
            <span>{currentCourse.name} Months</span>
          </button>
          {selectedMonth && (
            <>
              <ChevronRight size={15} />
              <span className={styles.crumbCurrent}>
                {selectedMonth.label}: {selectedMonth.title}
              </span>
            </>
          )}
        </div>

        {selectedMonth && (
          <button type="button" className={styles.backMonthBtn} onClick={() => setSelectedMonthNumber(null)}>
            <ArrowLeft size={14} />
            <span>All Months</span>
          </button>
        )}
      </nav>

      {/* =================================================================== */}
      {/* LEVEL 1: MONTH PATHWAY VIEW                                         */}
      {/* =================================================================== */}
      {!selectedMonth && (
        <section className={styles.pathwayTimeline} aria-label="Monthly Learning Pathway">
          {currentCourse.months.map((month) => {
            const isLive = month.status === "live";
            const monthTotalSlides = month.classes.reduce((s, c) => s + c.slideCount, 0);
            const monthViewedSlides = month.classes.reduce((s, c) => s + (viewedByClass[c.id]?.length || 0), 0);

            return (
              <div key={month.id} className={styles.monthNodeRow}>
                <div className={`${styles.nodeCircle} ${isLive ? styles.nodeCircleLive : styles.nodeCircleUpcoming}`}>
                  M{month.monthNumber}
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMonthNumber(month.monthNumber)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedMonthNumber(month.monthNumber);
                    }
                  }}
                  className={`${styles.monthCard} ${!isLive ? styles.monthCardUpcoming : ""}`}
                >
                  <div className={styles.monthBody}>
                    <div className={styles.monthPills}>
                      <span className={styles.phasePill}>{month.label} • {month.phaseTag}</span>
                      <span className={isLive ? styles.badgeLive : styles.badgeUpcoming}>
                        {isLive ? "Live Now" : "Upcoming"}
                      </span>
                      <span className={styles.milestonePill}>
                        <Trophy size={12} />
                        <span>Milestone: {month.milestoneProject}</span>
                      </span>
                    </div>

                    <h2 className={styles.monthTitle}>{month.title}</h2>
                    <p className={styles.monthSummary}>{month.summary}</p>

                    <div className={styles.monthFootMeta}>
                      <span>{month.classes.length > 0 ? `${month.classes.length} Weekly Classes` : "Syllabus Ready Soon"}</span>
                      {isLive && (
                        <>
                          <span>•</span>
                          <span>{monthTotalSlides} View-Only Slides</span>
                          <span>•</span>
                          <span style={{ color: "#15803d" }}>
                            {monthViewedSlides} / {monthTotalSlides} studied
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className={styles.monthActionCol}>
                    {isLive ? (
                      <span className={styles.openPathBtn}>
                        <span>Open {month.label} Pathway</span>
                        <ArrowRight size={16} />
                      </span>
                    ) : (
                      <span className={styles.previewPathBtn}>
                        <Lock size={14} />
                        <span>Preview Roadmap</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* =================================================================== */}
      {/* LEVEL 2: CLASS PATHWAY VIEW INSIDE SELECTED MONTH                   */}
      {/* =================================================================== */}
      {selectedMonth && (
        <>
          {selectedMonth.status !== "live" && (
            <div className={styles.upcomingNotice}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Sparkles size={18} />
                <span>
                  <strong>{selectedMonth.label}</strong> is queued on your pathway! Slides for these classes will appear here as we unlock them.
                </span>
              </div>
              {currentCourse.id === "junior_explorers" && (
                <button
                  type="button"
                  className={styles.openPathBtn}
                  onClick={() => setSelectedMonthNumber(1)}
                >
                  <span>Go to Month 1 (Live Now)</span>
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          )}

          {selectedMonth.classes.length === 0 ? (
            <div className={styles.upcomingNotice}>
              <span>
                The <strong>{currentCourse.name} — {selectedMonth.label}</strong> course slot is set up and ready. Lesson slides will be uploaded here soon!
              </span>
            </div>
          ) : (
            <section className={styles.pathwayTimeline} aria-label="Classes in Selected Month">
              {selectedMonth.classes.map((cls) => {
                const isLive = cls.status === "live" && cls.slideCount > 0;
                const viewedCount = viewedByClass[cls.id]?.length || 0;
                const pct = cls.slideCount > 0 ? Math.min(100, Math.round((viewedCount / cls.slideCount) * 100)) : 0;

                return (
                  <div key={cls.id} className={styles.monthNodeRow}>
                    <div className={`${styles.nodeCircle} ${isLive ? styles.nodeCircleLive : styles.nodeCircleUpcoming}`}>
                      {String(cls.classNumber).padStart(2, "0")}
                    </div>

                    <article
                      className={`${styles.classCard} ${isLive ? styles.classCardLive : styles.monthCardUpcoming} ${
                        cls.isProjectDay ? styles.classCardProject : ""
                      }`}
                    >
                      <div className={styles.classHeaderRow}>
                        <div style={{ flex: 1, minWidth: 240 }}>
                          <div className={styles.classCodeRow}>
                            <span className={styles.classCodeChip}>{cls.code}</span>
                            {cls.isProjectDay && (
                              <span className={styles.projectDayChip}>
                                <Award size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                                Practical Project Day
                              </span>
                            )}
                            {isLive ? (
                              <span className={styles.slideCountChip}>
                                <Eye size={12} />
                                <span>{cls.slideCount} View-Only Slides</span>
                              </span>
                            ) : (
                              <span className={styles.badgeUpcoming}>Slides Coming Soon</span>
                            )}
                            <span style={{ fontSize: "0.75rem", color: "#71717a", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <Clock size={12} />
                              {cls.duration}
                            </span>
                          </div>

                          <h3 className={styles.classTitle}>{cls.title}</h3>
                          <p className={styles.classSub}>{cls.subtitle}</p>
                        </div>

                        {isLive ? (
                          <button
                            type="button"
                            className={styles.openPathBtn}
                            onClick={() => openClassSlides(cls, 1)}
                          >
                            <Eye size={16} />
                            <span>View Slides</span>
                            <ArrowRight size={15} />
                          </button>
                        ) : (
                          <button type="button" className={styles.previewPathBtn} disabled>
                            <Lock size={14} />
                            <span>Not Published Yet</span>
                          </button>
                        )}
                      </div>

                      {/* Class Topics List */}
                      <div className={styles.topicsGrid}>
                        {cls.topics.map((topic, idx) => (
                          <div key={idx} className={styles.topicItem}>
                            <span className={styles.topicDot} />
                            <span>{topic}</span>
                          </div>
                        ))}
                      </div>

                      {/* Footer: Progress Bar + Mini Project */}
                      <div className={styles.classFooterRow}>
                        {isLive ? (
                          <div className={styles.progressWrap}>
                            <div className={styles.progressTrack}>
                              <div className={styles.progressFill} style={{ width: `${pct}%` }} />
                            </div>
                            <span className={styles.progressLabel}>
                              {pct === 100 ? (
                                <span style={{ color: "#15803d", display: "inline-flex", alignItems: "center", gap: 4 }}>
                                  <CheckCircle2 size={14} /> Completed ({viewedCount}/{cls.slideCount})
                                </span>
                              ) : (
                                `${viewedCount} / ${cls.slideCount} slides viewed`
                              )}
                            </span>
                          </div>
                        ) : (
                          <span className={styles.progressLabel}>Planned Build: {cls.projectTitle}</span>
                        )}

                        <span className={styles.milestonePill}>
                          <Trophy size={12} />
                          <span>Build: {cls.projectTitle}</span>
                        </span>
                      </div>
                    </article>
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}

      {/* =================================================================== */}
      {/* LEVEL 3: PROTECTED VIEW-ONLY SLIDE DECK VIEWER                      */}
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
    <Suspense fallback={<div style={{ padding: 24, color: "#52525b" }}>Loading Robotics Pathway…</div>}>
      <MemberCurriculumPathwayInner />
    </Suspense>
  );
}
