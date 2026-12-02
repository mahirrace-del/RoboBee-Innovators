"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, setDoc } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, MessageCircle } from "lucide-react";
import {
  buildMemberWelcomeMessage,
  buildWhatsAppDeepLink,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_PORTAL_URL,
  WELCOME_SCHEDULE_STORAGE_KEY,
} from "@/lib/welcomeMessage";

interface MergedApp {
  key: string;
  recruitmentId?: string;
  userId?: string;
  name: string;
  email: string;
  phone: string;
  gender?: string;
  classLevel?: string;
  institution?: string;
  department?: string;
  skills?: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  submittedAt?: string;
}

interface WelcomeBannerState {
  type: "success" | "warning" | "error";
  summary: string;
  detail?: string;
  fallbackWaMeUrl?: string;
  messageText?: string;
  copied?: boolean;
}

export default function AdminRecruitmentPage() {
  const { role } = useAuth();
  const [recruitmentDocs, setRecruitmentDocs] = useState<any[]>([]);
  const [userDocs, setUserDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("pending");

  const [nextClassSchedule, setNextClassSchedule] = useState(DEFAULT_CLASS_SCHEDULE);
  const [showPreview, setShowPreview] = useState(false);
  const [approvingKey, setApprovingKey] = useState<string | null>(null);
  const [welcomeBanner, setWelcomeBanner] = useState<WelcomeBannerState | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(WELCOME_SCHEDULE_STORAGE_KEY);
      if (saved && saved.trim()) {
        setNextClassSchedule(saved);
      }
    }
  }, []);

  const handleClassScheduleChange = (val: string) => {
    setNextClassSchedule(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WELCOME_SCHEDULE_STORAGE_KEY, val);
    }
  };

  useEffect(() => {
    if (role !== "admin") return;

    const unsubRec = onSnapshot(query(collection(db, "recruitment")), (snapshot) => {
      setRecruitmentDocs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });

    const unsubUsers = onSnapshot(query(collection(db, "users")), (snapshot) => {
      setUserDocs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });

    return () => {
      unsubRec();
      unsubUsers();
    };
  }, [role]);

  const applications = useMemo<MergedApp[]>(() => {
    const byEmail = new Map<string, any>();
    const byUid = new Map<string, any>();
    userDocs.forEach((u) => {
      byUid.set(u.id, u);
      if (u.email) byEmail.set(String(u.email).toLowerCase().trim(), u);
    });

    const seenUserIds = new Set<string>();
    const seenEmails = new Set<string>();
    const list: MergedApp[] = [];

    recruitmentDocs.forEach((r) => {
      const email = String(r.email || "").toLowerCase().trim();
      const matchedUser = (r.uid && byUid.get(r.uid)) || (email && byEmail.get(email)) || null;
      const userId = matchedUser?.id || r.uid;
      if (userId) seenUserIds.add(userId);
      if (email) seenEmails.add(email);

      const userRole = matchedUser?.role;
      const derivedStatus: "pending" | "approved" | "rejected" =
        userRole === "member" || userRole === "admin"
          ? "approved"
          : userRole === "declined"
          ? "rejected"
          : r.status === "approved" || r.status === "rejected"
          ? r.status
          : "pending";

      list.push({
        key: `rec_${r.id}`,
        recruitmentId: r.id,
        userId,
        name: r.name || matchedUser?.name || "Applicant",
        email: r.email || matchedUser?.email || "",
        phone: r.phone || matchedUser?.phone || "",
        gender: r.gender || matchedUser?.gender,
        classLevel: r.classLevel || matchedUser?.classLevel,
        institution: r.institution || matchedUser?.institution,
        department: r.department || matchedUser?.department,
        skills: r.skills,
        reason: r.reason,
        status: derivedStatus,
        submittedAt: r.submittedAt || matchedUser?.joinedAt || matchedUser?.createdAt,
      });
    });

    userDocs.forEach((u) => {
      const email = String(u.email || "").toLowerCase().trim();
      if (u.role !== "pending" && u.role !== "declined") return;
      if (seenUserIds.has(u.id) || (email && seenEmails.has(email))) return;
      list.push({
        key: `usr_${u.id}`,
        userId: u.id,
        name: u.name || "Applicant",
        email: u.email || "",
        phone: u.phone || "",
        gender: u.gender,
        classLevel: u.classLevel,
        institution: u.institution,
        department: u.department,
        skills: u.skills,
        reason: u.reason,
        status: u.role === "declined" ? "rejected" : "pending",
        submittedAt: u.joinedAt || u.createdAt,
      });
    });

    list.sort((a, b) => {
      const ta = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const tb = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
      return tb - ta;
    });
    return list;
  }, [recruitmentDocs, userDocs]);

  const filteredApplications = useMemo(
    () => applications.filter((a) => statusFilter === "all" || a.status === statusFilter),
    [applications, statusFilter]
  );

  const showReadyMadeWelcome = (app: MergedApp, fromApproval: boolean) => {
    const portalUrl =
      typeof window !== "undefined" ? `${window.location.origin}/portal` : DEFAULT_PORTAL_URL;
    const messageText = buildMemberWelcomeMessage({
      name: app.name,
      email: app.email,
      classSchedule: nextClassSchedule.trim() || DEFAULT_CLASS_SCHEDULE,
      portalUrl,
    });
    const fallbackWaMeUrl = app.phone
      ? buildWhatsAppDeepLink(app.phone, messageText)
      : "";

    setWelcomeBanner({
      type: "success",
      summary: fromApproval
        ? `Approved ${app.name} as a Member ✓ — Ready-Made Welcome Message`
        : `Ready-Made Welcome Message for ${app.name}`,
      detail:
        "Copy the welcome message below and send it manually from your own WhatsApp account.",
      fallbackWaMeUrl: fallbackWaMeUrl || undefined,
      messageText,
      copied: false,
    });
  };

  const handleUpdateStatus = async (app: MergedApp, newStatus: "approved" | "rejected") => {
    if (approvingKey === app.key) return;
    setApprovingKey(app.key);
    try {
      if (app.recruitmentId) {
        await updateDoc(doc(db, "recruitment", app.recruitmentId), { status: newStatus });
      }
      if (app.userId) {
        await setDoc(
          doc(db, "users", app.userId),
          {
            role: newStatus === "approved" ? "member" : "declined",
            ...(newStatus === "approved"
              ? {
                  rolePreset: "member",
                  permissions: [],
                  roleTitle: "",
                  allowedCourses: ["junior_explorers"],
                  approvedAt: new Date().toISOString(),
                }
              : {}),
          },
          { merge: true }
        );
      }

      if (newStatus === "approved") {
        showReadyMadeWelcome(app, true);
      } else {
        setWelcomeBanner({
          type: "warning",
          summary: `Declined application from ${app.name}.`,
        });
      }
    } catch (error) {
      console.error("Error updating status:", error);
      alert("Failed to update status.");
    } finally {
      setApprovingKey(null);
    }
  };

  const handleDelete = async (app: MergedApp) => {
    if (window.confirm(`Are you sure you want to permanently delete ${app.name}'s application?`)) {
      try {
        if (app.recruitmentId) {
          await deleteDoc(doc(db, "recruitment", app.recruitmentId));
        }
        if (app.userId && app.status !== "approved") {
          await deleteDoc(doc(db, "users", app.userId));
        }
      } catch (error) {
        console.error("Error deleting document:", error);
      }
    }
  };

  if (role !== "admin") {
    return <div style={{ color: "#ff5555" }}>Access Denied. Admin privileges required.</div>;
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.25rem" }}>
        <div>
          <h1 style={{ fontSize: "2rem", marginBottom: "0.4rem", color: "var(--text-primary)" }}>
            Recruitment Applications
          </h1>
          <p style={{ color: "var(--text-secondary)" }}>
            Review and approve new member applications to join RoboBee Innovators.
          </p>
        </div>
        <Link
          href="/dashboard/members?tab=recruitment"
          style={{
            background: "#6B0F24",
            color: "#ffffff",
            border: "1px solid #9c6f18",
            padding: "0.6rem 1.25rem",
            borderRadius: "8px",
            fontSize: "0.85rem",
            fontWeight: 700,
            textDecoration: "none",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.45rem",
          }}
        >
          Open Consolidated Member Portal &rarr;
        </Link>
      </div>

      {/* Status Filter Pills */}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginBottom: "1rem" }}>
        {["pending", "approved", "rejected", "all"].map((st) => {
          const count =
            st === "all"
              ? applications.length
              : applications.filter((a) => a.status === st).length;
          const isSel = statusFilter === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              style={{
                padding: "0.45rem 0.9rem",
                borderRadius: "8px",
                border: `1px solid ${isSel ? "#9c6f18" : "var(--border-subtle, #dfd7cc)"}`,
                background: isSel ? "#6B0F24" : "var(--bg-secondary, #ffffff)",
                color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer",
                textTransform: "capitalize",
                display: "inline-flex",
                alignItems: "center",
                gap: "0.35rem",
              }}
            >
              <span>{st}</span>
              <span
                style={{
                  padding: "0.1rem 0.4rem",
                  borderRadius: "999px",
                  fontSize: "0.7rem",
                  background: isSel ? "rgba(255, 255, 255, 0.25)" : "var(--bg-primary, #f7f5f1)",
                  color: isSel ? "#ffffff" : "var(--text-secondary, #6f665e)",
                }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Manual Ready-Made Welcome Message Settings Bar */}
      <div
        className="glass-panel"
        style={{
          padding: "0.9rem 1.1rem",
          marginBottom: "1rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.65rem",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.9rem",
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.88rem",
              fontWeight: 700,
              color: "#6B0F24",
            }}
          >
            <MessageCircle size={16} />
            <span>Manual WhatsApp Welcome Template (Generated ready to copy after approval)</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-secondary)" }}>
              Next Class Schedule:
            </span>
            <input
              type="text"
              value={nextClassSchedule}
              onChange={(e) => handleClassScheduleChange(e.target.value)}
              placeholder="Friday at 4:00 PM"
              style={{
                padding: "0.38rem 0.65rem",
                borderRadius: "6px",
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-primary)",
                fontSize: "0.84rem",
                fontWeight: 600,
                color: "var(--text-primary)",
                minWidth: "185px",
              }}
            />
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              style={{
                padding: "0.38rem 0.75rem",
                borderRadius: "6px",
                border: "1px solid #d5cab9",
                background: showPreview ? "#6B0F24" : "#ffffff",
                color: showPreview ? "#ffffff" : "#6B0F24",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {showPreview ? "Hide Template Preview" : "Preview Template"}
            </button>
          </div>
        </div>

        {showPreview && (
          <pre
            style={{
              margin: 0,
              padding: "0.75rem 0.9rem",
              borderRadius: "8px",
              background: "#ffffff",
              border: "1px dashed #c8bcaa",
              fontFamily: "inherit",
              fontSize: "0.8rem",
              lineHeight: 1.5,
              color: "#27211d",
              whiteSpace: "pre-wrap",
            }}
          >
            {buildMemberWelcomeMessage({
              name: "Applicant Name",
              email: "applicant@email.com",
              classSchedule: nextClassSchedule,
              portalUrl:
                typeof window !== "undefined"
                  ? `${window.location.origin}/portal`
                  : DEFAULT_PORTAL_URL,
            })}
          </pre>
        )}
      </div>

      {welcomeBanner && (
        <div
          style={{
            padding: "1rem 1.15rem",
            borderRadius: "10px",
            marginBottom: "1rem",
            background:
              welcomeBanner.type === "success"
                ? "#f0fdf4"
                : welcomeBanner.type === "warning"
                ? "#fffbeb"
                : "#fef2f2",
            border: `1px solid ${
              welcomeBanner.type === "success"
                ? "#86efac"
                : welcomeBanner.type === "warning"
                ? "#fcd34d"
                : "#fca5a5"
            }`,
            color:
              welcomeBanner.type === "success"
                ? "#14532d"
                : welcomeBanner.type === "warning"
                ? "#78350f"
                : "#991b1b",
            display: "flex",
            flexDirection: "column",
            gap: "0.65rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: "0.94rem" }}>{welcomeBanner.summary}</div>
              {welcomeBanner.detail && (
                <div style={{ fontSize: "0.82rem", marginTop: "0.2rem", opacity: 0.92 }}>
                  {welcomeBanner.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setWelcomeBanner(null)}
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                fontSize: "1.2rem",
                lineHeight: 1,
                cursor: "pointer",
              }}
            >
              &times;
            </button>
          </div>
          {welcomeBanner.messageText && (
            <textarea
              readOnly
              rows={8}
              value={welcomeBanner.messageText}
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              style={{
                width: "100%",
                padding: "0.75rem 0.9rem",
                borderRadius: "8px",
                border: "1px solid #bbf7d0",
                background: "#ffffff",
                color: "#1f2937",
                fontFamily: "inherit",
                fontSize: "0.82rem",
                lineHeight: 1.5,
                resize: "vertical",
              }}
            />
          )}
          {(welcomeBanner.fallbackWaMeUrl || welcomeBanner.messageText) && (
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
              {welcomeBanner.messageText && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(welcomeBanner.messageText || "");
                    setWelcomeBanner((prev) => (prev ? { ...prev, copied: true } : prev));
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "0.48rem 0.95rem",
                    borderRadius: "6px",
                    background: "#15803d",
                    border: "none",
                    color: "#ffffff",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {welcomeBanner.copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>
                    {welcomeBanner.copied ? "Copied Welcome Message!" : "Copy Welcome Message"}
                  </span>
                </button>
              )}
              {welcomeBanner.fallbackWaMeUrl && (
                <a
                  href={welcomeBanner.fallbackWaMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "0.48rem 0.95rem",
                    borderRadius: "6px",
                    background: "#ffffff",
                    border: "1px solid #15803d",
                    color: "#15803d",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={14} />
                  <span>Open in Your WhatsApp</span>
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p>Loading applications...</p>
      ) : filteredApplications.length === 0 ? (
        <div className="glass-panel" style={{ padding: "2rem", textAlign: "center", color: "var(--text-secondary)" }}>
          No {statusFilter === "all" ? "" : statusFilter} applications found.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {filteredApplications.map((app) => (
            <div key={app.key} className="glass-panel" style={{ padding: "1.5rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
                <div>
                  <h3 style={{ fontSize: "1.2rem", color: "var(--text-primary)", margin: 0 }}>{app.name}</h3>
                  <div style={{ color: "var(--accent-primary)", fontSize: "0.9rem", marginTop: "0.2rem" }}>
                    {app.email} • {app.phone || "No phone"}
                  </div>
                  <div style={{ color: "var(--text-secondary)", fontSize: "0.88rem", marginTop: "0.25rem", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                    {app.gender && <span>Gender: <strong>{app.gender}</strong></span>}
                    {app.classLevel && <span>Class: <strong>{app.classLevel}</strong></span>}
                    {(app.institution || app.department) && (
                      <span>School / Institution: <strong>{app.institution || app.department}</strong></span>
                    )}
                  </div>
                </div>
                <div
                  style={{
                    padding: "0.3rem 0.8rem",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "0.8rem",
                    fontWeight: "700",
                    textTransform: "uppercase",
                    backgroundColor:
                      app.status === "pending"
                        ? "rgba(245, 184, 0, 0.15)"
                        : app.status === "approved"
                        ? "rgba(16, 185, 129, 0.15)"
                        : "rgba(220, 38, 38, 0.15)",
                    color:
                      app.status === "pending"
                        ? "#9c6f18"
                        : app.status === "approved"
                        ? "#065f46"
                        : "#991b1b",
                    border: `1px solid ${
                      app.status === "pending"
                        ? "rgba(245, 184, 0, 0.35)"
                        : app.status === "approved"
                        ? "rgba(16, 185, 129, 0.35)"
                        : "rgba(220, 38, 38, 0.35)"
                    }`,
                  }}
                >
                  {app.status}
                </div>
              </div>

              {app.skills && (
                <div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", fontWeight: "700", marginBottom: "0.15rem" }}>SKILLS</div>
                  <div style={{ color: "var(--text-primary)", fontSize: "0.92rem" }}>{app.skills}</div>
                </div>
              )}

              {app.reason && (
                <div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", fontWeight: "700", marginBottom: "0.15rem" }}>REASON FOR JOINING</div>
                  <div style={{ color: "var(--text-primary)", fontSize: "0.92rem", background: "var(--bg-primary)", border: "1px solid var(--border-subtle)", padding: "0.85rem", borderRadius: "var(--radius-sm)", lineHeight: "1.45" }}>
                    {app.reason}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: "0.8rem", borderTop: "1px solid var(--border-subtle)", paddingTop: "0.9rem", flexWrap: "wrap", alignItems: "center" }}>
                {app.status !== "approved" && (
                  <button
                    type="button"
                    disabled={approvingKey === app.key}
                    onClick={() => handleUpdateStatus(app, "approved")}
                    style={{ padding: "0.6rem 1.2rem", background: "#16a34a", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", fontWeight: "700", cursor: "pointer" }}
                  >
                    {approvingKey === app.key ? "Approving..." : "Approve Recruit"}
                  </button>
                )}
                {app.status === "approved" && (
                  <button
                    type="button"
                    onClick={() => showReadyMadeWelcome(app, false)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "0.55rem 0.95rem",
                      background: "#f0fdf4",
                      color: "#15803d",
                      border: "1px solid #15803d",
                      borderRadius: "var(--radius-sm)",
                      fontWeight: 700,
                      fontSize: "0.84rem",
                      cursor: "pointer",
                    }}
                  >
                    <Copy size={15} />
                    <span>Show / Copy Welcome Message</span>
                  </button>
                )}
                {app.status !== "rejected" && (
                  <button
                    type="button"
                    onClick={() => handleUpdateStatus(app, "rejected")}
                    style={{ padding: "0.6rem 1.2rem", background: "transparent", border: "1px solid #dc2626", color: "#dc2626", borderRadius: "var(--radius-sm)", fontWeight: "700", cursor: "pointer" }}
                  >
                    Reject
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(app)}
                  style={{ padding: "0.6rem 1.2rem", marginLeft: "auto", background: "transparent", color: "var(--text-secondary)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-subtle)", cursor: "pointer" }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
