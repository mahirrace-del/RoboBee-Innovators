import { RoboticsLesson } from "./curriculumData";

/**
 * ============================================================================
 * ROBOBEE INNOVATORS — UNIFIED RELATIONAL DATA SCHEMA & ADAPTER LAYER
 * ============================================================================
 * Connects Competitions/Projects <-> Tasks/Sprints <-> Lab Inventory/Checkouts
 * <-> Treasury Ledger/Expenses <-> Class Schedules & Curriculum BOM Kits.
 * Preserves 100% backward compatibility with all existing Firestore documents.
 */

export type TaskStatusStage = "in_discussion" | "backlog" | "in_progress" | "in_review" | "completed";
export type TaskPriority = "Low" | "Medium" | "High" | "Critical";

export interface ReservedHardwareItem {
  partId: string;
  partName: string;
  quantity: number;
  checkoutId?: string;
}

export interface TaskQueryNote {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface RelationalTask {
  id: string;
  title: string;
  description: string;
  assignedTo: string; // Member email, comma-separated emails, or "GENERAL"
  assignedToName?: string;
  assignedToEmails?: string[];
  assignedMembers?: Array<{ id?: string; name: string; email: string; username?: string }>;
  assignedBy?: string;
  // Legacy status ("pending" | "completed" | "Done" | "in_discussion") + normalized stage
  status: string;
  stage: TaskStatusStage;
  priority: TaskPriority;
  dueDate?: string; // YYYY-MM-DD
  // Relational Foreign Keys
  competitionId?: string;
  competitionName?: string;
  projectId?: string;
  projectName?: string;
  conversationId?: string;
  guardianPhone?: string;
  studentName?: string;
  schoolName?: string;
  classGrade?: string;
  budgetBdt?: number;
  attachments?: any[];
  reservedParts?: ReservedHardwareItem[];
  createdAt?: any;
  completedAt?: any;
  completedBy?: string;
}

export type InventoryCategory =
  | "Microcontrollers"
  | "Sensors"
  | "Motors & Actuators"
  | "Power & Batteries"
  | "Displays & Audio"
  | "Wireless & IoT"
  | "Mechanical Hardware"
  | "Prototyping & Passives"
  | "Tools & Equipment"
  | "General"
  | string;

export interface RelationalInventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  quantity: number;
  price: number;
  minThreshold: number;
  specs?: string;
  pinoutNote?: string;
  locationBin?: string;
  addedBy?: string;
  addedAt?: any;
}

export interface RelationalCheckout {
  id: string;
  partId: string;
  partName: string;
  category: string;
  quantity: number;
  checkedOutBy: string;
  userId?: string;
  userName: string;
  checkedOutAt?: any;
  expectedReturnDate?: string; // YYYY-MM-DD
  status: "Checked Out" | "Returned" | "Overdue" | string;
  notes?: string;
  // Relational Foreign Keys
  competitionId?: string;
  competitionName?: string;
  taskId?: string;
  taskTitle?: string;
  isOverdue?: boolean;
  daysCheckedOut?: number;
}

export type BudgetLineCategory =
  | "Hardware & Sensors"
  | "Lab Requisitions & Sensors"
  | "Competition Registration & Travel"
  | "Mechanical & PCB Fabrication"
  | "Lab Operations & Tooling"
  | "Sponsorship / Grant Inflow";

export interface TreasuryLedgerEntry {
  id: string;
  title: string;
  entryType: "expense" | "income";
  amount: number;
  budgetLine: BudgetLineCategory;
  status: "pending_approval" | "approved" | "rejected";
  submittedBy: string;
  submittedByEmail?: string;
  submittedByName?: string;
  date: string;
  method?: string;
  txnId?: string;
  receiptUrl?: string;
  notes?: string;
  // Relational Foreign Keys
  competitionId?: string;
  competitionName?: string;
  partId?: string;
  partName?: string;
  approvedBy?: string;
}

export interface ProjectVaultAsset {
  id: string;
  title: string;
  assetType: "schematic" | "firmware" | "cad" | "cad_3d" | "documentation";
  url: string;
  version?: string;
  fileFormat?: string;
  competitionId?: string;
  competitionName?: string;
  segmentId?: string;
  segmentName?: string;
  uploadedBy?: string;
  uploadedByUid?: string;
  uploadedByName?: string;
  createdAt?: any;
  notes?: string;
}

