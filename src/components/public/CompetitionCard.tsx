import Link from "next/link";
import { CalendarDays, MapPin, Trophy, ArrowRight, Award, Clock, BookOpen, Building2, Users, Lock } from "lucide-react";
import styles from "./public-cards.module.css";
import type { CustomCompetitionField } from "@/lib/competitionFormFields";
import {
  formatCostLine,
  formatTeamSize,
  getRegistrationDeadlineMeta,
  isPreLaunchCompetition,
  normalizeSegmentCost,
} from "@/lib/competitionTypes";

export interface Segment {
  id: string;
  name: string;
  fee: number;
  participationFeeBdt?: number;
  partsFeeBdt?: number;
  otherFeeBdt?: number;
  maxParticipants?: number;
  description?: string;
  teamFormat?: "individual" | "team";
  teamMin?: number;
  teamMax?: number;
  categoryPrizeBdt?: number;
}

export interface CompetitionCardItem {
  id: string;
  name: string;
  organizer?: string;
  mode?: "delegation" | "hosted";
  date?: string;
  endDate?: string;
  eventHours?: string;
  registrationDeadline?: string;
  location?: string;
  prizePoolBdt?: number;
  eligibility?: string;
  rulebookUrl?: string;
  paymentInstructions?: string;
  description?: string;
  teaserNote?: string;
  segments?: Segment[];
  fee?: number;
  maxParticipants?: number;
  visibility?: string;
  status?: string;
  requiredFormFields?: string[];
  customFormFields?: CustomCompetitionField[];
}

interface CompetitionCardProps {
  comp: CompetitionCardItem;
  onRegister?: (comp: CompetitionCardItem) => void;
}

export function CompetitionCard({ comp }: CompetitionCardProps) {
  const segments = Array.isArray(comp.segments) && comp.segments.length
    ? comp.segments
    : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

  const isComingSoon = isPreLaunchCompetition(comp.status);
  const isCompleted = comp.status === "Completed";
  const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);
  const modeLabel = isCompleted
    ? "Past tournament archive"
    : comp.mode === "hosted"
      ? "RoboBee Hosted Tournament"
      : "Delegation Squad";

  if (isComingSoon) {
    return (
      <article className={styles.competitionCard}>
        <div className={styles.competitionTop}>
          <div style={{ minWidth: 0 }}>
            <div className={styles.eyebrow} style={{ color: "#865d10" }}>
              <Clock size={14} /> Upcoming &middot; Coming Soon
            </div>
            <h3>{comp.name}</h3>
          </div>
          <div className={styles.competitionIcon}><Clock size={21} /></div>
        </div>

        <div
          style={{
            margin: "20px 0",
            padding: "18px 18px",
            borderRadius: "14px",
            border: "1px dashed #d6b676",
            background: "#fcf8ef",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              width: "fit-content",
              padding: "4px 10px",
              borderRadius: "999px",
              background: "#fef3d6",
              border: "1px solid #ebd29b",
              color: "#78530b",
              fontSize: "0.71rem",
              fontWeight: 800,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            <Clock size={12} /> Upcoming &middot; Coming Soon
          </span>
          <p style={{ margin: 0, color: "#5c534b", fontSize: "0.9rem", lineHeight: 1.6 }}>
            {comp.teaserNote?.trim() ||
              "Official details, categories, schedule, and registration will be announced soon. Stay tuned!"}
          </p>
        </div>

        <div style={{ marginTop: "auto" }}>
          <Link
            href={`/competitions/${comp.id}`}
            className={styles.registerButton}
            style={{
              width: "100%",
              background: "#f3eee5",
              color: "#6b5d4d",
              border: "1px solid #ddd2c1",
            }}
          >
            <Lock size={15} />
            <span>Coming Soon &mdash; Registration Not Open Yet</span>
          </Link>
        </div>
      </article>
    );
  }

  return (
    <article className={styles.competitionCard}>
      <div className={styles.competitionTop}>
        <div style={{ minWidth: 0 }}>
          <div className={styles.eyebrow}>
            <Trophy size={14} /> {modeLabel}
          </div>
          <h3>{comp.name}</h3>
          {comp.organizer && (
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginTop: "0.35rem", fontSize: "0.8rem", color: "#655d55", fontWeight: 600 }}>
              <Building2 size={13} color="#7c293b" style={{ flexShrink: 0 }} />
              <span>{comp.organizer}</span>
            </div>
          )}
        </div>
        <div className={styles.competitionIcon}><Trophy size={21} /></div>
      </div>

      <div className={styles.competitionMeta} style={{ margin: "16px 0" }}>
        <span><CalendarDays size={15} color="#7c293b" />{comp.date || "Date TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</span>
        {comp.eventHours && <span><Clock size={15} color="#7c293b" />{comp.eventHours}</span>}
        <span><MapPin size={15} color="#7c293b" />{comp.location || "Club arena"}</span>
        {Number(comp.prizePoolBdt || 0) > 0 && (
          <span><Award size={15} color="#9c6f18" />Prize Pool: ৳{Number(comp.prizePoolBdt).toLocaleString("en-US")}</span>
        )}
        {deadlineMeta && !isCompleted && (
          <span style={{ color: deadlineMeta.expired ? "#6f665e" : deadlineMeta.urgent ? "#b91c1c" : "#1d4ed8", fontWeight: 700 }}>
            <Clock size={15} />{deadlineMeta.label}
          </span>
        )}
        {comp.eligibility && (
          <span><Users size={15} color="#655d55" />{comp.eligibility}</span>
        )}
      </div>

      {comp.description && <p className={styles.competitionDescription}>{comp.description}</p>}

      <p className={styles.segmentHeading}>Categories &amp; transparent costing ({segments.length})</p>
      <div className={styles.segments}>
        {segments.map((segment) => {
          const cost = normalizeSegmentCost(segment);
          return (
            <div className={styles.segment} key={segment.id}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: "0.45rem", width: "100%", justifyContent: "space-between" }}>
                <strong style={{ color: "#292521", lineHeight: 1.3 }}>{segment.name}</strong>
                {cost.totalFeeBdt > 0 && (
                  <span className={styles.segmentFee}>৳{cost.totalFeeBdt.toLocaleString("en-US")}</span>
                )}
              </div>
              {cost.hasBreakdown && (
                <span style={{ fontSize: "0.71rem", color: "#865d10", lineHeight: 1.35 }}>
                  {formatCostLine(segment)}
                </span>
              )}
              <span style={{ fontSize: "0.7rem", color: "#6f665e", fontWeight: 600 }}>
                {formatTeamSize(segment)}
                {Number(segment.maxParticipants || 0) > 0 ? ` · ${segment.maxParticipants} slots` : ""}
              </span>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", marginTop: "auto" }}>
        <Link href={`/competitions/${comp.id}`} className={styles.registerButton}>
          <span>{isCompleted || deadlineMeta?.expired ? "View Event Details" : "View Details & Register"}</span>
          <ArrowRight size={16} />
        </Link>

        {comp.rulebookUrl && (
          <a
            href={comp.rulebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: "0.82rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "0.35rem", textDecoration: "none", color: "#865d10" }}
          >
            <BookOpen size={15} /> Official Rulebook
          </a>
        )}
      </div>
    </article>
  );
}
