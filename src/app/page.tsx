"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import styles from "./page.module.css";
import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { collection, onSnapshot, addDoc, serverTimestamp } from "firebase/firestore";
import {
  Trophy,
  Sparkles,
  ArrowRight,
  Cpu,
  Shield,
  MapPin,
  CheckCircle2,
  X,
  Phone,
  Calendar,
  Zap,
  Users,
} from "lucide-react";
import { FacilitiesAndPathwaysBento } from "@/components/public/FacilitiesAndPathwaysBento";
import { ProjectHardwareCard } from "@/components/public/ProjectHardwareCard";
import { CompetitionCard, CompetitionCardItem, Segment } from "@/components/public/CompetitionCard";
import { AchievementBentoCard } from "@/components/public/AchievementBentoCard";
import { MemberOrbitShowcase, MarqueeItem } from "@/components/public/MemberOrbitShowcase";
import {
  DEFAULT_ACHIEVEMENTS,
  DEFAULT_LEADERS,
  DEFAULT_PROJECTS,
  DEFAULT_COMPETITIONS,
  DEFAULT_MARQUEES,
} from "@/lib/publicSiteDefaults";
import {
  COMPETITION_FORM_FIELDS,
  getCompetitionRequiredFields,
  getCompetitionCustomFields,
  getFieldLabel,
} from "@/lib/competitionFormFields";
import { formatCostLine, normalizeSegmentCost } from "@/lib/competitionTypes";
import { compressReceiptFile } from "@/lib/treasuryClient";

const InteractiveRobotScene = dynamic(
  () => import("@/components/public/InteractiveRobotScene"),
  { ssr: false }
);

interface ProjectData {
  id: string;
  title: string;
  description: string;
  image?: string;
  status?: string;
  tags?: string[];
}

interface LeaderData {
  id: string;
  name: string;
  role: string;
  image?: string;
  bio?: string;
  group?: "leader" | "core" | string;
}

interface AchievementData {
  id: string;
  title: string;
  year: string;
  description: string;
  image?: string;
  category?: string;
  milestoneType?: string;
  imageFit?: "contain" | "cover";
}

