import { CalendarDays, MapPin, Trophy, ArrowRight, Award, Clock, BookOpen } from "lucide-react";
import styles from "./public-cards.module.css";
import type { CustomCompetitionField } from "@/lib/competitionFormFields";
import {
  formatCostLine,
  getRegistrationDeadlineMeta,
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
  onRegister: (comp: CompetitionCardItem) => void;
}

export function CompetitionCard({ comp, onRegister }: CompetitionCardProps) {
  const segments = Array.isArray(comp.segments) && comp.segments.length
    ? comp.segments
    : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

  const isCompleted = comp.status === "Completed";
  const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);

  return (
    <article className={styles.competitionCard}>
      <div className={styles.competitionTop}>
        <div>
          <div className={styles.eyebrow}>
            <Trophy size={14} />{" "}
            {isCompleted ? "Past tournament archive" : comp.mode === "hosted" ? "RoboBee Hosted Tournament" : "Open tournament"}
          </div>
          <h3>{comp.name}</h3>
        </div>
        <div className={styles.competitionIcon}><Trophy size={21} /></div>
      </div>

      <div className={styles.competitionMeta} style={{ flexWrap: "wrap" }}>
        <span><CalendarDays size={15} />{comp.date || "Date TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</span>
        <span><MapPin size={15} />{comp.location || "Club arena"}</span>
        {Number(comp.prizePoolBdt || 0) > 0 && (
          <span><Award size={15} />Prize Pool: ৳{Number(comp.prizePoolBdt).toLocaleString("en-US")}</span>
        )}
        {deadlineMeta && !isCompleted && (
          <span><Clock size={15} />{deadlineMeta.label}</span>
        )}
      </div>

      {comp.description && <p className={styles.competitionDescription}>{comp.description}</p>}

      <p className={styles.segmentHeading}>Categories &amp; transparent costing</p>
      <div className={styles.segments}>
        {segments.map((segment) => {
          const cost = normalizeSegmentCost(segment);
          return (
            <span className={styles.segment} key={segment.id} style={{ flexDirection: "column", alignItems: "flex-start", gap: "0.18rem" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "0.45rem", width: "100%", justifyContent: "space-between" }}>
                <strong>{segment.name}</strong>
                {cost.totalFeeBdt > 0 && <span className={styles.segmentFee}>৳{cost.totalFeeBdt.toLocaleString("en-US")}</span>}
              </span>
              {cost.hasBreakdown && (
                <span style={{ fontSize: "0.7rem", opacity: 0.85 }}>{formatCostLine(segment)}</span>
              )}
            </span>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
        {comp.rulebookUrl && (
          <a
            href={comp.rulebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: "0.8rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: "0.3rem", textDecoration: "none", color: "#9c6f18" }}
          >
            <BookOpen size={14} /> Official Rulebook
          </a>
        )}
        {!isCompleted && !deadlineMeta?.expired ? (
          <button type="button" className={styles.registerButton} onClick={() => onRegister(comp)}>
            Register for competition <ArrowRight size={16} />
          </button>
        ) : (
          <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#6f665e", padding: "0.65rem 0" }}>
            {isCompleted ? "Event completed" : "Registration closed"}
          </span>
        )}
      </div>
    </article>
  );
}
