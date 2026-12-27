export type BomFundingSource = "competition" | "lab";
export type BomStatus = "draft" | "requested" | "approved" | "procured" | "completed";
export type BomItemSourceType = "inventory" | "market" | "emergency_claim";
export type BomItemStatus =
  | "from_shelf"
  | "to_buy"
  | "requested"
  | "approved"
  | "purchased"
  | "returned_to_shelf"
  | "consumed";
export type AllocationStatus = "in_project" | "returned_to_shelf" | "consumed";

export interface ProjectBomItem {
  id: string;
  bom_id: string;
  source_type: BomItemSourceType;
  inventory_item_id: string | null;
  part_name: string;
  category: string;
  vendor: string | null;
  quantity: number;
  est_unit_price_bdt: number;
  actual_unit_price_bdt: number | null;
  status: BomItemStatus;
  expected_arrival_date: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  competition_expense_id: string | null;
  ledger_transaction_id: string | null;
  expense_claim_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectBom {
  id: string;
  title: string;
  funding_source: BomFundingSource;
  competition_id: string | null;
  competition_name: string | null;
  segment_id: string | null;
  segment_name: string | null;
  task_id: string | null;
  task_title: string | null;
  status: BomStatus;
  expected_arrival_date: string | null;
  notes: string | null;
  created_by_uid: string;
  created_by_name: string | null;
  approved_by_uid: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  items: ProjectBomItem[];
  est_to_buy_bdt?: number;
  actual_spent_bdt?: number;
  shelf_items_count?: number;
  to_buy_count?: number;
}

export interface InventoryAllocation {
  id: string;
  inventory_item_id: string;
  part_name: string;
  category: string;
  bom_id: string | null;
  bom_item_id: string | null;
  project_title: string;
  competition_id: string | null;
  competition_name: string | null;
  segment_name: string | null;
  quantity_allocated: number;
  quantity_returned: number;
  status: AllocationStatus;
  allocated_by_uid: string | null;
  allocated_by_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompetitionPoolSummaryLite {
  competitionId: string;
  title: string;
  status: string;
  totalCollectedBdt: number;
  totalSpentBdt: number;
  netBalanceBdt: number;
}

export interface BomsPayload {
  ok: boolean;
  boms: ProjectBom[];
  allocations: InventoryAllocation[];
  competitionPools: Record<string, CompetitionPoolSummaryLite>;
  pendingQueueCount: number;
}

export interface MarketReferencePart {
  name: string;
  category: string;
  estPriceBdt: number;
  vendor: string;
}

export const BD_MARKET_REFERENCE_PARTS: MarketReferencePart[] = [
  { name: "Arduino Uno R3 (CH340)", category: "Microcontrollers", estPriceBdt: 600, vendor: "TechShop BD" },
  { name: "Arduino Nano (Type-C)", category: "Microcontrollers", estPriceBdt: 340, vendor: "TechShop BD" },
  { name: "ESP32 NodeMCU (30-pin)", category: "Microcontrollers", estPriceBdt: 520, vendor: "RoboticsBD" },
  { name: "Ultrasonic Sensor HC-SR04", category: "Sensors", estPriceBdt: 105, vendor: "Electronics BD" },
  { name: "IR Obstacle Sensor Module", category: "Sensors", estPriceBdt: 60, vendor: "Electronics BD" },
  { name: "Micro Servo SG90 (9g)", category: "Motors & Actuators", estPriceBdt: 140, vendor: "RoboticsBD" },
  { name: "Metal Gear Servo MG996R", category: "Motors & Actuators", estPriceBdt: 520, vendor: "RoboticsBD" },
  { name: "L298N Dual H-Bridge Driver", category: "Motors & Actuators", estPriceBdt: 200, vendor: "TechShop BD" },
  { name: "BO Gear Motor + Wheel (Pair)", category: "Motors & Actuators", estPriceBdt: 220, vendor: "RoboticsBD" },
  { name: "18650 Li-ion Cell + 2-Slot Holder", category: "Power & Batteries", estPriceBdt: 420, vendor: "Green Electronics" },
  { name: "400-pt Breadboard + Jumper Wires", category: "Prototyping & Passives", estPriceBdt: 190, vendor: "Electronics BD" },
  { name: "2WD Acrylic Robot Chassis Kit", category: "Mechanical Hardware", estPriceBdt: 400, vendor: "RoboticsBD" },
];

export const BOM_STATUS_LABELS: Record<BomStatus, string> = {
  draft: "Draft",
  requested: "Awaiting Approval",
  approved: "Approved to Buy",
  procured: "Procured",
  completed: "Completed",
};

export const BOM_ITEM_STATUS_LABELS: Record<BomItemStatus, string> = {
  from_shelf: "From Lab Shelf",
  to_buy: "To Buy",
  requested: "Requested",
  approved: "Approved",
  purchased: "Purchased",
  returned_to_shelf: "Returned",
  consumed: "Consumed",
};
