"use client";

import { useCallback, useEffect, useState } from "react";
import {
  X,
  Wallet,
  Receipt,
  CheckCircle2,
  Plus,
  Download,
  Lock,
  Pencil,
  Ban,
  Eye,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt, type TreasuryAccount } from "@/lib/treasuryTypes";
import { generateCompetitionStatementPDF } from "@/lib/treasuryPdf";
import {
  EXPENSE_CATEGORY_LABELS,
  type CompetitionContribution,
  type CompetitionExpense,
  type CompetitionExpenseCategory,
  type CompetitionLedger,
  type CompetitionSettlement,
} from "@/lib/competitionTypes";
import styles from "./competitions-ui.module.css";

interface Props {
  competitionId: string | null;
  competitionTitle?: string;
  onClose: () => void;
  onUpdated?: () => void;
  onOpenReceipt?: (url: string, title?: string) => void;
}

export function CompetitionFinanceDrawer({
  competitionId,
  competitionTitle,
  onClose,
  onUpdated,
  onOpenReceipt,
}: Props) {
  const [tab, setTab] = useState<"contributions" | "expenses" | "settle">("contributions");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");

  const [ledger, setLedger] = useState<CompetitionLedger | null>(null);
  const [contributions, setContributions] = useState<CompetitionContribution[]>([]);
  const [expenses, setExpenses] = useState<CompetitionExpense[]>([]);
  const [settlements, setSettlements] = useState<CompetitionSettlement[]>([]);
  const [accounts, setAccounts] = useState<TreasuryAccount[]>([]);

  // Fee Adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<CompetitionContribution | null>(null);
  const [adjReg, setAdjReg] = useState("0");
  const [adjParts, setAdjParts] = useState("0");
  const [adjOther, setAdjOther] = useState("0");
  const [adjDelta, setAdjDelta] = useState("0");
  const [adjNote, setAdjNote] = useState("");

  // Record Payment modal state
  const [payTarget, setPayTarget] = useState<CompetitionContribution | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("Cash");
  const [payTrxId, setPayTrxId] = useState("");
  const [payNote, setPayNote] = useState("");
  const [busy, setBusy] = useState(false);

  // Add Expense form
  const [expCategory, setExpCategory] = useState<CompetitionExpenseCategory>("parts_hardware");
  const [expTitle, setExpTitle] = useState("");
  const [expVendor, setExpVendor] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expVia, setExpVia] = useState("Cash");
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expNotes, setExpNotes] = useState("");
  const [expReceiptDataUrl, setExpReceiptDataUrl] = useState<string | null>(null);

  // Settle form
  const [settleWalletId, setSettleWalletId] = useState("");
  const [settleNotes, setSettleNotes] = useState("");

  const loadPool = useCallback(async () => {
    if (!competitionId) return;
    setLoading(true);
    setErr("");
    try {
      const res = await treasuryFetch<{
        ledger: CompetitionLedger;
        contributions: CompetitionContribution[];
        expenses: CompetitionExpense[];
        settlements: CompetitionSettlement[];
        accounts: TreasuryAccount[];
      }>(`/api/competitions/${competitionId}/ledger`);
      setLedger(res.ledger);
      setContributions(res.contributions || []);
      setExpenses(res.expenses || []);
      setSettlements(res.settlements || []);
      setAccounts(res.accounts || []);
      if (!settleWalletId && res.accounts?.length > 0) {
        setSettleWalletId(res.accounts[0].id);
      }
    } catch (e: any) {
      setErr(e?.message || "Failed to load competition sub-ledger.");
    } finally {
      setLoading(false);
    }
  }, [competitionId, settleWalletId]);

  useEffect(() => {
    if (competitionId) {
      setTab("contributions");
      loadPool();
    }
  }, [competitionId, loadPool]);

  useEffect(() => {
    if (!competitionId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        if (adjustTarget) setAdjustTarget(null);
        else if (payTarget) setPayTarget(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [competitionId, busy, adjustTarget, payTarget, onClose]);

  if (!competitionId) return null;

  const totalExpected = contributions
    .filter((c) => c.status !== "waived")
    .reduce((s, c) => s + Number(c.total_due_bdt || 0), 0);
  const totalCollected = contributions.reduce((s, c) => s + Number(c.amount_paid_bdt || 0), 0);
  const regCollected = contributions
    .filter((c) => c.status === "verified")
    .reduce((s, c) => s + Number(c.participation_fee_bdt || 0), 0);
  const partsCollected = contributions
    .filter((c) => c.status === "verified")
    .reduce((s, c) => s + Number(c.parts_fee_bdt || 0), 0);
  const totalSpent = expenses
    .filter((e) => e.status === "posted")
    .reduce((s, e) => s + Number(e.amount_bdt || 0), 0);
  const netBalance = totalCollected - totalSpent;
  const pendingCount = contributions.filter((c) => c.status === "pending_verification").length;
  const isSettled = ledger?.status === "settled";

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    setErr("");
    try {
      await treasuryFetch(`/api/competitions/${competitionId}/ledger`, {
        method: "POST",
        body: JSON.stringify({
          action: "record_payment",
          contributionId: payTarget.id,
          amountPaidBdt: Number(payAmount || 0),
          method: payMethod,
          trxId: payTrxId,
          notes: payNote,
        }),
      });
      setPayTarget(null);
      flash("Payment recorded in isolated competition pool!");
      await loadPool();
      onUpdated?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to record payment.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setBusy(true);
    setErr("");
    try {
      await treasuryFetch(`/api/competitions/${competitionId}/ledger`, {
        method: "POST",
        body: JSON.stringify({
          action: "adjust_fee",
          contributionId: adjustTarget.id,
          participationFeeBdt: Number(adjReg || 0),
          partsFeeBdt: Number(adjParts || 0),
          otherFeeBdt: Number(adjOther || 0),
          customAdjustmentBdt: Number(adjDelta || 0),
          adjustmentNote: adjNote,
        }),
      });
      setAdjustTarget(null);
      flash("Participant fee breakdown updated!");
      await loadPool();
      onUpdated?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to adjust fee.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await treasuryFetch(`/api/competitions/${competitionId}/ledger`, {
        method: "POST",
        body: JSON.stringify({
          action: "add_expense",
          category: expCategory,
          title: expTitle,
          vendor: expVendor,
          amountBdt: Number(expAmount || 0),
          paidVia: expVia,
          spentDate: expDate,
          notes: expNotes,
          receiptDataUrl: expReceiptDataUrl,
        }),
      });
      setExpTitle("");
      setExpVendor("");
      setExpAmount("");
      setExpNotes("");
      setExpReceiptDataUrl(null);
      flash("Expense added to this competition pool (Main Treasury untouched).");
      await loadPool();
      onUpdated?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to add expense.");
    } finally {
      setBusy(false);
    }
  };

  const handleVoidExpense = async (exp: CompetitionExpense) => {
    const reason = window.prompt(`Void reason for "${exp.title}"?`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await treasuryFetch(`/api/competitions/${competitionId}/ledger`, {
        method: "POST",
        body: JSON.stringify({ action: "void_expense", expenseId: exp.id, voidReason: reason.trim() }),
      });
      flash("Expense voided.");
      await loadPool();
      onUpdated?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to void expense.");
    } finally {
      setBusy(false);
    }
  };

  const handleSettle = async () => {
    if (!settleWalletId && Math.abs(netBalance) > 0.01) {
      setErr("Choose a target Main Lab Treasury wallet.");
      return;
    }
    const msg =
      netBalance > 0
        ? `Transfer net surplus of ${formatBdt(netBalance)} into Main Lab Treasury and LOCK this competition sub-ledger?`
        : netBalance < 0
        ? `Record a Lab Subsidy of ${formatBdt(Math.abs(netBalance))} from Main Lab Treasury and LOCK this competition sub-ledger?`
        : "Close and LOCK this balanced competition sub-ledger (৳0 net)?";
    if (!window.confirm(msg)) return;
    setBusy(true);
    setErr("");
    try {
      await treasuryFetch(`/api/competitions/${competitionId}/ledger`, {
        method: "POST",
        body: JSON.stringify({ action: "settle", walletId: settleWalletId, notes: settleNotes }),
      });
      flash("Competition settled and locked!");
      await loadPool();
      onUpdated?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to settle competition.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={() => !busy && onClose()}>
      <div
        className={`${styles.drawer} ${styles.drawerWide}`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.drawerHeader}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              <h2 className={styles.drawerTitle}>Event Pool &amp; Expenses</h2>
              <span className={`${styles.badge} ${isSettled ? styles.badgeGreen : styles.badgeGold}`}>
                {isSettled ? <><Lock size={11} /> Settled &amp; Locked</> : "Isolated Active Pool"}
              </span>
            </div>
            <p className={styles.drawerSub}>
              {ledger?.title || competitionTitle || "Competition"} — All collections &amp; part purchases stay isolated from Main Lab Treasury until settlement.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            {ledger && (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() =>
                  generateCompetitionStatementPDF({ ledger, contributions, expenses, settlements })
                }
              >
                <Download size={14} /> PDF Report
              </button>
            )}
            <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className={styles.drawerBody}>
          {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
          {err && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{err}</div>}

          {/* KPI Strip */}
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
              <span className={styles.kpiLabel}>Total Collected</span>
              <span className={styles.kpiValue} style={{ color: "#065f46" }}>{formatBdt(totalCollected)}</span>
              <span className={styles.kpiMeta}>of {formatBdt(totalExpected)} expected</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #9c6f18" }}>
              <span className={styles.kpiLabel}>Reg / Parts Split</span>
              <span className={styles.kpiValue} style={{ fontSize: "1.1rem" }}>
                {formatBdt(regCollected)} / {formatBdt(partsCollected)}
              </span>
              <span className={styles.kpiMeta}>verified participation / parts pools</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #b91c1c" }}>
              <span className={styles.kpiLabel}>Event Expenses</span>
              <span className={styles.kpiValue} style={{ color: "#b91c1c" }}>{formatBdt(totalSpent)}</span>
              <span className={styles.kpiMeta}>{expenses.filter((e) => e.status === "posted").length} posted purchase(s)</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: `4px solid ${netBalance >= 0 ? "#84243a" : "#b91c1c"}` }}>
              <span className={styles.kpiLabel}>Isolated Event Balance</span>
              <span className={styles.kpiValue} style={{ color: netBalance >= 0 ? "#84243a" : "#b91c1c" }}>
                {netBalance >= 0 ? "+" : ""}{formatBdt(netBalance)}
              </span>
              <span className={styles.kpiMeta}>{isSettled ? "Already settled" : "Not in Main Treasury yet"}</span>
            </div>
          </div>

          <div className={styles.tabBar}>
            <button type="button" className={`${styles.tabBtn} ${tab === "contributions" ? styles.tabBtnActive : ""}`} onClick={() => setTab("contributions")}>
              <Wallet size={14} /> Participant Fees ({contributions.length}){pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
            </button>
            <button type="button" className={`${styles.tabBtn} ${tab === "expenses" ? styles.tabBtnActive : ""}`} onClick={() => setTab("expenses")}>
              <Receipt size={14} /> Expenses ({expenses.filter((e) => e.status === "posted").length})
            </button>
            <button type="button" className={`${styles.tabBtn} ${tab === "settle" ? styles.tabBtnActive : ""}`} onClick={() => setTab("settle")}>
              <CheckCircle2 size={14} /> Settle &amp; Close Event
            </button>
          </div>

          {loading ? (
            <div className={styles.emptyState}>Loading competition pool...</div>
          ) : tab === "contributions" ? (
            <div className={styles.sectionBox}>
              {contributions.length === 0 ? (
                <div className={styles.emptyState}>No active member or public participants yet.</div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Participant</th>
                        <th>Category</th>
                        <th>Breakdown (Reg / Parts / Adj)</th>
                        <th style={{ textAlign: "right" }}>Due / Paid</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {contributions.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <strong>{c.participant_name}</strong>
                            <div style={{ fontSize: "0.73rem", color: "#6f665e" }}>
                              {c.participant_type === "public" ? "Public" : "Member"}
                              {c.participant_phone ? ` · ${c.participant_phone}` : ""}
                            </div>
                          </td>
                          <td>{c.segment_name || "General"}</td>
                          <td style={{ fontSize: "0.78rem", color: "#4a403a" }}>
                            Reg {formatBdt(c.participation_fee_bdt)} · Parts {formatBdt(c.parts_fee_bdt)}
                            {c.other_fee_bdt > 0 && ` · Kit ${formatBdt(c.other_fee_bdt)}`}
                            {c.custom_adjustment_bdt !== 0 && (
                              <div style={{ color: "#865d10", fontWeight: 700 }}>
                                Adj: {c.custom_adjustment_bdt > 0 ? "+" : ""}{formatBdt(c.custom_adjustment_bdt)}
                                {c.adjustment_note ? ` (${c.adjustment_note})` : ""}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>
                            <div><strong>{formatBdt(c.amount_paid_bdt)}</strong></div>
                            <div style={{ fontSize: "0.72rem", color: "#6f665e" }}>of {formatBdt(c.total_due_bdt)}</div>
                          </td>
                          <td>
                            <span
                              className={`${styles.badge} ${
                                c.status === "verified"
                                  ? styles.badgeGreen
                                  : c.status === "pending_verification"
                                  ? styles.badgeGold
                                  : c.status === "waived"
                                  ? styles.badgeGray
                                  : styles.badgeRed
                              }`}
                            >
                              {c.status.replace("_", " ")}
                            </span>
                            {(c.method || c.trx_id) && (
                              <div style={{ fontSize: "0.71rem", color: "#6f665e", marginTop: 2 }}>
                                {c.method} {c.trx_id ? `(${c.trx_id})` : ""}
                              </div>
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                              {c.receipt_signed_url && (
                                <button type="button" className={styles.secondaryBtn} style={{ padding: "0.32rem 0.55rem" }} onClick={() => onOpenReceipt?.(c.receipt_signed_url!, `${c.participant_name} Receipt`)}>
                                  <Eye size={13} />
                                </button>
                              )}
                              {!isSettled && (
                                <>
                                  <button
                                    type="button"
                                    className={styles.successBtn}
                                    style={{ padding: "0.32rem 0.58rem", fontSize: "0.74rem" }}
                                    onClick={() => {
                                      setPayTarget(c);
                                      setPayAmount(String(c.amount_paid_bdt > 0 ? c.amount_paid_bdt : c.total_due_bdt));
                                      setPayMethod(c.method || "Cash");
                                      setPayTrxId(c.trx_id || "");
                                      setPayNote(c.notes || "");
                                    }}
                                  >
                                    {c.status === "verified" ? "Edit Paid" : "Mark Paid"}
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.secondaryBtn}
                                    style={{ padding: "0.32rem 0.55rem", fontSize: "0.74rem" }}
                                    title="Adjust member parts/fee breakdown"
                                    onClick={() => {
                                      setAdjustTarget(c);
                                      setAdjReg(String(c.participation_fee_bdt));
                                      setAdjParts(String(c.parts_fee_bdt));
                                      setAdjOther(String(c.other_fee_bdt));
                                      setAdjDelta(String(c.custom_adjustment_bdt));
                                      setAdjNote(c.adjustment_note || "");
                                    }}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : tab === "expenses" ? (
            <>
              {!isSettled && (
                <form className={styles.sectionBox} onSubmit={handleAddExpense}>
                  <h3 className={styles.sectionTitle}><Plus size={15} color="#84243a" /> Log Competition Expense (Isolated Pool)</h3>
                  <div className={styles.formGrid3}>
                    <div className={styles.field}>
                      <label className={styles.label}>Category</label>
                      <select className={styles.select} value={expCategory} onChange={(e) => setExpCategory(e.target.value as CompetitionExpenseCategory)}>
                        {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>{lbl}</option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.field}>
                      <label className={styles.label}>Item / Description *</label>
                      <input className={styles.input} required placeholder="e.g. 4× N20 Motors + L298N" value={expTitle} onChange={(e) => setExpTitle(e.target.value)} />
                    </div>
                    <div className={styles.field}>
                      <label className={styles.label}>Amount (BDT) *</label>
                      <input type="number" min={1} required className={styles.input} placeholder="e.g. 2500" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
                    </div>
                  </div>
                  <div className={styles.formGrid3}>
                    <div className={styles.field}>
                      <label className={styles.label}>Vendor / Shop</label>
                      <input className={styles.input} placeholder="e.g. TechShop BD" value={expVendor} onChange={(e) => setExpVendor(e.target.value)} />
                    </div>
                    <div className={styles.field}>
                      <label className={styles.label}>Paid Via</label>
                      <select className={styles.select} value={expVia} onChange={(e) => setExpVia(e.target.value)}>
                        <option value="Cash">Cash</option>
                        <option value="bKash">bKash</option>
                        <option value="Bank">Bank</option>
                      </select>
                    </div>
                    <div className={styles.field}>
                      <label className={styles.label}>Date</label>
                      <input type="date" className={styles.input} value={expDate} onChange={(e) => setExpDate(e.target.value)} />
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ fontSize: "0.78rem" }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) {
                          setExpReceiptDataUrl(null);
                          return;
                        }
                        try {
                          setExpReceiptDataUrl(await compressReceiptFile(file));
                        } catch (ex: any) {
                          setErr(ex?.message || "Invalid image.");
                        }
                      }}
                    />
                    <button type="submit" className={styles.primaryBtn} disabled={busy}>
                      <Plus size={14} /> Add Event Expense
                    </button>
                  </div>
                </form>
              )}

              <div className={styles.sectionBox}>
                {expenses.length === 0 ? (
                  <div className={styles.emptyState}>No competition expenses recorded yet.</div>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Item</th>
                          <th>Category</th>
                          <th>Vendor / Via</th>
                          <th style={{ textAlign: "right" }}>Amount</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expenses.map((ex) => (
                          <tr key={ex.id} style={{ opacity: ex.status === "voided" ? 0.55 : 1 }}>
                            <td style={{ whiteSpace: "nowrap" }}>{new Date(ex.spent_date).toLocaleDateString()}</td>
                            <td>
                              <strong>{ex.title}</strong>
                              {ex.status === "voided" && (
                                <div style={{ fontSize: "0.72rem", color: "#b91c1c" }}>VOIDED: {ex.void_reason}</div>
                              )}
                            </td>
                            <td><span className={`${styles.badge} ${styles.badgeGray}`}>{EXPENSE_CATEGORY_LABELS[ex.category] || ex.category}</span></td>
                            <td style={{ fontSize: "0.79rem", color: "#6f665e" }}>{ex.vendor || "—"} · {ex.paid_via}</td>
                            <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, color: "#b91c1c" }}>
                              -{formatBdt(ex.amount_bdt)}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "0.35rem" }}>
                                {ex.receipt_signed_url && (
                                  <button type="button" className={styles.secondaryBtn} style={{ padding: "0.3rem 0.5rem" }} onClick={() => onOpenReceipt?.(ex.receipt_signed_url!, ex.title)}>
                                    <Eye size={13} />
                                  </button>
                                )}
                                {!isSettled && ex.status === "posted" && (
                                  <button type="button" className={styles.dangerBtn} style={{ padding: "0.3rem 0.5rem" }} onClick={() => handleVoidExpense(ex)}>
                                    <Ban size={13} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className={styles.sectionBox}>
              <h3 className={styles.sectionTitle}>End-of-Competition Settlement</h3>
              {isSettled ? (
                <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>
                  <div>
                    <strong>Event Pool Settled &amp; Locked</strong>
                    {settlements[0] && (
                      <div style={{ fontSize: "0.8rem", marginTop: 3 }}>
                        Type: <strong>{settlements[0].settlement_type.replace("_", " ")}</strong> · Amount: <strong>{formatBdt(settlements[0].net_amount_bdt)}</strong>
                        {settlements[0].wallet_name ? ` · Wallet: ${settlements[0].wallet_name}` : ""}
                        {settlements[0].receipt_no ? ` · Voucher: ${settlements[0].receipt_no}` : ""}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {pendingCount > 0 && (
                    <div className={styles.noticeBanner}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                        <AlertCircle size={15} /> {pendingCount} payment submission(s) are still pending verification. Verify them before final settlement.
                      </span>
                    </div>
                  )}

                  <div style={{ background: "#faf8f4", border: "1px solid #e5ded5", borderRadius: 12, padding: "1.1rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.92rem" }}>
                      <span>Total Collected in Event Pool:</span>
                      <strong style={{ fontFamily: "var(--font-mono)", color: "#065f46" }}>+{formatBdt(totalCollected)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.92rem" }}>
                      <span>Total Posted Event Expenses:</span>
                      <strong style={{ fontFamily: "var(--font-mono)", color: "#b91c1c" }}>-{formatBdt(totalSpent)}</strong>
                    </div>
                    <div style={{ borderTop: "1px solid #dfd7cc", paddingTop: "0.6rem", display: "flex", justifyContent: "space-between", fontSize: "1.12rem" }}>
                      <strong>{netBalance > 0 ? "Net Surplus to Transfer to Lab:" : netBalance < 0 ? "Net Deficit (Lab Subsidy):" : "Balanced (Even Close):"}</strong>
                      <strong style={{ fontFamily: "var(--font-mono)", color: netBalance >= 0 ? "#84243a" : "#b91c1c" }}>
                        {netBalance >= 0 ? "+" : ""}{formatBdt(netBalance)}
                      </strong>
                    </div>
                  </div>

                  {Math.abs(netBalance) > 0.01 && (
                    <div className={styles.field}>
                      <label className={styles.label}>
                        {netBalance > 0 ? "Destination Main Lab Treasury Wallet *" : "Source Main Lab Treasury Wallet (Subsidy) *"}
                      </label>
                      <select className={styles.select} value={settleWalletId} onChange={(e) => setSettleWalletId(e.target.value)}>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.name} ({a.account_number || a.account_type})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={styles.field}>
                    <label className={styles.label}>Settlement Notes (Optional)</label>
                    <textarea className={styles.textarea} rows={2} placeholder="e.g. All robot parts and travel settled after finals..." value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} />
                  </div>

                  <button type="button" className={styles.primaryBtn} disabled={busy} onClick={handleSettle}>
                    <ArrowRight size={15} />{" "}
                    {netBalance > 0
                      ? `Transfer ${formatBdt(netBalance)} Surplus to Main Lab Treasury`
                      : netBalance < 0
                      ? `Record ${formatBdt(Math.abs(netBalance))} Lab Subsidy & Close`
                      : "Close & Lock Balanced Competition Pool"}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Inline Payment Modal */}
          {payTarget && (
            <div className={styles.overlay} style={{ justifyContent: "center", alignItems: "center", zIndex: 1100 }} onClick={() => setPayTarget(null)}>
              <form className={styles.sectionBox} style={{ width: "min(440px, 92vw)", boxShadow: "0 20px 50px rgba(0,0,0,0.22)" }} onClick={(e) => e.stopPropagation()} onSubmit={handleConfirmPayment}>
                <h3 className={styles.sectionTitle}>Verify / Record Payment — {payTarget.participant_name}</h3>
                <div className={styles.formGrid2}>
                  <div className={styles.field}>
                    <label className={styles.label}>Amount Paid (BDT)</label>
                    <input type="number" min={0} required className={styles.input} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Method</label>
                    <select className={styles.select} value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      <option value="Cash">Cash</option>
                      <option value="bKash">bKash</option>
                      <option value="Bank">Bank</option>
                    </select>
                  </div>
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Transaction ID (Optional)</label>
                  <input className={styles.input} value={payTrxId} onChange={(e) => setPayTrxId(e.target.value)} />
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Notes</label>
                  <input className={styles.input} value={payNote} onChange={(e) => setPayNote(e.target.value)} />
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                  <button type="button" className={styles.secondaryBtn} onClick={() => setPayTarget(null)}>Cancel</button>
                  <button type="submit" className={styles.successBtn} disabled={busy}>Save to Event Pool</button>
                </div>
              </form>
            </div>
          )}

          {/* Inline Custom Fee Adjustment Modal */}
          {adjustTarget && (
            <div className={styles.overlay} style={{ justifyContent: "center", alignItems: "center", zIndex: 1100 }} onClick={() => setAdjustTarget(null)}>
              <form className={styles.sectionBox} style={{ width: "min(460px, 92vw)", boxShadow: "0 20px 50px rgba(0,0,0,0.22)" }} onClick={(e) => e.stopPropagation()} onSubmit={handleSaveAdjust}>
                <h3 className={styles.sectionTitle}>Adjust Fee Breakdown — {adjustTarget.participant_name}</h3>
                <div className={styles.formGrid2}>
                  <div className={styles.field}>
                    <label className={styles.label}>Participation / Reg (৳)</label>
                    <input type="number" min={0} className={styles.input} value={adjReg} onChange={(e) => setAdjReg(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Parts &amp; Hardware (৳)</label>
                    <input type="number" min={0} className={styles.input} value={adjParts} onChange={(e) => setAdjParts(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Kit / Logistics (৳)</label>
                    <input type="number" min={0} className={styles.input} value={adjOther} onChange={(e) => setAdjOther(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label className={styles.label}>Custom Adjustment (+/− ৳)</label>
                    <input type="number" className={styles.input} value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
                  </div>
                </div>
                <div className={styles.field}>
                  <label className={styles.label}>Adjustment Note</label>
                  <input className={styles.input} placeholder="e.g. Brought own LiPo battery (-৳800)" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ color: "#84243a", fontFamily: "var(--font-mono)" }}>
                    New Total: {formatBdt(Math.max(0, Number(adjReg || 0) + Number(adjParts || 0) + Number(adjOther || 0) + Number(adjDelta || 0)))}
                  </strong>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button type="button" className={styles.secondaryBtn} onClick={() => setAdjustTarget(null)}>Cancel</button>
                    <button type="submit" className={styles.primaryBtn} disabled={busy}>Update Fee</button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
