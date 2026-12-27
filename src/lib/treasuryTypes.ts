export type AccountType = "cash" | "mobile_money" | "bank";
export type LedgerDirection = "income" | "expense" | "transfer";
export type BillingStatus = "standard" | "scholarship" | "exempt";
export type InvoiceType = "enrollment" | "monthly" | "workshop" | "competition" | "kit" | "other";
export type InvoiceStatus = "unpaid" | "partial" | "pending_verification" | "paid" | "waived";
export type PaymentMethod = "bKash" | "Cash" | "Bank";
export type SubmissionStatus = "pending" | "verified" | "rejected";
export type ClaimStatus = "pending" | "approved" | "rejected";

export interface TreasuryAccount {
  id: string;
  slug: string;
  name: string;
  account_type: AccountType;
  account_number: string | null;
  opening_balance_bdt: number;
  current_balance_bdt?: number;
  is_active: boolean;
  sort_order: number;
}

export interface TreasuryCategory {
  id: string;
  slug: string;
  name: string;
  direction: "income" | "expense";
  member_claimable: boolean;
  sort_order: number;
  is_active: boolean;
}

export interface MemberFeeProfile {
  member_uid: string;
  member_code: string | null;
  member_name: string | null;
  member_email: string | null;
  billing_status: BillingStatus;
  enrollment_fee_bdt: number;
  monthly_fee_bdt: number;
  billing_start_month: string | null;
  access_paused: boolean;
  notes: string | null;
  updated_at?: string;
}

export interface MemberInvoice {
  id: string;
  member_uid: string;
  invoice_type: InvoiceType;
  billing_month: string | null;
  title: string;
  amount_due_bdt: number;
  amount_paid_bdt: number;
  due_date: string | null;
  status: InvoiceStatus;
  waive_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentSubmission {
  id: string;
  member_uid: string;
  member_name?: string;
  member_email?: string;
  member_code?: string;
  invoice_ids: string[];
  invoices?: MemberInvoice[];
  amount_bdt: number;
  method: PaymentMethod;
  txn_ref: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  notes: string | null;
  status: SubmissionStatus;
  reviewed_by_name: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  ledger_transaction_id: string | null;
  created_at: string;
}

export interface LedgerTransaction {
  id: string;
  receipt_no: string | null;
  direction: LedgerDirection;
  account_id: string;
  account_name?: string;
  to_account_id: string | null;
  to_account_name?: string | null;
  category_id: string | null;
  category_name?: string | null;
  amount_bdt: number;
  title: string;
  txn_date: string;
  method: string;
  txn_ref: string | null;
  member_uid: string | null;
  member_name: string | null;
  invoice_ids: string[];
  competition_id: string | null;
  competition_name: string | null;
  project_id: string | null;
  project_name: string | null;
  part_request_id: string | null;
  inventory_item_id: string | null;
  inventory_item_name: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  notes: string | null;
  status: "posted" | "voided";
  void_reason: string | null;
  voided_at: string | null;
  is_founder_confidential?: boolean;
  founder_entry_id?: string | null;
  created_by_uid: string;
  created_by_name: string;
  approved_by_name: string | null;
  created_at: string;
}

export interface ExpenseClaim {
  id: string;
  submitted_by_uid: string;
  submitted_by_name: string;
  title: string;
  category_id: string;
  category_name?: string;
  amount_bdt: number;
  competition_id: string | null;
  competition_name: string | null;
  inventory_item_id: string | null;
  inventory_item_name: string | null;
  bom_id?: string | null;
  bom_title?: string | null;
  part_quantity?: number;
  part_category?: string | null;
  funding_target?: "lab" | "competition";
  competition_expense_id?: string | null;
  receipt_path: string | null;
  receipt_signed_url?: string | null;
  receipt_ref: string | null;
  notes: string | null;
  status: ClaimStatus;
  payout_account_id: string | null;
  ledger_transaction_id: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  member_uid: string | null;
  action: string;
  actor_uid: string;
  actor_name: string | null;
  before_json: any;
  after_json: any;
  reason: string | null;
  created_at: string;
}

export interface TreasuryFiscalYear {
  year: number;
  label: string;
  status: "open" | "closed";
  is_active: boolean;
  carry_forward_balances: boolean;
  opening_balances_bdt: Record<string, number>;
  notes: string | null;
  closed_at: string | null;
  closed_by_name: string | null;
  opened_at?: string;
  opened_by_name?: string | null;
}

export interface TreasuryOverviewPayload {
  isFounder?: boolean;
  selectedYear: number | "all";
  activeFiscalYear: number;
  fiscalYears: TreasuryFiscalYear[];
  summary: {
    netBalanceBdt: number;
    totalInflowBdt: number;
    totalOutflowBdt: number;
    monthInflowBdt: number;
    monthOutflowBdt: number;
    currentMonth: string;
    unpaidDuesCount: number;
    unpaidDuesBdt: number;
    pendingSubmissionsCount: number;
    pendingClaimsCount: number;
    totalPendingApprovals: number;
  };
  accounts: TreasuryAccount[];
  categories: TreasuryCategory[];
  cashflowSeries: Array<{
    month: string;
    label: string;
    income: number;
    expense: number;
  }>;
  expenseByCategory: Array<{
    categoryId: string;
    name: string;
    total: number;
    percentage: number;
  }>;
  recentTransactions: LedgerTransaction[];
}

export interface BillingMatrixRow {
  uid: string;
  name: string;
  email: string;
  username?: string;
  phone?: string;
  memberCode?: string;
  role: string;
  roleTitle?: string;
  rolePreset?: string;
  permissions: string[];
  allowedCourses: string[];
  unlockAllClasses: boolean;
  unlockedClassIds: string[];
  accessPaused: boolean;
  classLevel?: string;
  institution?: string;
  joinedAt?: string;
  feeProfile: MemberFeeProfile;
  enrollmentInvoice: MemberInvoice | null;
  monthlyInvoices: Record<string, MemberInvoice | null>;
  customInvoices: MemberInvoice[];
  allInvoices: MemberInvoice[];
  totalDueBdt: number;
  unpaidCount: number;
  pendingSubmissionCount: number;
  attendancePct: number;
  attendedSessions: number;
  totalSessions: number;
  activeCheckoutsCount: number;
  overdueCheckoutsCount: number;
}

export interface MemberFinanceSummary {
  profile: MemberFeeProfile;
  isExempt: boolean;
  invoices: MemberInvoice[];
  unpaidInvoices: MemberInvoice[];
  totalDueBdt: number;
  submissions: PaymentSubmission[];
  verifiedPayments: LedgerTransaction[];
  claims: ExpenseClaim[];
  claimableCategories: TreasuryCategory[];
  bkashNumber: string;
}

export function formatBdt(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  return `৳${num.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function formatMonthShort(ym: string | null | undefined): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || "";
  const [y, m] = ym.split("-");
  const date = new Date(Number(y), Number(m) - 1, 1);
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

/**
 * Smart default for monthly billing start month:
 * On or after the 20th of the month, defaults to the next month so late-month joiners
 * aren't billed a full month for a few remaining days.
 */
export function getDefaultBillingStartMonth(now: Date = new Date()): string {
  const day = now.getDate();
  const base = new Date(now.getFullYear(), now.getMonth() + (day >= 20 ? 1 : 0), 1);
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}`;
}

export function getBillingStartMonthOptions(now: Date = new Date(), count = 6): Array<{ value: string; label: string }> {
  const opts: Array<{ value: string; label: string }> = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    opts.push({ value, label: formatMonthShort(value) });
  }
  return opts;
}

