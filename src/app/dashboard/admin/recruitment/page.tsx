"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, setDoc } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, MessageCircle } from "lucide-react";
import {
  buildMemberWelcomeMessage,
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
  welcomeWhatsAppSentAt?: string;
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
  const { role, user: currentUser } = useAuth();
  const [recruitmentDocs, setRecruitmentDocs] = useState<any[]>([]);
  const [userDocs, setUserDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [autoSendWhatsApp, setAutoSendWhatsApp] = useState(true);
  const [nextClassSchedule, setNextClassSchedule] = useState(DEFAULT_CLASS_SCHEDULE);
  const [showPreview, setShowPreview] = useState(false);
  const [sendingWelcomeKey, setSendingWelcomeKey] = useState<string | null>(null);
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
        welcomeWhatsAppSentAt: r.welcomeWhatsAppSentAt || matchedUser?.welcomeWhatsAppSentAt,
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
        welcomeWhatsAppSentAt: u.welcomeWhatsAppSentAt,
      });
    });

    list.sort((a, b) => {
      const ta = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
      const tb = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
      return tb - ta;
    });
    return list;
  }, [recruitmentDocs, userDocs]);

  const sendWelcomeToApp = async (app: MergedApp, fromApproval: boolean) => {
    if (!app.phone || !app.phone.trim()) {
      setWelcomeBanner({
        type: "warning",
        summary: fromApproval
          ? `Approved ${app.name}, but no phone number is on file for WhatsApp.`
          : `Cannot send WhatsApp to ${app.name}: no phone number on file.`,
      });
      return;
    }

    setSendingWelcomeKey(app.key);
    try {
      const idToken = currentUser ? await currentUser.getIdToken() : "";
      const portalUrl =
        typeof window !== "undefined" ? `${window.location.origin}/portal` : DEFAULT_PORTAL_URL;

      const res = await fetch("/api/whatsapp/welcome-member", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          name: app.name,
          phone: app.phone,
          email: app.email,
          institution: app.institution,
          classLevel: app.classLevel,
          classSchedule: nextClassSchedule.trim() || DEFAULT_CLASS_SCHEDULE,
          portalUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to send WhatsApp welcome message.");
      }

      if (data.dispatched) {
        const sentAt = new Date().toISOString();
        if (app.recruitmentId) {
          await updateDoc(doc(db, "recruitment", app.recruitmentId), {
            welcomeWhatsAppSentAt: sentAt,
          }).catch(() => {});
        }
        if (app.userId) {
          await setDoc(
            doc(db, "users", app.userId),
            { welcomeWhatsAppSentAt: sentAt },
            { merge: true }
          ).catch(() => {});
        }

        setWelcomeBanner({
          type: "success",
          summary: `${
            fromApproval ? `Approved ${app.name} and sent` : "Sent"
          } WhatsApp welcome message to +${data.normalizedPhone || app.phone}!`,
          detail: data.usedTemplate
            ? "Delivered using approved Meta WhatsApp template."
            : "Dispatched via your linked Meta WhatsApp Cloud API (if the contact has never messaged you before, use Open in WhatsApp below if Meta holds it outside the 24h window).",
          fallbackWaMeUrl: data.fallbackWaMeUrl,
          messageText: data.messageText,
        });
      } else {
        setWelcomeBanner({
          type: "warning",
          summary: `${
            fromApproval ? `Approved ${app.name}, but automated` : "Automated"
          } WhatsApp delivery failed (${
            data.errorMessage || "Outside 24-hour customer service window"
          }).`,
          detail:
            "Use the 1-click button below to open your WhatsApp with the message pre-filled.",
          fallbackWaMeUrl: data.fallbackWaMeUrl,
          messageText: data.messageText,
        });
      }
    } catch (waErr: any) {
      setWelcomeBanner({
        type: "error",
        summary: `${
          fromApproval ? `Approved ${app.name}, but WhatsApp` : "WhatsApp"
        } welcome error: ${waErr?.message || "Request failed."}`,
      });
    } finally {
      setSendingWelcomeKey(null);
    }
  };

  const handleUpdateStatus = async (app: MergedApp, newStatus: "approved" | "rejected") => {
    if (sendingWelcomeKey === app.key) return;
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
                  allowedCourses: ["junior_explorers"],
                  approvedAt: new Date().toISOString(),
                }
              : {}),
          },
          { merge: true }
        );
      }

      if (newStatus === "approved" && autoSendWhatsApp) {
        await sendWelcomeToApp(app, true);
      } else if (newStatus === "approved") {
        setWelcomeBanner({
          type: "success",
          summary: `Approved ${app.name} as a RoboBee Innovators member.`,
        });
      }
    } catch (error) {
      console.error("Error updating status:", error);
      alert("Failed to update status.");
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
            Review and approve new applications to join RoboBee Innovators.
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

      {/* Automated WhatsApp Welcome Config Bar */}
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
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.88rem",
              fontWeight: 700,
              color: "#6B0F24",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={autoSendWhatsApp}
              onChange={(e) => setAutoSendWhatsApp(e.target.checked)}
              style={{ accentColor: "#6B0F24", width: "16px", height: "16px" }}
            />
            <MessageCircle size={16} />
            <span>Auto-send WhatsApp welcome when accepting recruits</span>
          </label>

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
              {showPreview ? "Hide Preview" : "Preview Message"}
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
            padding: "0.9rem 1.05rem",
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
            gap: "0.5rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>{welcomeBanner.summary}</div>
              {welcomeBanner.detail && (
                <div style={{ fontSize: "0.8rem", marginTop: "0.2rem", opacity: 0.92 }}>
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
          {(welcomeBanner.fallbackWaMeUrl || welcomeBanner.messageText) && (
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
              {welcomeBanner.fallbackWaMeUrl && (
                <a
                  href={welcomeBanner.fallbackWaMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "0.42rem 0.85rem",
                    borderRadius: "6px",
                    background: "#15803d",
                    color: "#ffffff",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  <ExternalLink size={13} />
                  <span>
                    {welcomeBanner.type === "warning"
                      ? "Open in WhatsApp to Send Now"
                      : "Open in WhatsApp"}
                  </span>
                </a>
              )}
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
                    padding: "0.42rem 0.85rem",
                    borderRadius: "6px",
                    background: "#ffffff",
                    border: "1px solid #d1d5db",
                    color: "#1f2937",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {welcomeBanner.copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{welcomeBanner.copied ? "Copied!" : "Copy Message"}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p>Loading applications...</p>
      ) : applications.length === 0 ? (
        <div className="glass-panel" style={{ padding: "2rem", textAlign: "center", color: "var(--text-secondary)" }}>
          No applications found.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {applications.map((app) => (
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
                    disabled={sendingWelcomeKey === app.key}
                    onClick={() => handleUpdateStatus(app, "approved")}
                    style={{ padding: "0.6rem 1.2rem", background: "#16a34a", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", fontWeight: "700", cursor: "pointer" }}
                  >
                    {sendingWelcomeKey === app.key
                      ? "Approving & Sending WhatsApp..."
                      : autoSendWhatsApp
                      ? "Approve & Send Welcome WhatsApp"
                      : "Approve Recruit"}
                  </button>
                )}
                {app.status === "approved" && app.phone?.trim() && (
                  <button
                    type="button"
                    disabled={sendingWelcomeKey === app.key}
                    onClick={() => sendWelcomeToApp(app, false)}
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
                    <MessageCircle size={15} />
                    <span>
                      {sendingWelcomeKey === app.key
                        ? "Sending..."
                        : app.welcomeWhatsAppSentAt
                        ? "Resend Welcome WhatsApp"
                        : "Send Welcome WhatsApp"}
                    </span>
                  </button>
                )}
                {app.welcomeWhatsAppSentAt && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "0.78rem",
                      fontWeight: 700,
                      color: "#15803d",
                      background: "#dcfce7",
                      padding: "0.3rem 0.65rem",
                      borderRadius: "999px",
                    }}
                  >
                    <Check size={13} />
                    <span>WhatsApp Welcomed</span>
                  </span>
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
