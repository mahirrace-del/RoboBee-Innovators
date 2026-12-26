"use client";

import { X, ExternalLink } from "lucide-react";
import styles from "./treasury-ui.module.css";

export function ReceiptLightbox({
  url,
  title,
  onClose,
}: {
  url: string | null;
  title?: string;
  onClose: () => void;
}) {
  if (!url) return null;

  return (
    <div className={styles.modalOverlay} onClick={onClose} role="dialog" aria-modal="true">
      <div
        className={styles.modalCard}
        style={{ maxWidth: 680 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.drawerHeader}>
          <div>
            <h3 className={styles.drawerTitle}>{title || "Receipt Preview"}</h3>
            <p className={styles.drawerSubtitle}>Stored securely in RoboBee Treasury storage</p>
          </div>
          <div style={{ display: "flex", gap: "0.45rem" }}>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className={styles.secondaryBtn}
              style={{ textDecoration: "none" }}
            >
              <ExternalLink size={14} /> Open Full
            </a>
            <button type="button" className={styles.closeIconBtn} onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>
        <div
          style={{
            padding: "1rem",
            background: "#f7f5f1",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            maxHeight: "72vh",
            overflow: "auto",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={title || "Uploaded receipt"}
            style={{ maxWidth: "100%", maxHeight: "66vh", borderRadius: 10, border: "1px solid #dfd7cc" }}
          />
        </div>
      </div>
    </div>
  );
}
