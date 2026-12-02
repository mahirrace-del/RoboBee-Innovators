"use client";

import Link from "next/link";
import styles from "../portal.module.css";

export default function SetupAdmin() {
  return (
    <div className={styles.container}>
      <div className={`glass-panel ${styles.loginCard}`} style={{ textAlign: "center" }}>
        <div>
          <h1 className={styles.title} style={{ fontSize: "1.6rem" }}>
            Admin Setup Disabled
          </h1>
          <p className={styles.subtitle} style={{ lineHeight: 1.55, marginTop: "0.6rem" }}>
            Public administrator registration is disabled to protect team accounts. Only the Team
            Leader or an existing Administrator can assign Admin permissions inside{" "}
            <strong>Member &amp; Role Management</strong>.
          </p>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
            width: "100%",
            marginTop: "0.5rem",
          }}
        >
          <Link
            href="/portal"
            className={styles.submitBtn}
            style={{
              display: "block",
              textAlign: "center",
              textDecoration: "none",
              width: "100%",
              margin: 0,
            }}
          >
            Sign In to Member Portal
          </Link>
          <Link
            href="/recruitment"
            className={styles.secondaryBtn}
            style={{
              display: "block",
              textAlign: "center",
              textDecoration: "none",
              width: "100%",
            }}
          >
            Apply as a New Member &rarr;
          </Link>
        </div>
      </div>
    </div>
  );
}