export type SubTeamRoleType =
  | "Team Lead"
  | "Firmware Engineer"
  | "Hardware Fabricator"
  | "CAD & Documentation Lead"
  | "Strategist & Driver";

export const SUB_TEAM_ROLES: SubTeamRoleType[] = [
  "Team Lead",
  "Firmware Engineer",
  "Hardware Fabricator",
  "CAD & Documentation Lead",
  "Strategist & Driver",
];

export interface SubTeamMemberRole {
  id: string;
  competitionId: string;
  competitionName: string;
  memberId: string;
  memberName: string;
  memberEmail: string;
  role: SubTeamRoleType;
  subTeamName?: string;
  buildLogNote?: string;
  updatedAt?: any;
}

export type CustomSlideBlockType =
  | "text"
  | "diagram"
  | "code"
  | "warning"
  | "quiz"
  | "video";

export type SlideBlockType = CustomSlideBlockType;

export interface CustomSlideBlock {
  id: string;
  lessonId: string;
  type?: CustomSlideBlockType;
  blockType?: CustomSlideBlockType;
  title: string;
  content: string;
  codeLanguage?: string;
  codeLang?: string;
  mediaUrl?: string;
  quizQuestion?: string;
  quizOptions?: string[];
  quizAnswerIndex?: number;
  pinHighlight?: string;
  order: number;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  createdBy?: string;
}

/**
 * Normalizes a legacy or new Firestore task document into a RelationalTask.
 * Supports both normalizeTask(rawObj) and normalizeTask(id, dataObj).
 */
export function normalizeTask(idOrRaw: any, maybeData?: any): RelationalTask {
  const raw = maybeData ? { id: idOrRaw, ...maybeData } : idOrRaw || {};
  const rawStatus = String(raw.status || "pending").toLowerCase();
  let stage: TaskStatusStage = raw.stage || "backlog";

  if (!raw.stage) {
    if (rawStatus === "completed" || rawStatus === "done") {
      stage = "completed";
    } else if (rawStatus === "in_review" || rawStatus === "review") {
      stage = "in_review";
    } else if (rawStatus === "in_progress" || rawStatus === "active") {
      stage = "in_progress";
    } else if (rawStatus === "in_discussion") {
      stage = "in_discussion";
    } else {
      stage = "backlog";
    }
  }

  const rawAssignedTo = String(raw.assignedTo || raw.assigned_to || "GENERAL");
  const assignedToEmails: string[] = Array.isArray(raw.assignedToEmails || raw.assigned_to_emails)
    ? (raw.assignedToEmails || raw.assigned_to_emails)
    : rawAssignedTo.includes(",")
    ? rawAssignedTo.split(",").map((s: string) => s.trim()).filter(Boolean)
    : [rawAssignedTo];

  const assignedMembers = Array.isArray(raw.assignedMembers || raw.assigned_members)
    ? (raw.assignedMembers || raw.assigned_members)
    : [];

  return {
    id: raw.id || "",
    title: raw.title || "Untitled Task",
    description: raw.description || "",
    assignedTo: raw.assignedTo || raw.assigned_to || "GENERAL",
    assignedToName: raw.assignedToName || raw.assigned_to_name || undefined,
    assignedToEmails,
    assignedMembers,
    assignedBy: raw.assignedBy || raw.assigned_by || "",
    status: stage === "completed" ? "completed" : raw.status || "pending",
    stage,
    priority: raw.priority || "Medium",
    dueDate: raw.dueDate || raw.due_date || undefined,
    competitionId: raw.competitionId || raw.competition_id || undefined,
    competitionName: raw.competitionName || raw.competition_name || undefined,
    projectId: raw.projectId || raw.project_id || undefined,
    projectName: raw.projectName || raw.project_name || undefined,
    conversationId: raw.conversationId || raw.conversation_id || undefined,
    guardianPhone: raw.guardianPhone || raw.guardian_phone || undefined,
    studentName: raw.studentName || raw.student_name || undefined,
    schoolName: raw.schoolName || raw.school_name || undefined,
    classGrade: raw.classGrade || raw.class_grade || undefined,
    budgetBdt: raw.budgetBdt !== undefined && raw.budgetBdt !== null ? Number(raw.budgetBdt) : raw.budget_bdt !== undefined && raw.budget_bdt !== null ? Number(raw.budget_bdt) : undefined,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    reservedParts: Array.isArray(raw.reservedParts || raw.reserved_parts) ? (raw.reservedParts || raw.reserved_parts) : [],
    createdAt: raw.createdAt || raw.created_at,
    completedAt: raw.completedAt || raw.completed_at,
    completedBy: raw.completedBy || raw.completed_by,
  };
}

