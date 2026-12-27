export type CanonicalTaskStage =
  | "in_discussion"
  | "backlog"
  | "in_progress"
  | "in_review"
  | "completed";

export type TaskPriorityLevel = "Low" | "Medium" | "High" | "Critical";

export interface TaskAssignee {
  id?: string;
  name: string;
  email: string;
  username?: string;
}

export interface TaskReservedPart {
  partId: string;
  partName: string;
  quantity: number;
  checkoutId?: string;
}

export interface TaskSubtask {
  id: string;
  task_id: string;
  title: string;
  is_done: boolean;
  sort_order: number;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface TaskComment {
  id: string;
  task_id: string;
  author_uid: string | null;
  author_name: string;
  author_email: string | null;
  body: string;
  created_at: string;
}

export interface LinkedBomLite {
  id: string;
  title: string;
  funding_source: "competition" | "lab";
  status: string;
  competition_id: string | null;
  competition_name: string | null;
  est_to_buy_bdt: number;
  actual_spent_bdt: number;
  items_count: number;
}

export interface SprintTask {
  id: string;
  title: string;
  description: string;
  assignedTo: string;
  assignedToName: string | null;
  assignedToEmails: string[];
  assignedMembers: TaskAssignee[];
  assignedBy: string | null;
  status: string;
  stage: CanonicalTaskStage;
  priority: TaskPriorityLevel;
  dueDate: string | null;
  competitionId: string | null;
  competitionName: string | null;
  segmentId: string | null;
  segmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  bomId: string | null;
  conversationId: string | null;
  guardianPhone: string | null;
  studentName: string | null;
  schoolName: string | null;
  classGrade: string | null;
  budgetBdt: number | null;
  reservedParts: TaskReservedPart[];
  source: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  subtasks: TaskSubtask[];
  comments: TaskComment[];
  linkedBoms: LinkedBomLite[];
}

export interface TasksStats {
  total: number;
  backlog: number;
  inProgress: number;
  inReview: number;
  completed: number;
  overdue: number;
}

export interface TasksPayload {
  ok: boolean;
  tasks: SprintTask[];
  stats: TasksStats;
}

export function normalizeTaskStage(rawStage?: string | null, rawStatus?: string | null): CanonicalTaskStage {
  const s = String(rawStage || "").trim().toLowerCase();
  const st = String(rawStatus || "").trim().toLowerCase();

  const pick = (v: string): CanonicalTaskStage | null => {
    if (!v) return null;
    if (v === "in_discussion" || v === "discussion") return "in_discussion";
    if (v === "completed" || v === "done") return "completed";
    if (v === "in_review" || v === "review") return "in_review";
    if (v === "in_progress" || v === "active" || v === "doing") return "in_progress";
    if (v === "backlog" || v === "todo" || v === "to_do" || v === "pending") return "backlog";
    return null;
  };

  return pick(s) || pick(st) || "backlog";
}

export function normalizeTaskPriority(raw?: string | null): TaskPriorityLevel {
  const p = String(raw || "").trim().toLowerCase();
  if (p === "critical" || p === "urgent") return "Critical";
  if (p === "high") return "High";
  if (p === "low") return "Low";
  return "Medium";
}

/**
 * Strips markdown bullets, headers, excessive newlines, and raw URLs
 * so long multi-paragraph descriptions render cleanly inside compact cards.
 */
export function stripPlainExcerpt(text?: string | null, maxLen = 140): string {
  if (!text) return "";
  const cleaned = String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*•]\s+/gm, "")
    .replace(/^\d+\.\s+/gm, "")
    .replace(/[*_~>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).replace(/\s+\S*$/, "").trim() + "…";
}

export function getDueDateMeta(
  dueDate?: string | null,
  stage?: CanonicalTaskStage
): { label: string; tone: "overdue" | "soon" | "normal" | "done" } | null {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}/.test(dueDate)) return null;
  const dateOnly = dueDate.slice(0, 10);
  const target = new Date(`${dateOnly}T23:59:59`);
  if (Number.isNaN(target.getTime())) return null;

  const formatted = new Date(`${dateOnly}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  if (stage === "completed") {
    return { label: formatted, tone: "done" };
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDue = new Date(`${dateOnly}T00:00:00`).getTime();
  const diffDays = Math.round((startOfDue - startOfToday) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { label: `${Math.abs(diffDays)}d overdue`, tone: "overdue" };
  }
  if (diffDays === 0) {
    return { label: "Due today", tone: "soon" };
  }
  if (diffDays <= 2) {
    return { label: `${diffDays}d left`, tone: "soon" };
  }
  return { label: formatted, tone: "normal" };
}

export function getTaskProgressPct(task: { stage: CanonicalTaskStage; subtasks?: TaskSubtask[] }): number {
  if (task.stage === "completed") return 100;
  const subs = task.subtasks || [];
  if (subs.length > 0) {
    const done = subs.filter((s) => s.is_done).length;
    return Math.round((done / subs.length) * 100);
  }
  if (task.stage === "in_review") return 75;
  if (task.stage === "in_progress") return 45;
  return 15;
}

export const STAGE_LABELS: Record<CanonicalTaskStage, string> = {
  in_discussion: "Discussion",
  backlog: "Backlog",
  in_progress: "In Progress",
  in_review: "In Review",
  completed: "Completed",
};

export const BOARD_STAGES: Array<{ stage: CanonicalTaskStage; title: string; color: string; bg: string }> = [
  { stage: "backlog", title: "Backlog", color: "#5c534b", bg: "#f3f0ea" },
  { stage: "in_progress", title: "In Progress", color: "#9c6f18", bg: "#fffbeb" },
  { stage: "in_review", title: "In Review", color: "#1d4ed8", bg: "#eff6ff" },
  { stage: "completed", title: "Completed", color: "#065f46", bg: "#ecfdf5" },
];
