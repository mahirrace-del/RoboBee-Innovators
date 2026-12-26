"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { MemberCommandDrawer } from "@/components/members/MemberCommandDrawer";
import { ResetPasswordModal } from "@/components/members/ResetPasswordModal";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import styles from "@/components/treasury/treasury-ui.module.css";

export default function MemberProfileAdminView() {
  const { role, canManage } = useAuth();
  const canAccess = role === "admin" || canManage("manage_members");
  const params = useParams();
  const userId = params.id as string;

  const [resetMember, setResetMember] = useState<any | null>(null);
  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);

  if (!canAccess) {
    return (
      <div className={styles.page}>
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          Permission Denied. Member Management or Administrator privileges required.
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader} style={{ alignItems: "center" }}>
        <Link
          href="/dashboard/members"
          className={styles.secondaryBtn}
          style={{ textDecoration: "none" }}
        >
          <ArrowLeft size={15} /> Back to Members &amp; Access
        </Link>
      </div>

      <MemberCommandDrawer
        memberUid={userId}
        initialTab="profile"
        mode="page"
        onOpenResetPassword={(m) => setResetMember(m)}
        onOpenReceipt={(url, title) => setReceiptView({ url, title })}
      />

      <ResetPasswordModal member={resetMember} onClose={() => setResetMember(null)} />

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />
    </div>
  );
}
