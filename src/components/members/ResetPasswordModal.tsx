"use client";

import { useState, useEffect } from "react";
import { X, RefreshCw, Copy, Check, ExternalLink, KeyRound, Mail } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  buildWhatsAppDeepLink,
  generateTemporaryPassword,
} from "@/lib/welcomeMessage";
import styles from "@/components/treasury/treasury-ui.module.css";

export function ResetPasswordModal({
  member,
  onClose,
}: {
  member: { id: string; name?: string; email?: string; phone?: string; memberCode?: string } | null;
  onClose: () => void;
}) {
  const { user: currentUser } = useAuth();
  const [tempPassword, setTempPassword] = useState(generateTemporaryPassword());
  const [busy, setBusy] = useState<"temp_password" | "reset_email" | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    instructionMessage: string;
    waMeUrl: string;
    tempPassword?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (member) {
      setTempPassword(generateTemporaryPassword());
      setError("");
      setResult(null);
      setCopied(false);
    }
  }, [member]);

  if (!member) return null;

  const handleReset = async (mode: "temp_password" | "reset_email") => {
    if (!currentUser) return;
    setError("");
    setBusy(mode);
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/admin/reset-member-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          targetUid: member.id,
          mode,
          tempPassword: mode === "temp_password" ? tempPassword.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || "Password reset failed.");
        return;
      }

      const portalUrl =
        typeof window !== "undefined" ? `${window.location.origin}/portal` : "https://robobee-seven.vercel.app/portal";
      const msg =
        data.instructionMessage ||
        (mode === "temp_password"
          ? `Hi ${member.name || "Member"}, your RoboBee portal password has been reset.\nLogin: ${member.email}\nTemporary Password: ${tempPassword}\nPortal: ${portalUrl}`
          : `Hi ${member.name || "Member"}, a password reset link was sent to ${member.email}.`);

      setResult({
        instructionMessage: msg,
        waMeUrl: member.phone ? buildWhatsAppDeepLink(member.phone, msg) : "",
        tempPassword: mode === "temp_password" ? tempPassword : undefined,
      });
    } catch (err: any) {
      setError(err?.message || "Failed to reset password.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose} role="dialog" aria-modal="true">
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.drawerTitle}>Reset Member Password</h2>
            <p className={styles.drawerSubtitle}>
              {member.name || "Member"} • {member.email}
            </p>
          </div>
          <button type="button" className={styles.closeIconBtn} onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className={styles.drawerBody}>
          {error && (
            <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>
          )}

          {result ? (
            <>
              <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>
                Password reset completed! Share the message below with the member.
              </div>
              <div
                style={{
                  background: "#faf8f4",
                  border: "1px solid #e5ded5",
                  borderRadius: 12,
                  padding: "0.95rem",
                  fontSize: "0.84rem",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.5,
                }}
              >
                {result.instructionMessage}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className={styles.label}>Option 1: Issue Temporary Password</label>
                <div style={{ display: "flex", gap: "0.45rem" }}>
                  <input
                    className={styles.input}
                    style={{ fontFamily: "var(--font-mono)" }}
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setTempPassword(generateTemporaryPassword())}
                  >
                    <RefreshCw size={14} />
                  </button>
                </div>
              </div>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={busy !== null}
                onClick={() => handleReset("temp_password")}
              >
                <KeyRound size={14} />
                {busy === "temp_password" ? "Issuing..." : "Set Temporary Password"}
              </button>

              <div style={{ borderTop: "1px solid #e5ded5", paddingTop: "0.9rem" }}>
                <label className={styles.label}>Option 2: Email Password Reset Link</label>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  style={{ width: "100%" }}
                  disabled={busy !== null}
                  onClick={() => handleReset("reset_email")}
                >
                  <Mail size={14} />
                  {busy === "reset_email" ? "Sending..." : `Send Reset Email to ${member.email}`}
                </button>
              </div>
            </>
          )}
        </div>

        <div className={styles.drawerFooter}>
          {result ? (
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  navigator.clipboard.writeText(result.instructionMessage);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copied" : "Copy Instructions"}
              </button>
              {result.waMeUrl && (
                <a
                  href={result.waMeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.goldBtn}
                  style={{ textDecoration: "none" }}
                >
                  <ExternalLink size={14} /> WhatsApp
                </a>
              )}
              <button type="button" className={styles.primaryBtn} onClick={onClose}>
                Done
              </button>
            </>
          ) : (
            <button type="button" className={styles.secondaryBtn} onClick={onClose}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
