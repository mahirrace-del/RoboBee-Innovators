"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, Lock, ShieldCheck } from "lucide-react";

export default function MemberOnlyCurriculumGatePage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#faf9f6",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "32px 20px",
      }}
    >
      <div
        style={{
          maxWidth: 560,
          width: "100%",
          background: "#ffffff",
          border: "1.5px solid #e4ddd0",
          borderTop: "5px solid #6b0f24",
          borderRadius: 18,
          padding: "36px 32px",
          textAlign: "center",
          boxShadow: "0 18px 42px rgba(24, 24, 27, 0.07)",
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: 14,
            background: "#fdf2f4",
            border: "1px solid #f2ccd4",
            color: "#6b0f24",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 16,
          }}
        >
          <Lock size={26} />
        </div>

        <h1 style={{ margin: "0 0 10px", fontSize: "1.6rem", fontWeight: 800, color: "#18181b" }}>
          Member-Only Robotics Curriculum
        </h1>
        <p style={{ margin: "0 0 22px", fontSize: "0.95rem", color: "#52525b", lineHeight: 1.6 }}>
          RoboBee Innovators course pathways (<strong>Little Makers</strong>,{" "}
          <strong>Robotics Foundations</strong>, <strong>Intermediate Robotics</strong>, and{" "}
          <strong>Advanced Robotics</strong>) and interactive view-only class slides are exclusively
          available inside the authenticated Member Portal.
        </p>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 14,
            flexWrap: "wrap",
            marginBottom: 24,
            fontSize: "0.82rem",
            color: "#3f3f46",
            fontWeight: 600,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <BookOpen size={15} color="#6b0f24" /> Month-by-Month Pathways
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <ShieldCheck size={15} color="#15803d" /> View-Only Study Slides &amp; Mentor Q&amp;A
          </span>
        </div>

        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <Link
            href="/portal"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "11px 22px",
              borderRadius: 10,
              background: "#6b0f24",
              color: "#ffffff",
              fontWeight: 700,
              textDecoration: "none",
              fontSize: "0.9rem",
            }}
          >
            <span>Sign In to Member Portal</span>
            <ArrowRight size={16} />
          </Link>
          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "11px 20px",
              borderRadius: 10,
              background: "#f4f1eb",
              border: "1px solid #dfd9ce",
              color: "#27272a",
              fontWeight: 700,
              textDecoration: "none",
              fontSize: "0.9rem",
            }}
          >
            Back to Home
          </Link>
        </div>
      </div>
    </main>
  );
}
