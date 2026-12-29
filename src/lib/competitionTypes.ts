import type { CustomCompetitionField } from "@/lib/competitionFormFields";

export type CompetitionMode = "delegation" | "hosted";
export type CompetitionVisibility = "public_and_members" | "members_only";
export type CompetitionStatus = "Coming Soon" | "Upcoming" | "Ongoing" | "Completed";
export type TeamFormat = "individual" | "team";

export interface CompetitionSegment {
  id: string;
  name: string;
  description?: string;
  teamFormat?: TeamFormat;
  teamMin?: number;
  teamMax?: number;
  maxParticipants: number;
  categoryPrizeBdt?: number;
  participationFeeBdt?: number;
  partsFeeBdt?: number;
  otherFeeBdt?: number;
  fee: number;
  allowCustomMemberAdjustment?: boolean;
}

export interface CompetitionRecord {
  id: string;
  name: string;
  mode?: CompetitionMode;
  visibility?: CompetitionVisibility;
  status: CompetitionStatus;
  organizer?: string;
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
  fee?: number;
  maxParticipants?: number;
  segments?: CompetitionSegment[];
  requiredFormFields?: string[];
  customFormFields?: CustomCompetitionField[];
  createdAt?: any;
  updatedAt?: any;
}

export type ContributionStatus =
  | "unpaid"
  | "pending_verification"
  | "partial"
  | "verified"
  | "waived";

export type CompetitionExpenseCategory =
  | "parts_hardware"
  | "official_reg"
  | "fabrication"
  | "transport_food"
  | "other";

