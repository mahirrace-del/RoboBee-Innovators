"use client";

import { useEffect, useState, useMemo, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { getUserRoleBadge } from "@/lib/permissions";
import { CURRICULUM_COURSES, type CourseTrackId } from "@/lib/curriculumData";
import { computeProfileDiffs, type ProfileChangeRequestDoc } from "@/lib/profileChangeTypes";
import {
  buildMemberWelcomeMessage,
  buildWhatsAppDeepLink,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_PORTAL_URL,
  WELCOME_SCHEDULE_STORAGE_KEY,
} from "@/lib/welcomeMessage";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  formatBdt,
  formatMonthShort,
  getBillingStartMonthOptions,
  getDefaultBillingStartMonth,
  type BillingMatrixRow,
  type ExpenseClaim,
  type PaymentSubmission,
} from "@/lib/treasuryTypes";
import { MemberCommandDrawer, type MemberDrawerTab } from "@/components/members/MemberCommandDrawer";
import { CreateMemberModal } from "@/components/members/CreateMemberModal";
import { ResetPasswordModal } from "@/components/members/ResetPasswordModal";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import styles from "@/components/treasury/treasury-ui.module.css";
import {
  Users,
  UserPlus,
  Inbox,
  UserCog,
  Search,
  Copy,
  Check,
  ExternalLink,
  Ban,
  CheckCircle2,
  Cpu,
  Wallet,
  RefreshCw,
  CreditCard,
} from "lucide-react";

type HubTab = "members" | "inbox" | "recruitment" | "profile_requests";

interface MergedApp {
  key: string;
  recruitmentId?: string;
  userId?: string;
  name: string;
  email: string;
  phone: string;
  classLevel?: string;
  institution?: string;
  skills?: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  submittedAt?: string;
}

