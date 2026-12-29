"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { BLOOD_GROUP_OPTIONS, CLASS_LEVEL_OPTIONS, GENDER_OPTIONS } from "@/lib/memberOptions";
import {
  computeProfileDiffs,
  ProfileChangeRequestDoc,
  PROFILE_FIELD_LABELS,
} from "@/lib/profileChangeTypes";
import { deriveMemberIdCardData } from "@/lib/memberIdCardTypes";
import { exportMemberIdCardsPDF, type IdCardPdfFormat } from "@/lib/memberIdCardGenerator";
import { IdCardCanvasStage } from "@/components/members/IdCardCanvasStage";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import styles from "../lab/lab.module.css";

export default function ProfilePage() {
  const { user, userData, role, canManage } = useAuth();

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [classLevel, setClassLevel] = useState("");
  const [institution, setInstitution] = useState("");
  const [skills, setSkills] = useState("");
  const [bio, setBio] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  const [requests, setRequests] = useState<ProfileChangeRequestDoc[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "warning" | "error";
    title: string;
    message: string;
  } | null>(null);

  const currentPortalEmail = String(userData?.email || user?.email || "")
    .trim()
    .toLowerCase();
  const memberCode = user
    ? String(userData?.memberCode || "").trim() || `RB-${user.uid.slice(0, 6).toUpperCase()}`
    : "";

  const [exportingCardFormat, setExportingCardFormat] = useState<IdCardPdfFormat | null>(null);
  const myCardData = useMemo(() => {
    if (!user) return null;
    return deriveMemberIdCardData({
      ...(userData || {}),
      uid: user.uid,
      email: currentPortalEmail,
      name: userData?.name || user.displayName || "",
      bloodGroup: bloodGroup || userData?.bloodGroup || "",
      memberCode,
    });
  }, [user, userData, currentPortalEmail, bloodGroup, memberCode]);

  const handleDownloadOwnCard = async (fmt: IdCardPdfFormat) => {
    if (!myCardData) return;
    setExportingCardFormat(fmt);
    try {
      await exportMemberIdCardsPDF([myCardData], fmt);
    } finally {
      setExportingCardFormat(null);
    }
  };

  const loadMyRequests = useCallback(async () => {
    if (!user) return;
    setLoadingRequests(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/profile-change-requests", {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.requests)) {
          setRequests(data.requests);
        }
      }
    } catch (err) {
      console.warn("Could not load profile change requests:", err);
    } finally {
      setLoadingRequests(false);
    }
  }, [user]);

  useEffect(() => {
    if (userData) {
      setName(userData.name || "");
      setUsername(userData.username || "");
      setEmail(String(userData.email || user?.email || "").trim().toLowerCase());
      setPhone(userData.phone || "");
      setGender(userData.gender || "");
      setBloodGroup(String(userData.bloodGroup || "").toUpperCase());
      setClassLevel(userData.classLevel || "");
      setInstitution(userData.institution || userData.department || "");
      setSkills(userData.skills || "");
      setBio(userData.bio || "");
    }
  }, [userData, user]);

  useEffect(() => {
    if (user && role !== "admin") {
      loadMyRequests();
    }
  }, [user, role, loadMyRequests]);

  if (!user || !userData) {
    return <div style={{ color: "var(--text-secondary)" }}>Loading profile...</div>;
  }

  const normalizedInputEmail = email.trim().toLowerCase();
  const isEmailChanged = normalizedInputEmail !== currentPortalEmail;
  const isPasswordChanged = newPassword.length > 0;
  const requiresCurrentPassword = isEmailChanged || isPasswordChanged;

  const pendingRequest = requests.find((r) => r.status === "pending") || null;
  const latestReviewed =
    requests.find((r) => r.status === "approved" || r.status === "rejected") || null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (isPasswordChanged && newPassword.length < 6) {
      setFeedback({
        type: "error",
        title: "Password too short",
        message: "New password must be at least 6 characters long.",
      });
      return;
    }

    if (isPasswordChanged && newPassword !== confirmNewPassword) {
      setFeedback({
        type: "error",
        title: "Passwords do not match",
        message: "Please make sure New Password and Confirm New Password match exactly.",
      });
      return;
    }

    if (requiresCurrentPassword && !currentPassword && role !== "admin") {
      setFeedback({
        type: "error",
        title: "Current Password Required",
        message:
          "Please enter your current password to verify your identity before requesting an email or password change.",
      });
      return;
    }

    setIsSaving(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/profile-change-requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name,
          username,
          email: normalizedInputEmail,
          phone,
          gender,
          bloodGroup,
          classLevel,
          institution,
          skills,
          bio,
          currentPassword,
          newPassword,
          applyImmediately: role === "admin",
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: "error",
          title: "Could Not Submit Changes",
          message: data?.error || "Failed to process profile changes.",
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");

      if (data.passwordUpdatedImmediately && data.appliedImmediately) {
        setFeedback({
          type: "success",
          title: "New Password Saved ✓",
          message:
            "Your new password is active right away. You can sign in with it from now on.",
        });
      } else if (data.appliedImmediately) {
        setFeedback({
          type: "success",
          title: "Admin Profile Updated ✓",
          message: data.verificationEmailSent
            ? "Profile saved! A Firebase verification email was sent to confirm your new login email address."
            : "All profile updates have been applied directly on the server.",
        });
      } else {
        await loadMyRequests();
        setFeedback({
          type: "success",
          title: data.passwordUpdatedImmediately
            ? "Password Updated & Profile Request Submitted ✓"
            : "Change Request Submitted for Approval ✓",
          message: data.passwordUpdatedImmediately
            ? "Your new password is active immediately! Your other profile updates have been sent to the Admin team for approval."
            : "Your requested updates have been sent to the Admin team. Once approved, all updated details (including your new email/password) will take effect on the server.",
        });
      }
    } catch (error: any) {
      console.error("Error updating profile:", error);
      setFeedback({
        type: "error",
        title: "Request Failed",
        message: error?.message || "Unexpected error while submitting changes.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelPending = async (requestId: string) => {
    setCancellingId(requestId);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/profile-change-requests?id=${encodeURIComponent(requestId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setFeedback({
          type: "error",
          title: "Could Not Cancel Request",
          message: data?.error || "Failed to cancel pending request.",
        });
        return;
      }
      await loadMyRequests();
      setFeedback({
        type: "warning",
        title: "Pending Request Cancelled",
        message: "Your pending change request was cancelled and any temporary credential data cleared.",
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        title: "Cancellation Error",
        message: err?.message || "Could not cancel pending request.",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const pendingDiffs = pendingRequest
    ? computeProfileDiffs(pendingRequest.currentValues, pendingRequest.requestedValues)
    : [];

  return (
    <div style={{ maxWidth: "780px" }}>
      <div style={{ marginBottom: "1.75rem" }}>
        <h1 style={{ fontSize: "2rem", color: "var(--text-primary)", marginBottom: "0.35rem" }}>
          My Profile &amp; Login Settings
        </h1>
        <p style={{ color: "var(--text-secondary)", margin: 0 }}>
          {role === "admin"
            ? "Manage your administrator profile and login credentials."
            : "Edit your details, email address, or password and submit them for Admin approval. Your Member ID stays permanently locked."}
        </p>
      </div>

      {role === "pending" && (
        <div
          style={{
            background: "rgba(244, 179, 4, 0.1)",
            borderLeft: "4px solid #F4B304",
            padding: "1rem",
            marginBottom: "1.5rem",
            borderRadius: "8px",
            color: "var(--text-primary)",
          }}
        >
          <strong>Account Status: Pending Approval</strong>
          <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.9rem", color: "var(--text-secondary)" }}>
            Your account has been created. Please wait for an Admin to verify your recruitment and
            grant you full access to the portal.
          </p>
        </div>
      )}

      {userData?.mustChangePassword && (
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #fcd34d",
            borderLeft: "4px solid #d97706",
            padding: "1rem 1.15rem",
            borderRadius: "10px",
            marginBottom: "1.35rem",
            color: "#78350f",
            fontSize: "0.88rem",
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
            <KeyRound size={16} />
            <span>Temporary Password Active — Set Your Own Password</span>
          </div>
          <div style={{ marginTop: "0.3rem" }}>
            An Administrator issued you temporary login access. Under{" "}
            <strong>Password &amp; Login Security</strong> below, enter your temporary password as{" "}
            <strong>Current Password</strong> and choose your own new password. Your new password
            takes effect immediately, and you can also update any other profile info on this page.
          </div>
        </div>
      )}

      {userData?.emailVerificationPending && (
        <div
          style={{
            background: "#eff6ff",
            border: "1px solid #bfdbfe",
            borderLeft: "4px solid #2563eb",
            padding: "0.95rem 1.1rem",
            borderRadius: "10px",
            marginBottom: "1.35rem",
            color: "#1e3a8a",
            fontSize: "0.88rem",
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
            <Mail size={16} />
            <span>New Email Approved: {currentPortalEmail}</span>
          </div>
          <div style={{ marginTop: "0.25rem" }}>
            You can already sign in with <strong>{currentPortalEmail}</strong>. Please also check
            its inbox and click the Firebase verification link to finalize sync.
          </div>
        </div>
      )}

      {feedback && (
        <div
          style={{
            padding: "1rem 1.15rem",
            borderRadius: "10px",
            marginBottom: "1.35rem",
            background:
              feedback.type === "success"
                ? "#f0fdf4"
                : feedback.type === "warning"
                ? "#fffbeb"
                : "#fef2f2",
            border: `1px solid ${
              feedback.type === "success"
                ? "#86efac"
                : feedback.type === "warning"
                ? "#fcd34d"
                : "#fca5a5"
            }`,
            color:
              feedback.type === "success"
                ? "#14532d"
                : feedback.type === "warning"
                ? "#78350f"
                : "#991b1b",
          }}
        >
          <div style={{ fontWeight: 800, fontSize: "0.95rem", display: "flex", alignItems: "center", gap: "6px" }}>
            {feedback.type === "success" ? (
              <CheckCircle2 size={17} />
            ) : (
              <AlertCircle size={17} />
            )}
            <span>{feedback.title}</span>
          </div>
          <div style={{ fontSize: "0.87rem", marginTop: "0.25rem", lineHeight: 1.45 }}>
            {feedback.message}
          </div>
        </div>
      )}

      {/* Pending Change Request Status Banner */}
      {role !== "admin" && pendingRequest && (
        <div
          className="glass-panel"
          style={{
            padding: "1.25rem",
            marginBottom: "1.5rem",
            borderLeft: "4px solid #F5B800",
            background: "rgba(245, 184, 0, 0.06)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "0.75rem",
              marginBottom: "0.85rem",
            }}
          >
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontWeight: 800,
                  color: "#9c6f18",
                  fontSize: "0.95rem",
                }}
              >
                <Clock size={16} />
                <span>Pending Admin Approval</span>
              </div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                Submitted {new Date(pendingRequest.createdAt).toLocaleString()} &bull; Member ID{" "}
                <strong>{pendingRequest.memberCode}</strong>
              </div>
            </div>
            <button
              type="button"
              disabled={cancellingId === pendingRequest.id}
              onClick={() => handleCancelPending(pendingRequest.id)}
              style={{
                padding: "0.42rem 0.85rem",
                borderRadius: "7px",
                border: "1px solid #dc2626",
                background: "#ffffff",
                color: "#dc2626",
                fontWeight: 700,
                fontSize: "0.8rem",
                cursor: "pointer",
              }}
            >
              {cancellingId === pendingRequest.id ? "Cancelling..." : "Cancel Request"}
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", fontSize: "0.85rem" }}>
            {pendingDiffs.map((d) => (
              <div
                key={d.field}
                style={{
                  padding: "0.45rem 0.7rem",
                  borderRadius: "6px",
                  background: "#ffffff",
                  border: "1px solid #ece4d7",
                }}
              >
                <strong>{d.label}:</strong>{" "}
                <span style={{ color: "#6f665e", textDecoration: d.before ? "line-through" : "none" }}>
                  {d.before || "(empty)"}
                </span>{" "}
                &rarr; <strong style={{ color: "#6B0F24" }}>{d.after || "(cleared)"}</strong>
              </div>
            ))}
            {pendingRequest.passwordChangeRequested && (
              <div
                style={{
                  padding: "0.45rem 0.7rem",
                  borderRadius: "6px",
                  background: "#ffffff",
                  border: "1px solid #ece4d7",
                }}
              >
                <strong>Login Password:</strong>{" "}
                <span style={{ color: "#6f665e" }}>&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</span>{" "}
                &rarr; <strong style={{ color: "#6B0F24" }}>New password queued (encrypted)</strong>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Latest Reviewed Request Summary (when no pending request is active) */}
      {role !== "admin" && !pendingRequest && latestReviewed && (
        <div
          style={{
            padding: "0.85rem 1.05rem",
            borderRadius: "10px",
            marginBottom: "1.35rem",
            background: latestReviewed.status === "approved" ? "#f0fdf4" : "#fef2f2",
            border: `1px solid ${
              latestReviewed.status === "approved" ? "#bbf7d0" : "#fecaca"
            }`,
            color: latestReviewed.status === "approved" ? "#166534" : "#991b1b",
            fontSize: "0.84rem",
          }}
        >
          <div style={{ fontWeight: 800, display: "flex", alignItems: "center", gap: "6px" }}>
            {latestReviewed.status === "approved" ? (
              <CheckCircle2 size={15} />
            ) : (
              <XCircle size={15} />
            )}
            <span>
              Last Change Request:{" "}
              {latestReviewed.status === "approved" ? "Approved & Applied" : "Declined"}
              {latestReviewed.reviewedAt
                ? ` (${new Date(latestReviewed.reviewedAt).toLocaleDateString()})`
                : ""}
            </span>
          </div>
          {latestReviewed.adminNote && (
            <div style={{ marginTop: "0.25rem" }}>
              <strong>Admin Note:</strong> {latestReviewed.adminNote}
            </div>
          )}
        </div>
      )}

      <div className="glass-panel" style={{ padding: "2rem" }}>
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "1.35rem" }}>
          {/* Immutable Member ID Card */}
          <div
            style={{
              padding: "0.95rem 1.05rem",
              borderRadius: "10px",
              background: "#faf8f4",
              border: "1px solid #e5dccf",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "0.76rem",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  color: "#6B0F24",
                  letterSpacing: "0.04em",
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Lock size={13} />
                <span>Official Member ID (Permanent &amp; Locked)</span>
              </div>
              <div
                style={{
                  fontSize: "1.25rem",
                  fontWeight: 800,
                  color: "#27211d",
                  marginTop: "0.2rem",
                  letterSpacing: "0.03em",
                }}
              >
                {memberCode}
              </div>
            </div>

            <div
              style={{
                padding: "0.38rem 0.85rem",
                background:
                  role === "admin"
                    ? "rgba(2, 132, 199, 0.12)"
                    : role === "pending"
                    ? "rgba(245, 184, 0, 0.15)"
                    : "rgba(132, 36, 58, 0.1)",
                color:
                  role === "admin"
                    ? "#0369a1"
                    : role === "pending"
                    ? "#9c6f18"
                    : "#84243a",
                border: `1px solid ${
                  role === "admin"
                    ? "rgba(2, 132, 199, 0.3)"
                    : role === "pending"
                    ? "rgba(245, 184, 0, 0.35)"
                    : "rgba(132, 36, 58, 0.25)"
                }`,
                borderRadius: "20px",
                fontSize: "0.78rem",
                fontWeight: 800,
                textTransform: "uppercase",
              }}
            >
              {role}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1.1rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Full Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={styles.input}
                placeholder="Your full name"
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={styles.input}
                placeholder="e.g. mahir_rahman"
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "1.1rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Login Email Address *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.input}
                placeholder="you@example.com"
              />
              <div style={{ fontSize: "0.75rem", color: isEmailChanged ? "#9c6f18" : "var(--text-secondary)", marginTop: "0.3rem", fontWeight: isEmailChanged ? 700 : 400 }}>
                {isEmailChanged
                  ? "Email change detected — once approved, sign in using this updated email address."
                  : "Used to sign in to RoboBee Innovators."}
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Phone / WhatsApp Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={styles.input}
                placeholder="+8801..."
              />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1.1rem" }}>
            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Gender
              </label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className={styles.input}
                style={{ appearance: "auto" }}
              >
                <option value="">Select gender</option>
                {GENDER_OPTIONS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Blood Group
              </label>
              <select
                value={bloodGroup}
                onChange={(e) => setBloodGroup(e.target.value)}
                className={styles.input}
                style={{ appearance: "auto" }}
              >
                <option value="">Select blood group</option>
                {BLOOD_GROUP_OPTIONS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
                {bloodGroup && !(BLOOD_GROUP_OPTIONS as readonly string[]).includes(bloodGroup) && (
                  <option value={bloodGroup}>{bloodGroup}</option>
                )}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
                Class / Academic Level
              </label>
              <select
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value)}
                className={styles.input}
                style={{ appearance: "auto" }}
              >
                <option value="">Select class / level</option>
                {CLASS_LEVEL_OPTIONS.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
                {classLevel && !(CLASS_LEVEL_OPTIONS as readonly string[]).includes(classLevel) && (
                  <option value={classLevel}>{classLevel}</option>
                )}
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
              School / Institution Name
            </label>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className={styles.input}
              placeholder="e.g., Heritage School"
            />
          </div>

          <div>
            <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
              Skills &amp; Robotics Interests
            </label>
            <input
              type="text"
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              className={styles.input}
              placeholder="e.g., Arduino, CAD, Soldering, Python"
            />
          </div>

          <div>
            <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: "0.4rem" }}>
              Short Bio
            </label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className={styles.input}
              style={{ minHeight: "82px", resize: "vertical" }}
              placeholder="Tell teammates what you enjoy building..."
            />
          </div>

          {/* Password & Login Credentials Section */}
          <div
            style={{
              padding: "1.15rem",
              borderRadius: "10px",
              background: "#faf8f4",
              border: requiresCurrentPassword ? "1px solid #d97706" : "1px solid #e5dccf",
              display: "flex",
              flexDirection: "column",
              gap: "0.95rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800, color: "#6B0F24", fontSize: "0.95rem" }}>
              <KeyRound size={16} />
              <span>Password &amp; Login Security</span>
            </div>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "#6f665e", lineHeight: 1.45 }}>
              Leave New Password blank if you only want to update your profile details. Entering your{" "}
              <strong>Current Password</strong> is required whenever changing your Email or Password.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.9rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, color: "#27211d", marginBottom: "0.35rem" }}>
                  New Password (min 6 chars)
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showNewPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={styles.input}
                    style={{ paddingRight: "2.4rem" }}
                    placeholder="Leave blank to keep current"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    aria-label="Toggle new password visibility"
                    style={{
                      position: "absolute",
                      right: "0.65rem",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      color: "#6f665e",
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 700, color: "#27211d", marginBottom: "0.35rem" }}>
                  Confirm New Password
                </label>
                <input
                  type={showNewPw ? "text" : "password"}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className={styles.input}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                />
              </div>
            </div>

            <div>
              <label
                style={{
                  display: "block",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  color: requiresCurrentPassword ? "#9a3412" : "#27211d",
                  marginBottom: "0.35rem",
                }}
              >
                Current Password {requiresCurrentPassword ? "* (Required for email/password change)" : "(Optional)"}
              </label>
              <div style={{ position: "relative" }}>
                <input
                  type={showCurrentPw ? "text" : "password"}
                  required={requiresCurrentPassword && role !== "admin"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={styles.input}
                  style={{
                    paddingRight: "2.4rem",
                    borderColor: requiresCurrentPassword ? "#d97706" : undefined,
                  }}
                  placeholder="Enter your current login password"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label="Toggle current password visibility"
                  style={{
                    position: "absolute",
                    right: "0.65rem",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    color: "#6f665e",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  {showCurrentPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
            <button
              type="submit"
              disabled={isSaving}
              className={styles.submitBtn}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                background: "#6B0F24",
                color: "#ffffff",
                padding: "0.85rem 1.5rem",
                borderRadius: "8px",
                border: "none",
                cursor: isSaving ? "wait" : "pointer",
              }}
            >
              {role === "admin" ? <ShieldCheck size={17} /> : <Send size={16} />}
              <span>
                {isSaving
                  ? "Submitting..."
                  : role === "admin"
                  ? "Save Admin Profile Changes"
                  : pendingRequest
                  ? "Update & Resubmit Change Request"
                  : "Request Profile Changes"}
              </span>
            </button>

            {role !== "admin" && loadingRequests && (
              <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                Syncing request status...
              </span>
            )}
          </div>
        </form>
      </div>

      {myCardData && role !== "pending" && role !== "declined" && (
        <div
          className="glass-panel"
          style={{
            marginTop: "1.75rem",
            padding: "1.5rem",
            display: "flex",
            flexDirection: "column",
            gap: "1rem",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "0.85rem",
            }}
          >
            <div>
              <h2
                style={{
                  fontSize: "1.2rem",
                  margin: 0,
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  color: "var(--text-primary)",
                }}
              >
                <CreditCard size={19} color="#0D7383" /> Official RoboBee Member ID Card
              </h2>
              <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                Synced live from your profile ({myCardData.memberId} · Valid From {myCardData.validFrom}) with scannable Smart vCard QR &amp; Code-128 barcode.
              </p>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={Boolean(exportingCardFormat)}
                onClick={() => handleDownloadOwnCard("bleed")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  background: "#0D7383",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 8,
                  padding: "0.55rem 0.95rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <Download size={14} />
                {exportingCardFormat === "bleed" ? "Generating…" : "Ready-to-Print PDF (Bleed)"}
              </button>
              <button
                type="button"
                disabled={Boolean(exportingCardFormat)}
                onClick={() => handleDownloadOwnCard("clean")}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  background: "#ffffff",
                  color: "#1e293b",
                  border: "1px solid #cbd5e1",
                  borderRadius: 8,
                  padding: "0.55rem 0.9rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <FileText size={14} /> Clean CR80 PDF
              </button>
              {(role === "admin" || canManage("manage_id_cards") || canManage("manage_members")) && user && (
                <Link
                  href={`/dashboard/admin/id-cards?uid=${encodeURIComponent(user.uid)}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    background: "#6B0F24",
                    color: "#ffffff",
                    borderRadius: 8,
                    padding: "0.55rem 0.9rem",
                    fontSize: "0.8rem",
                    fontWeight: 700,
                    textDecoration: "none",
                  }}
                >
                  Open ID Card Studio
                </Link>
              )}
            </div>
          </div>

          <IdCardCanvasStage card={myCardData} compact />
        </div>
      )}
    </div>
  );
}