export type FounderLoanDirection = "founder_to_lab" | "lab_to_founder";
export type FounderEntryType =
  | "founder_salary"
  | "personal_draw"
  | "loan_to_founder"
  | "founder_loan_repayment"
  | "loan_from_founder"
  | "lab_loan_repayment";

export interface FounderLoan {
  id: string;
  direction: FounderLoanDirection;
  principal_bdt: number;
  repaid_bdt: number;
  remaining_bdt: number;
  status: "open" | "partial" | "settled" | "voided";
  wallet_id: string;
  wallet_name?: string;
  method: string;
  issued_date: string;
  title: string;
  private_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface FounderVaultEntry {
  id: string;
  entry_type: FounderEntryType;
  loan_id: string | null;
  amount_bdt: number;
  wallet_id: string;
  wallet_name?: string;
  method: string;
  txn_ref: string | null;
  entry_date: string;
  fiscal_year: number;
  title: string;
  private_note: string | null;
  status: "posted" | "voided";
  void_reason: string | null;
  voided_at: string | null;
  ledger_transaction_id: string | null;
  created_at: string;
}

export interface FounderVaultPayload {
  summary: {
    availableLabFundBdt: number;
    labOwesFounderBdt: number;
    founderOwesLabBdt: number;
    ytdSalaryBdt: number;
    ytdPersonalDrawBdt: number;
    allTimeSalaryBdt: number;
    allTimePersonalDrawBdt: number;
    activeYear: number;
  };
  accounts: TreasuryAccount[];
  loans: FounderLoan[];
  entries: FounderVaultEntry[];
}

export const FOUNDER_ENTRY_LABELS: Record<FounderEntryType, string> = {
  founder_salary: "Founder Salary / Honorarium",
  personal_draw: "Personal Use / Owner Draw",
  loan_to_founder: "Borrowed FROM Lab Fund",
  founder_loan_repayment: "Returned TO Lab Fund",
  loan_from_founder: "Loan Given TO Lab Fund",
  lab_loan_repayment: "Lab Repaid Founder",
};
