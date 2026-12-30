"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
  collection, query, orderBy, onSnapshot
} from "firebase/firestore";
import {
  ALL_ROBOTICS_LESSONS,
  RoboticsLesson,
  getLessonById
} from "@/lib/curriculumData";
import {
  ScheduledClassSession,
  calculateScheduleProgression,
  getLessonForSession,
  getMemberAttendanceRecord,
  getMemberAttendanceStatus
} from "@/lib/scheduleAttendance";
import { ProtectedSlideViewer } from "@/components/curriculum/ProtectedSlideViewer";
import { treasuryFetch } from "@/lib/treasuryClient";
import styles from "./attendance.module.css";
import { 
  Calendar, CheckCircle, Clock, Users, BookOpen, 
  Award, Tv, ArrowRight, Shield, AlertCircle, Check
} from "lucide-react";

export default function AttendancePage() {
  const { user, userData, role } = useAuth();
  const isAdmin = role === 'admin';

  const [sessions, setSessions] = useState<ScheduledClassSession[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [projectorLesson, setProjectorLesson] = useState<RoboticsLesson | null>(null);
  const [checkingInId, setCheckingInId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Subscribe to real-time sessions
  useEffect(() => {
    const qSessions = query(collection(db, "sessions"), orderBy("date", "desc"));
    const unsub = onSnapshot(qSessions, (snap) => {
      const loaded: ScheduledClassSession[] = snap.docs.map(d => {
        const data = d.data();
        return {
          id: d.id,
          lessonId: data.lessonId || "",
          lessonCode: data.lessonCode || "",
          title: data.title || "Robotics Class",
          courseTier: data.courseTier || "beginner",
          date: data.date || "",
          time: data.time || "15:30",
          durationMinutes: data.durationMinutes || 60,
          status: data.status || "upcoming",
          instructor: data.instructor || "RoboBEE Faculty",
          location: data.location || "RoboBEE Lab",
          attendees: Array.isArray(data.attendees) ? data.attendees : [],
          attendanceMap:
            data.attendanceMap && typeof data.attendanceMap === "object"
              ? data.attendanceMap
              : {},
          notes: data.notes || ""
        };
      });
      setSessions(loaded);
      setLoading(false);
    }, (err) => {
      console.warn("Could not subscribe to sessions:", err);
      setLoading(false);
    });

    return () => unsub();
  }, []);

  // Compute Progression (Active, Next, Completed)
  const progression = useMemo(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return calculateScheduleProgression(sessions.filter((session) => {
      if (session.status !== "upcoming") return true;
      const sessionDay = session.date.slice(0, 10);
      return !/^\d{4}-\d{2}-\d{2}$/.test(sessionDay) || sessionDay >= today;
    }));
  }, [sessions]);

  // Compute Current User's Attendance History & Stats
  const userStats = useMemo(() => {
    if (!user) {
      return {
        attendedCount: 0,
        presentCount: 0,
        lateCount: 0,
        excusedCount: 0,
        totalHeld: 0,
        percentage: 100,
        history: [],
      };
    }
    return getMemberAttendanceRecord(sessions, user.uid, user.email || undefined);
  }, [sessions, user]);

  // Handle Member Self Check-In for Live Session (atomic server API)
  const handleCheckIn = async (sessionId: string) => {
    if (!user) return;
    setCheckingInId(sessionId);
    setFeedback(null);
    try {
      const res = await treasuryFetch<{ ok: boolean }>("/api/attendance/check-in", {
        method: "POST",
        body: JSON.stringify({ sessionId }),
      });
      if (res?.ok) {
        setFeedback({ type: "success", text: "Checked in to today's live robotics session." });
      }
    } catch (error: any) {
      console.error("Check-in error:", error);
      setFeedback({
        type: "error",
        text: error?.message || "Failed to check in. Please notify your lab instructor.",
      });
    } finally {
      setCheckingInId(null);
    }
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h1 className={styles.title}>
              <Calendar size={28} color="#9c6f18" />
              Class Schedule &amp; Attendance
            </h1>
            <p className={styles.subtitle}>
              Track your robotics class progression, check into active lab sessions, and review what was taught in past classes.
            </p>
          </div>

          {isAdmin && (
            <Link
              href="/dashboard/admin/attendance"
              className={styles.actionBtn}
              style={{ background: '#6B0F24', borderColor: '#6B0F24', color: '#ffffff' }}
            >
              <Shield size={16} color="#fcd34d" />
              Instructor Attendance Command
            </Link>
          )}
        </div>

        {feedback && (
          <div
            role="status"
            style={{
              marginTop: "0.9rem",
              padding: "0.7rem 0.95rem",
              borderRadius: "9px",
              fontSize: "0.86rem",
              fontWeight: 600,
              background: feedback.type === "success" ? "#ecfdf5" : "#fef2f2",
              border: `1px solid ${feedback.type === "success" ? "#a7f3d0" : "#fecaca"}`,
              color: feedback.type === "success" ? "#065f46" : "#991b1b",
            }}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Member Attendance Overview Stats */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <span className={styles.statLabel}>My Attendance Rate</span>
          <span className={styles.statValue} style={{ color: userStats.percentage >= 80 ? '#10b981' : '#9c6f18' }}>
            {userStats.percentage}%
          </span>
          <span className={styles.statSub}>
            {userStats.attendedCount} of {userStats.totalHeld} completed lab sessions attended
          </span>
        </div>

        <div className={styles.statCard}>
          <span className={styles.statLabel}>Academy Scope</span>
          <span className={styles.statValue}>
            {progression.completedSessions.length} / {ALL_ROBOTICS_LESSONS.length}
          </span>
          <span className={styles.statSub}>
            Classes conducted across 4 Engineering Tracks
          </span>
        </div>

        <div className={styles.statCard}>
          <span className={styles.statLabel}>Dedication Tier</span>
          <span className={styles.statValue} style={{ color: '#9c6f18', fontSize: '1.4rem' }}>
            {userStats.percentage >= 90 ? 'Master Innovator' : userStats.percentage >= 75 ? 'Active Engineer' : 'Apprentice'}
          </span>
          <span className={styles.statSub}>
            Earn 10 Dedication XP per attended class
          </span>
        </div>
      </div>

      {/* Spotlight Row: Live Session + Next Class Up */}
      <div className={styles.spotlightRow}>
        {/* 1. Live Class Spotlight */}
        {progression.activeSession ? (
          <div className={`${styles.spotlightCard} ${styles.spotlightActive}`}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <span className={styles.badgeLive}>
                  <span className={styles.livePulseDot} />
                  Class Currently in Session
                </span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {progression.activeSession.time || '15:30'}
                </span>
              </div>

              <div className={styles.lessonTag}>{progression.activeSession.lessonCode}</div>
              <h3 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.2rem 0 0.5rem 0' }}>
                {progression.activeSession.title}
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem', lineHeight: '1.4' }}>
                {getLessonForSession(progression.activeSession)?.promise || "Active laboratory build sprint."}
              </p>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '1.25rem' }}>
                📍 {progression.activeSession.location}
              </div>
            </div>

            <div>
              {/* Check-In Button for Member */}
              {(() => {
                const liveStatus = user
                  ? getMemberAttendanceStatus(progression.activeSession, user.uid, user.email || undefined)
                  : "absent";
                const isCheckedIn = liveStatus === "present" || liveStatus === "late";

                if (isCheckedIn) {
                  return (
                    <div className={`${styles.checkInBtn} ${styles.checkInBtnDisabled}`}>
                      <CheckCircle size={18} />
                      {liveStatus === "late" ? "Marked Late ✓" : "You Are Checked In ✓"}
                    </div>
                  );
                }

                return (
                  <button
                    onClick={() => handleCheckIn(progression.activeSession!.id)}
                    disabled={checkingInId === progression.activeSession!.id}
                    className={styles.checkInBtn}
                  >
                    <Check size={18} />
                    {checkingInId === progression.activeSession!.id
                      ? "Checking In..."
                      : "Check In Now (I am in Lab)"}
                  </button>
                );
              })()}

              {progression.activeSession.lessonId && (
                <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
                  <button
                    onClick={() => {
                      const l = getLessonById(progression.activeSession!.lessonId);
                      if (l) setProjectorLesson(l);
                    }}
                    className={styles.actionBtn}
                    style={{ flex: 1, justifyContent: 'center' }}
                  >
                    <Tv size={14} />
                    Follow Along on Slides
                  </button>
                  <Link
                    href={`/dashboard/curriculum`}
                    className={styles.actionBtn}
                    style={{ flex: 1, justifyContent: 'center' }}
                  >
                    <BookOpen size={14} />
                    View Code Lab
                  </Link>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.spotlightCard}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.5rem' }}>
                <Clock size={16} />
                Lab Status
              </div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                No Active Class Today
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '0.35rem' }}>
                Check-in buttons activate automatically when the instructor starts a laboratory session.
              </p>
            </div>
          </div>
        )}

        {/* 2. Up Next: Next Scheduled Class */}
        <div className={styles.spotlightCard}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <span className={styles.badgeUpcoming}>
                <Clock size={14} />
                Up Next in Schedule
              </span>
              {progression.nextSession && (
                <span style={{ fontSize: '0.8rem', color: '#9c6f18', fontWeight: 700 }}>
                  📅 {progression.nextSession.date} &bull; {progression.nextSession.time || '15:30'}
                </span>
              )}
            </div>

            {progression.nextSession ? (
              <>
                <div className={styles.lessonTag}>{progression.nextSession.lessonCode}</div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.2rem 0 0.5rem 0' }}>
                  {progression.nextSession.title}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem', lineHeight: '1.4' }}>
                  {getLessonForSession(progression.nextSession)?.promise || "Upcoming hands-on robotics session."}
                </p>

              </>
            ) : (
              <>
                <div className={styles.lessonTag}>{progression.suggestedNextLesson.code}</div>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)', margin: '0.2rem 0 0.5rem 0' }}>
                  Next in Syllabus: {progression.suggestedNextLesson.title}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
                  The instructor will publish the next session date shortly. Read ahead in the curriculum!
                </p>
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <Link
              href="/dashboard/curriculum"
              className={styles.actionBtn}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <BookOpen size={14} />
              View class slides
            </Link>
          </div>
        </div>
      </div>

      {/* Classes Taken / Participation History ("Taken Away") */}
      <div>
        <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <CheckCircle size={20} color="#10b981" />
          Classes Taken &amp; My Attendance Record ({userStats.history.length})
        </h2>

        {userStats.history.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--bg-secondary)', borderRadius: '12px' }}>
            No completed classes recorded yet. Once classes are conducted in the lab, your personal attendance record will appear here.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {userStats.history.map(({ session, lesson, attended, status }) => {
              return (
                <div
                  key={session.id}
                  className={`${styles.historyCard} ${
                    status === "present" || status === "late"
                      ? styles.historyCardAttended
                      : status === "excused"
                      ? styles.historyCardExcused
                      : styles.historyCardMissed
                  }`}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem', flexWrap: 'wrap' }}>
                      <span className={styles.lessonTag}>{session.lessonCode}</span>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {session.date} &bull; {session.time || '15:30'}
                      </span>
                    </div>

                    <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                      {session.title}
                    </h3>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', maxWidth: '750px', lineHeight: '1.4' }}>
                      {lesson?.promise || "Completed robotics laboratory session."}
                    </p>
                  </div>

                  <div className={styles.historyActions}>
                    {/* Status Badge */}
                    <div style={{ textAlign: 'right', marginBottom: '0.5rem' }}>
                      {status === "present" ? (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          background: '#d1fae5',
                          color: '#065f46',
                          border: '1px solid #6ee7b7',
                          padding: '0.3rem 0.75rem',
                          borderRadius: '20px',
                          fontSize: '0.8rem',
                          fontWeight: 800
                        }}>
                          <CheckCircle size={14} />
                          Present ✓ (+10 XP)
                        </span>
                      ) : status === "late" ? (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          background: '#fef3c7',
                          color: '#92400e',
                          border: '1px solid #fcd34d',
                          padding: '0.3rem 0.75rem',
                          borderRadius: '20px',
                          fontSize: '0.8rem',
                          fontWeight: 800
                        }}>
                          <Clock size={14} />
                          Late (+10 XP)
                        </span>
                      ) : status === "excused" ? (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          background: '#dbeafe',
                          color: '#1e40af',
                          border: '1px solid #93c5fd',
                          padding: '0.3rem 0.75rem',
                          borderRadius: '20px',
                          fontSize: '0.8rem',
                          fontWeight: 800
                        }}>
                          <AlertCircle size={14} />
                          Excused
                        </span>
                      ) : (
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          background: '#fee2e2',
                          color: '#991b1b',
                          border: '1px solid #fca5a5',
                          padding: '0.3rem 0.75rem',
                          borderRadius: '20px',
                          fontSize: '0.8rem',
                          fontWeight: 700
                        }}>
                          <AlertCircle size={14} />
                          Missed Class
                        </span>
                      )}
                    </div>

                    {/* Quick Access to Class Material */}
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      {lesson && (
                        <button
                          onClick={() => setProjectorLesson(lesson)}
                          className={styles.actionBtn}
                        >
                          <Tv size={14} />
                          Review Slides
                        </button>
                      )}
                      <Link
                        href="/dashboard/curriculum"
                        className={styles.actionBtn}
                      >
                        <BookOpen size={14} />
                        View Notes &amp; Code
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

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
