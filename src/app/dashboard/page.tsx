"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, doc } from "firebase/firestore";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import styles from "./overview.module.css";
import {
  Zap,
  CheckSquare,
  Calendar,
  Package,
  Trophy,
  Cpu,
  DollarSign,
  AlertTriangle,
  Activity,
  Shield,
  User as UserIcon,
  ArrowUpRight,
  Clock,
  BookOpen,
  Wrench,
  Bell,
  MessageSquare,
} from "lucide-react";
import {
  normalizeTask,
  normalizeCheckout,
  normalizeInventoryItem,
  RelationalTask,
  RelationalCheckout,
  RelationalInventoryItem,
} from "@/lib/portalRelations";
import {
  ScheduledClassSession,
  calculateScheduleProgression,
  getMemberAttendanceRecord,
} from "@/lib/scheduleAttendance";
import { treasuryFetch } from "@/lib/treasuryClient";

export default function DashboardOverview() {
  const { user, role, userData } = useAuth();
  const isAdmin = role === "admin";
  const [viewMode, setViewMode] = useState<"command" | "member">(
    role === "admin" ? "command" : "member"
  );

  // Sync default viewMode once role loads
  useEffect(() => {
    if (role === "admin") {
      setViewMode("command");
    } else {
      setViewMode("member");
    }
  }, [role]);

  const [labStatus, setLabStatus] = useState<"Open" | "Closed">("Closed");
  const [allTasks, setAllTasks] = useState<RelationalTask[]>([]);
  const [allCheckouts, setAllCheckouts] = useState<RelationalCheckout[]>([]);
  const [inventory, setInventory] = useState<RelationalInventoryItem[]>([]);
  const [competitions, setCompetitions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [treasuryOverview, setTreasuryOverview] = useState<{
    netBalanceBdt: number;
    pendingApprovals: number;
    unpaidDuesCount: number;
  } | null>(null);
  const [userNameByEmail, setUserNameByEmail] = useState<Record<string, string>>({});
  const [sessions, setSessions] = useState<ScheduledClassSession[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;

    const unsubNotifs = onSnapshot(
      collection(db, "notifications"),
      (snap) => {
        const userEmail = (user.email || "").toLowerCase().trim();
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const myItems = items.filter((n: any) => {
          const target = String(n.recipientEmail || "").toLowerCase().trim();
          return target === userEmail || target === "general";
        });
        setNotifications(myItems);
      },
      () => {}
    );

    return () => unsubNotifs();
  }, [user]);

  useEffect(() => {
    if (!user) return;

    // 1. Lab Status
    const unsubLab = onSnapshot(
      doc(db, "settings", "labStatus"),
      (docSnap) => {
        if (docSnap.exists()) {
          setLabStatus(docSnap.data().status);
        }
      },
      () => {}
    );

    // 2. Tasks (unified Supabase server API)
    treasuryFetch<{ tasks: any[] }>("/api/tasks")
      .then((res) => {
        if (!cancelled) {
          setAllTasks((res.tasks || []).map((t) => normalizeTask(t)));
        }
      })
      .catch(() => {});

    // 3. Hardware Checkouts
    const unsubCheckouts = onSnapshot(
      collection(db, "checkouts"),
      (snap) => {
        setAllCheckouts(snap.docs.map((d) => normalizeCheckout({ id: d.id, ...d.data() })));
      },
      () => {}
    );

    // 4. Inventory
    const unsubInventory = onSnapshot(
      collection(db, "inventory"),
      (snap) => {
        setInventory(snap.docs.map((d) => normalizeInventoryItem({ id: d.id, ...d.data() })));
      },
      () => {}
    );

    // 5. Competitions
    const unsubComps = onSnapshot(
      collection(db, "competitions"),
      (snap) => {
        setCompetitions(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );

    // 6. Treasury Overview (Supabase primary for Admins, Firestore fallback if unavailable)
    let cancelled = false;
    if (isAdmin) {
      treasuryFetch("/api/treasury/overview")
        .then((res) => {
          if (!cancelled && res?.summary) {
            setTreasuryOverview({
              netBalanceBdt: Number(res.summary.netBalanceBdt || 0),
              pendingApprovals: Number(res.summary.totalPendingApprovals || 0),
              unpaidDuesCount: Number(res.summary.unpaidDuesCount || 0),
            });
          }
        })
        .catch(() => {});
    }

    const unsubUsers = isAdmin
      ? onSnapshot(
          collection(db, "users"),
          (snap) => {
            const map: Record<string, string> = {};
            snap.docs.forEach((d) => {
              const u = d.data();
              if (u.email && u.name) {
                map[String(u.email).toLowerCase().trim()] = String(u.name).trim();
              }
            });
            setUserNameByEmail(map);
          },
          () => {}
        )
      : () => {};

    // Legacy Firestore listeners gated strictly by admin (matches hardened firestore.rules)
    const unsubPayments = isAdmin
      ? onSnapshot(
          collection(db, "payments"),
          (snap) => {
            setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          },
          () => {}
        )
      : () => {};

    // 7. Treasury Expenses
    const unsubExpenses = isAdmin
      ? onSnapshot(
          collection(db, "treasury_expenses"),
          (snap) => {
            setExpenses(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          },
          () => {}
        )
      : () => {};

    // 8. Class Sessions
    const unsubSessions = onSnapshot(
      collection(db, "sessions"),
      (snap) => {
        const list: ScheduledClassSession[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            lessonId: data.lessonId || "",
            lessonCode: data.lessonCode || "CLASS",
            title: data.title || "Robotics Session",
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
                : undefined,
          };
        });
        setSessions(list);
      },
      () => {}
    );

    return () => {
      cancelled = true;
      unsubLab();
      unsubCheckouts();
      unsubInventory();
      unsubComps();
      unsubUsers();
      unsubPayments();
      unsubExpenses();
      unsubSessions();
    };
  }, [user, isAdmin]);

  const attendanceCount = useMemo(() => {
    if (!user) return 0;
    return getMemberAttendanceRecord(sessions, user.uid, user.email || undefined).attendedCount;
  }, [sessions, user]);

  // Derived Member Data
  const myTasks = useMemo(
    () =>
      allTasks.filter((t) => {
        if (!user?.email) return false;
        const uEmail = user.email.toLowerCase();
        if (t.assignedTo === "GENERAL") return true;
        if (t.assignedTo?.toLowerCase() === uEmail) return true;
        if (
          t.assignedToEmails?.some(
            (e) => e.toLowerCase() === uEmail || e === "GENERAL"
          )
        ) {
          return true;
        }
        if (typeof t.assignedTo === "string" && t.assignedTo.toLowerCase().includes(uEmail)) {
          return true;
        }
        return false;
      }),
    [allTasks, user]
  );
  const myActiveTasks = useMemo(
    () => myTasks.filter((t) => t.stage !== "completed"),
    [myTasks]
  );
  const myCompletedTasksCount = useMemo(
    () => myTasks.filter((t) => t.stage === "completed").length,
    [myTasks]
  );
  const myCheckouts = useMemo(
    () =>
      allCheckouts.filter(
        (c) => c.checkedOutBy === user?.email || c.userId === user?.uid
      ),
    [allCheckouts, user]
  );
  const myOverdueCheckouts = useMemo(
    () => myCheckouts.filter((c) => c.isOverdue),
    [myCheckouts]
  );
  const myPendingPayments = useMemo(
    () =>
      payments.filter(
        (p) => p.userId === user?.uid && p.status === "pending_verification"
      ).length,
    [payments, user]
  );
  const unreadTaskNotifs = useMemo(
    () => notifications.filter((n) => !n.read && (n.type?.startsWith("task_") || n.type === "general_broadcast")),
    [notifications]
  );

  // Schedule Progression
  const progression = useMemo(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const currentSessions = sessions.filter((session) => {
      if (session.status !== "upcoming") return true;
      const sessionDay = session.date.slice(0, 10);
      return !/^\d{4}-\d{2}-\d{2}$/.test(sessionDay) || sessionDay >= today;
    });
    return calculateScheduleProgression(currentSessions);
  }, [sessions]);

  // Admin KPI Calculations
  const overdueTotalCount = useMemo(
    () => allCheckouts.filter((c) => c.isOverdue).length,
    [allCheckouts]
  );
  const lowStockItems = useMemo(
    () => inventory.filter((i) => i.quantity <= i.minThreshold),
    [inventory]
  );

  const upcomingCompetitions = useMemo(() => {
    return competitions
      .filter((c) => c.status === "Upcoming" || c.status === "Ongoing")
      .sort(
        (a, b) =>
          new Date(a.date || "2099-01-01").getTime() -
          new Date(b.date || "2099-01-01").getTime()
      );
  }, [competitions]);

  const nextCompetition = upcomingCompetitions[0] || null;
  const daysToNextComp = useMemo(() => {
    if (!nextCompetition?.date) return null;
    const diff =
      new Date(nextCompetition.date).getTime() - new Date().getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }, [nextCompetition]);

  // Treasury Balance Calculation
  const verifiedIncome = useMemo(() => {
    const memberFees = payments
      .filter((p) => p.status === "verified")
      .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    const inflows = expenses
      .filter((e) => (e.type === "income" || e.entryType === "income") && (e.status === "approved" || e.status === "verified"))
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
    return memberFees + inflows;
  }, [payments, expenses]);

  const approvedOutflow = useMemo(() => {
    return expenses
      .filter((e) => e.type !== "income" && e.entryType !== "income" && (e.status === "approved" || e.status === "verified"))
      .reduce((acc, e) => acc + (Number(e.amount) || 0), 0);
  }, [expenses]);

  const netTreasuryBalance = treasuryOverview
    ? treasuryOverview.netBalanceBdt
    : verifiedIncome - approvedOutflow;
  const pendingFinanceApprovals = treasuryOverview
    ? treasuryOverview.pendingApprovals
    : payments.filter((p) => p.status === "pending_verification").length +
      expenses.filter((e) => e.status === "pending" || e.status === "pending_approval").length;

  // Unified Real-Time Activity Stream (Admin)
  const activityStream = useMemo(() => {
    const events: Array<{
      id: string;
      type: "task" | "checkout" | "finance" | "session";
      title: string;
      subtitle: string;
      tag: string;
      color: string;
    }> = [];

    allCheckouts.slice(0, 4).forEach((c) => {
      events.push({
        id: `chk_${c.id}`,
        type: "checkout",
        title: `${c.userName} checked out ${c.quantity}x ${c.partName}`,
        subtitle: c.competitionName
          ? `Linked to Competition: ${c.competitionName}`
          : c.notes || "Hardware Lab Requisition",
        tag: c.isOverdue ? "OVERDUE" : "LAB GEAR",
        color: c.isOverdue ? "#a53d33" : "#9c6f18",
      });
    });

    allTasks.slice(0, 4).forEach((t) => {
      const assignedLabels =
        t.assignedTo === "GENERAL"
          ? "All Members"
          : String(t.assignedTo || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .map((em) => userNameByEmail[em.toLowerCase()] || em)
              .join(", ");
      events.push({
        id: `tsk_${t.id}`,
        type: "task",
        title: `Task: ${t.title}`,
        subtitle: `Assigned to ${assignedLabels}${t.competitionName ? ` • ${t.competitionName}` : ""}`,
        tag: t.stage.toUpperCase().replace("_", " "),
        color: t.stage === "completed" ? "#477455" : "#70263a",
      });
    });

    payments.slice(0, 3).forEach((p) => {
      events.push({
        id: `pay_${p.id}`,
        type: "finance",
        title: p.status === "verified" ? "Member payment verified" : "Member payment needs review",
        subtitle: `${p.type || "Member payment"} · ${p.method || "Manual entry"}`,
        tag: p.status === "verified" ? "VERIFIED" : "PENDING",
        color: p.status === "verified" ? "#477455" : "#9c6f18",
      });
    });

    return events.slice(0, 8);
  }, [allCheckouts, allTasks, payments, userNameByEmail]);

  // Dedication Score Calculation
  let score = attendanceCount * 10 + myCompletedTasksCount * 15;
  if (score < 0) score = 0;

  let scoreGrade = "Getting started";
  let scoreColor = "#9c6f18";
  if (score >= 50) {
    scoreGrade = "Solid Contributor";
    scoreColor = "#9c6f18";
  }
  if (score >= 100) {
    scoreGrade = "Top Innovator";
    scoreColor = "#477455";
  }

  return (
    <div className={styles.container}>
      {/* Top Header + Admin/Member View Switcher */}
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>
            {isAdmin && viewMode === "command"
              ? "Team overview"
              : `Welcome back, ${userData?.name || "Innovator"}!`}
          </h1>
          <p className={styles.subtitle}>
            {isAdmin && viewMode === "command"
              ? "A clear view of today’s priorities across the lab and team."
              : "Your learning, builds, and lab essentials in one place."}
          </p>
        </div>

        {isAdmin && (
          <div className={styles.modeSwitcher}>
            <button
              onClick={() => setViewMode("command")}
              className={`${styles.modeBtn} ${
                viewMode === "command" ? styles.modeBtnActive : ""
              }`}
            >
              <Shield size={14} />
              Admin overview
            </button>
            <button
              onClick={() => setViewMode("member")}
              className={`${styles.modeBtn} ${
                viewMode === "member" ? styles.modeBtnActive : ""
              }`}
            >
              <UserIcon size={14} />
              My member view
            </button>
          </div>
        )}
      </div>

      {/* Omnichannel Messaging & AI Control Quick Launch Banner (ADMIN ONLY) */}
      {isAdmin && viewMode === "command" && (
        <Link href="/dashboard/messages" className={styles.adminMessageLink}>
          <span className={styles.adminMessageIcon}><MessageSquare size={17} aria-hidden="true" /></span>
          <span><strong>Team messages</strong><small>Review conversations and confirmed task handoffs.</small></span>
          <span className={styles.adminMessageAction}>Open messages <ArrowUpRight size={15} aria-hidden="true" /></span>
        </Link>
      )}

      {/* =====================================================================
          VIEW 1: ADMIN COMMAND DASHBOARD
          ===================================================================== */}
      {isAdmin && viewMode === "command" && (
        <>
          {/* 4 Core KPI Metric Tiles */}
          <div className={styles.kpiGrid}>
            {/* Tile 1: Active Lab Checkouts */}
            <div className={styles.kpiTile}>
              <div>
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiTitle}>Active Lab Checkouts</span>
                  <Cpu size={18} color="#70263a" />
                </div>
                <div className={styles.kpiValue}>{allCheckouts.length}</div>
              </div>
              <div className={styles.kpiMeta}>
                <span
                  style={{
                    color: overdueTotalCount > 0 ? "#a53d33" : "#477455",
                    fontWeight: 700,
                  }}
                >
                  {overdueTotalCount > 0
                    ? `${overdueTotalCount} overdue return${overdueTotalCount === 1 ? "" : "s"}`
                    : "All on schedule"}
                </span>
                <Link
                  href="/dashboard/checkout"
                  style={{ color: "#9c6f18", fontWeight: 700 }}
                >
                  Track &rarr;
                </Link>
              </div>
            </div>

            {/* Tile 2: Upcoming Competition Countdown */}
            <div className={styles.kpiTile}>
              <div>
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiTitle}>Competition Countdown</span>
                  <Trophy size={18} color="#9c6f18" />
                </div>
                <div className={styles.kpiValue}>
                  {daysToNextComp !== null
                    ? `${daysToNextComp} Days`
                    : `${upcomingCompetitions.length} Active`}
                </div>
              </div>
              <div className={styles.kpiMeta}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {nextCompetition
                    ? nextCompetition.name
                    : "Launch next tournament"}
                </span>
                <Link
                  href="/dashboard/admin/competitions"
                  style={{ color: "#9c6f18", fontWeight: 700 }}
                >
                  Command &rarr;
                </Link>
              </div>
            </div>

            {/* Tile 3: Treasury Balance */}
            <div className={styles.kpiTile}>
              <div>
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiTitle}>Net Treasury Balance</span>
                  <DollarSign size={18} color="#70263a" />
                </div>
                <div
                  className={styles.kpiValue}
                  style={{
                    color: netTreasuryBalance >= 0 ? "#10B981" : "#EF4444",
                  }}
                >
                  <span style={{ marginRight: '0.2rem' }}>৳</span>{netTreasuryBalance.toLocaleString()}
                </div>
              </div>
              <div className={styles.kpiMeta}>
                <span>
                  {pendingFinanceApprovals > 0
                    ? `${pendingFinanceApprovals} pending verification`
                    : "All claims reviewed"}
                </span>
                <Link
                  href="/dashboard/admin/finance"
                  style={{ color: "#9c6f18", fontWeight: 700 }}
                >
                  Ledger &rarr;
                </Link>
              </div>
            </div>

            {/* Tile 4: Classroom & Attendance Progression */}
            <div className={styles.kpiTile}>
              <div>
                <div className={styles.kpiHeader}>
                  <span className={styles.kpiTitle}>Academy Progression</span>
                  <Calendar size={18} color="#A855F7" />
                </div>
                <div className={styles.kpiValue}>
                  {progression.completedSessions.length} / 38
                </div>
              </div>
              <div className={styles.kpiMeta}>
                <span
                  style={{
                    color: progression.activeSession ? "#477455" : "#6f665e",
                    fontWeight: 700,
                  }}
                >
                  {progression.activeSession
                    ? `Live now · ${progression.activeSession.lessonCode}`
                    : `Next: ${progression.suggestedNextLesson.code}`}
                </span>
                <Link
                  href={progression.activeSession ? "/dashboard/admin/attendance" : "/dashboard/admin/curriculum"}
                  style={{ color: "#9c6f18", fontWeight: 700 }}
                >
                  {progression.activeSession ? "Take Attendance →" : "Academy →"}
                </Link>
              </div>
            </div>
          </div>

          {/* Two-Column Split: Live Activity Stream & Stock Depletion / Alerts */}
          <div className={styles.commandSplit}>
            {/* Left: Real-Time Activity Stream */}
            <div className={styles.panelCard}>
              <div className={styles.panelHeader}>
                <div className={styles.panelTitle}>
                  <Activity size={18} color="#9c6f18" />
                  <span>Recent activity</span>
                </div>
                <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                  Latest updates
                </span>
              </div>

              {activityStream.length === 0 ? (
                <div style={{ padding: "2rem", textAlign: "center", color: "#6f665e" }}>
                  No recent activity recorded yet.
                </div>
              ) : (
                <div className={styles.streamList}>
                    {activityStream.slice(0, 4).map((ev) => (
                    <div key={ev.id} className={styles.streamItem}>
                      <div className={styles.streamLeft}>
                        <div
                          className={styles.streamDot}
                          style={{
                            background: `${ev.color}20`,
                            color: ev.color,
                          }}
                        >
                          {ev.type === "checkout" ? (
                            <Cpu size={16} />
                          ) : ev.type === "task" ? (
                            <CheckSquare size={16} />
                          ) : (
                            <DollarSign size={16} />
                          )}
                        </div>
                        <div>
                          <div className={styles.streamBodyTitle}>{ev.title}</div>
                          <div className={styles.streamBodySub}>{ev.subtitle}</div>
                        </div>
                      </div>
                      <span
                        className={styles.tagBadge}
                        style={{
                          background: `${ev.color}20`,
                          color: ev.color,
                          border: `1px solid ${ev.color}40`,
                        }}
                      >
                        {ev.tag}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Stock Depletion Warnings & Overdue Hardware Alerts */}
            <div className={styles.panelCard}>
              <div className={styles.panelHeader}>
                <div className={styles.panelTitle}>
                  <AlertTriangle size={18} color="#9c6f18" />
                  <span>Equipment alerts</span>
                </div>
                <Link
                  href="/dashboard/inventory"
                  style={{ fontSize: "0.78rem", color: "#9c6f18", fontWeight: 700 }}
                >
                  Manage Ledger &rarr;
                </Link>
              </div>

              <div className={styles.streamList}>
                {lowStockItems.length === 0 && overdueTotalCount === 0 ? (
                <div style={{ padding: "1.75rem", textAlign: "center", color: "#477455" }}>
                  All equipment is in good shape. No low stock or overdue returns.
                  </div>
                ) : (
                  <>
                    {lowStockItems.slice(0, 3).map((item) => (
                      <div key={item.id} className={styles.streamItem}>
                        <div>
                          <div className={styles.streamBodyTitle}>{item.name}</div>
                          <div className={styles.streamBodySub}>
                            Category: {item.category} • Min Threshold: {item.minThreshold}
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                          <span
                            className={styles.tagBadge}
                            style={{
                              background: "#f9ece9",
                              color: "#a53d33",
                              border: "1px solid #edc9c1",
                            }}
                          >
                            {item.quantity} left
                          </span>
                          <Link
                            href="/dashboard/inventory"
                            style={{
                              fontSize: "0.74rem",
                              color: "#9c6f18",
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Requisition &rarr;
                          </Link>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Member home: a short, role-aware daily briefing. */}
      {(!isAdmin || viewMode === "member") && (
        <section className={styles.memberHub} aria-label="Member home">
          {myOverdueCheckouts.length > 0 && (
            <div className={styles.hubAlert} role="status">
              <AlertTriangle size={18} aria-hidden="true" />
              <p>
                <strong>{myOverdueCheckouts.length} lab item{myOverdueCheckouts.length === 1 ? " is" : "s are"} overdue.</strong>{" "}
                {myOverdueCheckouts.map((item) => item.partName).join(", ")}
              </p>
              <Link href="/dashboard/checkout">Review items <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          )}

          {unreadTaskNotifs.length > 0 && (
            <Link href="/dashboard/tasks" className={styles.hubNotice}>
              <span className={styles.hubNoticeIcon}><Bell size={17} aria-hidden="true" /></span>
              <span><strong>{unreadTaskNotifs.length} new task update{unreadTaskNotifs.length === 1 ? "" : "s"}</strong><small>{unreadTaskNotifs[0]?.title || "Open your task board to see what changed."}</small></span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          )}

          <div className={styles.hubOverview}>
            <div className={styles.hubOverviewCopy}>
              <span className={styles.hubEyebrow}>YOUR ROBOBEE WEEK</span>
              <h2>Small steps make real robots.</h2>
              <p>Here’s what’s moving in your learning and builds.</p>
            </div>
            <div className={styles.hubScore} aria-label={`${score} innovator experience points`}>
              <span className={styles.hubScoreValue}>{score}</span>
              <span className={styles.hubScoreLabel}>XP · {scoreGrade}</span>
            </div>
            <div className={styles.hubStats}>
              <div><strong>{myActiveTasks.length}</strong><span>active tasks</span></div>
              <div><strong>{attendanceCount}</strong><span>classes attended</span></div>
              <div><strong>{myCheckouts.length}</strong><span>lab items out</span></div>
              <div><strong>{myPendingPayments > 0 ? `${myPendingPayments} pending` : "Clear"}</strong><span>dues</span></div>
            </div>
          </div>

          <div className={styles.hubFocusGrid}>
            <article className={`${styles.hubPanel} ${styles.hubClassPanel}`}>
              <div className={styles.hubPanelTop}>
                <span className={styles.hubEyebrow}>NEXT UP</span>
                {progression.activeSession && <span className={styles.hubLive}><i /> Live now</span>}
              </div>
              {progression.activeSession ? (
                <>
                  <h3>{progression.activeSession.title}</h3>
                  <p>{progression.activeSession.lessonCode} · {progression.activeSession.location}</p>
                  <Link href="/dashboard/attendance" className={styles.hubPrimaryLink}>Open class <ArrowUpRight size={16} aria-hidden="true" /></Link>
                </>
              ) : progression.nextSession ? (
                <>
                  <h3>{progression.nextSession.title}</h3>
                  <p>{progression.nextSession.date} · {progression.nextSession.time || "15:30"}</p>
                  <Link href="/dashboard/attendance" className={styles.hubPrimaryLink}>See schedule <ArrowUpRight size={16} aria-hidden="true" /></Link>
                </>
              ) : (
                <>
                  <h3>{progression.suggestedNextLesson.title}</h3>
                  <p>{progression.suggestedNextLesson.code} · Pick up where your track left off.</p>
                  <Link href="/dashboard/curriculum" className={styles.hubPrimaryLink}>Continue learning <ArrowUpRight size={16} aria-hidden="true" /></Link>
                </>
              )}
            </article>

            <article className={styles.hubPanel}>
              <div className={styles.hubPanelTop}>
                <span className={styles.hubEyebrow}>YOUR BUILD QUEUE</span>
                <Link href="/dashboard/tasks" className={styles.hubTextLink}>All tasks <ArrowUpRight size={14} aria-hidden="true" /></Link>
              </div>
              {myActiveTasks.length ? (
                <ul className={styles.hubTaskList}>
                  {myActiveTasks.slice(0, 2).map((task) => (
                    <li key={task.id}>
                      <span className={styles.hubTaskMark}><CheckSquare size={15} aria-hidden="true" /></span>
                      <span className={styles.hubTaskCopy}><strong>{task.title}</strong><small>{task.dueDate ? `Due ${task.dueDate}` : task.competitionName || "Team project"}</small></span>
                      <span className={styles.hubPriority}>{task.priority}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={styles.hubEmpty}><span className={styles.hubTaskMark}><CheckSquare size={15} aria-hidden="true" /></span><span><strong>Clear runway</strong><small>No active tasks assigned right now.</small></span></div>
              )}
            </article>
          </div>

          <div className={styles.hubDestinations}>
            <div className={styles.hubSectionHeading}><h3>Go to</h3><span>The tools you use most</span></div>
            <div className={styles.hubDestinationGrid}>
              <Link href="/dashboard/tasks" className={styles.hubDestination}><span className={styles.hubDestinationIcon}><CheckSquare size={19} aria-hidden="true" /></span><span><strong>Tasks &amp; sprints</strong><small>{myActiveTasks.length ? `${myActiveTasks.length} active` : "Build progress"}</small></span><ArrowUpRight size={15} aria-hidden="true" /></Link>
              <Link href="/dashboard/curriculum" className={styles.hubDestination}><span className={styles.hubDestinationIcon}><BookOpen size={19} aria-hidden="true" /></span><span><strong>Classes &amp; learning</strong><small>Lessons and resources</small></span><ArrowUpRight size={15} aria-hidden="true" /></Link>
              <Link href="/dashboard/checkout" className={styles.hubDestination}><span className={styles.hubDestinationIcon}><Cpu size={19} aria-hidden="true" /></span><span><strong>Lab equipment</strong><small>{myCheckouts.length ? `${myCheckouts.length} item${myCheckouts.length === 1 ? "" : "s"} with you` : "Request or return gear"}</small></span><ArrowUpRight size={15} aria-hidden="true" /></Link>
              <Link href="/dashboard/competitions" className={styles.hubDestination}><span className={styles.hubDestinationIcon}><Trophy size={19} aria-hidden="true" /></span><span><strong>Competitions</strong><small>Events and team rosters</small></span><ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
            <div className={styles.hubMoreLinks}>
              <Link href="/dashboard/attendance"><Calendar size={15} aria-hidden="true" /> Schedule</Link>
              <Link href="/dashboard/finance"><DollarSign size={15} aria-hidden="true" /> Dues &amp; expenses</Link>
              <span className={styles.hubLabStatus}><i className={labStatus === "Open" ? styles.hubStatusOpen : ""} /> Lab {labStatus.toLowerCase()}</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
