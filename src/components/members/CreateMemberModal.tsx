"use client";

import { useState } from "react";
import { X, RefreshCw, Copy, Check, ExternalLink } from "lucide-react";
import { doc, setDoc } from "firebase/firestore";
import { createMemberAuthAccount, db } from "@/lib/firebase";
import { CURRICULUM_COURSES, type CourseTrackId } from "@/lib/curriculumData";
import { CLASS_LEVEL_OPTIONS, GENDER_OPTIONS } from "@/lib/memberOptions";
import {
  buildMemberWelcomeMessage,
  buildWhatsAppDeepLink,
  DEFAULT_CLASS_SCHEDULE,
  DEFAULT_PORTAL_URL,
  generateTemporaryPassword,
} from "@/lib/welcomeMessage";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  formatMonthShort,
  getBillingStartMonthOptions,
  getDefaultBillingStartMonth,
} from "@/lib/treasuryTypes";
import styles from "@/components/treasury/treasury-ui.module.css";

export function CreateMemberModal({
  open,
  onClose,
  onCreated,
  classSchedule = DEFAULT_CLASS_SCHEDULE,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  classSchedule?: string;
}) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: generateTemporaryPassword(),
    phone: "",
    gender: "Male",
    classLevel: "Class 5",
    institution: "",
    role: "member" as "member" | "admin",
    billingStartMonth: getDefaultBillingStartMonth(),
    allowedCourses: ["junior_explorers"] as CourseTrackId[],
    unlockAllClasses: false,
  });
  const startMonthOptions = getBillingStartMonthOptions();
  const currentMonthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{
    memberCode: string;
    name: string;
    email: string;
    password: string;
    phone: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const toggleCourse = (courseId: CourseTrackId) => {
    setForm((prev) => ({
      ...prev,
      allowedCourses: prev.allowedCourses.includes(courseId)
        ? prev.allowedCourses.filter((c) => c !== courseId)
        : [...prev.allowedCourses, courseId],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const cleanEmail = form.email.trim().toLowerCase();
    if (!form.name.trim() || !cleanEmail || form.password.length < 6) {
      setError("Name, valid email, and a 6+ character password are required.");
      return;
    }

    setBusy(true);
    try {
      const uid = await createMemberAuthAccount(cleanEmail, form.password);
      const memberCode = `RB-${Math.floor(1000 + Math.random() * 9000)}`;
      const nowIso = new Date().toISOString();

      await setDoc(doc(db, "users", uid), {
        name: form.name.trim(),
        email: cleanEmail,
        authEmail: cleanEmail,
        phone: form.phone.trim(),
        gender: form.gender,
        classLevel: form.classLevel,
        institution: form.institution.trim(),
        department: [form.classLevel, form.institution.trim()].filter(Boolean).join(" • "),
        role: form.role,
        rolePreset: form.role === "admin" ? "admin" : "member",
        memberCode,
        allowedCourses: form.allowedCourses,
        unlockAllClasses: form.unlockAllClasses,
        unlockedClassIds: [],
        permissions: [],
        accessPaused: false,
        mustChangePassword: true,
        joinedAt: nowIso,
        createdAt: nowIso,
      });

      // Automatically initialize Supabase billing profile + initial invoices + welcome notification
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "init_member",
          memberUid: uid,
          name: form.name.trim(),
          email: cleanEmail,
          memberCode,
          role: form.role,
          billingStartMonth: form.billingStartMonth,
          sendWelcomeNotification: true,
        }),
      }).catch(() => {});

      setCreated({
        memberCode,
        name: form.name.trim(),
        email: cleanEmail,
        password: form.password,
        phone: form.phone.trim(),
      });
      onCreated();
    } catch (err: any) {
      setError(err?.message || "Failed to create member account.");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    setCreated(null);
    setError("");
    setForm({
      name: "",
      email: "",
      password: generateTemporaryPassword(),
      phone: "",
      gender: "Male",
      classLevel: "Class 5",
      institution: "",
      role: "member",
      billingStartMonth: getDefaultBillingStartMonth(),
      allowedCourses: ["junior_explorers"],
      unlockAllClasses: false,
    });
    onClose();
  };

  const portalUrl =
    typeof window !== "undefined" ? `${window.location.origin}/portal` : DEFAULT_PORTAL_URL;
  const welcomeMsg = created
    ? buildMemberWelcomeMessage({
        name: created.name,
        email: created.email,
        memberCode: created.memberCode,
        password: created.password,
        classSchedule,
        portalUrl,
      })
    : "";

  return (
    <div className={styles.modalOverlay} onClick={handleClose} role="dialog" aria-modal="true">
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.drawerTitle}>
              {created ? "Member Account Created" : "Create Member Profile"}
            </h2>
            <p className={styles.drawerSubtitle}>
              {created
                ? "Billing profile & welcome notification initialized automatically."
                : "Creates login, assigns courses, and sets up Enrollment & Monthly billing."}
            </p>
          </div>
          <button type="button" className={styles.closeIconBtn} onClick={handleClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {created ? (
          <>
            <div className={styles.drawerBody}>
              <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>
                <div>
                  <strong>{created.name}</strong> ({created.memberCode}) is live!
                </div>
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
                {welcomeMsg}
              </div>
            </div>
            <div className={styles.drawerFooter}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  navigator.clipboard.writeText(welcomeMsg);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copied" : "Copy Welcome"}
              </button>
              {created.phone && (
                <a
                  href={buildWhatsAppDeepLink(created.phone, welcomeMsg)}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.goldBtn}
                  style={{ textDecoration: "none" }}
                >
                  <ExternalLink size={14} /> Send via WhatsApp
                </a>
              )}
              <button type="button" className={styles.primaryBtn} onClick={handleClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", overflow: "hidden", flex: 1 }}>
            <div className={styles.drawerBody}>
              {error && (
                <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>
              )}

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Full Name *</label>
                  <input
                    required
                    className={styles.input}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className={styles.label}>Email (Login) *</label>
                  <input
                    required
                    type="email"
                    className={styles.input}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Temporary Password *</label>
                  <div style={{ display: "flex", gap: "0.4rem" }}>
                    <input
                      required
                      className={styles.input}
                      style={{ fontFamily: "var(--font-mono)" }}
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                    />
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setForm({ ...form, password: generateTemporaryPassword() })}
                      title="Generate new password"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                </div>
                <div>
                  <label className={styles.label}>WhatsApp / Phone</label>
                  <input
                    className={styles.input}
                    placeholder="01XXXXXXXXX"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Class / Level</label>
                  <select
                    className={styles.select}
                    value={form.classLevel}
                    onChange={(e) => setForm({ ...form, classLevel: e.target.value })}
                  >
                    {CLASS_LEVEL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Gender</label>
                  <select
                    className={styles.select}
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  >
                    {GENDER_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>School / Institution</label>
                  <input
                    className={styles.input}
                    value={form.institution}
                    onChange={(e) => setForm({ ...form, institution: e.target.value })}
                  />
                </div>
                <div>
                  <label className={styles.label}>Role</label>
                  <select
                    className={styles.select}
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as "member" | "admin" })}
                  >
                    <option value="member">Member (Standard Billing)</option>
                    <option value="admin">Admin (Fee-Exempt Staff)</option>
                  </select>
                </div>
              </div>

              {form.role === "member" && (
                <div>
                  <label className={styles.label}>Monthly Fee Starts</label>
                  <select
                    className={styles.select}
                    value={form.billingStartMonth}
                    onChange={(e) => setForm({ ...form, billingStartMonth: e.target.value })}
                  >
                    {startMonthOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {form.billingStartMonth > currentMonthKey && (
                    <div style={{ fontSize: "0.75rem", color: "#065f46", marginTop: 4, fontWeight: 600 }}>
                      Enrollment fee bills now; monthly fee starts {formatMonthShort(form.billingStartMonth)}.
                    </div>
                  )}
                </div>
              )}

              <div>
                <span className={styles.label}>Unlocked Course Tracks</span>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                  {CURRICULUM_COURSES.map((course) => {
                    const checked = form.allowedCourses.includes(course.id);
                    return (
                      <label
                        key={course.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.45rem",
                          padding: "0.5rem 0.65rem",
                          borderRadius: 8,
                          border: `1px solid ${checked ? "#84243a" : "#dfd7cc"}`,
                          background: checked ? "#fdf2f4" : "#ffffff",
                          fontSize: "0.82rem",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCourse(course.id)}
                        />
                        <span>{course.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className={styles.drawerFooter}>
              <button type="button" className={styles.secondaryBtn} onClick={handleClose}>
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {busy ? "Creating..." : "Create Member"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
