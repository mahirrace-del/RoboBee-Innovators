"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AdminRequestsRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/dashboard/bom?tab=queue");
  }, [router]);

  return (
    <div style={{ padding: "2rem", color: "#6f665e", fontSize: "0.9rem" }}>
      Redirecting to Project BOM &amp; Procurement Queue...
    </div>
  );
}