function MembersHubContent() {
  const { role, canManage, user: currentUser } = useAuth();
  const canAccess = role === "admin" || canManage("manage_members");
  const canFinance = role === "admin" || canManage("manage_finance");
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<HubTab>(() => {
    const t = searchParams.get("tab");
    if (t === "recruitment" || t === "profile_requests" || t === "inbox") return t;
    return "members";
  });

  const [fsUsers, setFsUsers] = useState<any[]>([]);
  const [recruitmentDocs, setRecruitmentDocs] = useState<any[]>([]);
  const [profileRequests, setProfileRequests] = useState<ProfileChangeRequestDoc[]>([]);
  const [matrixRows, setMatrixRows] = useState<BillingMatrixRow[]>([]);
  const [pendingSubs, setPendingSubs] = useState<PaymentSubmission[]>([]);
  const [pendingClaims, setPendingClaims] = useState<ExpenseClaim[]>([]);
  const [treasuryError, setTreasuryError] = useState("");
  const [loadingMatrix, setLoadingMatrix] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [memberFilter, setMemberFilter] = useState<"all" | "unpaid" | "staff" | "paused">("all");
  const [appFilter, setAppFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [reqFilter, setReqFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [appCoursesMap, setAppCoursesMap] = useState<Record<string, CourseTrackId[]>>({});
  const [appStartMonthMap, setAppStartMonthMap] = useState<Record<string, string>>({});
  const startMonthOptions = useMemo(() => getBillingStartMonthOptions(), []);
  const defaultStartMonth = useMemo(() => getDefaultBillingStartMonth(), []);

  // Drawers & Modals
  const [drawerMember, setDrawerMember] = useState<{ uid: string; tab: MemberDrawerTab } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetMember, setResetMember] = useState<any | null>(null);
  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);

  // Welcome banner after approval
  const [classSchedule, setClassSchedule] = useState(DEFAULT_CLASS_SCHEDULE);
  const [welcomeBanner, setWelcomeBanner] = useState<{ name: string; message: string; phone: string } | null>(null);
  const [copiedWelcome, setCopiedWelcome] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(WELCOME_SCHEDULE_STORAGE_KEY);
      if (saved && saved.trim()) setClassSchedule(saved);
    }
  }, []);

  // Firestore real-time listeners (strictly real documents — NO synthetic duplicate admin row!)
  useEffect(() => {
    if (!canAccess) return;

    const unsubUsers = onSnapshot(collection(db, "users"), (snap) => {
      setFsUsers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });

    const unsubRec = onSnapshot(collection(db, "recruitment"), (snap) => {
      setRecruitmentDocs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });

    const unsubProf = onSnapshot(
      collection(db, "profile_change_requests"),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as ProfileChangeRequestDoc))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setProfileRequests(list);
      },
      () => {}
    );

    return () => {
      unsubUsers();
      unsubRec();
      unsubProf();
    };
  }, [canAccess]);

  // Connected Supabase Billing + Attendance + Gear + Pending Approvals
  const loadConnectedData = useCallback(async () => {
    if (!canAccess) return;
    setLoadingMatrix(true);
    setTreasuryError("");
    try {
      const [mx, subs, cl] = await Promise.all([
        treasuryFetch<{ rows: BillingMatrixRow[] }>("/api/treasury/billing-matrix?months=3"),
        canFinance
          ? treasuryFetch<{ submissions: PaymentSubmission[] }>("/api/treasury/submissions?status=pending").catch(() => ({ submissions: [] }))
          : Promise.resolve({ submissions: [] }),
        canFinance
          ? treasuryFetch<{ claims: ExpenseClaim[] }>("/api/treasury/claims?scope=all&status=pending").catch(() => ({ claims: [] }))
          : Promise.resolve({ claims: [] }),
      ]);
      setMatrixRows(mx.rows || []);
      setPendingSubs(subs.submissions || []);
      setPendingClaims(cl.claims || []);
    } catch (err: any) {
      setTreasuryError(err?.message || "Billing metrics temporarily unavailable.");
    } finally {
      setLoadingMatrix(false);
    }
  }, [canAccess, canFinance]);

  useEffect(() => {
    loadConnectedData();
  }, [loadConnectedData]);

  const matrixByUid = useMemo(() => new Map(matrixRows.map((r) => [r.uid, r])), [matrixRows]);

  const activeMembers = useMemo(() => {
    return fsUsers
      .filter((u) => u.role === "member" || u.role === "admin")
      .sort((a, b) => {
        if (a.role === "admin" && b.role !== "admin") return -1;
        if (a.role !== "admin" && b.role === "admin") return 1;
        return String(a.name || a.email || "").localeCompare(String(b.name || b.email || ""));
      });
  }, [fsUsers]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMembers.filter((m) => {
      const mx = matrixByUid.get(m.id);
      if (memberFilter === "unpaid" && !(mx && mx.totalDueBdt > 0)) return false;
      if (memberFilter === "staff" && m.role !== "admin" && (!Array.isArray(m.permissions) || m.permissions.length === 0)) return false;
      if (memberFilter === "paused" && !m.accessPaused) return false;
      if (!q) return true;
      return [m.name, m.email, m.username, m.phone, m.memberCode, m.institution, m.classLevel]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [activeMembers, matrixByUid, search, memberFilter]);

  // Merge recruitment docs + orphaned pending/declined user docs
  const mergedApps = useMemo<MergedApp[]>(() => {
    const byUid = new Map(fsUsers.map((u) => [u.id, u]));
    const byEmail = new Map(
      fsUsers.filter((u) => u.email).map((u) => [String(u.email).toLowerCase().trim(), u])
    );
    const seenUids = new Set<string>();
    const seenEmails = new Set<string>();
    const list: MergedApp[] = [];

    recruitmentDocs.forEach((r) => {
      const email = String(r.email || "").toLowerCase().trim();
      const matched = (r.uid && byUid.get(r.uid)) || (email && byEmail.get(email)) || null;
      const uid = matched?.id || r.uid;
      if (uid) seenUids.add(uid);
      if (email) seenEmails.add(email);
      const uRole = matched?.role;
      const status: MergedApp["status"] =
        uRole === "member" || uRole === "admin"
          ? "approved"
          : uRole === "declined"
          ? "rejected"
          : r.status === "approved" || r.status === "rejected"
          ? r.status
          : "pending";
      list.push({
        key: `rec_${r.id}`,
        recruitmentId: r.id,
        userId: uid,
        name: r.name || matched?.name || "Applicant",
        email: r.email || matched?.email || "",
        phone: r.phone || matched?.phone || "",
        classLevel: r.classLevel || matched?.classLevel,
        institution: r.institution || matched?.institution,
        skills: r.skills,
        reason: r.reason,
        status,
        submittedAt: r.submittedAt || matched?.joinedAt || matched?.createdAt,
      });
    });

    fsUsers.forEach((u) => {
      const email = String(u.email || "").toLowerCase().trim();
      if (u.role !== "pending" && u.role !== "declined") return;
      if (seenUids.has(u.id) || (email && seenEmails.has(email))) return;
      list.push({
        key: `usr_${u.id}`,
        userId: u.id,
        name: u.name || "Applicant",
        email: u.email || "",
        phone: u.phone || "",
        classLevel: u.classLevel,
        institution: u.institution,
        skills: u.skills,
        reason: u.reason,
        status: u.role === "declined" ? "rejected" : "pending",
        submittedAt: u.joinedAt || u.createdAt,
      });
    });

    list.sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());
    return list;
  }, [fsUsers, recruitmentDocs]);

  const pendingApps = useMemo(() => mergedApps.filter((a) => a.status === "pending"), [mergedApps]);
  const pendingProfileReqs = useMemo(() => profileRequests.filter((r) => r.status === "pending"), [profileRequests]);

  const totalInboxCount = pendingApps.length + pendingProfileReqs.length + pendingSubs.length + pendingClaims.length;

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedApps.filter((a) => {
      if (appFilter !== "all" && a.status !== appFilter) return false;
      if (!q) return true;
      return [a.name, a.email, a.phone, a.institution].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    });
  }, [mergedApps, appFilter, search]);

  const filteredProfileReqs = useMemo(() => {
    return profileRequests.filter((r) => (reqFilter === "all" ? true : r.status === reqFilter));
  }, [profileRequests, reqFilter]);

  const handleReviewApp = async (app: MergedApp, decision: "approved" | "rejected") => {
    setBusyKey(app.key);
    setError("");
    try {
      const courses = appCoursesMap[app.key] || ["junior_explorers"];
      const nowIso = new Date().toISOString();

      if (app.recruitmentId) {
        await updateDoc(doc(db, "recruitment", app.recruitmentId), {
          status: decision,
          reviewedAt: nowIso,
          reviewedBy: currentUser?.email || "Admin",
        });
      }

      if (app.userId) {
        await setDoc(
          doc(db, "users", app.userId),
          {
            role: decision === "approved" ? "member" : "declined",
            ...(decision === "approved"
              ? { allowedCourses: courses, approvedAt: nowIso, rolePreset: "member", accessPaused: false }
              : {}),
            updatedAt: nowIso,
          },
          { merge: true }
        );

        if (decision === "approved") {
          const billingStartMonth = appStartMonthMap[app.key] || defaultStartMonth;
          await treasuryFetch("/api/treasury/billing-matrix", {
            method: "POST",
            body: JSON.stringify({
              action: "init_member",
              memberUid: app.userId,
              name: app.name,
              email: app.email,
              role: "member",
              billingStartMonth,
              sendWelcomeNotification: true,
            }),
          }).catch(() => {});
        }
      }

      if (decision === "approved") {
        const portalUrl =
          typeof window !== "undefined" ? `${window.location.origin}/portal` : DEFAULT_PORTAL_URL;
        const msg = buildMemberWelcomeMessage({
          name: app.name,
          email: app.email,
          classSchedule: classSchedule.trim() || DEFAULT_CLASS_SCHEDULE,
          portalUrl,
        });
        setWelcomeBanner({ name: app.name, message: msg, phone: app.phone });
        flashToast(
          `Approved ${app.name} (monthly fee starts ${formatMonthShort(appStartMonthMap[app.key] || defaultStartMonth)}) & sent welcome notification!`
        );
        await loadConnectedData();
      } else {
        flashToast(`Declined application for ${app.name}.`);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to update application.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewProfileReq = async (requestId: string, action: "approve" | "reject") => {
    if (!currentUser) return;
    setBusyKey(requestId);
    setError("");
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch("/api/profile-change-requests/review", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId, action }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Failed to review profile change request.");
        return;
      }
      flashToast(`Profile change request ${action === "approve" ? "approved" : "declined"}.`);
      await loadConnectedData();
    } catch (err: any) {
      setError(err?.message || "Failed to review profile request.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleReviewSubmission = async (subId: string, action: "approve" | "reject") => {
    setBusyKey(subId);
    try {
      await treasuryFetch(`/api/treasury/submissions/${subId}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      flashToast(action === "approve" ? "Payment verified & posted to ledger!" : "Payment declined.");
      await loadConnectedData();
    } catch (err: any) {
      setError(err?.message || "Failed to review payment.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteUser = async (uid: string, name: string) => {
    if (!confirm(`Permanently remove ${name}'s portal profile?`)) return;
    try {
      await deleteDoc(doc(db, "users", uid));
      flashToast(`Removed ${name} from portal directory.`);
      await loadConnectedData();
    } catch (err: any) {
      setError(err?.message || "Failed to remove user.");
    }
  };

  if (!canAccess) {
    return (
      <div className={styles.page}>
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          Access restricted. Member Management or Administrator privileges required.
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>Members &amp; Access</h1>
          <p className={styles.subtitle}>
            One connected hub for members, course unlocks, access pause, billing status, recruitment, and profile reviews.
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/dashboard/admin/id-cards" className={styles.goldBtn} style={{ textDecoration: "none" }}>
            <CreditCard size={15} /> ID Card Studio
          </Link>
          <button type="button" className={styles.secondaryBtn} onClick={loadConnectedData} disabled={loadingMatrix}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className={styles.primaryBtn} onClick={() => setCreateOpen(true)}>
            <UserPlus size={15} /> Create Member
          </button>
        </div>
      </div>

      {/* Unified Tabs */}
      <div className={styles.tabBar}>
        <button type="button" className={`${styles.tabBtn} ${tab === "members" ? styles.tabBtnActive : ""}`} onClick={() => setTab("members")}>
          <Users size={15} /> Active Team
          <span className={styles.tabCount}>{activeMembers.length}</span>
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "inbox" ? styles.tabBtnActive : ""}`} onClick={() => setTab("inbox")}>
          <Inbox size={15} /> Action Inbox
          {totalInboxCount > 0 && (
            <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{totalInboxCount}</span>
          )}
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "recruitment" ? styles.tabBtnActive : ""}`} onClick={() => setTab("recruitment")}>
          <UserPlus size={15} /> Recruitment
          <span className={styles.tabCount}>{mergedApps.length}</span>
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "profile_requests" ? styles.tabBtnActive : ""}`} onClick={() => setTab("profile_requests")}>
          <UserCog size={15} /> Profile Reviews
          {pendingProfileReqs.length > 0 && (
            <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{pendingProfileReqs.length}</span>
          )}
        </button>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}
      {treasuryError && <div className={styles.noticeBanner}>{treasuryError}</div>}

      {welcomeBanner && (
        <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`} style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <strong>Ready-made welcome message for {welcomeBanner.name}</strong>
            <div style={{ display: "flex", gap: "0.45rem" }}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  navigator.clipboard.writeText(welcomeBanner.message);
                  setCopiedWelcome(true);
                  setTimeout(() => setCopiedWelcome(false), 2000);
                }}
              >
                {copiedWelcome ? <Check size={14} /> : <Copy size={14} />}
                {copiedWelcome ? "Copied" : "Copy"}
              </button>
              {welcomeBanner.phone && (
                <a
                  href={buildWhatsAppDeepLink(welcomeBanner.phone, welcomeBanner.message)}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.goldBtn}
                  style={{ textDecoration: "none" }}
                >
                  <ExternalLink size={14} /> WhatsApp
                </a>
              )}
              <button type="button" className={styles.secondaryBtn} onClick={() => setWelcomeBanner(null)}>Dismiss</button>
            </div>
          </div>
          <pre style={{ margin: 0, fontFamily: "inherit", fontSize: "0.8rem", whiteSpace: "pre-wrap", color: "#065f46" }}>
            {welcomeBanner.message}
          </pre>
        </div>
      )}

      {/* TAB 1: ACTIVE TEAM DIRECTORY */}
      {tab === "members" ? (
        <div className={styles.card}>
          <div className={styles.filterRow}>
            <div style={{ position: "relative", flex: "1 1 280px", maxWidth: 420 }}>
              <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "#8a7f74" }} />
              <input
                className={styles.input}
                style={{ paddingLeft: 34 }}
                placeholder="Search name, ID, email, school, or phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className={styles.tabBar}>
              {(["all", "unpaid", "staff", "paused"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`${styles.tabBtn} ${memberFilter === f ? styles.tabBtnActive : ""}`}
                  onClick={() => setMemberFilter(f)}
                >
                  {f === "all" ? "All" : f === "unpaid" ? "Unpaid Dues" : f === "staff" ? "Staff/Admin" : "Paused"}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Contact &amp; School</th>
                  <th>Access &amp; Tracks</th>
                  <th>Fee Status</th>
                  <th>Attendance</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((m) => {
                  const mx = matrixByUid.get(m.id);
                  const badge = getUserRoleBadge(m);
                  const isSelf = m.id === currentUser?.uid;
                  const tracks: string[] = Array.isArray(m.allowedCourses) ? m.allowedCourses : [];
                  const customCount = Array.isArray(m.unlockedClassIds) ? m.unlockedClassIds.length : 0;

                  return (
                    <tr key={m.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setDrawerMember({ uid: m.id, tab: "profile" })}
                          style={{ background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
                        >
                          <strong style={{ color: "#27211d", display: "block" }}>
                            {m.name || m.email || "Member"}{" "}
                            {isSelf && <span style={{ color: "#84243a", fontSize: "0.75rem" }}>(You)</span>}
                          </strong>
                          <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                            {[m.memberCode || null, m.username ? `@${m.username}` : null].filter(Boolean).join(" • ") || "—"}
                          </span>
                        </button>
                      </td>
                      <td>
                        <div style={{ fontSize: "0.84rem" }}>{m.email}</div>
                        <div style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                          {[m.phone || null, m.classLevel || null, m.institution || null].filter(Boolean).join(" • ") || "—"}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center" }}>
                          <span
                            className={styles.badge}
                            style={{ background: badge.background, color: badge.color, border: `1px solid ${badge.color}33` }}
                          >
                            {badge.label}
                          </span>
                          {m.role === "admin" ? (
                            <span className={`${styles.badge} ${styles.badgeBlue}`}>All Tracks</span>
                          ) : (
                            <>
                              {tracks.slice(0, 2).map((tid) => (
                                <span key={tid} className={`${styles.badge} ${styles.badgeGreen}`}>
                                  {CURRICULUM_COURSES.find((c) => c.id === tid)?.name.replace("Robotics ", "") || tid}
                                </span>
                              ))}
                              {m.unlockAllClasses && <span className={`${styles.badge} ${styles.badgeBlue}`}>All Classes</span>}
                              {!m.unlockAllClasses && customCount > 0 && (
                                <span className={`${styles.badge} ${styles.badgeGray}`}>+{customCount} Classes</span>
                              )}
                            </>
                          )}
                          {m.accessPaused && m.role !== "admin" && (
                            <span className={`${styles.badge} ${styles.badgeRed}`}>Paused</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setDrawerMember({ uid: m.id, tab: "billing" })}
                          style={{ background: "none", border: "none", padding: 0, cursor: "pointer" }}
                        >
                          {!mx ? (
                            <span className={`${styles.badge} ${styles.badgeGray}`}>—</span>
                          ) : mx.feeProfile.billing_status === "exempt" ? (
                            <span className={`${styles.badge} ${styles.badgeGray}`}>Exempt</span>
                          ) : mx.pendingSubmissionCount > 0 ? (
                            <span className={`${styles.badge} ${styles.badgeGold}`}>Verify {mx.pendingSubmissionCount}</span>
                          ) : mx.totalDueBdt > 0 ? (
                            <span className={`${styles.badge} ${styles.badgeRed}`}>Due {formatBdt(mx.totalDueBdt)}</span>
                          ) : (
                            <span className={`${styles.badge} ${styles.badgeGreen}`}>Paid</span>
                          )}
                        </button>
                      </td>
                      <td>
                        <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "#5a524b" }}>
                          {mx ? `${mx.attendancePct}%` : "—"}
                        </div>
                        {mx && mx.activeCheckoutsCount > 0 && (
                          <div style={{ fontSize: "0.72rem", color: mx.overdueCheckoutsCount > 0 ? "#b91c1c" : "#6f665e", display: "inline-flex", alignItems: "center", gap: 3 }}>
                            <Cpu size={11} /> {mx.activeCheckoutsCount} gear
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button
                            type="button"
                            className={styles.primaryBtn}
                            style={{ padding: "0.35rem 0.72rem", fontSize: "0.78rem" }}
                            onClick={() => setDrawerMember({ uid: m.id, tab: "profile" })}
                          >
                            Manage
                          </button>
                          {!isSelf && role === "admin" && (
                            <button
                              type="button"
                              className={styles.dangerBtn}
                              style={{ padding: "0.35rem 0.55rem", fontSize: "0.76rem" }}
                              onClick={() => handleDeleteUser(m.id, m.name || m.email)}
                              title="Remove member"
                            >
                              <Ban size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredMembers.length === 0 && (
                  <tr>
                    <td colSpan={6} className={styles.emptyState}>
                      No members match your search or filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "inbox" ? (
        /* TAB 2: UNIFIED ACTION INBOX */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1rem" }}>
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}><UserPlus size={16} color="#9c6f18" /> Pending Applicants ({pendingApps.length})</h2>
            </div>
            {pendingApps.length === 0 ? (
              <div className={styles.emptyState}>No pending applications.</div>
            ) : (
              pendingApps.map((app) => (
                <div key={app.key} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "0.85rem", marginBottom: "0.6rem" }}>
                  <strong>{app.name}</strong>
                  <div style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                    {[app.email, app.phone, app.classLevel, app.institution].filter(Boolean).join(" • ")}
                  </div>
                  <div style={{ display: "flex", gap: "0.45rem", marginTop: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.74rem", color: "#5c534b", fontWeight: 700 }}>
                      Starts:
                      <select
                        className={styles.select}
                        aria-label={`Monthly fee start month for ${app.name}`}
                        style={{ width: 112, minHeight: 31, padding: "0.18rem 0.4rem", fontSize: "0.76rem" }}
                        value={appStartMonthMap[app.key] || defaultStartMonth}
                        onChange={(e) => setAppStartMonthMap((prev) => ({ ...prev, [app.key]: e.target.value }))}
                      >
                        {startMonthOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className={styles.successBtn} disabled={busyKey === app.key} onClick={() => handleReviewApp(app, "approved")}>
                      <CheckCircle2 size={13} /> Approve
                    </button>
                    <button type="button" className={styles.dangerBtn} disabled={busyKey === app.key} onClick={() => handleReviewApp(app, "rejected")}>
                      Decline
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}><UserCog size={16} color="#84243a" /> Profile Reviews ({pendingProfileReqs.length})</h2>
            </div>
            {pendingProfileReqs.length === 0 ? (
              <div className={styles.emptyState}>No pending profile updates.</div>
            ) : (
              pendingProfileReqs.map((r) => (
                <div key={r.id} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "0.85rem", marginBottom: "0.6rem" }}>
                  <strong>{r.memberName || r.currentEmail}</strong>
                  <div style={{ fontSize: "0.76rem", color: "#6f665e", margin: "0.3rem 0" }}>
                    {computeProfileDiffs(r.currentValues, r.requestedValues).map((d) => `${d.label}: ${d.after}`).join(" • ")}
                  </div>
                  <div style={{ display: "flex", gap: "0.45rem" }}>
                    <button type="button" className={styles.successBtn} disabled={busyKey === r.id} onClick={() => handleReviewProfileReq(r.id, "approve")}>Approve</button>
                    <button type="button" className={styles.dangerBtn} disabled={busyKey === r.id} onClick={() => handleReviewProfileReq(r.id, "reject")}>Decline</button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}><Wallet size={16} color="#065f46" /> Pending Fees ({pendingSubs.length}) &amp; Claims ({pendingClaims.length})</h2>
            </div>
            {pendingSubs.length === 0 && pendingClaims.length === 0 ? (
              <div className={styles.emptyState}>No pending payment verifications or claims.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                {pendingSubs.map((s) => (
                  <div key={s.id} style={{ border: "1px solid #fcd34d", background: "#fffbeb", borderRadius: 12, padding: "0.85rem" }}>
                    <strong>{s.member_name} — {s.method} {formatBdt(s.amount_bdt)}</strong>
                    <div style={{ fontSize: "0.76rem", color: "#6f665e" }}>Ref: {s.txn_ref || "N/A"}</div>
                    <div style={{ display: "flex", gap: "0.45rem", marginTop: "0.5rem" }}>
                      <button type="button" className={styles.successBtn} disabled={busyKey === s.id} onClick={() => handleReviewSubmission(s.id, "approve")}>Verify</button>
                      <button type="button" className={styles.dangerBtn} disabled={busyKey === s.id} onClick={() => handleReviewSubmission(s.id, "reject")}>Decline</button>
                    </div>
                  </div>
                ))}
                {pendingClaims.map((c) => (
                  <a key={c.id} href="/dashboard/admin/finance?tab=approvals" className={styles.noticeBanner} style={{ textDecoration: "none" }}>
                    <span><strong>Claim:</strong> {c.title} ({formatBdt(c.amount_bdt)}) by {c.submitted_by_name}</span>
                    <span>Review &rarr;</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tab === "recruitment" ? (
        /* TAB 3: RECRUITMENT APPLICATIONS */
        <div className={styles.card}>
          <div className={styles.filterRow} style={{ justifyContent: "space-between" }}>
            <div className={styles.tabBar}>
              {(["all", "pending", "approved", "rejected"] as const).map((f) => {
                const count = f === "all" ? mergedApps.length : mergedApps.filter((a) => a.status === f).length;
                return (
                  <button key={f} type="button" className={`${styles.tabBtn} ${appFilter === f ? styles.tabBtnActive : ""}`} onClick={() => setAppFilter(f)}>
                    {f[0].toUpperCase() + f.slice(1)} <span className={styles.tabCount}>{count}</span>
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem" }}>
              <span style={{ color: "#6f665e", fontWeight: 700 }}>Next Class:</span>
              <input
                className={styles.input}
                style={{ width: 185, minHeight: 34 }}
                value={classSchedule}
                onChange={(e) => {
                  setClassSchedule(e.target.value);
                  if (typeof window !== "undefined") window.localStorage.setItem(WELCOME_SCHEDULE_STORAGE_KEY, e.target.value);
                }}
              />
            </div>
          </div>

          {filteredApps.length === 0 ? (
            <div className={styles.emptyState}>No recruitment applications in this view.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
              {filteredApps.map((app) => (
                <div key={app.key} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "1rem", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                      <strong style={{ fontSize: "1rem" }}>{app.name}</strong>
                      <span className={`${styles.badge} ${app.status === "approved" ? styles.badgeGreen : app.status === "rejected" ? styles.badgeRed : styles.badgeGold}`}>
                        {app.status}
                      </span>
                    </div>
                    <div style={{ fontSize: "0.82rem", color: "#6f665e", marginTop: 2 }}>
                      {[app.email, app.phone, app.classLevel, app.institution].filter(Boolean).join(" • ")}
                    </div>
                    {app.reason && <div style={{ fontSize: "0.82rem", color: "#5a524b", marginTop: 5 }}>{app.reason}</div>}
                  </div>
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
                    {app.status === "pending" && (
                      <>
                        <select
                          className={styles.select}
                          style={{ width: 185, minHeight: 34, fontSize: "0.8rem" }}
                          value={(appCoursesMap[app.key] || ["junior_explorers"])[0]}
                          onChange={(e) => setAppCoursesMap((prev) => ({ ...prev, [app.key]: [e.target.value as CourseTrackId] }))}
                        >
                          {CURRICULUM_COURSES.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.76rem", color: "#5c534b", fontWeight: 700 }}>
                          Monthly Fee Starts:
                          <select
                            className={styles.select}
                            aria-label={`Monthly fee start month for ${app.name}`}
                            style={{ width: 118, minHeight: 34, fontSize: "0.8rem" }}
                            value={appStartMonthMap[app.key] || defaultStartMonth}
                            onChange={(e) => setAppStartMonthMap((prev) => ({ ...prev, [app.key]: e.target.value }))}
                          >
                            {startMonthOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                        <button type="button" className={styles.successBtn} disabled={busyKey === app.key} onClick={() => handleReviewApp(app, "approved")}>
                          Approve &amp; Init Billing
                        </button>
                        <button type="button" className={styles.dangerBtn} disabled={busyKey === app.key} onClick={() => handleReviewApp(app, "rejected")}>
                          Decline
                        </button>
                      </>
                    )}
                    {app.status === "approved" && app.userId && (
                      <button type="button" className={styles.secondaryBtn} onClick={() => setDrawerMember({ uid: app.userId!, tab: "access" })}>
                        Open Member
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* TAB 4: PROFILE CHANGE REVIEWS */
        <div className={styles.card}>
          <div className={styles.filterRow}>
            <div className={styles.tabBar}>
              {(["pending", "approved", "rejected", "all"] as const).map((f) => {
                const count = f === "all" ? profileRequests.length : profileRequests.filter((r) => r.status === f).length;
                return (
                  <button key={f} type="button" className={`${styles.tabBtn} ${reqFilter === f ? styles.tabBtnActive : ""}`} onClick={() => setReqFilter(f)}>
                    {f[0].toUpperCase() + f.slice(1)} <span className={styles.tabCount}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredProfileReqs.length === 0 ? (
            <div className={styles.emptyState}>No profile change requests found.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
              {filteredProfileReqs.map((r) => {
                const diffs = computeProfileDiffs(r.currentValues, r.requestedValues);
                return (
                  <div key={r.id} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "1rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <div>
                        <strong>{r.memberName || r.currentEmail}</strong>{" "}
                        <span className={`${styles.badge} ${r.status === "approved" ? styles.badgeGreen : r.status === "rejected" ? styles.badgeRed : styles.badgeGold}`}>
                          {r.status}
                        </span>
                      </div>
                      {r.status === "pending" && (
                        <div style={{ display: "flex", gap: "0.45rem" }}>
                          <button type="button" className={styles.successBtn} disabled={busyKey === r.id} onClick={() => handleReviewProfileReq(r.id, "approve")}>Approve</button>
                          <button type="button" className={styles.dangerBtn} disabled={busyKey === r.id} onClick={() => handleReviewProfileReq(r.id, "reject")}>Decline</button>
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.28rem", marginTop: "0.6rem", fontSize: "0.84rem" }}>
                      {diffs.map((d) => (
                        <div key={d.field}>
                          <strong>{d.label}:</strong>{" "}
                          <span style={{ textDecoration: "line-through", color: "#9a8f85" }}>{d.before || "—"}</span>
                          {" → "}
                          <span style={{ fontWeight: 700, color: "#065f46" }}>{d.after || "—"}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Shared Modals & 360° Command Drawer */}
      <MemberCommandDrawer
        memberUid={drawerMember?.uid || null}
        initialTab={drawerMember?.tab || "profile"}
        onClose={() => setDrawerMember(null)}
        onUpdated={loadConnectedData}
        onOpenResetPassword={(m) => setResetMember(m)}
        onOpenReceipt={(url, title) => setReceiptView({ url, title })}
      />

      <CreateMemberModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={loadConnectedData}
        classSchedule={classSchedule}
      />

      <ResetPasswordModal member={resetMember} onClose={() => setResetMember(null)} />

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />
    </div>
  );
}

export default function MembersDashboard() {
  return (
    <Suspense fallback={<div className={styles.emptyState}>Loading Members &amp; Access...</div>}>
      <MembersHubContent />
    </Suspense>
  );
}
