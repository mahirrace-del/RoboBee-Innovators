"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, setDoc } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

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

export default function AdminRecruitmentPage() {
  const { role } = useAuth();
  const [recruitmentDocs, setRecruitmentDocs] = useState<any[]>([]);
  const [userDocs, setUserDocs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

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

  const handleUpdateStatus = async (app: MergedApp, newStatus: "approved" | "rejected") => {
    try {
      if (app.recruitmentId) {
        await updateDoc(doc(db, "recruitment", app.recruitmentId), { status: newStatus });
      }
      if (app.userId) {
        await setDoc(
          doc(db, "users", app.userId),
          {
            role: newStatus === "approved" ? "member" : "declined",
            ...(newStatus === "approved" ? { allowedCourses: ["junior_explorers"] } : {}),
          },
          { merge: true }
        );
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "1rem", marginBottom: "1.5rem" }}>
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

              <div style={{ display: "flex", gap: "0.8rem", borderTop: "1px solid var(--border-subtle)", paddingTop: "0.9rem" }}>
                {app.status !== "approved" && (
                  <button
                    onClick={() => handleUpdateStatus(app, "approved")}
                    style={{ padding: "0.6rem 1.2rem", background: "#16a34a", color: "#fff", border: "none", borderRadius: "var(--radius-sm)", fontWeight: "700", cursor: "pointer" }}
                  >
                    Approve Recruit
                  </button>
                )}
                {app.status !== "rejected" && (
                  <button
                    onClick={() => handleUpdateStatus(app, "rejected")}
                    style={{ padding: "0.6rem 1.2rem", background: "transparent", border: "1px solid #dc2626", color: "#dc2626", borderRadius: "var(--radius-sm)", fontWeight: "700", cursor: "pointer" }}
                  >
                    Reject
                  </button>
                )}
                <button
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
