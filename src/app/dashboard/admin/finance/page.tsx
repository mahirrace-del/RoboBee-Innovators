"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth, isFounderOnly } from "@/context/AuthContext";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  formatBdt,
  formatMonthShort,
  type BillingMatrixRow,
  type ExpenseClaim,
  type LedgerTransaction,
  type PaymentSubmission,
  type TreasuryOverviewPayload,
} from "@/lib/treasuryTypes";
import { generateMonthlyStatementPDF, generatePaymentReceiptPDF } from "@/lib/treasuryPdf";
import { buildWhatsAppDeepLink } from "@/lib/welcomeMessage";
import { RecordTransactionDrawer } from "@/components/treasury/RecordTransactionDrawer";
import { CollectFeeDrawer } from "@/components/treasury/CollectFeeDrawer";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import { FiscalYearModal } from "@/components/treasury/FiscalYearModal";
import { FounderVaultPanel } from "@/components/treasury/FounderVaultPanel";
import { MemberCommandDrawer, type MemberDrawerTab } from "@/components/members/MemberCommandDrawer";
import { ResetPasswordModal } from "@/components/members/ResetPasswordModal";
import styles from "@/components/treasury/treasury-ui.module.css";
import {
  Wallet,
  PlusCircle,
  Download,
  FileText,
  Receipt,
  Users,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  Search,
  Ban,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  BarChart3,
  Clock,
  CalendarRange,
  Sparkles,
  Lock,
} from "lucide-react";

type TreasuryTab = "overview" | "matrix" | "ledger" | "approvals" | "founder_vault";

