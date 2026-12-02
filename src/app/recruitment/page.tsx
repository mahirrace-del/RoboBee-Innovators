"use client";

import { useState } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { useRouter } from "next/navigation";
import { CLASS_LEVEL_OPTIONS, GENDER_OPTIONS } from "@/lib/memberOptions";
import { createNotification } from "@/lib/notifications";
import styles from "./recruitment.module.css";

export default function RecruitmentPage() {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    gender: "",
    classLevel: "",
    institution: "",
    password: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    const cleanEmail = formData.email.trim().toLowerCase();
    const cleanName = formData.name.trim();
    const cleanPhone = formData.phone.trim();
    const cleanInstitution = formData.institution.trim();
    const deptSummary = `${formData.classLevel} • ${cleanInstitution}`;
    const nowIso = new Date().toISOString();

    try {
      // 1. Create the Auth account
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        formData.password
      );
      const uid = userCredential.user.uid;
      const memberCode = `RB-${Math.floor(1000 + Math.random() * 9000)}`;

      // 2. Save user profile in `users` as pending (locked out of member portal until approved)
      await setDoc(doc(db, "users", uid), {
        memberCode,
        name: cleanName,
        email: cleanEmail,
        authEmail: cleanEmail,
        phone: cleanPhone,
        gender: formData.gender,
        classLevel: formData.classLevel,
        institution: cleanInstitution,
        department: deptSummary,
        username: "",
        role: "pending",
        allowedCourses: [],
        joinedAt: nowIso,
        createdAt: nowIso,
      });

      // 3. Create matching recruitment application in `recruitment`
      await setDoc(doc(db, "recruitment", uid), {
        uid,
        memberCode,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        gender: formData.gender,
        classLevel: formData.classLevel,
        institution: cleanInstitution,
        department: deptSummary,
        status: "pending",
        submittedAt: nowIso,
      });

      // 4. Send real-time in-app notification + Mobile/PWA Push Alert to Admins
      await Promise.allSettled([
        createNotification({
          recipientEmail: "mahir.race@gmail.com",
          recipientName: "Mostakim Rahman Mahir",
          title: `New Application: ${cleanName}`,
          message: `${cleanName} (${formData.classLevel}, ${cleanInstitution}) applied to join RoboBee Innovators.`,
          type: "recruitment_application",
          link: "/dashboard/members?tab=recruitment",
          senderEmail: cleanEmail,
          senderName: cleanName,
          metadata: {
            applicantUid: uid,
            classLevel: formData.classLevel,
            institution: cleanInstitution,
            gender: formData.gender,
          },
        }),
        fetch("/api/push/notify-recruitment", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            applicantUid: uid,
            name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            gender: formData.gender,
            classLevel: formData.classLevel,
            institution: cleanInstitution,
          }),
        }),
      ]);

      // 5. Redirect applicant to pending review screen
      router.push("/dashboard");
    } catch (err: unknown) {
      console.error("Error submitting application:", err);
      const errorCode =
        typeof err === "object" && err !== null && "code" in err ? err.code : undefined;
      if (errorCode === "auth/email-already-in-use") {
        setError(
          "This email is already registered. If your application was declined, please sign in to delete your old application first."
        );
      } else {
        setError("Failed to submit application. Please try again later.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      <aside className={styles.joinIntro}>
        <span className={styles.introEyebrow}>ROBOBEE INNOVATORS · MEMBERSHIP</span>
        <h1 className={styles.introTitle}>
          Make your ideas <span>move.</span>
        </h1>
        <p className={styles.introCopy}>
          Join a hands-on community of young engineers learning electronics, building robots, and
          taking on real challenges together.
        </p>
        <ul className={styles.introList}>
          <li>Weekly lab sessions in North Chashara</li>
          <li>Guidance from the first circuit to competition</li>
          <li>Access to prototyping tools and 3D printers</li>
        </ul>
        <div className={styles.introNote}>
          <strong>Dream. Invent. Experiment. Inspire.</strong>
          <span>We’re excited to learn what you want to build.</span>
        </div>
      </aside>
      <div className={`glass-panel ${styles.formCard}`}>
        <div className={styles.header}>
          <span className={styles.formEyebrow}>MEMBER APPLICATION</span>
          <h2 className={styles.title}>Tell us about yourself</h2>
          <p className={styles.subtitle}>
            Complete the form to submit your membership application and create your RoboBEE account.
          </p>
        </div>

        <form onSubmit={handleSubmit} className={styles.form}>
          <div className={styles.formGroup}>
            <label htmlFor="name" className={styles.label}>
              Full Name
            </label>
            <input
              type="text"
              id="name"
              name="name"
              className={styles.input}
              required
              value={formData.name}
              onChange={handleChange}
              placeholder="e.g., Joyanta Saha"
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="email" className={styles.label}>
              Email Address
            </label>
            <input
              type="email"
              id="email"
              name="email"
              className={styles.input}
              required
              value={formData.email}
              onChange={handleChange}
              placeholder="Any valid email address"
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="phone" className={styles.label}>
              Phone Number
            </label>
            <input
              type="tel"
              id="phone"
              name="phone"
              className={styles.input}
              required
              value={formData.phone}
              onChange={handleChange}
              placeholder="+880 1XXX-XXXXXX"
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="gender" className={styles.label}>
              Gender
            </label>
            <select
              id="gender"
              name="gender"
              className={styles.input}
              required
              value={formData.gender}
              onChange={handleChange}
            >
              <option value="" disabled>
                Select gender
              </option>
              {GENDER_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="classLevel" className={styles.label}>
              Class / Academic Level
            </label>
            <select
              id="classLevel"
              name="classLevel"
              className={styles.input}
              required
              value={formData.classLevel}
              onChange={handleChange}
            >
              <option value="" disabled>
                Select your class (Class 1–12, O Level, A Level, SSC, HSC, University)
              </option>
              {CLASS_LEVEL_OPTIONS.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="institution" className={styles.label}>
              School / Institution Name
            </label>
            <input
              type="text"
              id="institution"
              name="institution"
              className={styles.input}
              required
              value={formData.institution}
              onChange={handleChange}
              placeholder="e.g., Ideal School, Heritage School, BRAC University"
            />
          </div>

          <div className={styles.formGroup}>
            <label htmlFor="password" className={styles.label}>
              Account Password
            </label>
            <input
              type="password"
              id="password"
              name="password"
              className={styles.input}
              required
              value={formData.password}
              onChange={handleChange}
              placeholder="Choose a password (min 6 characters)"
              minLength={6}
            />
          </div>

          {error && <div className={styles.errorMsg}>{error}</div>}

          <button type="submit" className={styles.submitBtn} disabled={loading}>
            {loading ? "Submitting Application..." : "Submit Application & Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
