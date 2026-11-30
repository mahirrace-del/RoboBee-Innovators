"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Award,
  BookOpen,
  ChevronRight,
  Clock,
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
      {/* Page heading */}
      <section className={styles.heroCard}>
        <div className={styles.heroLeft}>
          <span className={styles.heroEyebrow}>YOUR LEARNING SPACE</span>
          <h1 className={styles.heroTitle}>Classes</h1>
          <p className={styles.heroDesc}>
            Explore {currentCourse.name} classes, see what you’ll build, and open the lesson slides.
          </p>
        </div>
      </section>

      {/* Course selector */}
      <section aria-label="Choose your class group">
        <h2 className={styles.sectionTitle}>Choose your class group</h2>
        <div className={styles.trackRow}>
          {CURRICULUM_COURSES.map((course) => {
            const isSelected = course.id === currentCourse.id;
            return (
              <button
                key={course.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectCourse(course.id)}
                className={`${styles.trackCard} ${isSelected ? styles.trackCardActive : ""}`}
              >
                <div className={styles.trackTop}>
                  <span className={styles.trackName}>{course.name}</span>
                  <span className={course.status === "live" ? styles.badgeLive : styles.badgeUpcoming}>
                    {course.status === "live" ? "Available" : "Coming soon"}
                  </span>
                </div>
                <div className={styles.trackMeta}>
                  {course.gradeBand} <span aria-hidden="true">·</span> {course.ageRange}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Breadcrumb Trail */}
      <nav className={styles.pathBreadcrumb} aria-label="Class navigation">
        <div className={styles.crumbTrail}>
          {selectedMonth ? (
            <button type="button" className={styles.crumbBtn} onClick={() => setSelectedMonthNumber(null)}>
              <span>All classes</span>
            </button>
          ) : (
            <span className={styles.crumbCurrent}>Choose a class set</span>
          )}
          {selectedMonth && (
            <>
              <ChevronRight size={15} />
              <span className={styles.crumbCurrent}>{selectedMonth.title}</span>
            </>
          )}
        </div>
      </nav>

      {/* Class sets */}
      {!selectedMonth && (
        <section className={styles.pathwayTimeline} aria-label="Class sets">
          {currentCourse.months.map((month) => {
            const isLive = month.status === "live";
            return (
              <div key={month.id} className={styles.monthNodeRow}>
                <div className={`${styles.nodeCircle} ${isLive ? styles.nodeCircleLive : styles.nodeCircleUpcoming}`}>
                  {String(month.monthNumber).padStart(2, "0")}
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
                      <span className={isLive ? styles.badgeLive : styles.badgeUpcoming}>
                        {isLive ? "Available now" : "Coming soon"}
                      </span>
                      <span className={styles.milestonePill}>
                        <Trophy size={12} />
                        <span>You’ll build: {month.milestoneProject}</span>
                      </span>
                    </div>

                    <h2 className={styles.monthTitle}>{month.title}</h2>
                    <p className={styles.monthSummary}>{month.summary}</p>

                  </div>

                  <div className={styles.monthActionCol}>
                    {isLive ? (
                      <span className={styles.openPathBtn}>
                        <span>View classes</span>
                        <ChevronRight size={16} />
                      </span>
                    ) : (
                      <span className={styles.previewPathBtn}>
                        <span>Coming soon</span>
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
          {selectedMonth.status !== "live" && selectedMonth.classes.length > 0 && (
            <div className={styles.upcomingNotice}>
              <span>Classes for this set are being prepared. They’ll appear here when they’re ready.</span>
              {currentCourse.id === "junior_explorers" && (
                <button
                  type="button"
                  className={styles.openPathBtn}
                  onClick={() => setSelectedMonthNumber(1)}
                >
                  <span>View available classes</span>
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          )}

          {selectedMonth.classes.length === 0 ? (
            <div className={styles.upcomingNotice}>
              <span>
                Classes for {currentCourse.name} are coming soon.
              </span>
            </div>
          ) : (
            <section className={styles.pathwayTimeline} aria-label="Classes in this set">
              {selectedMonth.classes.map((cls) => {
                const isLive = cls.status === "live" && cls.slideCount > 0;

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
                            {!isLive && (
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
                            <BookOpen size={16} />
                            <span>View slides</span>
                            <ChevronRight size={15} />
                          </button>
                        ) : (
                          <button type="button" className={styles.previewPathBtn} disabled>
                            <span>Coming soon</span>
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

                      {/* Build outcome */}
                      <div className={styles.classFooterRow}>
                        <span className={styles.milestonePill}>
                          <Trophy size={12} />
                          <span>You’ll build: {cls.projectTitle}</span>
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
