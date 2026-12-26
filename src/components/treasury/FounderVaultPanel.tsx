"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Lock,
  Banknote,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import { treasuryFetch } from "@/lib/treasuryClient";
import {
  FOUNDER_ENTRY_LABELS,
  formatBdt,
  type FounderLoan,
  type FounderVaultPayload,
} from "@/lib/treasuryTypes";
import styles from "./treasury-ui.module.css";

type ModalMode = "salary" | "draw" | "borrow" | "lend" | null;

export function FounderVaultPanel({ onBalanceChanged }: { onBalanceChanged?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");
  const [data, setData] = useState<FounderVaultPayload | null>(null);
  const [busy, setBusy] = useState(false);

  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [repayLoan, setRepayLoan] = useState<FounderLoan | null>(null);

  const [amount, setAmount] = useState("");
  const [walletId, setWalletId] = useState("");
  const [method, setMethod] = useState("Cash");
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState("");
  const [privateNote, setPrivateNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await treasuryFetch<FounderVaultPayload & { ok: true }>("/api/treasury/founder");
      setData(res);
      if (!walletId && res.accounts?.length > 0) {
        setWalletId(res.accounts[0].id);
      }
    } catch (e: any) {
      setErr(e?.message || "Failed to load Founder Vault.");
    } finally {
      setLoading(false);
    }
  }, [walletId]);

  useEffect(() => {
    load();
  }, [load]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const openModal = (mode: ModalMode) => {
    setModalMode(mode);
    setAmount("");
    setPrivateNote("");
    setEntryDate(new Date().toISOString().slice(0, 10));
    setTitle(
      mode === "salary"
        ? `Founder Salary (${new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" })})`
        : mode === "draw"
        ? "Personal Owner Draw"
        : mode === "borrow"
        ? "Borrowed Loan from Lab Fund"
        : "Personal Loan to Lab Fund"
    );
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode) return;
    setBusy(true);
    setErr("");
    try {
      const payload =
        modalMode === "salary" || modalMode === "draw"
          ? {
              action: "record_draw",
              entryType: modalMode === "salary" ? "founder_salary" : "personal_draw",
              amountBdt: Number(amount),
              walletId,
              method,
              entryDate,
              title,
              privateNote,
            }
          : {
              action: modalMode === "borrow" ? "borrow_from_lab" : "give_loan_to_lab",
              amountBdt: Number(amount),
              walletId,
              method,
              entryDate,
              title,
              privateNote,
            };
      await treasuryFetch("/api/treasury/founder", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setModalMode(null);
      flash("Recorded privately in Founder Vault.");
      await load();
      onBalanceChanged?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to record entry.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    setBusy(true);
    setErr("");
    try {
      await treasuryFetch("/api/treasury/founder", {
        method: "POST",
        body: JSON.stringify({
          action: "repay_loan",
          loanId: repayLoan.id,
          amountBdt: Number(amount),
          walletId,
          method,
          entryDate,
          privateNote,
        }),
      });
      setRepayLoan(null);
      setAmount("");
      setPrivateNote("");
      flash("Loan repayment recorded confidentially.");
      await load();
      onBalanceChanged?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to record repayment.");
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (entryId: string, entryTitle: string) => {
    const reason = window.prompt(`Void confidential entry "${entryTitle}"? Enter reason:`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await treasuryFetch("/api/treasury/founder", {
        method: "POST",
        body: JSON.stringify({ action: "void_entry", entryId, voidReason: reason.trim() }),
      });
      flash("Confidential entry voided.");
      await load();
      onBalanceChanged?.();
    } catch (ex: any) {
      setErr(ex?.message || "Failed to void entry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
      {/* Confidentiality Banner */}
      <div
        className={styles.card}
        style={{
          background: "linear-gradient(135deg, #fbf4f6 0%, #f8f1e4 100%)",
          borderColor: "#d9b9c1",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "1rem",
        }}
      >
        <div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.73rem", fontWeight: 800, color: "#84243a", textTransform: "uppercase", letterSpacing: "0.5px" }}>
            <Lock size={13} /> Strictly Confidential • Founder Only (Mostakim Rahman Mahir)
          </div>
          <p style={{ margin: "0.28rem 0 0 0", fontSize: "0.84rem", color: "#4a403a" }}>
            Hidden from all members, delegated finance staff, other admins, and team PDF exports. Physical Cash/bKash wallet balances stay accurate.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className={styles.secondaryBtn} onClick={load} disabled={loading}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button type="button" className={styles.primaryBtn} onClick={() => openModal("salary")}>
            <Banknote size={14} /> Draw Salary
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={() => openModal("draw")}>
            Personal Draw
          </button>
          <button type="button" className={styles.goldBtn} onClick={() => openModal("borrow")}>
            <ArrowUpRight size={14} /> Borrow from Lab
          </button>
          <button type="button" className={styles.successBtn} onClick={() => openModal("lend")}>
            <ArrowDownLeft size={14} /> Give Loan to Lab
          </button>
        </div>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {err && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{err}</div>}

      {loading && !data ? (
        <div className={styles.emptyState}>Unlocking Founder Vault...</div>
      ) : data ? (
        <>
          {/* KPIs */}
          <div className={styles.kpiGrid} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
              <span className={styles.kpiLabel}>Available Lab Fund</span>
              <span className={styles.kpiValue} style={{ color: "#065f46" }}>{formatBdt(data.summary.availableLabFundBdt)}</span>
              <span className={styles.kpiMeta}>Live physical balance across wallets</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #1d4ed8" }}>
              <span className={styles.kpiLabel}>Lab Owes Founder</span>
              <span className={styles.kpiValue} style={{ color: "#1d4ed8" }}>{formatBdt(data.summary.labOwesFounderBdt)}</span>
              <span className={styles.kpiMeta}>Open loans Mahir gave to Lab</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #9c6f18" }}>
              <span className={styles.kpiLabel}>Founder Owes Lab</span>
              <span className={styles.kpiValue} style={{ color: "#9c6f18" }}>{formatBdt(data.summary.founderOwesLabBdt)}</span>
              <span className={styles.kpiMeta}>Open loans borrowed from Lab</span>
            </div>
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #84243a" }}>
              <span className={styles.kpiLabel}>FY {data.summary.activeYear} Salary &amp; Draws</span>
              <span className={styles.kpiValue} style={{ color: "#84243a" }}>
                {formatBdt(data.summary.ytdSalaryBdt + data.summary.ytdPersonalDrawBdt)}
              </span>
              <span className={styles.kpiMeta}>
                Salary {formatBdt(data.summary.ytdSalaryBdt)} • Personal {formatBdt(data.summary.ytdPersonalDrawBdt)}
              </span>
            </div>
          </div>

          {/* Active & Settled Loans */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Bidirectional Loans Tracker (Founder ↔ Lab)</h2>
            </div>
            {data.loans.length === 0 ? (
              <div className={styles.emptyState}>No loans recorded yet.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Loan</th>
                      <th>Direction</th>
                      <th style={{ textAlign: "right" }}>Principal</th>
                      <th style={{ textAlign: "right" }}>Repaid</th>
                      <th style={{ textAlign: "right" }}>Remaining</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.loans.map((l) => (
                      <tr key={l.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{new Date(l.issued_date).toLocaleDateString()}</td>
                        <td>
                          <strong>{l.title}</strong>
                          {l.private_note && <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>{l.private_note}</div>}
                        </td>
                        <td>
                          <span className={`${styles.badge} ${l.direction === "founder_to_lab" ? styles.badgeBlue : styles.badgeGold}`}>
                            {l.direction === "founder_to_lab" ? "Founder → Lab" : "Lab → Founder"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>{formatBdt(l.principal_bdt)}</td>
                        <td style={{ textAlign: "right", fontFamily: "var(--font-mono)" }}>{formatBdt(l.repaid_bdt)}</td>
                        <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800 }}>{formatBdt(l.remaining_bdt)}</td>
                        <td>
                          <span className={`${styles.badge} ${l.status === "settled" ? styles.badgeGreen : l.status === "voided" ? styles.badgeGray : styles.badgeGold}`}>
                            {l.status}
                          </span>
                        </td>
                        <td>
                          {(l.status === "open" || l.status === "partial") ? (
                            <button
                              type="button"
                              className={styles.successBtn}
                              style={{ padding: "0.3rem 0.65rem", fontSize: "0.75rem" }}
                              onClick={() => {
                                setRepayLoan(l);
                                setAmount(String(l.remaining_bdt));
                                setWalletId(l.wallet_id);
                                setMethod(l.method || "Cash");
                                setPrivateNote("");
                              }}
                            >
                              <CheckCircle2 size={13} /> {l.direction === "founder_to_lab" ? "Repay Founder" : "Return to Lab"}
                            </button>
                          ) : (
                            <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>Closed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Confidential Vault Ledger */}
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Private Founder Vault Ledger ({data.entries.length})</h2>
            </div>
            {data.entries.length === 0 ? (
              <div className={styles.emptyState}>No confidential entries yet.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Description &amp; Private Note</th>
                      <th>Wallet</th>
                      <th style={{ textAlign: "right" }}>Amount</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.entries.map((en) => {
                      const isInflowToLab = en.entry_type === "loan_from_founder" || en.entry_type === "founder_loan_repayment";
                      return (
                        <tr key={en.id} style={{ opacity: en.status === "voided" ? 0.55 : 1 }}>
                          <td style={{ whiteSpace: "nowrap" }}>{new Date(en.entry_date).toLocaleDateString()}</td>
                          <td><span className={`${styles.badge} ${isInflowToLab ? styles.badgeGreen : styles.badgeRed}`}>{FOUNDER_ENTRY_LABELS[en.entry_type]}</span></td>
                          <td>
                            <strong>{en.title}</strong>
                            {en.private_note && <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>{en.private_note}</div>}
                            {en.status === "voided" && <div style={{ fontSize: "0.72rem", color: "#b91c1c" }}>VOIDED: {en.void_reason}</div>}
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{en.wallet_name}</td>
                          <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, color: isInflowToLab ? "#065f46" : "#84243a" }}>
                            {isInflowToLab ? "+" : "-"}{formatBdt(en.amount_bdt)}
                          </td>
                          <td>
                            {en.status === "posted" && (
                              <button type="button" className={styles.dangerBtn} style={{ padding: "0.28rem 0.5rem" }} onClick={() => handleVoid(en.id, en.title)}>
                                <Ban size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* Record Salary / Draw / Loan Modal */}
      {modalMode && (
        <div className={styles.modalOverlay} onClick={() => !busy && setModalMode(null)}>
          <form className={styles.modalCard} style={{ padding: "1.35rem", overflowY: "auto" }} onClick={(e) => e.stopPropagation()} onSubmit={handleSubmitAction}>
            <h3 className={styles.cardTitle}>
              {modalMode === "salary"
                ? "Draw Founder Salary / Honorarium"
                : modalMode === "draw"
                ? "Record Personal Use / Owner Draw"
                : modalMode === "borrow"
                ? "Borrow Loan FROM Lab Fund"
                : "Give Personal Loan TO Lab Fund"}
            </h3>
            <div style={{ display: "grid", gap: "0.85rem", marginTop: "0.9rem" }}>
              <div>
                <label className={styles.label}>Title *</label>
                <input className={styles.input} required value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label className={styles.label}>Amount (BDT) *</label>
                  <input type="number" min={1} required className={styles.input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div>
                  <label className={styles.label}>Date</label>
                  <input type="date" className={styles.input} value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label className={styles.label}>Wallet</label>
                  <select className={styles.select} value={walletId} onChange={(e) => setWalletId(e.target.value)}>
                    {(data?.accounts || []).map((a) => (
                      <option key={a.id} value={a.id}>{a.name} ({formatBdt(a.current_balance_bdt)})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Method</label>
                  <select className={styles.select} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="Cash">Cash</option>
                    <option value="bKash">bKash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={styles.label}>Private Note (Visible ONLY to you)</label>
                <textarea className={styles.textarea} rows={2} value={privateNote} onChange={(e) => setPrivateNote(e.target.value)} />
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.55rem", marginTop: "1rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setModalMode(null)}>Cancel</button>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>{busy ? "Saving..." : "Save Confidential Entry"}</button>
            </div>
          </form>
        </div>
      )}

      {/* Repay / Return Loan Modal */}
      {repayLoan && (
        <div className={styles.modalOverlay} onClick={() => !busy && setRepayLoan(null)}>
          <form className={styles.modalCard} style={{ padding: "1.35rem", overflowY: "auto" }} onClick={(e) => e.stopPropagation()} onSubmit={handleSubmitRepay}>
            <h3 className={styles.cardTitle}>
              {repayLoan.direction === "founder_to_lab" ? "Lab Repays Founder" : "Return Loan to Lab Fund"}
            </h3>
            <p style={{ fontSize: "0.82rem", color: "#6f665e", marginTop: "0.25rem" }}>
              {repayLoan.title} • Remaining: <strong>{formatBdt(repayLoan.remaining_bdt)}</strong>
            </p>
            <div style={{ display: "grid", gap: "0.85rem", marginTop: "0.9rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label className={styles.label}>Amount (BDT) *</label>
                  <input type="number" min={1} max={repayLoan.remaining_bdt} required className={styles.input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div>
                  <label className={styles.label}>Date</label>
                  <input type="date" className={styles.input} value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div>
                  <label className={styles.label}>Wallet</label>
                  <select className={styles.select} value={walletId} onChange={(e) => setWalletId(e.target.value)}>
                    {(data?.accounts || []).map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Method</label>
                  <select className={styles.select} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="Cash">Cash</option>
                    <option value="bKash">bKash</option>
                    <option value="Bank">Bank</option>
                  </select>
                </div>
              </div>
              <div>
                <label className={styles.label}>Private Note</label>
                <input className={styles.input} value={privateNote} onChange={(e) => setPrivateNote(e.target.value)} />
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.55rem", marginTop: "1rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setRepayLoan(null)}>Cancel</button>
              <button type="submit" className={styles.successBtn} disabled={busy}>{busy ? "Saving..." : "Record Repayment"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