function AdminFinanceContent() {
  const { user, role, canManage } = useAuth();
  const canAccess = role === "admin" || canManage("manage_finance");
  const isFounderClient = isFounderOnly(user?.email, user?.uid);
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<TreasuryTab>(() => {
    const t = searchParams.get("tab");
    if (t === "matrix" || t === "ledger" || t === "approvals") return t;
    return "overview";
  });
  const [showConfidentialLedger, setShowConfidentialLedger] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [overview, setOverview] = useState<TreasuryOverviewPayload | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>("");
  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [generateMonthKey, setGenerateMonthKey] = useState<string>("");
  const [matrixMonths, setMatrixMonths] = useState<string[]>([]);
  const [matrixRows, setMatrixRows] = useState<BillingMatrixRow[]>([]);
  const [ledgerRows, setLedgerRows] = useState<LedgerTransaction[]>([]);
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [competitions, setCompetitions] = useState<Array<{ id: string; name: string }>>([]);

  // Filters: Matrix
  const [matrixSearch, setMatrixSearch] = useState("");
  const [matrixFilter, setMatrixFilter] = useState<"all" | "unpaid" | "overdue" | "exempt">("all");
  const [generatingMonth, setGeneratingMonth] = useState(false);

  // Filters: Ledger
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerDirection, setLedgerDirection] = useState("all");
  const [ledgerAccount, setLedgerAccount] = useState("");
  const [ledgerCategory, setLedgerCategory] = useState("");
  const [ledgerStatus, setLedgerStatus] = useState("all");
  const [ledgerMonth, setLedgerMonth] = useState("");

  // Drawers & Modals
  const [recordOpen, setRecordOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectTargetUid, setCollectTargetUid] = useState<string | undefined>(undefined);
  const [collectTargetInvoices, setCollectTargetInvoices] = useState<string[]>([]);
  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);
  const [drawerMember, setDrawerMember] = useState<{ uid: string; tab: MemberDrawerTab } | null>(null);
  const [resetMember, setResetMember] = useState<any | null>(null);

  // Void dialog
  const [voidTarget, setVoidTarget] = useState<LedgerTransaction | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voiding, setVoiding] = useState(false);

  // Payout wallet picker & inventory tracking per claim
  const [claimPayoutWallet, setClaimPayoutWallet] = useState<Record<string, string>>({});
  const [claimTrackInv, setClaimTrackInv] = useState<Record<string, boolean>>({});

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadAll = useCallback(async (overrideYear?: string) => {
    if (!canAccess) return;
    setLoading(true);
    setError("");
    const yr = overrideYear ?? selectedYear;
    const qs = yr ? `?year=${encodeURIComponent(yr)}` : "";
    const ledgerQs = showConfidentialLedger && isFounderClient
      ? `${qs ? `${qs}&` : "?"}includeConfidential=true`
      : qs;
    try {
      const [ov, mx, ld, subs, cl] = await Promise.all([
        treasuryFetch<TreasuryOverviewPayload>(`/api/treasury/overview${qs}`),
        treasuryFetch<{ months: string[]; rows: BillingMatrixRow[] }>(`/api/treasury/billing-matrix${qs}`),
        treasuryFetch<{ transactions: LedgerTransaction[] }>(`/api/treasury/ledger${ledgerQs}`),
        treasuryFetch<{ submissions: PaymentSubmission[] }>("/api/treasury/submissions?status=pending"),
        treasuryFetch<{ claims: ExpenseClaim[] }>("/api/treasury/claims?scope=all&status=pending"),
      ]);
      setOverview(ov);
      if (!yr && ov.selectedYear) {
        setSelectedYear(String(ov.selectedYear));
      }
      if (!generateMonthKey) {
        setGenerateMonthKey(
          ov.selectedYear !== "all" && ov.selectedYear > 2026
            ? `${ov.selectedYear}-01`
            : ov.summary.currentMonth
        );
      }
      setMatrixMonths(mx.months || []);
      setMatrixRows(mx.rows || []);
      setLedgerRows(ld.transactions || []);
      setSubmissions(subs.submissions || []);
      setClaims(cl.claims || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load Treasury data.");
    } finally {
      setLoading(false);
    }
  }, [canAccess, selectedYear, generateMonthKey, showConfidentialLedger, isFounderClient]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!canAccess) return;
    getDocs(collection(db, "competitions"))
      .then((snap) => setCompetitions(snap.docs.map((d) => ({ id: d.id, name: String(d.data().name || "Competition") }))))
      .catch(() => {});
  }, [canAccess]);

  const filteredMatrix = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    return matrixRows.filter((row) => {
      if (matrixFilter === "unpaid" && row.totalDueBdt <= 0) return false;
      if (matrixFilter === "overdue" && row.unpaidCount < 2) return false;
      if (matrixFilter === "exempt" && row.feeProfile.billing_status !== "exempt") return false;
      if (!q) return true;
      return [row.name, row.email, row.memberCode, row.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [matrixRows, matrixSearch, matrixFilter]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerRows.filter((t) => {
      if (ledgerDirection !== "all" && t.direction !== ledgerDirection) return false;
      if (ledgerAccount && t.account_id !== ledgerAccount && t.to_account_id !== ledgerAccount) return false;
      if (ledgerCategory && t.category_id !== ledgerCategory) return false;
      if (ledgerStatus !== "all" && t.status !== ledgerStatus) return false;
      if (ledgerMonth && !String(t.txn_date || "").startsWith(ledgerMonth)) return false;
      if (!q) return true;
      return [t.title, t.receipt_no, t.member_name, t.txn_ref, t.category_name, t.account_name, t.competition_name, t.created_by_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [ledgerRows, ledgerSearch, ledgerDirection, ledgerAccount, ledgerCategory, ledgerStatus, ledgerMonth]);

  const handleYearChange = (nextYear: string) => {
    setSelectedYear(nextYear);
    if (/^\d{4}$/.test(nextYear)) {
      setGenerateMonthKey(
        nextYear === overview?.summary.currentMonth.slice(0, 4)
          ? overview.summary.currentMonth
          : `${nextYear}-01`
      );
    }
    loadAll(nextYear);
  };

  const handleGenerateMonth = async () => {
    const ym = generateMonthKey || overview?.summary.currentMonth || new Date().toISOString().slice(0, 7);
    setGeneratingMonth(true);
    try {
      const res = await treasuryFetch<{ created: number; skipped: number }>("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({ action: "generate_month", billingMonth: ym }),
      });
      flashToast(`Generated ${res.created} new invoices for ${formatMonthShort(ym)} (${res.skipped} already billed).`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to generate monthly invoices.");
    } finally {
      setGeneratingMonth(false);
    }
  };

  const handleReviewSubmission = async (id: string, action: "approve" | "reject") => {
    try {
      await treasuryFetch(`/api/treasury/submissions/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      flashToast(action === "approve" ? "Payment verified & posted to ledger!" : "Payment submission declined.");
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to process submission.");
    }
  };

  const handleReviewClaim = async (cl: ExpenseClaim, action: "approve" | "reject") => {
    try {
      const selectedSource =
        claimPayoutWallet[cl.id] ||
        (cl.competition_id ? "__comp_pool__" : overview?.accounts[0]?.id || "");
      const isCompPool = selectedSource === "__comp_pool__" && Boolean(cl.competition_id);
      const trackInventory = claimTrackInv[cl.id] ?? Boolean(cl.bom_id || cl.inventory_item_id);

      await treasuryFetch(`/api/treasury/claims/${cl.id}/review`, {
        method: "POST",
        body: JSON.stringify({
          action,
          fundingTarget: isCompPool ? "competition" : "lab",
          payoutAccountId: isCompPool ? null : selectedSource,
          trackInventory,
        }),
      });
      flashToast(
        action === "approve"
          ? isCompPool
            ? `Claim approved & deducted from ${cl.competition_name || "Competition"} Pool!`
            : "Claim approved & posted as expense!"
          : "Claim declined."
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to process claim.");
    }
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || voidReason.trim().length < 3) return;
    setVoiding(true);
    try {
      await treasuryFetch(`/api/treasury/ledger/${voidTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "void", voidReason: voidReason.trim() }),
      });
      setVoidTarget(null);
      setVoidReason("");
      flashToast("Transaction voided and logged in audit trail.");
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Failed to void transaction.");
    } finally {
      setVoiding(false);
    }
  };

  const handleExportCsv = () => {
    const header = ["Date", "Receipt", "Direction", "Title", "Category", "Account", "Member", "Ref", "Amount BDT", "Status"];
    const lines = filteredLedger.map((t) =>
      [
        new Date(t.txn_date).toISOString().slice(0, 10),
        t.receipt_no || "",
        t.direction,
        `"${String(t.title).replace(/"/g, '""')}"`,
        `"${String(t.category_name || "").replace(/"/g, '""')}"`,
        `"${String(t.account_name || "").replace(/"/g, '""')}"`,
        `"${String(t.member_name || "").replace(/"/g, '""')}"`,
        t.txn_ref || "",
        t.direction === "expense" ? -Number(t.amount_bdt) : Number(t.amount_bdt),
        t.status,
      ].join(",")
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `RoboBee_Ledger_${selectedYear === "all" ? "AllTime" : `FY${selectedYear}`}_${ledgerMonth || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!canAccess) {
    return (
      <div className={styles.page}>
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          Access restricted. Finance Management or Administrator privileges required.
        </div>
      </div>
    );
  }

  const maxCashflow = Math.max(
    1000,
    ...(overview?.cashflowSeries || []).flatMap((d) => [d.income, d.expense])
  );

  const renderInvoiceCell = (inv: any | null, isExempt: boolean, row: BillingMatrixRow) => {
    if (isExempt) return <span className={`${styles.badge} ${styles.badgeGray}`}>Exempt</span>;
    if (!inv) return <span style={{ color: "#a59b90", fontSize: "0.78rem" }}>—</span>;
    const cls =
      inv.status === "paid"
        ? styles.badgeGreen
        : inv.status === "pending_verification"
        ? styles.badgeGold
        : inv.status === "waived"
        ? styles.badgeGray
        : styles.badgeRed;
    const label =
      inv.status === "paid"
        ? "Paid"
        : inv.status === "pending_verification"
        ? "Pending"
        : inv.status === "waived"
        ? "Waived"
        : "Due";
    return (
      <button
        type="button"
        className={`${styles.badge} ${cls}`}
        style={{ cursor: inv.status === "unpaid" || inv.status === "partial" ? "pointer" : "default" }}
        onClick={() => {
          if (inv.status === "unpaid" || inv.status === "partial") {
            setCollectTargetUid(row.uid);
            setCollectTargetInvoices([inv.id]);
            setCollectOpen(true);
          } else {
            setDrawerMember({ uid: row.uid, tab: "billing" });
          }
        }}
        title={inv.status === "unpaid" ? "Click to mark paid" : "View member billing"}
      >
        {label}
      </button>
    );
  };

  const activeFyObj = useMemo(() => {
    if (!overview || selectedYear === "all") return null;
    const yr = Number(selectedYear || overview.activeFiscalYear);
    return (overview.fiscalYears || []).find((f) => f.year === yr) || null;
  }, [overview, selectedYear]);

  const periodLabel =
    selectedYear === "all"
      ? "All-Time Archive"
      : `FY ${selectedYear || overview?.activeFiscalYear || 2026}`;

  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.pageHeader}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
            <h1 className={styles.title}>Treasury &amp; Ledger</h1>
            {activeFyObj && (
              <span className={`${styles.badge} ${activeFyObj.status === "closed" ? styles.badgeGray : styles.badgeGreen}`}>
                {activeFyObj.status === "closed" && <Lock size={11} />}
                {activeFyObj.label} • {activeFyObj.status === "closed" ? "Closed Archive" : activeFyObj.is_active ? "Active Year" : "Open"}
              </span>
            )}
            {selectedYear === "all" && (
              <span className={`${styles.badge} ${styles.badgeBlue}`}>All-Time Combined</span>
            )}
          </div>
          <p className={styles.subtitle}>
            Track Cash &amp; bKash wallets, member fee matrices, expenses, claims, and audit-safe statements.
          </p>
        </div>
        <div className={styles.headerActions}>
          {overview && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", background: "#f0ebe3", border: "1px solid #e2d9cb", borderRadius: 10, padding: "0.22rem 0.45rem" }}>
              <CalendarRange size={14} color="#6f665e" />
              <select
                aria-label="Select Fiscal Year"
                className={styles.select}
                style={{ width: 122, minHeight: 32, padding: "0.2rem 0.45rem", fontSize: "0.8rem", fontWeight: 700, border: "none", background: "transparent" }}
                value={selectedYear || String(overview.activeFiscalYear)}
                onChange={(e) => handleYearChange(e.target.value)}
              >
                {(overview.fiscalYears || []).map((fy) => (
                  <option key={fy.year} value={String(fy.year)}>
                    {fy.label}{fy.status === "closed" ? " (Archive)" : ""}
                  </option>
                ))}
                <option value="all">All-Time</option>
              </select>
            </div>
          )}
          <button type="button" className={styles.secondaryBtn} onClick={() => setFyModalOpen(true)}>
            <Sparkles size={14} color="#9c6f18" />
            {(overview?.fiscalYears || []).some((f) => f.year === 2027) ? "Fiscal Years" : "Start 2027 Fresh"}
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={() => loadAll()} disabled={loading} title="Refresh">
            <RefreshCw size={14} /> Refresh
          </button>
          <button
            type="button"
            className={styles.goldBtn}
            onClick={() => {
              setCollectTargetUid(undefined);
              setCollectTargetInvoices([]);
              setCollectOpen(true);
            }}
          >
            <Wallet size={15} /> Collect Fee
          </button>
          <button type="button" className={styles.primaryBtn} onClick={() => setRecordOpen(true)}>
            <PlusCircle size={15} /> Record Entry
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className={styles.tabBar}>
        <button type="button" className={`${styles.tabBtn} ${tab === "overview" ? styles.tabBtnActive : ""}`} onClick={() => setTab("overview")}>
          <BarChart3 size={15} /> Overview
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "matrix" ? styles.tabBtnActive : ""}`} onClick={() => setTab("matrix")}>
          <Users size={15} /> Member Fees Matrix
          {(overview?.summary.unpaidDuesCount || 0) > 0 && (
            <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{overview?.summary.unpaidDuesCount}</span>
          )}
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "ledger" ? styles.tabBtnActive : ""}`} onClick={() => setTab("ledger")}>
          <Receipt size={15} /> Unified Ledger
          <span className={styles.tabCount}>{ledgerRows.length}</span>
        </button>
        <button type="button" className={`${styles.tabBtn} ${tab === "approvals" ? styles.tabBtnActive : ""}`} onClick={() => setTab("approvals")}>
          <Clock size={15} /> Approvals Queue
          {(overview?.summary.totalPendingApprovals || 0) > 0 && (
            <span className={`${styles.tabCount} ${styles.tabCountAlert}`}>{overview?.summary.totalPendingApprovals}</span>
          )}
        </button>
        {isFounderClient && overview?.isFounder && (
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === "founder_vault" ? styles.tabBtnActive : ""}`}
            style={tab === "founder_vault" ? { color: "#6b0f24", border: "1px solid #d9b9c1" } : undefined}
            onClick={() => setTab("founder_vault")}
          >
            <Lock size={14} /> Founder Vault
          </button>
        )}
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && (
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          <span>{error}</span>
          <button type="button" className={styles.secondaryBtn} onClick={() => loadAll()}>Retry</button>
        </div>
      )}

      {loading && !overview ? (
        <div className={styles.kpiGrid}>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className={styles.kpiCard} style={{ minHeight: 112, opacity: 0.6 }}>
              <span className={styles.kpiLabel}>Loading...</span>
              <span className={styles.kpiValue}>—</span>
            </div>
          ))}
        </div>
      ) : tab === "overview" && overview ? (
        <>
          {/* KPI Strip */}
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
              <span className={styles.kpiLabel}>{periodLabel} Net Balance</span>
              <span className={styles.kpiValue} style={{ color: overview.summary.netBalanceBdt >= 0 ? "#065f46" : "#b91c1c" }}>
                {formatBdt(overview.summary.netBalanceBdt)}
              </span>
              <span className={styles.kpiMeta}>
                In {formatBdt(overview.summary.totalInflowBdt)} • Out {formatBdt(overview.summary.totalOutflowBdt)}
              </span>
            </div>

            {overview.accounts.map((acc) => (
              <div key={acc.id} className={styles.kpiCard} style={{ borderLeft: `4px solid ${acc.account_type === "mobile_money" ? "#e2136f" : acc.account_type === "bank" ? "#1d4ed8" : "#9c6f18"}` }}>
                <span className={styles.kpiLabel}>{acc.name}</span>
                <span className={styles.kpiValue}>{formatBdt(acc.current_balance_bdt)}</span>
                <span className={styles.kpiMeta}>
                  {acc.account_number || (acc.account_type === "mobile_money" ? "Mobile Money" : acc.account_type === "bank" ? "Bank Account" : "Cash Wallet")}
                </span>
              </div>
            ))}

            <button
              type="button"
              className={`${styles.kpiCard} ${styles.kpiCardClickable}`}
              style={{ borderLeft: "4px solid #dc2626", textAlign: "left" }}
              onClick={() => {
                setMatrixFilter("unpaid");
                setTab("matrix");
              }}
            >
              <span className={styles.kpiLabel}>Open Member Dues</span>
              <span className={styles.kpiValue} style={{ color: "#b91c1c" }}>
                {formatBdt(overview.summary.unpaidDuesBdt)}
              </span>
              <span className={styles.kpiMeta}>{overview.summary.unpaidDuesCount} unpaid invoices → View Matrix</span>
            </button>
          </div>

          {/* Pending attention strip */}
          {overview.summary.totalPendingApprovals > 0 && (
            <div className={styles.noticeBanner}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <AlertCircle size={16} />
                <strong>{overview.summary.totalPendingApprovals} pending approval{overview.summary.totalPendingApprovals === 1 ? "" : "s"}:</strong>{" "}
                {overview.summary.pendingSubmissionsCount} payment verification(s) &amp; {overview.summary.pendingClaimsCount} expense claim(s).
              </span>
              <button type="button" className={styles.primaryBtn} onClick={() => setTab("approvals")}>
                Review Queue &rarr;
              </button>
            </div>
          )}

          {/* Charts Row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
            {/* 6-Month Cashflow Bar Chart */}
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>{periodLabel} Cashflow</h2>
                <span style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                  <span style={{ color: "#065f46", fontWeight: 700 }}>■ Inflow</span>{" "}
                  <span style={{ color: "#84243a", fontWeight: 700, marginLeft: 8 }}>■ Outflow</span>
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${overview.cashflowSeries.length}, 1fr)`, gap: "0.7rem", alignItems: "end", height: 190, paddingTop: "1rem" }}>
                {overview.cashflowSeries.map((pt) => (
                  <div key={pt.month} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "0.35rem", height: "100%", justifyContent: "flex-end" }}>
                    <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 138, width: "100%", justifyContent: "center" }}>
                      <div
                        title={`Inflow: ${formatBdt(pt.income)}`}
                        style={{
                          width: "38%",
                          maxWidth: 22,
                          height: `${Math.max(pt.income > 0 ? 6 : 2, Math.round((pt.income / maxCashflow) * 100))}%`,
                          background: "#10b981",
                          borderRadius: "6px 6px 0 0",
                        }}
                      />
                      <div
                        title={`Outflow: ${formatBdt(pt.expense)}`}
                        style={{
                          width: "38%",
                          maxWidth: 22,
                          height: `${Math.max(pt.expense > 0 ? 6 : 2, Math.round((pt.expense / maxCashflow) * 100))}%`,
                          background: "#84243a",
                          borderRadius: "6px 6px 0 0",
                        }}
                      />
                    </div>
                    <span style={{ fontSize: "0.7rem", color: "#6f665e", fontWeight: 700 }}>
                      {pt.label.split(" ")[0]}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Expense Spend by Category */}
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Spending by Category</h2>
                <span style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                  Total {formatBdt(overview.summary.totalOutflowBdt)}
                </span>
              </div>
              {overview.expenseByCategory.length === 0 ? (
                <div className={styles.emptyState}>No expenses posted yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                  {overview.expenseByCategory.map((cat) => (
                    <div key={cat.categoryId}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.84rem", marginBottom: "0.3rem" }}>
                        <strong>{cat.name}</strong>
                        <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                          {formatBdt(cat.total)} ({cat.percentage}%)
                        </span>
                      </div>
                      <div style={{ height: 9, borderRadius: 999, background: "#f0ebe3", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: `${cat.percentage}%`, background: "#84243a", borderRadius: 999 }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Transactions */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Recent Ledger Activity</h2>
              <button type="button" className={styles.secondaryBtn} onClick={() => setTab("ledger")}>
                Open Full Ledger &rarr;
              </button>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Receipt</th>
                    <th>Description</th>
                    <th>Wallet</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recentTransactions.slice(0, 6).map((t) => (
                    <tr key={t.id}>
                      <td>{new Date(t.txn_date).toLocaleDateString()}</td>
                      <td style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", color: "#6f665e" }}>{t.receipt_no}</td>
                      <td>
                        <strong>{t.title}</strong>
                        <div style={{ fontSize: "0.75rem", color: "#6f665e" }}>{t.category_name || "Transfer"}</div>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{t.account_name}</td>
                      <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, color: t.direction === "income" ? "#065f46" : t.direction === "expense" ? "#b91c1c" : "#1d4ed8" }}>
                        {t.direction === "income" ? "+" : t.direction === "expense" ? "-" : "⇄"} {formatBdt(t.amount_bdt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : tab === "founder_vault" && isFounderClient && overview?.isFounder ? (
        <FounderVaultPanel onBalanceChanged={() => loadAll()} />
      ) : tab === "matrix" ? (
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Member Fees Matrix</h2>
              <p className={styles.subtitle} style={{ marginTop: 2 }}>
                Click any <strong>Due</strong> pill to collect immediately, or click a member name for their 360° drawer.
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
              <input
                type="month"
                className={styles.input}
                style={{ width: 155, minHeight: 36 }}
                value={generateMonthKey}
                onChange={(e) => setGenerateMonthKey(e.target.value)}
                aria-label="Month to generate invoices for"
              />
              <button type="button" className={styles.secondaryBtn} disabled={generatingMonth} onClick={handleGenerateMonth}>
                <PlusCircle size={14} />
                {generatingMonth ? "Generating..." : `Generate ${formatMonthShort(generateMonthKey || overview?.summary.currentMonth)}`}
              </button>
            </div>
          </div>

          <div className={styles.filterRow}>
            <div style={{ position: "relative", flex: "1 1 260px", maxWidth: 360 }}>
              <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "#8a7f74" }} />
              <input
                className={styles.input}
                style={{ paddingLeft: 34 }}
                placeholder="Search member name, code, phone, email..."
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
              />
            </div>
            <div className={styles.tabBar}>
              {(["all", "unpaid", "overdue", "exempt"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`${styles.tabBtn} ${matrixFilter === f ? styles.tabBtnActive : ""}`}
                  onClick={() => setMatrixFilter(f)}
                >
                  {f === "all" ? "All" : f === "unpaid" ? "Unpaid" : f === "overdue" ? "2+ Unpaid" : "Exempt"}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Enrollment</th>
                  {matrixMonths.map((m) => (
                    <th key={m}>{formatMonthShort(m)}</th>
                  ))}
                  <th style={{ textAlign: "right" }}>Balance Due</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMatrix.map((row) => {
                  const isEx = row.feeProfile.billing_status === "exempt";
                  const reminderText = `Hi ${row.name}, gentle reminder from RoboBee Innovators: open lab dues of ${formatBdt(row.totalDueBdt)}. Pay via bKash 01902821018 or Cash at the lab.`;
                  return (
                    <tr key={row.uid}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setDrawerMember({ uid: row.uid, tab: "billing" })}
                          style={{ background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
                        >
                          <strong style={{ color: "#84243a", display: "block" }}>{row.name}</strong>
                          <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                            {[row.memberCode || null, row.role === "admin" ? "Admin" : null].filter(Boolean).join(" • ") || row.email}
                          </span>
                        </button>
                      </td>
                      <td>{renderInvoiceCell(row.enrollmentInvoice, isEx, row)}</td>
                      {matrixMonths.map((m) => (
                        <td key={m}>{renderInvoiceCell(row.monthlyInvoices[m] || null, isEx, row)}</td>
                      ))}
                      <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, color: row.totalDueBdt > 0 ? "#b91c1c" : "#065f46" }}>
                        {isEx ? "Exempt" : formatBdt(row.totalDueBdt)}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          {!isEx && row.totalDueBdt > 0 && (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              style={{ padding: "0.3rem 0.62rem", fontSize: "0.74rem" }}
                              onClick={() => {
                                setCollectTargetUid(row.uid);
                                setCollectTargetInvoices(
                                  row.allInvoices.filter((i) => i.status === "unpaid" || i.status === "partial").map((i) => i.id)
                                );
                                setCollectOpen(true);
                              }}
                            >
                              Collect
                            </button>
                          )}
                          {!isEx && row.totalDueBdt > 0 && row.phone && (
                            <a
                              href={buildWhatsAppDeepLink(row.phone, reminderText)}
                              target="_blank"
                              rel="noreferrer"
                              className={styles.secondaryBtn}
                              style={{ padding: "0.3rem 0.55rem", fontSize: "0.74rem", textDecoration: "none" }}
                              title="Send WhatsApp fee reminder"
                            >
                              <ExternalLink size={12} /> WA
                            </a>
                          )}
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            style={{ padding: "0.3rem 0.55rem", fontSize: "0.74rem" }}
                            onClick={() => setDrawerMember({ uid: row.uid, tab: "billing" })}
                          >
                            Manage
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredMatrix.length === 0 && (
                  <tr>
                    <td colSpan={matrixMonths.length + 4} className={styles.emptyState}>
                      No members match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "ledger" ? (
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Unified Ledger ({filteredLedger.length})</h2>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              {isFounderClient && overview?.isFounder && (
                <button
                  type="button"
                  className={showConfidentialLedger ? styles.primaryBtn : styles.secondaryBtn}
                  onClick={() => setShowConfidentialLedger((v) => !v)}
                >
                  <Lock size={13} /> {showConfidentialLedger ? "Showing Founder Entries" : "Show Founder Entries"}
                </button>
              )}
              <button type="button" className={styles.secondaryBtn} onClick={handleExportCsv}>
                <Download size={14} /> Export CSV
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() =>
                  generateMonthlyStatementPDF({
                    periodLabel: ledgerMonth ? `${periodLabel} — ${formatMonthShort(ledgerMonth)}` : periodLabel,
                    accounts: overview?.accounts || [],
                    transactions: filteredLedger,
                    includeConfidential: false,
                  })
                }
              >
                <FileText size={14} /> PDF Statement
              </button>
            </div>
          </div>

          <div className={styles.filterRow}>
            <div style={{ position: "relative", flex: "1 1 240px" }}>
              <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "#8a7f74" }} />
              <input
                className={styles.input}
                style={{ paddingLeft: 34 }}
                placeholder="Search title, receipt, member, Txn ID..."
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
              />
            </div>
            <select className={styles.select} style={{ width: 145 }} value={ledgerDirection} onChange={(e) => setLedgerDirection(e.target.value)}>
              <option value="all">All Types</option>
              <option value="income">Income (+)</option>
              <option value="expense">Expense (-)</option>
              <option value="transfer">Transfer</option>
            </select>
            <select className={styles.select} style={{ width: 175 }} value={ledgerAccount} onChange={(e) => setLedgerAccount(e.target.value)}>
              <option value="">All Wallets</option>
              {(overview?.accounts || []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <select className={styles.select} style={{ width: 195 }} value={ledgerCategory} onChange={(e) => setLedgerCategory(e.target.value)}>
              <option value="">All Categories</option>
              {(overview?.categories || []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input type="month" className={styles.input} style={{ width: 165 }} value={ledgerMonth} onChange={(e) => setLedgerMonth(e.target.value)} />
            <select className={styles.select} style={{ width: 138, whiteSpace: "nowrap" }} value={ledgerStatus} onChange={(e) => setLedgerStatus(e.target.value)}>
              <option value="all">All Status</option>
              <option value="posted">Posted</option>
              <option value="voided">Voided</option>
            </select>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Receipt</th>
                  <th>Description</th>
                  <th>Wallet</th>
                  <th>Status</th>
                  <th style={{ textAlign: "right" }}>Amount</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLedger.map((t) => (
                  <tr key={t.id} style={{ opacity: t.status === "voided" ? 0.55 : 1 }}>
                    <td style={{ whiteSpace: "nowrap" }}>{new Date(t.txn_date).toLocaleDateString()}</td>
                    <td style={{ fontFamily: "var(--font-mono)", fontSize: "0.78rem", color: "#6f665e", whiteSpace: "nowrap" }}>{t.receipt_no || "—"}</td>
                    <td>
                      <strong style={{ textDecoration: t.status === "voided" ? "line-through" : "none" }}>{t.title}</strong>
                      <div style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                        {[
                          t.category_name || (t.direction === "transfer" ? `Transfer → ${t.to_account_name}` : null),
                          t.competition_name || null,
                          t.txn_ref ? `Ref: ${t.txn_ref}` : null,
                          `By ${t.created_by_name}`,
                        ].filter(Boolean).join(" • ")}
                      </div>
                      {t.void_reason && (
                        <div style={{ fontSize: "0.73rem", color: "#b91c1c" }}>Void reason: {t.void_reason}</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{t.account_name}</td>
                    <td>
                      <span className={`${styles.badge} ${t.status === "posted" ? styles.badgeGreen : styles.badgeGray}`}>
                        {t.status}
                      </span>
                    </td>
                    <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, whiteSpace: "nowrap", color: t.direction === "income" ? "#065f46" : t.direction === "expense" ? "#b91c1c" : "#1d4ed8" }}>
                      {t.direction === "income" ? <TrendingUp size={13} style={{ verticalAlign: "middle", marginRight: 3 }} /> : t.direction === "expense" ? <TrendingDown size={13} style={{ verticalAlign: "middle", marginRight: 3 }} /> : null}
                      {t.direction === "income" ? "+" : t.direction === "expense" ? "-" : "⇄"} {formatBdt(t.amount_bdt)}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "0.35rem" }}>
                        {t.receipt_signed_url && (
                          <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.52rem", fontSize: "0.74rem" }} onClick={() => setReceiptView({ url: t.receipt_signed_url!, title: t.title })}>
                            Receipt
                          </button>
                        )}
                        {t.direction === "income" && t.status === "posted" && (
                          <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.52rem", fontSize: "0.74rem" }} onClick={() => generatePaymentReceiptPDF(t)}>
                            PDF
                          </button>
                        )}
                        {t.status === "posted" && (
                          <button type="button" className={styles.dangerBtn} style={{ padding: "0.28rem 0.52rem", fontSize: "0.74rem" }} onClick={() => { setVoidTarget(t); setVoidReason(""); }}>
                            <Ban size={12} /> Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredLedger.length === 0 && (
                  <tr>
                    <td colSpan={7} className={styles.emptyState}>
                      No ledger transactions match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1rem" }}>
          {/* Pending Payment Submissions */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>
                <Wallet size={17} color="#065f46" /> Payment Verifications ({submissions.length})
              </h2>
            </div>
            {submissions.length === 0 ? (
              <div className={styles.emptyState}>All member payment submissions are reviewed!</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                {submissions.map((sub) => (
                  <div key={sub.id} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <strong>{sub.member_name}</strong>
                        <div style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                          {sub.method} • Ref: <code>{sub.txn_ref || "N/A"}</code>
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "#6f665e" }}>
                          {(sub.invoices || []).map((i) => i.title).join(", ")}
                        </div>
                      </div>
                      <strong style={{ fontFamily: "var(--font-mono)", fontSize: "1.05rem", color: "#065f46" }}>
                        {formatBdt(sub.amount_bdt)}
                      </strong>
                    </div>
                    <div style={{ display: "flex", gap: "0.45rem", justifyContent: "flex-end", flexWrap: "wrap" }}>
                      {sub.receipt_signed_url && (
                        <button type="button" className={styles.secondaryBtn} style={{ padding: "0.35rem 0.65rem", fontSize: "0.78rem" }} onClick={() => setReceiptView({ url: sub.receipt_signed_url!, title: `${sub.member_name} — ${sub.method}` })}>
                          View Receipt
                        </button>
                      )}
                      <button type="button" className={styles.successBtn} onClick={() => handleReviewSubmission(sub.id, "approve")}>
                        <CheckCircle2 size={14} /> Verify &amp; Post
                      </button>
                      <button type="button" className={styles.dangerBtn} onClick={() => handleReviewSubmission(sub.id, "reject")}>
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending Expense Claims */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>
                <Receipt size={17} color="#84243a" /> Expense Claims ({claims.length})
              </h2>
            </div>
            {claims.length === 0 ? (
              <div className={styles.emptyState}>No pending expense claims to review!</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                {claims.map((cl) => (
                  <div key={cl.id} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div>
                        <strong>{cl.title}</strong>
                        <div style={{ fontSize: "0.78rem", color: "#6f665e" }}>
                          By {cl.submitted_by_name} • {cl.category_name}
                          {cl.competition_name ? ` • ${cl.competition_name}` : ""}
                          {cl.bom_title ? ` • BOM: ${cl.bom_title}` : ""}
                        </div>
                        {cl.notes && <div style={{ fontSize: "0.76rem", color: "#5a524b", marginTop: 2 }}>{cl.notes}</div>}
                      </div>
                      <strong style={{ fontFamily: "var(--font-mono)", fontSize: "1.05rem", color: "#b91c1c" }}>
                        {formatBdt(cl.amount_bdt)}
                      </strong>
                    </div>
                    <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.76rem", color: "#5c534b", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={claimTrackInv[cl.id] ?? Boolean(cl.bom_id || cl.inventory_item_id)}
                          onChange={(e) => setClaimTrackInv((prev) => ({ ...prev, [cl.id]: e.target.checked }))}
                        />
                        Track part in Inventory
                      </label>
                      <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", flexWrap: "wrap" }}>
                        <select
                          className={styles.select}
                          style={{ width: 215, minHeight: 34, padding: "0.25rem 0.5rem", fontSize: "0.78rem" }}
                          value={claimPayoutWallet[cl.id] || (cl.competition_id ? "__comp_pool__" : overview?.accounts[0]?.id || "")}
                          onChange={(e) => setClaimPayoutWallet((prev) => ({ ...prev, [cl.id]: e.target.value }))}
                        >
                          {cl.competition_id && (
                            <option value="__comp_pool__">Competition Pool: {cl.competition_name || "Event"}</option>
                          )}
                          {(overview?.accounts || []).map((a) => (
                            <option key={a.id} value={a.id}>Pay from {a.name}</option>
                          ))}
                        </select>
                        {cl.receipt_signed_url && (
                          <button type="button" className={styles.secondaryBtn} style={{ padding: "0.35rem 0.65rem", fontSize: "0.78rem" }} onClick={() => setReceiptView({ url: cl.receipt_signed_url!, title: cl.title })}>
                            Receipt
                          </button>
                        )}
                        <button type="button" className={styles.successBtn} onClick={() => handleReviewClaim(cl, "approve")}>Approve</button>
                        <button type="button" className={styles.dangerBtn} onClick={() => handleReviewClaim(cl, "reject")}>Reject</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Drawers & Dialogs */}
      <RecordTransactionDrawer
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        accounts={overview?.accounts || []}
        categories={overview?.categories || []}
        competitions={competitions}
        onSaved={() => {
          flashToast("Entry posted to ledger!");
          loadAll();
        }}
      />

      <CollectFeeDrawer
        open={collectOpen}
        onClose={() => setCollectOpen(false)}
        members={matrixRows}
        accounts={overview?.accounts || []}
        initialMemberUid={collectTargetUid}
        initialInvoiceIds={collectTargetInvoices}
        onCollected={() => {
          flashToast("Payment collected, posted, and member notified!");
          loadAll();
        }}
      />

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />

      <MemberCommandDrawer
        memberUid={drawerMember?.uid || null}
        initialTab={drawerMember?.tab || "billing"}
        onClose={() => setDrawerMember(null)}
        onUpdated={loadAll}
        onOpenResetPassword={(m) => setResetMember(m)}
        onOpenReceipt={(url, title) => setReceiptView({ url, title })}
      />

      <ResetPasswordModal member={resetMember} onClose={() => setResetMember(null)} />

      <FiscalYearModal
        open={fyModalOpen}
        onClose={() => setFyModalOpen(false)}
        fiscalYears={overview?.fiscalYears || []}
        accounts={overview?.accounts || []}
        activeYear={overview?.activeFiscalYear || 2026}
        onUpdated={(nextYear, msg) => {
          if (msg) flashToast(msg);
          if (nextYear) {
            handleYearChange(String(nextYear));
          } else {
            loadAll();
          }
        }}
      />

      {/* Void Confirmation Modal */}
      {voidTarget && (
        <div className={styles.modalOverlay} onClick={() => setVoidTarget(null)} role="dialog" aria-modal="true">
          <form className={styles.modalCard} onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmVoid}>
            <div className={styles.drawerHeader}>
              <div>
                <h3 className={styles.drawerTitle}>Void Transaction</h3>
                <p className={styles.drawerSubtitle}>
                  {voidTarget.receipt_no} • {voidTarget.title} ({formatBdt(voidTarget.amount_bdt)})
                </p>
              </div>
            </div>
            <div className={styles.drawerBody}>
              <div className={styles.noticeBanner}>
                Voiding keeps a tamper-evident audit record and reverses wallet balances (plus reverts any linked paid invoice back to unpaid).
              </div>
              <div>
                <label className={styles.label}>Reason for voiding *</label>
                <textarea
                  required
                  minLength={3}
                  className={styles.textarea}
                  placeholder="e.g. Duplicate entry or entered wrong amount..."
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                />
              </div>
            </div>
            <div className={styles.drawerFooter}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setVoidTarget(null)}>Cancel</button>
              <button type="submit" className={styles.dangerBtn} disabled={voiding}>
                {voiding ? "Voiding..." : "Confirm Void"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function AdminFinancePage() {
  return (
    <Suspense fallback={<div className={styles.emptyState}>Loading Treasury &amp; Ledger...</div>}>
      <AdminFinanceContent />
    </Suspense>
  );
}