export interface CompetitionLedger {
  id: string;
  competition_id: string;
  title: string;
  mode: CompetitionMode;
  status: "active" | "settled";
  fiscal_year: number;
  notes: string | null;
  settled_at: string | null;
  settled_by_uid: string | null;
  settled_by_name: string | null;
  settlement_tx_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompetitionLedgerSummary {
  competitionId: string;
  ledgerId: string;
  status: "active" | "settled";
  fiscalYear: number;
  totalExpectedBdt: number;
  totalCollectedBdt: number;
  totalParticipationCollectedBdt: number;
  totalPartsCollectedBdt: number;
  totalOtherCollectedBdt: number;
  totalSpentBdt: number;
  netBalanceBdt: number;
  paidCount: number;
  pendingCount: number;
  unpaidCount: number;
  participantCount: number;
  settlementTxId: string | null;
  settledAt: string | null;
}

export interface CompetitionContribution {
  id: string;
  ledger_id: string;
  competition_id: string;
  participant_type: "member" | "public";
  participant_ref_id: string;
  user_uid: string | null;
  participant_name: string;
  participant_email: string | null;
  participant_phone: string | null;
  segment_id: string | null;
  segment_name: string | null;
  participation_fee_bdt: number;
  parts_fee_bdt: number;
  other_fee_bdt: number;
  custom_adjustment_bdt: number;
  adjustment_note: string | null;
  total_due_bdt: number;
  amount_paid_bdt: number;
  method: string | null;
  trx_id: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  status: ContributionStatus;
  verified_by_uid: string | null;
  verified_by_name: string | null;
  verified_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompetitionExpense {
  id: string;
  ledger_id: string;
  competition_id: string;
  category: CompetitionExpenseCategory;
  title: string;
  vendor: string | null;
  amount_bdt: number;
  paid_via: string;
  txn_ref: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  spent_date: string;
  notes: string | null;
  status: "posted" | "voided";
  void_reason: string | null;
  recorded_by_uid: string;
  recorded_by_name: string;
  created_at: string;
}

export interface CompetitionSettlement {
  id: string;
  ledger_id: string;
  competition_id: string;
  settlement_type: "surplus_transfer" | "deficit_subsidy" | "even_close";
  total_collected_bdt: number;
  total_spent_bdt: number;
  net_amount_bdt: number;
  wallet_id: string | null;
  wallet_name?: string | null;
  ledger_transaction_id: string | null;
  receipt_no?: string | null;
  notes: string | null;
  settled_by_uid: string;
  settled_by_name: string;
  created_at: string;
}

export const EXPENSE_CATEGORY_LABELS: Record<CompetitionExpenseCategory, string> = {
  parts_hardware: "Parts & Hardware",
  official_reg: "Official Organizer Reg",
  fabrication: "PCB / 3D Print / Fabrication",
  transport_food: "Transport & Food",
  other: "Other Event Cost",
};

export interface SegmentPreset {
  id: string;
  label: string;
  name: string;
  description: string;
  teamFormat: TeamFormat;
  teamMin: number;
  teamMax: number;
  maxParticipants: number;
  participationFeeBdt: number;
  partsFeeBdt: number;
}

export const SEGMENT_PRESETS: SegmentPreset[] = [
  {
    id: "soccer",
    label: "Robo Soccer",
    name: "Soccer Bot",
    description: "RC or autonomous soccer robot match inside the standard arena. Max 22cm × 22cm bot footprint.",
    teamFormat: "team",
    teamMin: 2,
    teamMax: 4,
    maxParticipants: 16,
    participationFeeBdt: 500,
    partsFeeBdt: 1500,
  },
  {
    id: "sumo",
    label: "Sumo Combat",
    name: "Sumo Bot",
    description: "Autonomous or RC sumo ring match (weight <= 3kg, standard dohyo dimensions).",
    teamFormat: "team",
    teamMin: 1,
    teamMax: 3,
    maxParticipants: 16,
    participationFeeBdt: 500,
    partsFeeBdt: 1500,
  },
  {
    id: "lfr",
    label: "Line Follower",
    name: "Line Follower (LFR)",
    description: "High-speed autonomous bot following black/white tracks with junctions and curves.",
    teamFormat: "team",
    teamMin: 1,
    teamMax: 3,
    maxParticipants: 20,
    participationFeeBdt: 400,
    partsFeeBdt: 1000,
  },
  {
    id: "showcase",
    label: "Project Showcase",
    name: "Project Showcase",
    description: "Present a working robotics, IoT, or automation prototype with poster and live judge demo.",
    teamFormat: "team",
    teamMin: 1,
    teamMax: 3,
    maxParticipants: 15,
    participationFeeBdt: 300,
    partsFeeBdt: 700,
  },
  {
    id: "micromouse",
    label: "Micromouse",
    name: "Micromouse / Maze Solver",
    description: "Compact autonomous robot mapping and solving a 16×16 maze in minimum run time.",
    teamFormat: "team",
    teamMin: 1,
    teamMax: 2,
    maxParticipants: 12,
    participationFeeBdt: 500,
    partsFeeBdt: 1200,
  },
  {
    id: "rugby",
    label: "Robot Rugby",
    name: "Robot Rugby (3v3 RC)",
    description: "3-a-side remote-controlled rugby (< 20x20x20 cm per bot, 1 driver per bot) on 350x150 cm walled field.",
    teamFormat: "team",
    teamMin: 3,
    teamMax: 3,
    maxParticipants: 3,
    participationFeeBdt: 150,
    partsFeeBdt: 3000,
  },
  {
    id: "blank",
    label: "Blank / Custom",
    name: "",
    description: "",
    teamFormat: "individual",
    teamMin: 1,
    teamMax: 1,
    maxParticipants: 20,
    participationFeeBdt: 0,
    partsFeeBdt: 0,
  },
];

export function normalizeSegmentCost(seg: Partial<CompetitionSegment> | null | undefined): {
  participationFeeBdt: number;
  partsFeeBdt: number;
  otherFeeBdt: number;
  totalFeeBdt: number;
  hasBreakdown: boolean;
} {
  if (!seg) {
    return { participationFeeBdt: 0, partsFeeBdt: 0, otherFeeBdt: 0, totalFeeBdt: 0, hasBreakdown: false };
  }
  const hasExplicit =
    seg.participationFeeBdt !== undefined ||
    seg.partsFeeBdt !== undefined ||
    seg.otherFeeBdt !== undefined;

  if (hasExplicit) {
    const participationFeeBdt = Math.max(0, Number(seg.participationFeeBdt || 0));
    const partsFeeBdt = Math.max(0, Number(seg.partsFeeBdt || 0));
    const otherFeeBdt = Math.max(0, Number(seg.otherFeeBdt || 0));
    return {
      participationFeeBdt,
      partsFeeBdt,
      otherFeeBdt,
      totalFeeBdt: participationFeeBdt + partsFeeBdt + otherFeeBdt,
      hasBreakdown: partsFeeBdt > 0 || otherFeeBdt > 0,
    };
  }

  const legacyFee = Math.max(0, Number(seg.fee || 0));
  return {
    participationFeeBdt: legacyFee,
    partsFeeBdt: 0,
    otherFeeBdt: 0,
    totalFeeBdt: legacyFee,
    hasBreakdown: false,
  };
}

export function formatTeamSize(seg: Partial<CompetitionSegment> | null | undefined): string {
  if (!seg) return "Individual";
  const min = Math.max(1, Number(seg.teamMin || 1));
  const max = Math.max(min, Number(seg.teamMax || min));
  if (seg.teamFormat === "individual" || (min === 1 && max === 1)) return "Individual";
  if (min === max) return `Team of ${min}`;
  return `Team ${min}–${max}`;
}

export function isPreLaunchCompetition(status?: string | null): boolean {
  return status === "Coming Soon";
}

export function getRegistrationDeadlineMeta(
  deadline?: string | null,
  status?: string | null
): { label: string; expired: boolean; urgent: boolean } | null {
  if (!deadline) return null;
  if (status === "Coming Soon") return null;
  if (status === "Completed") return { label: "Closed", expired: true, urgent: false };
  const dateStr = deadline.slice(0, 10);
  const target = new Date(`${dateStr}T23:59:59+06:00`);
  if (Number.isNaN(target.getTime())) return null;
  const shortDate = target.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Dhaka",
  });
  const diffMs = target.getTime() - Date.now();
  if (diffMs < 0) {
    return { label: `Reg closed (${shortDate})`, expired: true, urgent: false };
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days <= 1) return { label: `Closes today (${shortDate})`, expired: false, urgent: true };
  if (days <= 3) return { label: `Closes ${shortDate} · ${days}d left`, expired: false, urgent: true };
  return { label: `Closes ${shortDate} · ${days}d left`, expired: false, urgent: false };
}

export function formatCostLine(seg: Partial<CompetitionSegment> | null | undefined): string {
  const c = normalizeSegmentCost(seg);
  if (c.totalFeeBdt === 0) return "Free entry";
  const parts: string[] = [];
  if (c.participationFeeBdt > 0) parts.push(`Reg ৳${c.participationFeeBdt.toLocaleString("en-US")}`);
  if (c.partsFeeBdt > 0) parts.push(`Parts ৳${c.partsFeeBdt.toLocaleString("en-US")}`);
  if (c.otherFeeBdt > 0) parts.push(`Kit ৳${c.otherFeeBdt.toLocaleString("en-US")}`);
  if (parts.length <= 1) return `৳${c.totalFeeBdt.toLocaleString("en-US")}`;
  return `${parts.join(" + ")} = ৳${c.totalFeeBdt.toLocaleString("en-US")}`;
}