/**
 * Maps legacy / mixed-case / singular category strings to canonical STANDARD_INVENTORY_CATEGORIES.
 */
export function normalizeInventoryCategory(rawCat?: string | null): InventoryCategory {
  if (!rawCat || !rawCat.trim()) return "General";
  const lower = rawCat.trim().toLowerCase();
  const exact = STANDARD_INVENTORY_CATEGORIES.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.includes("microcontroller") || lower === "mcu" || lower === "arduino" || lower === "esp32") {
    return "Microcontrollers";
  }
  if (lower.includes("sensor")) return "Sensors";
  if (lower.includes("motor controller") || lower === "esc" || lower.includes("battery") || lower.includes("lipo") || lower.includes("power")) {
    return "Power & Batteries";
  }
  if (lower.includes("motor") || lower.includes("servo") || lower.includes("actuator")) {
    return "Motors & Actuators";
  }
  if (lower.includes("display") || lower.includes("oled") || lower.includes("lcd") || lower.includes("audio") || lower.includes("buzzer")) {
    return "Displays & Audio";
  }
  if (lower.includes("wireless") || lower.includes("iot") || lower.includes("wifi") || lower.includes("bluetooth")) {
    return "Wireless & IoT";
  }
  if (lower.includes("mechanical") || lower.includes("chassis") || lower.includes("wheel") || lower.includes("screw") || lower.includes("frame")) {
    return "Mechanical Hardware";
  }
  if (lower.includes("breadboard") || lower.includes("jumper") || lower.includes("resistor") || lower.includes("capacitor") || lower.includes("passive") || lower.includes("prototyp")) {
    return "Prototyping & Passives";
  }
  if (lower.includes("tool") || lower.includes("solder") || lower.includes("multimeter")) {
    return "Tools & Equipment";
  }
  return rawCat.trim().charAt(0).toUpperCase() + rawCat.trim().slice(1);
}

/**
 * Returns true only when an explicit alert threshold (> 0) is configured and shelf stock is at or below it.
 */
export function isLowStockItem(item: { quantity: number; minThreshold?: number }): boolean {
  const min = Number(item.minThreshold || 0);
  return min > 0 && Number(item.quantity || 0) <= min;
}

/**
 * Normalizes a Firestore inventory document with stock threshold metadata.
 * Supports both normalizeInventoryItem(rawObj) and normalizeInventoryItem(id, dataObj).
 */
export function normalizeInventoryItem(idOrRaw: any, maybeData?: any): RelationalInventoryItem {
  const raw = maybeData ? { id: idOrRaw, ...maybeData } : idOrRaw || {};
  return {
    id: raw.id || "",
    name: raw.name || "Unnamed Component",
    category: normalizeInventoryCategory(raw.category),
    quantity: typeof raw.quantity === "number" ? raw.quantity : Number(raw.quantity) || 0,
    price: typeof raw.price === "number" ? raw.price : Number(raw.price) || 0,
    minThreshold: typeof raw.minThreshold === "number" ? raw.minThreshold : 0,
    specs: raw.specs || "",
    pinoutNote: raw.pinoutNote || "",
    locationBin: raw.locationBin || "Main Lab Rack",
    addedBy: raw.addedBy,
    addedAt: raw.addedAt,
  };
}

/**
 * Normalizes a hardware checkout document and computes overdue status.
 * Supports both normalizeCheckout(rawObj) and normalizeCheckout(id, dataObj).
 */
