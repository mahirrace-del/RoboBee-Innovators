"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  X,
  User as UserIcon,
  ShieldCheck,
  Wallet,
  Activity,
  ExternalLink,
  KeyRound,
  Bell,
  Check,
  Ban,
  Plus,
  Send,
  PauseCircle,
  PlayCircle,
  Receipt,
  CheckSquare,
  Cpu,
  CreditCard,
} from "lucide-react";
import { doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { CURRICULUM_COURSES, type CourseTrackId } from "@/lib/curriculumData";
import { PERMISSION_LIST, ROLE_PRESETS, getUserRoleBadge } from "@/lib/permissions";
import { buildWhatsAppDeepLink } from "@/lib/welcomeMessage";
import { computeProfileDiffs } from "@/lib/profileChangeTypes";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  formatBdt,
  formatMonthShort,
  type BillingStatus,
  type MemberInvoice,
  type PaymentSubmission,
  type TreasuryAccount,
} from "@/lib/treasuryTypes";
import { generatePaymentReceiptPDF } from "@/lib/treasuryPdf";
import styles from "@/components/treasury/treasury-ui.module.css";

export type MemberDrawerTab = "profile" | "access" | "billing" | "activity";

export function MemberCommandDrawer({
  memberUid,
  initialTab = "profile",
  mode = "drawer",
  onClose,
  onUpdated,
  onOpenResetPassword,
  onOpenReceipt,
}: {
  memberUid: string | null;
  initialTab?: MemberDrawerTab;
  mode?: "drawer" | "page";
  onClose?: () => void;
  onUpdated?: () => void;
  onOpenResetPassword?: (m: { id: string; name?: string; email?: string; phone?: string; memberCode?: string }) => void;
  onOpenReceipt?: (url: string, title?: string) => void;
}) {
  const { user: currentUser, role: callerRole, canManage } = useAuth();
  const [tab, setTab] = useState<MemberDrawerTab>(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [snapshot, setSnapshot] = useState<any | null>(null);

  // Access & Courses state
  const [preset, setPreset] = useState("member");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [roleTitle, setRoleTitle] = useState("");
  const [statusRole, setStatusRole] = useState("member");
  const [allowedCourses, setAllowedCourses] = useState<CourseTrackId[]>([]);
  const [unlockAllClasses, setUnlockAllClasses] = useState(false);
  const [unlockedClassIds, setUnlockedClassIds] = useState<string[]>([]);
  const [showClassPicker, setShowClassPicker] = useState(false);
  const [accessPaused, setAccessPaused] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);

  // Billing plan & actions state
  const [billingStatus, setBillingStatus] = useState<BillingStatus>("standard");
  const [enrollmentFee, setEnrollmentFee] = useState("1000");
  const [monthlyFee, setMonthlyFee] = useState("1000");
  const [billingStartMonth, setBillingStartMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [savingBilling, setSavingBilling] = useState(false);

  // Quick collect form inside Billing tab
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectMethod, setCollectMethod] = useState<"Cash" | "bKash" | "Bank">("Cash");
  const [collectTxnRef, setCollectTxnRef] = useState("");
  const [collectInvIds, setCollectInvIds] = useState<string[]>([]);
  const [collectAmount, setCollectAmount] = useState("");
  const [collecting, setCollecting] = useState(false);

  // Custom invoice form
  const [invOpen, setInvOpen] = useState(false);
  const [invType, setInvType] = useState<"monthly" | "workshop" | "competition" | "kit" | "other">("workshop");
  const [invTitle, setInvTitle] = useState("");
  const [invAmount, setInvAmount] = useState("");
  const [invMonth, setInvMonth] = useState(() => new Date().toISOString().slice(0, 7));

  // Direct notification form
  const [notifTitle, setNotifTitle] = useState("");
  const [notifMsg, setNotifMsg] = useState("");
  const [sendingNotif, setSendingNotif] = useState(false);

  // Inline task assign
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDesc, setTaskDesc] = useState("");
  const [assigningTask, setAssigningTask] = useState(false);

  // Waive inline prompt
  const [waivingInvId, setWaivingInvId] = useState<string | null>(null);
  const [waiveReason, setWaiveReason] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, memberUid]);

  const loadSnapshot = useCallback(async () => {
    if (!memberUid) return;
    setLoading(true);
    setError("");
    try {
      const data = await treasuryFetch(`/api/treasury/member/${memberUid}`);
      setSnapshot(data);
      const m = data.member;
      setPreset(m.rolePreset || (m.role === "admin" ? "admin" : "member"));
      setPermissions(Array.isArray(m.permissions) ? m.permissions : []);
      setRoleTitle(m.roleTitle || "");
      setStatusRole(m.role || "member");
      setAllowedCourses(Array.isArray(m.allowedCourses) ? m.allowedCourses : []);
      setUnlockAllClasses(Boolean(m.unlockAllClasses));
      setUnlockedClassIds(Array.isArray(m.unlockedClassIds) ? m.unlockedClassIds : []);
      setAccessPaused(Boolean(m.accessPaused ?? data.feeProfile?.access_paused));

      const fp = data.feeProfile;
      setBillingStatus(fp?.billing_status || "standard");
      setEnrollmentFee(String(fp?.enrollment_fee_bdt ?? 1000));
      setMonthlyFee(String(fp?.monthly_fee_bdt ?? 1000));
      setBillingStartMonth(fp?.billing_start_month || new Date().toISOString().slice(0, 7));
    } catch (err: any) {
      setError(err?.message || "Failed to load member snapshot.");
    } finally {
      setLoading(false);
    }
  }, [memberUid]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    if (!memberUid || mode !== "drawer" || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [memberUid, mode, onClose]);

  if (!memberUid) return null;

  const member = snapshot?.member;
  const isSelf = memberUid === currentUser?.uid;
  const isTargetAdmin = member?.role === "admin";
  const badge = getUserRoleBadge(member);
  const invoices: MemberInvoice[] = snapshot?.invoices || [];
  const unpaidInvoices = invoices.filter(
    (i) => i.status === "unpaid" || i.status === "partial"
  );
  const totalDueBdt =
    snapshot?.feeProfile?.billing_status === "exempt"
      ? 0
      : unpaidInvoices.reduce(
          (sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)),
          0
        );
  const submissions: PaymentSubmission[] = snapshot?.submissions || [];
  const verifiedPayments = snapshot?.verifiedPayments || [];
  const accounts: TreasuryAccount[] = snapshot?.accounts || [];
  const pendingProfileReqs = snapshot?.pendingProfileRequests || [];

  const handleSaveAccess = async () => {
    if (!member) return;
    setSavingAccess(true);
    setError("");
    setNotice("");
    try {
      const nextRole = isSelf ? member.role : statusRole;
      await updateDoc(doc(db, "users", memberUid), {
        role: nextRole,
        rolePreset: preset,
        permissions,
        roleTitle: roleTitle.trim(),
        allowedCourses,
        unlockAllClasses,
        unlockedClassIds,
        accessPaused: nextRole === "admin" ? false : accessPaused,
        updatedAt: new Date().toISOString(),
      });

      // Mirror accessPaused to Supabase + audit + notify member
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "update_profile",
          memberUid,
          accessPaused: nextRole === "admin" ? false : accessPaused,
        }),
      }).catch(() => {});

      await treasuryFetch("/api/members/notify", {
        method: "POST",
        body: JSON.stringify({
          memberUid,
          recipientEmail: member.email,
          recipientName: member.name,
          title: "Access & Courses Updated",
          message: `Your RoboBee portal access was updated (${allowedCourses.length} course track${allowedCourses.length === 1 ? "" : "s"}).`,
          type: "access_updated",
          link: "/dashboard/curriculum",
        }),
      }).catch(() => {});

      setNotice("Access control & course unlocks saved!");
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to save access settings.");
    } finally {
      setSavingAccess(false);
    }
  };

  const handleSaveBillingPlan = async () => {
    setSavingBilling(true);
    setError("");
    setNotice("");
    try {
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "update_profile",
          memberUid,
          billingStatus,
          enrollmentFeeBdt: billingStatus === "exempt" ? 0 : Number(enrollmentFee || 0),
          monthlyFeeBdt: billingStatus === "exempt" ? 0 : Number(monthlyFee || 0),
          billingStartMonth,
          accessPaused: isTargetAdmin ? false : accessPaused,
        }),
      });
      setNotice("Billing plan updated!");
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to update billing plan.");
    } finally {
      setSavingBilling(false);
    }
  };

  const handleQuickCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (collectInvIds.length === 0) {
      setError("Select at least one invoice to collect.");
      return;
    }
    setCollecting(true);
    setError("");
    try {
      const targetSum = unpaidInvoices
        .filter((i) => collectInvIds.includes(i.id))
        .reduce((s, i) => s + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)), 0);
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "record_payment",
          memberUid,
          memberName: member?.name,
          memberEmail: member?.email,
          invoiceIds: collectInvIds,
          amountBdt: Number(collectAmount || targetSum),
          method: collectMethod,
          txnRef: collectTxnRef.trim() || null,
        }),
      });
      setCollectOpen(false);
      setCollectInvIds([]);
      setCollectTxnRef("");
      setCollectAmount("");
      setNotice("Payment recorded, posted to ledger, and member notified!");
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to record payment.");
    } finally {
      setCollecting(false);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invTitle.trim() || Number(invAmount) <= 0) return;
    setError("");
    try {
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "create_invoice",
          memberUid,
          memberName: member?.name,
          memberEmail: member?.email,
          invoiceType: invType,
          billingMonth: invType === "monthly" ? invMonth : null,
          title: invTitle.trim(),
          amountDueBdt: Number(invAmount),
        }),
      });
      setInvOpen(false);
      setInvTitle("");
      setInvAmount("");
      setNotice("Invoice added to member billing.");
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to create invoice.");
    }
  };

  const handleWaiveInvoice = async (invoiceId: string) => {
    if (!waiveReason.trim()) return;
    try {
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "waive_invoice",
          invoiceId,
          reason: waiveReason.trim(),
        }),
      });
      setWaivingInvId(null);
      setWaiveReason("");
      setNotice("Invoice waived.");
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to waive invoice.");
    }
  };

  const handleDeleteInvoice = async (inv: MemberInvoice) => {
    if (!window.confirm(`Delete unpaid invoice "${inv.title}" (${formatBdt(inv.amount_due_bdt)})?`)) return;
    setError("");
    try {
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "delete_invoice",
          invoiceId: inv.id,
        }),
      });
      setNotice(`Deleted "${inv.title}".`);
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to delete invoice.");
    }
  };

  const handleReviewSubmission = async (subId: string, action: "approve" | "reject") => {
    try {
      await treasuryFetch(`/api/treasury/submissions/${subId}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      setNotice(`Submission ${action === "approve" ? "verified & posted" : "declined"}.`);
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Failed to review submission.");
    }
  };

  const handleReviewProfileReq = async (requestId: string, action: "approve" | "reject") => {
    if (!currentUser) return;
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch("/api/profile-change-requests/review", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId, action }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Failed to review profile request.");
        return;
      }
      setNotice(`Profile change request ${action === "approve" ? "approved" : "declined"}.`);
      await loadSnapshot();
      onUpdated?.();
    } catch (err: any) {
      setError(err?.message || "Error reviewing request.");
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMsg.trim()) return;
    setSendingNotif(true);
    try {
      await treasuryFetch("/api/members/notify", {
        method: "POST",
        body: JSON.stringify({
          memberUid,
          recipientEmail: member?.email,
          recipientName: member?.name,
          title: notifTitle.trim(),
          message: notifMsg.trim(),
          type: "general_broadcast",
          link: "/dashboard",
        }),
      });
      setNotifTitle("");
      setNotifMsg("");
      setNotice("In-app notification sent!");
      await loadSnapshot();
    } catch (err: any) {
      setError(err?.message || "Failed to send notification.");
    } finally {
      setSendingNotif(false);
    }
  };

  const handleSendFeeReminder = async () => {
    if (!member || unpaidInvoices.length === 0) return;
    const summary = unpaidInvoices.map((i) => i.title).join(", ");
    try {
      await treasuryFetch("/api/members/notify", {
        method: "POST",
        body: JSON.stringify({
          memberUid,
          recipientEmail: member.email,
          recipientName: member.name,
          title: `Friendly Fee Reminder: ${formatBdt(totalDueBdt)}`,
          message: `Open dues: ${summary}. Pay via bKash (01902821018) or Cash at the lab and submit your Txn ID in My Fees & Claims.`,
          type: "fee_reminder",
          link: "/dashboard/finance",
        }),
      });
      setNotice("In-app fee reminder sent!");
    } catch (err: any) {
      setError(err?.message || "Failed to send reminder.");
    }
  };

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim() || !member?.email) return;
    setAssigningTask(true);
    try {
      await treasuryFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: taskTitle.trim(),
          description: taskDesc.trim() || "Assigned via Member Command Center",
          assignedToEmails: [member.email],
          assignedMembers: [{ id: memberUid, name: member.name || member.email, email: member.email }],
          priority: "Medium",
          stage: "backlog",
          source: "member_drawer",
        }),
      });

      setTaskTitle("");
      setTaskDesc("");
      setNotice("Task assigned & synced to Task Board + member notified!");
      await loadSnapshot();
    } catch (err: any) {
      setError(err?.message || "Failed to assign task.");
    } finally {
      setAssigningTask(false);
    }
  };

  const whatsappReminderText = member
    ? `Hi ${member.name}, this is a gentle reminder from RoboBee Innovators regarding open lab dues of ${formatBdt(totalDueBdt)} (${unpaidInvoices.map((i) => i.title).join(", ")}). You can pay via bKash to 01902821018 (Send Money) or Cash at the lab, then submit your Txn ID in the portal.`
    : "";

  const toggleCourse = (cid: CourseTrackId) => {
    setAllowedCourses((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const toggleClassId = (clsId: string) => {
    setUnlockedClassIds((prev) =>
      prev.includes(clsId) ? prev.filter((x) => x !== clsId) : [...prev, clsId]
    );
  };

  const handlePresetChange = (presetId: string) => {
    setPreset(presetId);
    const found = ROLE_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setPermissions([...found.permissions]);
      if (presetId === "admin" && !isSelf) setStatusRole("admin");
    }
  };

  const content = (
    <>
      {/* Header */}
      <div className={styles.drawerHeader}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <h2 className={styles.drawerTitle}>
              {member?.name || (loading ? "Loading member..." : "Member")}
            </h2>
            {member && (
              <span
                className={styles.badge}
                style={{ background: badge.background, color: badge.color, border: `1px solid ${badge.color}33` }}
              >
                {badge.label}
              </span>
            )}
            {accessPaused && !isTargetAdmin && (
              <span className={`${styles.badge} ${styles.badgeRed}`}>Access Paused</span>
            )}
          </div>
          {member && (
            <p className={styles.drawerSubtitle}>
              {[
                member.memberCode || null,
                member.username ? `@${member.username}` : null,
                member.email || null,
              ]
                .filter(Boolean)
                .join(" • ")}
            </p>
          )}
        </div>
        <div style={{ display: "flex", gap: "0.45rem", flexShrink: 0 }}>
          {mode === "drawer" && (
            <Link
              href={`/dashboard/members/${memberUid}`}
              className={styles.secondaryBtn}
              style={{ textDecoration: "none" }}
              title="Open full page view"
            >
              <ExternalLink size={14} /> Full Page
            </Link>
          )}
          {mode === "drawer" && onClose && (
            <button type="button" className={styles.closeIconBtn} onClick={onClose} aria-label="Close drawer">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ padding: "0.75rem 1.4rem 0", borderBottom: "1px solid #e5ded5", background: "#ffffff", flexShrink: 0 }}>
        <div className={styles.tabBar} style={{ background: "transparent", border: "none", padding: 0, gap: "0.25rem" }}>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === "profile" ? styles.tabBtnActive : ""}`}
            onClick={() => setTab("profile")}
          >
            <UserIcon size={14} /> Profile
            {pendingProfileReqs.length > 0 && (
              <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{pendingProfileReqs.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === "access" ? styles.tabBtnActive : ""}`}
            onClick={() => setTab("access")}
          >
            <ShieldCheck size={14} /> Access &amp; Courses
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === "billing" ? styles.tabBtnActive : ""}`}
            onClick={() => setTab("billing")}
          >
            <Wallet size={14} /> Fees &amp; Billing
            {totalDueBdt > 0 && (
              <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{formatBdt(totalDueBdt)}</span>
            )}
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === "activity" ? styles.tabBtnActive : ""}`}
            onClick={() => setTab("activity")}
          >
            <Activity size={14} /> Activity &amp; Alerts
          </button>
        </div>
      </div>

      {/* Body */}
      <div className={styles.drawerBody}>
        {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}
        {notice && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{notice}</div>}

        {loading && !snapshot ? (
          <div className={styles.emptyState}>Loading connected member record...</div>
        ) : !member ? (
          <div className={styles.emptyState}>Member record could not be loaded.</div>
        ) : tab === "profile" ? (
          <>
            {/* Inline Pending Profile Change Requests */}
            {pendingProfileReqs.map((reqItem: any) => {
              const diffs = computeProfileDiffs(reqItem.currentValues, reqItem.requestedValues);
              return (
                <div
                  key={reqItem.id}
                  style={{
                    border: "1px solid #fcd34d",
                    background: "#fffbeb",
                    borderRadius: 12,
                    padding: "0.95rem",
                  }}
                >
                  <div style={{ fontWeight: 800, color: "#92400e", marginBottom: "0.45rem" }}>
                    Pending Profile Change Request
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.82rem", marginBottom: "0.75rem" }}>
                    {diffs.map((d) => (
                      <div key={d.field}>
                        <strong>{d.label}:</strong>{" "}
                        <span style={{ textDecoration: "line-through", color: "#9a8f85" }}>{d.before || "—"}</span>
                        {" → "}
                        <span style={{ fontWeight: 700, color: "#065f46" }}>{d.after || "—"}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className={styles.successBtn}
                      onClick={() => handleReviewProfileReq(reqItem.id, "approve")}
                    >
                      <Check size={14} /> Approve Changes
                    </button>
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => handleReviewProfileReq(reqItem.id, "reject")}
                    >
                      <Ban size={14} /> Decline
                    </button>
                  </div>
                </div>
              );
            })}

            <div className={styles.card} style={{ padding: "1rem 1.15rem" }}>
              <div className={styles.fieldGrid2} style={{ fontSize: "0.86rem" }}>
                <div>
                  <div className={styles.label}>Email</div>
                  <div style={{ fontWeight: 600 }}>{member.email || "—"}</div>
                </div>
                <div>
                  <div className={styles.label}>Phone / WhatsApp</div>
                  <div style={{ fontWeight: 600 }}>{member.phone || "—"}</div>
                </div>
                <div>
                  <div className={styles.label}>Class / Level</div>
                  <div>{member.classLevel || "—"}</div>
                </div>
                <div>
                  <div className={styles.label}>School / Institution</div>
                  <div>{member.institution || "—"}</div>
                </div>
                <div>
                  <div className={styles.label}>Member Code</div>
                  <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                    {member.memberCode || memberUid.slice(0, 8).toUpperCase()}
                  </div>
                </div>
                <div>
                  <div className={styles.label}>Joined</div>
                  <div>
                    {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : "—"}
                  </div>
                </div>
                <div>
                  <div className={styles.label}>Blood Group</div>
                  <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700, color: member.bloodGroup || member.idCard?.bloodGroup ? "#b91c1c" : undefined }}>
                    {member.bloodGroup || member.idCard?.bloodGroup || "—"}
                  </div>
                </div>
              </div>
              {member.skills && (
                <div style={{ marginTop: "0.85rem", fontSize: "0.85rem" }}>
                  <div className={styles.label}>Skills</div>
                  <div>{member.skills}</div>
                </div>
              )}
              {member.reason && (
                <div style={{ marginTop: "0.75rem", fontSize: "0.85rem" }}>
                  <div className={styles.label}>Reason for Joining</div>
                  <div style={{ color: "#5a524b" }}>{member.reason}</div>
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              {onOpenResetPassword && callerRole === "admin" && !isSelf && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() =>
                    onOpenResetPassword({
                      id: memberUid,
                      name: member.name,
                      email: member.email,
                      phone: member.phone,
                      memberCode: member.memberCode,
                    })
                  }
                >
                  <KeyRound size={14} /> Reset Password
                </button>
              )}
              {(callerRole === "admin" || canManage("manage_id_cards") || canManage("manage_members")) && (
                <Link
                  href={`/dashboard/admin/id-cards?uid=${encodeURIComponent(memberUid)}`}
                  className={styles.primaryBtn}
                  style={{ textDecoration: "none", background: "#0D7383", borderColor: "#0B5E6D" }}
                >
                  <CreditCard size={14} /> ID Card Studio
                </Link>
              )}
              {member.phone && (
                <a
                  href={buildWhatsAppDeepLink(member.phone, `Hi ${member.name}, reaching out from RoboBee Innovators!`)}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.goldBtn}
                  style={{ textDecoration: "none" }}
                >
                  <ExternalLink size={14} /> Chat on WhatsApp
                </a>
              )}
            </div>
          </>
        ) : tab === "access" ? (
          <>
            {isSelf && (
              <div className={styles.noticeBanner}>
                You are viewing your own Admin account. Role changes are locked to prevent accidental lockout.
              </div>
            )}

            {/* Quick Class Access Pause Toggle */}
            {!isTargetAdmin && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.75rem",
                  padding: "0.85rem 1rem",
                  borderRadius: 12,
                  border: `1px solid ${accessPaused ? "#fecaca" : "#dfd7cc"}`,
                  background: accessPaused ? "#fef2f2" : "#faf8f4",
                }}
              >
                <div>
                  <strong style={{ fontSize: "0.88rem", color: accessPaused ? "#991b1b" : "#27211d" }}>
                    {accessPaused ? "Class Access is PAUSED" : "Class Access is Active"}
                  </strong>
                  <div style={{ fontSize: "0.76rem", color: "#6f665e" }}>
                    Temporarily pause slide access (e.g. pending overdue dues) without removing enrollment.
                  </div>
                </div>
                <button
                  type="button"
                  className={accessPaused ? styles.successBtn : styles.dangerBtn}
                  onClick={() => setAccessPaused((p) => !p)}
                >
                  {accessPaused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
                  {accessPaused ? "Restore Access" : "Pause Access"}
                </button>
              </div>
            )}

            <div className={styles.fieldGrid2}>
              <div>
                <label className={styles.label}>Account Status / Role</label>
                <select
                  className={styles.select}
                  disabled={isSelf}
                  value={statusRole}
                  onChange={(e) => setStatusRole(e.target.value)}
                >
                  <option value="member">Active Member</option>
                  <option value="admin">Administrator</option>
                  <option value="pending">Pending Review</option>
                  <option value="declined">Declined</option>
                </select>
              </div>
              <div>
                <label className={styles.label}>Role Badge / Title (Optional)</label>
                <input
                  className={styles.input}
                  placeholder="e.g. Store Lead, Instructor"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className={styles.label}>Role Preset</label>
              <select
                className={styles.select}
                disabled={isSelf}
                value={preset}
                onChange={(e) => handlePresetChange(e.target.value)}
              >
                {ROLE_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <div style={{ fontSize: "0.75rem", color: "#6f665e", marginTop: "0.25rem" }}>
                {ROLE_PRESETS.find((p) => p.id === preset)?.description}
              </div>
            </div>

            <div>
              <span className={styles.label}>Granular Permissions</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                {PERMISSION_LIST.map((perm) => {
                  const checked = permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        padding: "0.5rem 0.65rem",
                        borderRadius: 8,
                        border: `1px solid ${checked ? "#84243a" : "#e5ded5"}`,
                        background: checked ? "#fdf2f4" : "#ffffff",
                        fontSize: "0.8rem",
                        cursor: isSelf ? "default" : "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        disabled={isSelf}
                        checked={checked}
                        onChange={() =>
                          setPermissions((prev) =>
                            prev.includes(perm.key)
                              ? prev.filter((k) => k !== perm.key)
                              : [...prev, perm.key]
                          )
                        }
                      />
                      <span>{perm.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                <span className={styles.label} style={{ margin: 0 }}>Allowed Course Tracks</span>
                <div style={{ display: "flex", gap: "0.4rem" }}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem" }}
                    onClick={() => setAllowedCourses(CURRICULUM_COURSES.map((c) => c.id))}
                  >
                    Grant All
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ padding: "0.25rem 0.55rem", fontSize: "0.74rem" }}
                    onClick={() => setAllowedCourses([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {CURRICULUM_COURSES.map((c) => {
                  const checked = allowedCourses.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "0.62rem 0.8rem",
                        borderRadius: 10,
                        border: `1px solid ${checked ? "#84243a" : "#e5ded5"}`,
                        background: checked ? "#fdf2f4" : "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCourse(c.id)}
                        />
                        <span>
                          <strong style={{ fontSize: "0.86rem", display: "block" }}>{c.name}</strong>
                          <span style={{ fontSize: "0.74rem", color: "#6f665e" }}>{c.levelBadge}</span>
                        </span>
                      </span>
                      <span className={`${styles.badge} ${c.status === "live" ? styles.badgeGreen : styles.badgeGray}`}>
                        {c.status === "live" ? "Live" : "Soon"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div style={{ border: "1px solid #e5ded5", borderRadius: 10, padding: "0.75rem 0.9rem", background: "#faf8f4" }}>
              <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={unlockAllClasses}
                  onChange={(e) => setUnlockAllClasses(e.target.checked)}
                />
                <span>
                  <strong style={{ fontSize: "0.85rem", display: "block" }}>Unlock All Live Classes (Override)</strong>
                  <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                    Lets this member open all live classes inside their allowed courses immediately.
                  </span>
                </span>
              </label>

              {!unlockAllClasses && (
                <div style={{ marginTop: "0.65rem" }}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ fontSize: "0.78rem", padding: "0.35rem 0.7rem" }}
                    onClick={() => setShowClassPicker((s) => !s)}
                  >
                    {showClassPicker ? "Hide" : "Select"} Individual Classes ({unlockedClassIds.length} selected)
                  </button>

                  {showClassPicker && (
                    <div style={{ marginTop: "0.65rem", display: "flex", flexDirection: "column", gap: "0.65rem", maxHeight: 220, overflowY: "auto" }}>
                      {CURRICULUM_COURSES.filter((c) => allowedCourses.includes(c.id) && c.status === "live").map((c) => {
                        const liveClasses = c.months.flatMap((m) => m.classes).filter((cls) => cls.status === "live");
                        return (
                          <div key={c.id}>
                            <div style={{ fontSize: "0.74rem", fontWeight: 800, color: "#6f665e", marginBottom: "0.25rem" }}>
                              {c.name}
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                              {liveClasses.map((cls) => {
                                const on = unlockedClassIds.includes(cls.id);
                                return (
                                  <button
                                    key={cls.id}
                                    type="button"
                                    onClick={() => toggleClassId(cls.id)}
                                    style={{
                                      padding: "0.25rem 0.55rem",
                                      borderRadius: 6,
                                      border: `1px solid ${on ? "#84243a" : "#dfd7cc"}`,
                                      background: on ? "#84243a" : "#ffffff",
                                      color: on ? "#ffffff" : "#5a524b",
                                      fontSize: "0.72rem",
                                      fontWeight: 700,
                                      cursor: "pointer",
                                    }}
                                  >
                                    {cls.classNumber}: {cls.title.slice(0, 22)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : tab === "billing" ? (
          <>
            {/* Billing Plan */}
            <div className={styles.card} style={{ padding: "0.95rem 1.05rem" }}>
              <div style={{ fontWeight: 800, fontSize: "0.92rem", marginBottom: "0.65rem" }}>
                Billing Plan &amp; Rate
              </div>
              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Plan Status</label>
                  <select
                    className={styles.select}
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value as BillingStatus)}
                  >
                    <option value="standard">Standard</option>
                    <option value="scholarship">Scholarship / Custom</option>
                    <option value="exempt">Fee-Exempt (Staff)</option>
                  </select>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                  <div>
                    <label className={styles.label}>Enrollment</label>
                    <input
                      type="number"
                      min={0}
                      disabled={billingStatus === "exempt"}
                      className={styles.input}
                      value={billingStatus === "exempt" ? "0" : enrollmentFee}
                      onChange={(e) => setEnrollmentFee(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={styles.label}>Monthly</label>
                    <input
                      type="number"
                      min={0}
                      disabled={billingStatus === "exempt"}
                      className={styles.input}
                      value={billingStatus === "exempt" ? "0" : monthlyFee}
                      onChange={(e) => setMonthlyFee(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              {billingStatus !== "exempt" && (
                <div style={{ marginTop: "0.55rem", maxWidth: 210 }}>
                  <label className={styles.label}>Monthly Starts</label>
                  <input
                    type="month"
                    className={styles.input}
                    value={billingStartMonth}
                    onChange={(e) => setBillingStartMonth(e.target.value)}
                  />
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "0.7rem" }}>
                <button type="button" className={styles.secondaryBtn} disabled={savingBilling} onClick={handleSaveBillingPlan}>
                  {savingBilling ? "Saving..." : "Save Billing Plan"}
                </button>
              </div>
            </div>

            {/* Balance & Quick Actions */}
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", alignItems: "center" }}>
              <span className={`${styles.badge} ${totalDueBdt > 0 ? styles.badgeRed : styles.badgeGreen}`} style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}>
                {billingStatus === "exempt" ? "Exempt" : totalDueBdt > 0 ? `Balance Due: ${formatBdt(totalDueBdt)}` : "All Caught Up"}
              </span>
              {unpaidInvoices.length > 0 && (
                <>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    style={{ padding: "0.4rem 0.75rem", fontSize: "0.78rem" }}
                    onClick={() => {
                      setCollectInvIds(unpaidInvoices.map((i) => i.id));
                      setCollectAmount(String(totalDueBdt));
                      setCollectOpen((o) => !o);
                    }}
                  >
                    <Wallet size={13} /> Record Payment
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    style={{ padding: "0.4rem 0.75rem", fontSize: "0.78rem" }}
                    onClick={handleSendFeeReminder}
                  >
                    <Bell size={13} /> In-App Remind
                  </button>
                  {(callerRole === "admin" || canManage("manage_id_cards") || canManage("manage_members")) && (
                <Link
                  href={`/dashboard/admin/id-cards?uid=${encodeURIComponent(memberUid)}`}
                  className={styles.primaryBtn}
                  style={{ textDecoration: "none", background: "#0D7383", borderColor: "#0B5E6D" }}
                >
                  <CreditCard size={14} /> ID Card Studio
                </Link>
              )}
              {member.phone && (
                    <a
                      href={buildWhatsAppDeepLink(member.phone, whatsappReminderText)}
                      target="_blank"
                      rel="noreferrer"
                      className={styles.goldBtn}
                      style={{ textDecoration: "none", padding: "0.4rem 0.75rem", fontSize: "0.78rem" }}
                    >
                      <ExternalLink size={13} /> WhatsApp Remind
                    </a>
                  )}
                </>
              )}
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ padding: "0.4rem 0.75rem", fontSize: "0.78rem" }}
                onClick={() => setInvOpen((o) => !o)}
              >
                <Plus size={13} /> Add Invoice
              </button>
            </div>

            {/* Inline Record Payment Form */}
            {collectOpen && (
              <form
                onSubmit={handleQuickCollect}
                style={{
                  border: "1px solid #84243a",
                  background: "#fdf2f4",
                  borderRadius: 12,
                  padding: "0.9rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.65rem",
                }}
              >
                <strong style={{ fontSize: "0.86rem", color: "#84243a" }}>Collect Fee Now</strong>
                <div className={styles.fieldGrid2}>
                  <div>
                    <label className={styles.label}>Method ({accounts.find((a) => (collectMethod === "bKash" ? a.account_type === "mobile_money" : a.account_type === "cash"))?.name || collectMethod})</label>
                    <select className={styles.select} value={collectMethod} onChange={(e) => setCollectMethod(e.target.value as any)}>
                      <option value="Cash">Cash</option>
                      <option value="bKash">bKash</option>
                      <option value="Bank">Bank</option>
                    </select>
                  </div>
                  <div>
                    <label className={styles.label}>Amount (BDT)</label>
                    <input type="number" min={1} className={styles.input} value={collectAmount} onChange={(e) => setCollectAmount(e.target.value)} />
                  </div>
                </div>
                <input
                  className={styles.input}
                  placeholder="Optional bKash Txn ID / note"
                  value={collectTxnRef}
                  onChange={(e) => setCollectTxnRef(e.target.value)}
                />
                <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
                  <button type="button" className={styles.secondaryBtn} onClick={() => setCollectOpen(false)}>Cancel</button>
                  <button type="submit" className={styles.primaryBtn} disabled={collecting}>{collecting ? "Saving..." : "Confirm Paid"}</button>
                </div>
              </form>
            )}

            {/* Inline Custom Invoice Form */}
            {invOpen && (
              <form
                onSubmit={handleCreateInvoice}
                style={{
                  border: "1px solid #dfd7cc",
                  background: "#faf8f4",
                  borderRadius: 12,
                  padding: "0.9rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.65rem",
                }}
              >
                <strong style={{ fontSize: "0.86rem" }}>Create Invoice</strong>
                <div className={styles.fieldGrid2}>
                  <select className={styles.select} value={invType} onChange={(e) => setInvType(e.target.value as any)}>
                    <option value="monthly">Monthly Fee</option>
                    <option value="workshop">Workshop Fee</option>
                    <option value="competition">Competition Fee</option>
                    <option value="kit">Hardware Kit</option>
                    <option value="other">Other</option>
                  </select>
                  <input type="number" min={1} required className={styles.input} placeholder="Amount BDT" value={invAmount} onChange={(e) => setInvAmount(e.target.value)} />
                </div>
                {invType === "monthly" && (
                  <input type="month" className={styles.input} value={invMonth} onChange={(e) => setInvMonth(e.target.value)} />
                )}
                <input required className={styles.input} placeholder="Title (e.g. NRC Robot Kit)" value={invTitle} onChange={(e) => setInvTitle(e.target.value)} />
                <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
                  <button type="button" className={styles.secondaryBtn} onClick={() => setInvOpen(false)}>Cancel</button>
                  <button type="submit" className={styles.primaryBtn}>Add Invoice</button>
                </div>
              </form>
            )}

            {/* Pending bKash Submissions */}
            {submissions.filter((s) => s.status === "pending").map((sub) => (
              <div
                key={sub.id}
                style={{
                  border: "1px solid #fcd34d",
                  background: "#fffbeb",
                  borderRadius: 10,
                  padding: "0.8rem 0.95rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ fontSize: "0.82rem" }}>
                  <strong>Pending {sub.method}: {formatBdt(sub.amount_bdt)}</strong>
                  <div style={{ color: "#6f665e" }}>Ref: {sub.txn_ref || "N/A"}</div>
                </div>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  {sub.receipt_signed_url && onOpenReceipt && (
                    <button type="button" className={styles.secondaryBtn} style={{ padding: "0.3rem 0.6rem", fontSize: "0.75rem" }} onClick={() => onOpenReceipt(sub.receipt_signed_url!, `${member.name} — Receipt`)}>
                      <Receipt size={12} /> Receipt
                    </button>
                  )}
                  <button type="button" className={styles.successBtn} style={{ padding: "0.3rem 0.6rem" }} onClick={() => handleReviewSubmission(sub.id, "approve")}>Verify</button>
                  <button type="button" className={styles.dangerBtn} style={{ padding: "0.3rem 0.6rem" }} onClick={() => handleReviewSubmission(sub.id, "reject")}>Reject</button>
                </div>
              </div>
            ))}

            {/* Invoices Table */}
            <div>
              <div className={styles.label}>Invoices ({invoices.length})</div>
              {invoices.length === 0 ? (
                <div style={{ fontSize: "0.84rem", color: "#6f665e" }}>No invoices recorded yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  {invoices.map((inv) => (
                    <div
                      key={inv.id}
                      style={{
                        border: "1px solid #e5ded5",
                        borderRadius: 10,
                        padding: "0.65rem 0.85rem",
                        background: "#ffffff",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.5rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "0.84rem" }}>{inv.title}</strong>
                        <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                          {inv.billing_month ? formatMonthShort(inv.billing_month) : "One-Time"}
                          {inv.waive_reason ? ` • Waived: ${inv.waive_reason}` : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: "0.84rem" }}>
                          {formatBdt(inv.amount_due_bdt)}
                        </span>
                        <span
                          className={`${styles.badge} ${
                            inv.status === "paid"
                              ? styles.badgeGreen
                              : inv.status === "waived"
                              ? styles.badgeGray
                              : inv.status === "pending_verification"
                              ? styles.badgeGold
                              : styles.badgeRed
                          }`}
                        >
                          {inv.status.replace("_", " ")}
                        </span>
                        {(inv.status === "unpaid" || inv.status === "partial") && (
                          waivingInvId === inv.id ? (
                            <div style={{ display: "flex", gap: "0.3rem" }}>
                              <input
                                className={styles.input}
                                style={{ minHeight: 28, padding: "0.2rem 0.45rem", width: 110, fontSize: "0.74rem" }}
                                placeholder="Reason"
                                value={waiveReason}
                                onChange={(e) => setWaiveReason(e.target.value)}
                              />
                              <button type="button" className={styles.secondaryBtn} style={{ padding: "0.2rem 0.45rem", fontSize: "0.72rem" }} onClick={() => handleWaiveInvoice(inv.id)}>OK</button>
                            </div>
                          ) : (
                            <div style={{ display: "flex", gap: "0.3rem" }}>
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                style={{ padding: "0.2rem 0.48rem", fontSize: "0.72rem" }}
                                onClick={() => {
                                  setWaivingInvId(inv.id);
                                  setWaiveReason("");
                                }}
                              >
                                Waive
                              </button>
                              {inv.status === "unpaid" && Number(inv.amount_paid_bdt || 0) === 0 && (
                                <button
                                  type="button"
                                  className={styles.dangerBtn}
                                  style={{ padding: "0.2rem 0.48rem", fontSize: "0.72rem" }}
                                  onClick={() => handleDeleteInvoice(inv)}
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Verified Payment Receipts */}
            {verifiedPayments.length > 0 && (
              <div>
                <div className={styles.label}>Verified Receipts ({verifiedPayments.length})</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                  {verifiedPayments.map((vp: any) => (
                    <div
                      key={vp.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "0.55rem 0.8rem",
                        borderRadius: 9,
                        background: "#faf8f4",
                        border: "1px solid #e5ded5",
                        fontSize: "0.82rem",
                      }}
                    >
                      <span>
                        <strong>{vp.receipt_no}</strong> • {vp.method} • {new Date(vp.txn_date).toLocaleDateString()}
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <strong style={{ fontFamily: "var(--font-mono)", color: "#065f46" }}>
                          {formatBdt(vp.amount_bdt)}
                        </strong>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ padding: "0.22rem 0.5rem", fontSize: "0.72rem" }}
                          onClick={() => generatePaymentReceiptPDF(vp)}
                        >
                          PDF
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Activity KPIs */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.65rem" }}>
              <div className={styles.kpiCard} style={{ padding: "0.85rem" }}>
                <span className={styles.kpiLabel}>Attendance</span>
                <span className={styles.kpiValue} style={{ fontSize: "1.35rem", color: "#9c6f18" }}>
                  {snapshot?.attendance?.pct ?? 0}%
                </span>
                <span className={styles.kpiMeta}>
                  {snapshot?.attendance?.attended ?? 0}/{snapshot?.attendance?.total ?? 0} classes
                </span>
              </div>
              <div className={styles.kpiCard} style={{ padding: "0.85rem" }}>
                <span className={styles.kpiLabel}>Tasks</span>
                <span className={styles.kpiValue} style={{ fontSize: "1.35rem", color: "#84243a" }}>
                  {snapshot?.recentTasks?.length ?? 0}
                </span>
                <span className={styles.kpiMeta}>Assigned</span>
              </div>
              <div className={styles.kpiCard} style={{ padding: "0.85rem" }}>
                <span className={styles.kpiLabel}>Lab Gear</span>
                <span className={styles.kpiValue} style={{ fontSize: "1.35rem", color: "#065f46" }}>
                  {snapshot?.activeCheckouts?.length ?? 0}
                </span>
                <span className={styles.kpiMeta}>Checked out</span>
              </div>
            </div>

            {/* Direct In-App Notification */}
            <form onSubmit={handleSendNotification} className={styles.card} style={{ padding: "0.9rem 1rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
              <div style={{ fontWeight: 800, fontSize: "0.88rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <Bell size={14} color="#9c6f18" /> Send In-App Notification
              </div>
              <input className={styles.input} required placeholder="Title" value={notifTitle} onChange={(e) => setNotifTitle(e.target.value)} />
              <input className={styles.input} required placeholder="Short message..." value={notifMsg} onChange={(e) => setNotifMsg(e.target.value)} />
              <button type="submit" className={styles.goldBtn} disabled={sendingNotif} style={{ alignSelf: "flex-end", padding: "0.42rem 0.85rem", fontSize: "0.78rem" }}>
                <Send size={13} /> {sendingNotif ? "Sending..." : "Send Notice"}
              </button>
            </form>

            {/* Assign Task (synced to Supabase + notifies member) */}
            <form onSubmit={handleAssignTask} className={styles.card} style={{ padding: "0.9rem 1rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
              <div style={{ fontWeight: 800, fontSize: "0.88rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <CheckSquare size={14} color="#84243a" /> Assign Task (Synced to Sprint Board)
              </div>
              <input className={styles.input} required placeholder="Task title (e.g. Test L298N wiring)" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              <input className={styles.input} placeholder="Short description..." value={taskDesc} onChange={(e) => setTaskDesc(e.target.value)} />
              <button type="submit" className={styles.primaryBtn} disabled={assigningTask} style={{ alignSelf: "flex-end", padding: "0.42rem 0.85rem", fontSize: "0.78rem" }}>
                {assigningTask ? "Assigning..." : "Assign Task"}
              </button>
            </form>

            {/* Checked-Out Gear */}
            {(snapshot?.activeCheckouts || []).length > 0 && (
              <div>
                <div className={styles.label}>Active Lab Gear</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  {snapshot.activeCheckouts.map((c: any) => (
                    <div key={c.id} style={{ fontSize: "0.82rem", padding: "0.5rem 0.7rem", borderRadius: 8, background: "#faf8f4", border: "1px solid #e5ded5", display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <Cpu size={13} color="#84243a" />
                      <strong>{c.quantity || 1}x {c.partName}</strong>
                      <span style={{ color: "#6f665e", marginLeft: "auto" }}>{c.status || "Checked Out"}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent Audit Trail */}
            {(snapshot?.auditLogs || []).length > 0 && (
              <div>
                <div className={styles.label}>Audit History</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                  {snapshot.auditLogs.slice(0, 8).map((log: any) => (
                    <div key={log.id} style={{ fontSize: "0.76rem", padding: "0.45rem 0.65rem", borderRadius: 8, background: "#fcfaf6", border: "1px solid #eee7dc" }}>
                      <strong>{String(log.action).replace(/_/g, " ")}</strong>{" "}
                      <span style={{ color: "#6f665e" }}>
                        by {log.actor_name || "System"} • {new Date(log.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Footer for Access Save */}
      {tab === "access" && member && (
        <div className={styles.drawerFooter}>
          {mode === "drawer" && onClose && (
            <button type="button" className={styles.secondaryBtn} onClick={onClose}>
              Cancel
            </button>
          )}
          <button type="button" className={styles.primaryBtn} disabled={savingAccess} onClick={handleSaveAccess}>
            {savingAccess ? "Saving..." : "Save Access & Courses"}
          </button>
        </div>
      )}
    </>
  );

  if (mode === "page") {
    return (
      <div className={styles.card} style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        {content}
      </div>
    );
  }

  return (
    <div className={styles.drawerOverlay} onClick={onClose} role="dialog" aria-modal="true">
      <div className={`${styles.drawerPanel} ${styles.drawerPanelWide}`} onClick={(e) => e.stopPropagation()}>
        {content}
      </div>
    </div>
  );
}