export default function Home() {
  // Live Firestore Real-Time Subscriptions with Resilient Default Fallbacks
  const [projects, setProjects] = useState<ProjectData[]>(DEFAULT_PROJECTS);
  const [competitions, setCompetitions] = useState<CompetitionCardItem[]>([]);
  const [achievements, setAchievements] = useState<AchievementData[]>(DEFAULT_ACHIEVEMENTS);
  const [marquees, setMarquees] = useState<MarqueeItem[]>(DEFAULT_MARQUEES);
  const [leaders, setLeaders] = useState<LeaderData[]>(DEFAULT_LEADERS);

  // Project Category Filter
  const [projectFilter, setProjectFilter] = useState<string>("all");

  // Public Competition Registration Modal State
  const [selectedComp, setSelectedComp] = useState<CompetitionCardItem | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>("");
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regInstitution, setRegInstitution] = useState("");
  const [regTeamName, setRegTeamName] = useState("");
  const [regNotes, setRegNotes] = useState("");
  const [regExtraValues, setRegExtraValues] = useState<Record<string, string>>({});
  const [regPaymentMethod, setRegPaymentMethod] = useState<"bKash" | "Cash">("bKash");
  const [regTrxId, setRegTrxId] = useState("");
  const [regReceiptDataUrl, setRegReceiptDataUrl] = useState<string | null>(null);
  const [regAgreed, setRegAgreed] = useState(false);
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);
  const [regSuccess, setRegSuccess] = useState(false);
  const [regError, setRegError] = useState("");

  useEffect(() => {
    // 1. Live Projects from Admin CMS
    const unsubProjects = onSnapshot(
      collection(db, "projects"),
      (snap) => {
        if (!snap.empty) {
          setProjects(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ProjectData)));
        }
      },
      (err) => {
        console.warn("Could not read projects from Firestore (using built-in defaults):", err);
      }
    );

    // 2. Live Competitions from Admin CMS (No placeholder flash; keeps archive if all completed)
    const unsubCompetitions = onSnapshot(
      collection(db, "competitions"),
      (snap) => {
        if (!snap.empty) {
          const publicAll = snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as CompetitionCardItem))
            .filter((c) => c.visibility !== "members_only");
          const activePublic = publicAll.filter((c) => c.status !== "Completed");
          const chosen = activePublic.length > 0 ? activePublic : publicAll.slice(0, 4);
          chosen.sort((a, b) => {
            const rank = (s?: string) => (s === "Completed" ? 2 : s === "Coming Soon" ? 1 : 0);
            const diff = rank(a.status) - rank(b.status);
            if (diff !== 0) return diff;
            const timeA = a.date ? new Date(a.date).getTime() : 0;
            const timeB = b.date ? new Date(b.date).getTime() : 0;
            return timeB - timeA;
          });
          setCompetitions(chosen);
        } else {
          setCompetitions(DEFAULT_COMPETITIONS);
        }
      },
      (err) => {
        console.warn("Could not read competitions from Firestore:", err);
        setCompetitions(DEFAULT_COMPETITIONS);
      }
    );

    // 3. Live Achievements from Admin CMS (Sorted by year desc with resilient fallback)
    const unsubAchievements = onSnapshot(
      collection(db, "achievements"),
      (snap) => {
        if (!snap.empty) {
          const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AchievementData));
          items.sort((a, b) => String(b.year || "").localeCompare(String(a.year || "")));
          setAchievements(items);
        }
      },
      (err) => {
        console.warn("Could not read achievements from Firestore (using built-in defaults):", err);
      }
    );

    // 4. Live Marquee Member Avatars from Admin CMS
    const unsubMarquee = onSnapshot(
      collection(db, "marquee"),
      (snap) => {
        if (!snap.empty) {
          setMarquees(snap.docs.map((d) => ({ id: d.id, ...d.data() } as MarqueeItem)));
        }
      },
      (err) => {
        console.warn("Could not read marquee items from Firestore (using built-in defaults):", err);
      }
    );

    // 5. Live Core Team Leaders from Admin CMS
    const unsubLeaders = onSnapshot(
      collection(db, "leaders"),
      (snap) => {
        if (!snap.empty) {
          setLeaders(snap.docs.map((d) => ({ id: d.id, ...d.data() } as LeaderData)));
        }
      },
      (err) => {
        console.warn("Could not read leaders from Firestore (using built-in defaults):", err);
      }
    );

    return () => {
      unsubProjects();
      unsubCompetitions();
      unsubAchievements();
      unsubMarquee();
      unsubLeaders();
    };
  }, []);

  // Filter projects by active tab
  const filteredProjects = projects.filter((p) => {
    if (projectFilter === "all") return true;
    const text = `${p.title || ""} ${p.description || ""} ${(p.tags || []).join(" ")}`.toLowerCase();
    if (projectFilter === "beginner") {
      return text.includes("basic") || text.includes("beginner") || text.includes("circuit") || text.includes("starter");
    }
    if (projectFilter === "automation") {
      return text.includes("smart") || text.includes("sensor") || text.includes("automation") || text.includes("iot");
    }
    if (projectFilter === "competition") {
      return text.includes("maze") || text.includes("solver") || text.includes("arm") || text.includes("sumo") || text.includes("soccer") || text.includes("pid");
    }
    return true;
  });

  const isTeamLeader = (member: LeaderData) => {
    if (member.group === "leader") return true;
    if (member.group === "core") return false;
    return /\b(team leader|team lead|club president|founder|chairperson|chairman)\b/i.test(member.role || "");
  };
  const teamLeaders = leaders.filter(isTeamLeader);
  const coreMembers = leaders.filter((member) => !isTeamLeader(member));

  const handleOpenRegistration = (comp: CompetitionCardItem) => {
    if (comp.status === "Coming Soon") return;
    setSelectedComp(comp);
    const firstSegId = comp.segments && comp.segments.length > 0 ? comp.segments[0].id : "default";
    setSelectedSegmentId(firstSegId);
    setRegExtraValues({});
    setRegPaymentMethod("bKash");
    setRegTrxId("");
    setRegReceiptDataUrl(null);
    setRegAgreed(false);
    setRegSuccess(false);
    setRegError("");
  };

  const handleCloseRegistration = () => {
    setSelectedComp(null);
    setRegName("");
    setRegPhone("");
    setRegEmail("");
    setRegInstitution("");
    setRegTeamName("");
    setRegNotes("");
    setRegExtraValues({});
    setRegPaymentMethod("bKash");
    setRegTrxId("");
    setRegReceiptDataUrl(null);
    setRegAgreed(false);
    setRegSuccess(false);
    setRegError("");
  };

  const PUBLIC_BASE_FIELD_KEYS = ["fullName", "contactNumber", "email", "institution", "teamName"];

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regPhone.trim()) {
      setRegError("Please provide your Name and WhatsApp phone number.");
      return;
    }

    if (!regAgreed) {
      setRegError("Please confirm agreement with the tournament rules.");
      return;
    }

    if (!selectedComp) return;

    const compRequiredKeys = getCompetitionRequiredFields(selectedComp);
    const compCustomFields = getCompetitionCustomFields(selectedComp);
    const missingFields: string[] = [];

    if (compRequiredKeys.includes("email") && !regEmail.trim()) {
      missingFields.push("Email Address");
    }
    if (compRequiredKeys.includes("institution") && !regInstitution.trim()) {
      missingFields.push("Institution Name");
    }
    if (compRequiredKeys.includes("teamName") && !regTeamName.trim()) {
      missingFields.push("Team Name");
    }

    const extraKeys = compRequiredKeys.filter((k) => !PUBLIC_BASE_FIELD_KEYS.includes(k));
    const formResponses: Record<string, string> = {};
    if (regName.trim()) formResponses.fullName = regName.trim();
    if (regPhone.trim()) formResponses.contactNumber = regPhone.trim();
    if (regEmail.trim()) formResponses.email = regEmail.trim();
    if (regInstitution.trim()) formResponses.institution = regInstitution.trim();
    if (regTeamName.trim()) formResponses.teamName = regTeamName.trim();

    for (const key of extraKeys) {
      const val = (regExtraValues[key] || "").trim();
      if (!val) {
        missingFields.push(getFieldLabel(key));
      } else {
        formResponses[key] = val;
      }
    }

    const customFieldLabels: Record<string, string> = {};
    for (const cf of compCustomFields) {
      customFieldLabels[cf.id] = cf.label;
      const val = (regExtraValues[cf.id] || "").trim();
      if (cf.required && !val) {
        missingFields.push(cf.label);
      } else if (val) {
        formResponses[cf.id] = val;
      }
    }

    if (missingFields.length > 0) {
      setRegError(`Please complete all required fields: ${missingFields.join(", ")}`);
      return;
    }

    try {
      setIsSubmittingReg(true);
      setRegError("");

      const chosenSegment = selectedComp.segments?.find((s: Segment) => s.id === selectedSegmentId) || {
        name: selectedComp.name || "General Entry",
        fee: selectedComp.fee || 0,
      };

      const apiRes = await fetch("/api/competitions/public-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          competitionId: selectedComp.id,
          segmentId: selectedSegmentId,
          fullName: regName.trim(),
          whatsapp: regPhone.trim(),
          email: regEmail.trim(),
          institution: regInstitution.trim(),
          teamName: regTeamName.trim(),
          notes: regNotes.trim(),
          formResponses,
          customFieldLabels,
          paymentMethod: regTrxId.trim() ? regPaymentMethod : null,
          trxId: regTrxId.trim() || null,
          receiptDataUrl: regReceiptDataUrl,
        }),
      });
      const apiJson = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok || apiJson?.ok === false) {
        throw new Error(apiJson?.error || "Failed to submit registration.");
      }

      setRegSuccess(true);
    } catch (err: unknown) {
      console.error("Error submitting registration:", err);
      const errMsg = err instanceof Error ? err.message : "Failed to submit registration. Please try again or contact us via WhatsApp.";
      setRegError(errMsg);
    } finally {
      setIsSubmittingReg(false);
    }
  };

  return (
    <div className={styles.main}>
      {/* =========================================================================
          HERO SECTION (BALANCED 12-COLUMN MODERN ASYMMETRIC SPLIT)
          ========================================================================= */}
      <section className={styles.hero}>
        <div className={styles.heroSplitGrid}>
          {/* Left Column: Typography, Mission & High-Impact CTAs */}
          <div className={styles.heroContent}>
            <h1 className={styles.title}>
              Learn electronics.<br />
              Build real robots.<br />
              <span className={styles.titleHighlight}>Compete<br />globally.</span>
            </h1>

            <p className={styles.subtitle}>
              From a first breadboard circuit to an autonomous competition robot, RoboBEE gives young makers the tools, mentorship, and lab time to bring ideas to life.
            </p>

            <div className={styles.ctaContainer}>
              <Link href="/recruitment" className={styles.primaryBtn}>
                <span>Apply for Membership</span>
                <ArrowRight size={18} />
              </Link>
            </div>

            {/* 4 Minimalist Stat Pillars */}
            <div className={styles.heroMetricsStrip}>
              <div className={styles.metricItem}>
                <div className={styles.metricHeader}>
                  <Calendar size={17} />
                  <span className={styles.metricValue}>Every Friday</span>
                </div>
                <span className={styles.metricLabel}>Hands-On Lab Classes</span>
              </div>
              <div className={styles.metricItem}>
                <div className={styles.metricHeader}>
                  <Cpu size={17} />
                  <span className={styles.metricValue}>100+ Modules</span>
                </div>
                <span className={styles.metricLabel}>Electronics &amp; Sensors</span>
              </div>
              <div className={styles.metricItem}>
                <div className={styles.metricHeader}>
                  <Zap size={17} />
                  <span className={styles.metricValue}>Rapid Prototyping</span>
                </div>
                <span className={styles.metricLabel}>3D Printers &amp; Hardware</span>
              </div>
              <div className={styles.metricItem}>
                <div className={styles.metricHeader}>
                  <Users size={17} />
                  <span className={styles.metricValue}>Zero to Advanced</span>
                </div>
                <span className={styles.metricLabel}>Guided Mentorship</span>
              </div>
            </div>
          </div>

          {/* Integrated Robotics Lab Diorama Video */}
          <div className={styles.heroVisualColumn}>
            <div className={styles.robotStage} role="region" aria-label="RoboBEE Humanoid Robot Workshop">
              <InteractiveRobotScene />
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          INSIDE OUR MAKER LAB & PROGRAMS BENTO
          ========================================================================= */}
      <FacilitiesAndPathwaysBento />

      {/* =========================================================================
          DYNAMIC PROJECTS & LAB BUILDS (ADMIN CMS SYNCED)
          ========================================================================= */}
      <section id="projects" className={styles.projectsSection}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionPill}>
            <Sparkles size={14} />
            <span>Hardware Prototypes</span>
          </div>
          <h2 className={styles.sectionTitle}>
            Featured Projects &amp; <span>Lab Builds</span>
          </h2>
          <p className={styles.sectionSubtitle}>
            Autonomous mobile robots, intelligent microcontrollers, and custom-fabricated hardware built inside our maker laboratory.
          </p>
        </div>

        {/* Category Filter Pills */}
        <div className={styles.filterPillsRow}>
          <button
            onClick={() => setProjectFilter("all")}
            className={`${styles.filterPill} ${projectFilter === "all" ? styles.filterPillActive : ""}`}
          >
            All Builds ({(projects || []).length})
          </button>
          <button
            onClick={() => setProjectFilter("beginner")}
            className={`${styles.filterPill} ${projectFilter === "beginner" ? styles.filterPillActive : ""}`}
          >
            Beginner Projects
          </button>
          <button
            onClick={() => setProjectFilter("automation")}
            className={`${styles.filterPill} ${projectFilter === "automation" ? styles.filterPillActive : ""}`}
          >
            Smart Automation
          </button>
          <button
            onClick={() => setProjectFilter("competition")}
            className={`${styles.filterPill} ${projectFilter === "competition" ? styles.filterPillActive : ""}`}
          >
            Competition Bots
          </button>
        </div>

        {(filteredProjects || []).length === 0 ? (
          <p className={styles.emptyState}>
            No builds in this category yet. Explore our other projects or visit the lab on Friday.
          </p>
        ) : (
          <div className={styles.projectsGrid}>
            {(filteredProjects || []).map((project) => (
              <ProjectHardwareCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </section>

      {/* =========================================================================
          DYNAMIC COMPETITIONS & TOURNAMENTS (ADMIN CMS SYNCED)
          ========================================================================= */}
      {(competitions || []).length > 0 && (
        <section id="competitions" className={styles.competitionsSection}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionPill}>
              <Trophy size={14} />
              <span>Tournaments &amp; Arenas</span>
            </div>
            <h2 className={styles.sectionTitle}>
              Robotics <span>Competitions &amp; Challenges</span>
            </h2>
            <p className={styles.sectionSubtitle}>
              Test your engineering skills, race your autonomous robots, and compete for trophies in our scheduled regional and national matches.
            </p>
          </div>

          <div
            className={`${styles.competitionsGrid} ${
              competitions.length === 1
                ? styles.competitionsGridSingle
                : competitions.length === 2
                  ? styles.competitionsGridDouble
                  : ""
            }`}
          >
            {competitions.map((comp) => (
              <CompetitionCard
                key={comp.id}
                comp={comp}
                onRegister={handleOpenRegistration}
              />
            ))}
          </div>
        </section>
      )}

      {/* =========================================================================
          DYNAMIC ACHIEVEMENTS & PODIUMS (ADMIN CMS SYNCED)
          ========================================================================= */}
      <section id="achievements" className={styles.achievementsSection}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionPill}>
            <Sparkles size={14} />
            <span>Honors &amp; Podiums</span>
          </div>
          <h2 className={styles.sectionTitle}>
            Competitive <span>Milestones &amp; Achievements</span>
          </h2>
        </div>

        {(achievements || []).length === 0 ? (
          <p className={styles.emptyState}>Our journey has just begun.</p>
        ) : (
          <div className={styles.achievementsGrid}>
            {(achievements || []).map((ach) => (
              <AchievementBentoCard key={ach.id} achievement={ach} />
            ))}
          </div>
        )}
      </section>

      {/* =========================================================================
          CORE TEAM / LEADERSHIP SECTION (ADMIN CMS SYNCED)
          ========================================================================= */}
      <section id="leadership" className={styles.leadershipSection}>
        <div className={styles.sectionHeader}>
          <div className={styles.sectionPill}><Shield size={14} /><span>Leadership &amp; Mentorship</span></div>
          <h2 className={styles.sectionTitle}>Meet our <span>Core Team</span></h2>
          <p className={styles.sectionSubtitle}>Meet the people who lead, coordinate, and build the RoboBEE community.</p>
        </div>

        {(teamLeaders || []).length > 0 && (
          <div className={styles.featuredLeaders}>
            {(teamLeaders || []).map((leader) => (
              <article key={leader.id} className={styles.featuredLeaderCard}>
                {leader.image?.trim() ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={leader.image.trim()} alt={leader.name} className={styles.featuredLeaderAvatar} loading="lazy" />
                ) : <div className={styles.featuredLeaderPlaceholder}>{leader.name?.charAt(0) || "R"}</div>}
                <div className={styles.featuredLeaderInfo}>
                  <span className={styles.leaderKicker}><Shield size={14} /> Team leadership</span>
                  <h3 className={styles.featuredLeaderName}>{leader.name}</h3>
                  <p className={styles.leaderRole}>{leader.role}</p>
                  {leader.bio?.trim() && <p className={styles.leaderBio}>{leader.bio}</p>}
                </div>
              </article>
            ))}
          </div>
        )}

        {(coreMembers || []).length > 0 ? (
          <>
            <h3 className={styles.coreTeamHeading}>Core members</h3>
            <div className={styles.leaderGrid}>
              {(coreMembers || []).map((member) => (
                <article key={member.id} className={styles.leaderCard}>
                  {member.image?.trim() ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={member.image.trim()} alt={member.name} className={styles.leaderAvatar} loading="lazy" />
                  ) : <div className={styles.leaderAvatarPlaceholder}>{member.name?.charAt(0) || "R"}</div>}
                  <h4 className={styles.leaderName}>{member.name}</h4>
                  <p className={styles.leaderRole}>{member.role}</p>
                  {member.bio?.trim() && <p className={styles.leaderBio}>{member.bio}</p>}
                </article>
              ))}
            </div>
          </>
        ) : (leaders || []).length === 0 ? (
          <p className={styles.emptyState}>Our team roster is being updated. Check back soon.</p>
        ) : null}
      </section>

      {/* =========================================================================
          MOVING ROUND MEMBER HEADS SHOWCASE (ADMIN CMS SYNCED)
          ========================================================================= */}
      <MemberOrbitShowcase marquees={marquees} />

      {/* =========================================================================
          CLEAN MODERN FOOTER
          ========================================================================= */}
      <footer className={styles.footer}>
        <div className={styles.footerContentGrid}>
          <div className={styles.footerBrandCol}>
            <div className={styles.footerBrandTitle}>RoboBee Innovators</div>
            <p className={styles.footerBrandDesc}>
              A hands-on robotics training hub and hardware maker laboratory at North Chashara, Narayanganj. Empowering curious minds to dream, invent, experiment, and inspire.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.85rem", color: "#64748B" }}>
              <MapPin size={15} color="#38BDF8" />
              <span>North Chashara, Narayanganj, Bangladesh</span>
            </div>
          </div>

          <div>
            <div className={styles.footerColTitle}>Navigation</div>
            <div className={styles.footerLinksList}>
              <Link href="/#features">Programs &amp; Lab</Link>
              <Link href="/#projects">Hardware Projects</Link>
              <Link href="/#competitions">Competitions</Link>
              <Link href="/#achievements">Achievements</Link>
              <Link href="/#members">Maker Community</Link>
              <Link href="/recruitment">Apply for Membership</Link>
            </div>
          </div>

          <div>
            <div className={styles.footerColTitle}>Lab Operations</div>
            <div className={styles.footerLinksList}>
              <span style={{ color: "#E2E8F0" }}>Every Friday In-Person</span>
              <span style={{ color: "#94A3B8" }}>Hands-on breadboarding, 3D printing &amp; soldering sessions</span>
              <a href="tel:+8801902821018" style={{ color: "#38BDF8", fontWeight: 600 }}>
                +880 1902-821018
              </a>
            </div>
          </div>
        </div>

        {/* Social Buttons */}
        <div className={styles.socialContainer}>
          <a
            href="https://www.facebook.com/robobeeinnovators/"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.fbLink}
            aria-label="Visit RoboBee Innovators on Facebook"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
            </svg>
            <span>Facebook</span>
          </a>

          <a
            href="https://www.instagram.com/robobee.innovators/reels/"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.igLink}
            aria-label="Visit RoboBee Innovators on Instagram"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
            </svg>
            <span>Instagram</span>
          </a>
        </div>

        <p style={{ fontSize: "0.86rem", color: "#64748B" }}>
          &copy; 2026 RoboBee Innovators. All rights reserved.
        </p>
      </footer>

      {/* =========================================================================
          PUBLIC COMPETITION REGISTRATION MODAL
          ========================================================================= */}
      {selectedComp && (
        <div className={styles.modalOverlay} onClick={handleCloseRegistration}>
          <div className={styles.modalCard} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button
              className={styles.modalCloseBtn}
              onClick={handleCloseRegistration}
              aria-label="Close registration modal"
            >
              <X size={20} />
            </button>

            {regSuccess ? (
              <div className={styles.modalSuccessCard}>
                <div className={styles.modalSuccessIcon}>
                  <CheckCircle2 size={36} />
                </div>
                <h3 className={styles.modalTitle}>Registration Submitted!</h3>
                <p className={styles.modalSubtitle}>
                  Thank you, <strong>{regName}</strong>. Your registration for{" "}
                  <strong>{selectedComp.name}</strong> has been received by our tournament coordinators. We will contact you on WhatsApp at <strong>{regPhone}</strong> with tournament slot details.
                </p>
                <button
                  type="button"
                  className={styles.modalSubmitBtn}
                  onClick={handleCloseRegistration}
                >
                  Close &amp; Return to Page
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitRegistration}>
                <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", padding: "0.3rem 0.75rem", borderRadius: "16px", background: "rgba(56, 189, 248, 0.12)", color: "#38BDF8", fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "0.6rem" }}>
                  <Trophy size={13} />
                  <span>Competition Registration</span>
                </div>

                <h3 className={styles.modalTitle}>{selectedComp.name}</h3>
                <p className={styles.modalSubtitle}>
                  Fill in your details below to secure a competition slot. Our tournament desk will verify your entry and notify you via WhatsApp.
                </p>

                {regError && (
                  <div style={{ padding: "0.75rem 1rem", borderRadius: "10px", background: "#fdf2f1", border: "1px solid #efc2be", color: "#b91c1c", fontSize: "0.88rem", fontWeight: 600, marginBottom: "1.2rem" }}>
                    {regError}
                  </div>
                )}

                {/* Segments Selection */}
                {selectedComp.segments && selectedComp.segments.length > 0 && (
                  <div className={styles.modalFormGroup}>
                    <label className={styles.modalLabel}>Select Competition Category / Segment</label>
                    <div className={styles.modalCategoriesGrid}>
                      {selectedComp.segments.map((seg: Segment) => {
                        const isChosen = selectedSegmentId === seg.id;
                        return (
                          <label
                            key={seg.id}
                            className={`${styles.modalCategoryRadio} ${isChosen ? styles.modalCategoryRadioActive : ""}`}
                          >
                            <input
                              type="radio"
                              name="competitionSegment"
                              value={seg.id}
                              checked={isChosen}
                              onChange={() => setSelectedSegmentId(seg.id)}
                              className={styles.modalRadioDot}
                            />
                            <div className={styles.modalCategoryDetails}>
                              <div className={styles.modalCategoryTop}>
                                <span>{seg.name}</span>
                                {normalizeSegmentCost(seg).totalFeeBdt > 0 && (
                                  <span className={styles.modalCategoryFee}>৳{normalizeSegmentCost(seg).totalFeeBdt.toLocaleString("en-US")}</span>
                                )}
                              </div>
                              {normalizeSegmentCost(seg).hasBreakdown && (
                                <div style={{ fontSize: "0.74rem", color: "#865d10", fontWeight: 700, marginTop: "0.18rem" }}>
                                  {formatCostLine(seg)}
                                </div>
                              )}
                              {seg.description && (
                                <div className={styles.modalCategoryNote}>{seg.description}</div>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Name */}
                <div className={styles.modalFormGroup}>
                  <label className={styles.modalLabel}>Full Name / Lead Competitor *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Tanvir Ahmed"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className={styles.modalInput}
                  />
                </div>

                {/* Phone (WhatsApp) */}
                <div className={styles.modalFormGroup}>
                  <label className={styles.modalLabel}>WhatsApp Mobile Number *</label>
                  <div className={styles.whatsappPrefixBox}>
                    <div className={styles.whatsappIconBadge}>
                      <Phone size={16} />
                    </div>
                    <input
                      type="tel"
                      required
                      placeholder="e.g. 017XXXXXXXX"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      className={styles.whatsappInput}
                    />
                  </div>
                </div>

                {/* Email */}
                {(() => {
                  const reqKeys = getCompetitionRequiredFields(selectedComp);
                  const customFields = getCompetitionCustomFields(selectedComp);
                  const isEmailRequired = reqKeys.includes("email");
                  const isInstRequired = reqKeys.includes("institution");
                  const isTeamRequired = reqKeys.includes("teamName");
                  const extraFieldKeys = reqKeys.filter((k) => !PUBLIC_BASE_FIELD_KEYS.includes(k));

                  return (
                    <>
                      <div className={styles.modalFormGroup}>
                        <label className={styles.modalLabel}>
                          Email Address {isEmailRequired ? "*" : "(Optional)"}
                        </label>
                        <input
                          type="email"
                          required={isEmailRequired}
                          placeholder="e.g. student@school.edu.bd"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          className={styles.modalInput}
                        />
                      </div>

                      {/* Institution & Team Name (Strictly Admin-Configured) */}
                      {(isInstRequired || isTeamRequired) && (
                        <div className={styles.modalTwoColGrid}>
                          {isInstRequired && (
                            <div className={styles.modalFormGroup}>
                              <label className={styles.modalLabel}>School / College / Univ *</label>
                              <input
                                type="text"
                                required
                                placeholder="e.g. Narayanganj Govt. College"
                                value={regInstitution}
                                onChange={(e) => setRegInstitution(e.target.value)}
                                className={styles.modalInput}
                              />
                            </div>
                          )}

                          {isTeamRequired && (
                            <div className={styles.modalFormGroup}>
                              <label className={styles.modalLabel}>Team / Robot Name *</label>
                              <input
                                type="text"
                                required
                                placeholder="e.g. TurboBee MK-1"
                                value={regTeamName}
                                onChange={(e) => setRegTeamName(e.target.value)}
                                className={styles.modalInput}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Extra Admin-Configured Fields */}
                      {extraFieldKeys.map((fieldKey) => {
                        const fieldDef = COMPETITION_FORM_FIELDS.find((f) => f.key === fieldKey);
                        if (!fieldDef) return null;
                        const val = regExtraValues[fieldKey] ?? "";
                        return (
                          <div key={fieldKey} className={styles.modalFormGroup}>
                            <label className={styles.modalLabel}>{fieldDef.label} *</label>
                            {fieldDef.type === "select" ? (
                              <select
                                required
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                                }
                                className={styles.modalInput}
                              >
                                <option value="">Select {fieldDef.label}...</option>
                                {(fieldDef.options || []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : fieldDef.type === "textarea" ? (
                              <textarea
                                required
                                placeholder={fieldDef.placeholder}
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                                }
                                className={styles.modalTextarea}
                              />
                            ) : (
                              <input
                                type={fieldDef.type}
                                required
                                placeholder={fieldDef.placeholder}
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                                }
                                className={styles.modalInput}
                              />
                            )}
                          </div>
                        );
                      })}

                      {/* Custom Extra Fields */}
                      {customFields.map((cf) => {
                        const val = regExtraValues[cf.id] ?? "";
                        return (
                          <div key={cf.id} className={styles.modalFormGroup}>
                            <label className={styles.modalLabel}>
                              {cf.label} {cf.required ? "*" : "(Optional)"}
                            </label>
                            {cf.type === "select" ? (
                              <select
                                required={cf.required}
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [cf.id]: e.target.value }))
                                }
                                className={styles.modalInput}
                              >
                                <option value="">Select {cf.label}...</option>
                                {(cf.options || []).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : cf.type === "textarea" ? (
                              <textarea
                                required={cf.required}
                                placeholder={cf.placeholder || `Enter ${cf.label}`}
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [cf.id]: e.target.value }))
                                }
                                className={styles.modalTextarea}
                              />
                            ) : (
                              <input
                                type="text"
                                required={cf.required}
                                placeholder={cf.placeholder || `Enter ${cf.label}`}
                                value={val}
                                onChange={(e) =>
                                  setRegExtraValues((prev) => ({ ...prev, [cf.id]: e.target.value }))
                                }
                                className={styles.modalInput}
                              />
                            )}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}

                {/* Notes (Only if projectDetails enabled) */}
                {getCompetitionRequiredFields(selectedComp).includes("projectDetails") && (
                  <div className={styles.modalFormGroup}>
                    <label className={styles.modalLabel}>Robot Specifications / Project Details *</label>
                    <textarea
                      required
                      placeholder="e.g. Arduino Nano based, 2-wheel drive, dual IR sensors..."
                      value={regNotes}
                      onChange={(e) => setRegNotes(e.target.value)}
                      className={styles.modalTextarea}
                    />
                  </div>
                )}

                {/* Optional Payment Proof for Paid Categories */}
                {(() => {
                  const chosen = selectedComp.segments?.find((s: Segment) => s.id === selectedSegmentId);
                  const cost = normalizeSegmentCost(chosen);
                  if (cost.totalFeeBdt <= 0) return null;
                  return (
                    <div className={styles.modalFormGroup} style={{ padding: "0.95rem", borderRadius: 11, border: "1px solid #e2c278", background: "#fef7e6" }}>
                      <label className={styles.modalLabel} style={{ color: "#4a3510" }}>
                        Payment Instructions &amp; Optional Proof — {formatCostLine(chosen)}
                      </label>
                      <div style={{ fontSize: "0.8rem", color: "#4a3510", lineHeight: 1.5, marginBottom: "0.65rem" }}>
                        {selectedComp.paymentInstructions || "Send Money to RoboBee bKash: 01902821018 (Personal) or pay later via WhatsApp confirmation."}
                      </div>
                      <div className={styles.modalTwoColGrid}>
                        <select
                          className={styles.modalInput}
                          value={regPaymentMethod}
                          onChange={(e) => setRegPaymentMethod(e.target.value as "bKash" | "Cash")}
                        >
                          <option value="bKash">bKash (01902821018)</option>
                          <option value="Cash">Cash at Lab</option>
                        </select>
                        {regPaymentMethod === "bKash" && (
                          <input
                            type="text"
                            className={styles.modalInput}
                            placeholder="bKash TrxID (optional now)"
                            value={regTrxId}
                            onChange={(e) => setRegTrxId(e.target.value)}
                          />
                        )}
                      </div>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ marginTop: "0.6rem", fontSize: "0.78rem", color: "#4a3510" }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) { setRegReceiptDataUrl(null); return; }
                          try {
                            setRegReceiptDataUrl(await compressReceiptFile(f));
                          } catch {
                            setRegError("Receipt must be a valid image file.");
                          }
                        }}
                      />
                    </div>
                  );
                })()}

                {/* Terms & WhatsApp Contact Agreement Checkbox */}
                <label className={styles.modalCheckboxLabel}>
                  <input
                    type="checkbox"
                    required
                    checked={regAgreed}
                    onChange={(e) => setRegAgreed(e.target.checked)}
                    className={styles.modalCheckbox}
                  />
                  <span>
                    I confirm that our registration details are accurate and agree to tournament communications via WhatsApp.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isSubmittingReg}
                  className={styles.modalSubmitBtn}
                >
                  {isSubmittingReg ? "Submitting Registration..." : "Confirm Competition Entry"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