export function normalizeCheckout(idOrRaw: any, maybeData?: any): RelationalCheckout {
  const raw = maybeData ? { id: idOrRaw, ...maybeData } : idOrRaw || {};
  const now = Date.now();
  let checkedOutMs = now;

  if (raw.checkedOutAt) {
    if (typeof raw.checkedOutAt.toMillis === "function") {
      checkedOutMs = raw.checkedOutAt.toMillis();
    } else if (raw.checkedOutAt.seconds) {
      checkedOutMs = raw.checkedOutAt.seconds * 1000;
    } else {
      const parsed = new Date(raw.checkedOutAt).getTime();
      if (!isNaN(parsed)) checkedOutMs = parsed;
    }
  }

  const daysCheckedOut = Math.max(0, Math.floor((now - checkedOutMs) / (1000 * 60 * 60 * 24)));

  let isOverdue = false;
  if (raw.expectedReturnDate) {
    const dueMs = new Date(raw.expectedReturnDate + "T23:59:59").getTime();
    if (!isNaN(dueMs) && now > dueMs) {
      isOverdue = true;
    }
  } else if (daysCheckedOut > 7) {
    isOverdue = true;
  }

  return {
    id: raw.id || "",
    partId: raw.partId || "",
    partName: raw.partName || "Component",
    category: raw.category || "General",
    quantity: typeof raw.quantity === "number" ? raw.quantity : 1,
    checkedOutBy: raw.checkedOutBy || "",
    userId: raw.userId,
    userName: raw.userName || raw.checkedOutBy || "Member",
    checkedOutAt: raw.checkedOutAt,
    expectedReturnDate: raw.expectedReturnDate || undefined,
    status: isOverdue ? "Overdue" : raw.status || "Checked Out",
    notes: raw.notes || "",
    competitionId: raw.competitionId || undefined,
    competitionName: raw.competitionName || undefined,
    taskId: raw.taskId || undefined,
    taskTitle: raw.taskTitle || undefined,
    isOverdue,
    daysCheckedOut,
  };
}

export interface BOMVerificationResultItem {
  partName: string;
  requiredQty: number;
  availableInLab: number;
  status: "in_stock" | "low_stock" | "out_of_stock";
}

/**
 * Cross-checks a curriculum lesson's Bill of Materials (BOM) against live lab inventory.
 */
export function verifyLessonBOMStock(
  bomInput: any[] | RoboticsLesson,
  inventory: RelationalInventoryItem[]
): BOMVerificationResultItem[] {
  const rawList: any[] = Array.isArray(bomInput)
    ? bomInput
    : (bomInput as any)?.physicalBuildPack?.componentList ||
      (bomInput as any)?.physicalBuildPack?.billOfMaterials ||
      (bomInput as any)?.physicalBuild?.billOfMaterials ||
      [];

  const stopWords = new Set(["and", "the", "for", "with", "pack", "set", "module", "board", "sensor", "jumper", "wires", "wire"]);

  return rawList.map((bomItem: any) => {
    const partName = String(bomItem.name || bomItem.item || bomItem.component || "Component");
    const requiredQty = Number(bomItem.quantity) || 1;
    const cleanTarget = partName.toLowerCase();
    const keywords = cleanTarget
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stopWords.has(w));

    const matched = inventory.find((inv) => {
      const invName = inv.name.toLowerCase();
      if (invName.includes(cleanTarget) || cleanTarget.includes(invName)) return true;
      return keywords.some((kw) => invName.includes(kw));
    });

    if (!matched || matched.quantity <= 0) {
      return {
        partName,
        requiredQty,
        availableInLab: 0,
        status: "out_of_stock" as const,
      };
    }

    const availableInLab = matched.quantity;
    const status = !isLowStockItem(matched)
      ? ("in_stock" as const)
      : ("low_stock" as const);

    return {
      partName,
      requiredQty,
      availableInLab,
      status,
    };
  });
}

export const STANDARD_INVENTORY_CATEGORIES: InventoryCategory[] = [
  "Microcontrollers",
  "Sensors",
  "Motors & Actuators",
  "Power & Batteries",
  "Displays & Audio",
  "Wireless & IoT",
  "Mechanical Hardware",
  "Prototyping & Passives",
  "Tools & Equipment",
  "General",
];

export const INVENTORY_CATEGORIES = STANDARD_INVENTORY_CATEGORIES;

export const BUDGET_LINE_CATEGORIES: BudgetLineCategory[] = [
  "Hardware & Sensors",
  "Lab Requisitions & Sensors",
  "Competition Registration & Travel",
  "Mechanical & PCB Fabrication",
  "Lab Operations & Tooling",
  "Sponsorship / Grant Inflow",
];
