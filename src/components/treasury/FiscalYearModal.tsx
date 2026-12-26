"use client";

import { useState, useEffect } from "react";
import { X, CalendarRange, Lock, Unlock, CheckCircle2, Sparkles } from "lucide-react";
import { treasuryFetch } from "@/lib/treasuryClient";
import type { TreasuryAccount, TreasuryFiscalYear } from "@/lib/treasuryTypes";
import styles from "./treasury-ui.module.css";

export function FiscalYearModal({
  open,
  onClose,
  fiscalYears,
  accounts,
  activeYear,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  fiscalYears: TreasuryFiscalYear[];
  accounts: TreasuryAccount[];
  activeYear: number;
  onUpdated: (newYear?: number, message?: string) => void;
}) {
  const nextSuggestedYear = Math.max(
    2027,
    ...(fiscalYears.map((f) => f.year + 1))
  );

  const [targetYear, setTargetYear] = useState(String(nextSuggestedYear));
  const [setAsActive, setSetAsActive] = useState(true);
  const [closePreviousYear, setClosePreviousYear] = useState(true);
  const [carryForwardBalances, setCarryForwardBalances] = useState(false);
  const [openingBalances, setOpeningBalances] = useState<Record<string, string>>({});
  const [waivePriorUnpaidMonthly, setWaivePriorUnpaidMonthly] = useState(true);
  const [settleExistingMemberEnrollment, setSettleExistingMemberEnrollment] = useState(true);
  const [generateJanInvoices, setGenerateJanInvoices] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"open_new" | "manage">("open_new");

  useEffect(() => {
    if (!open) return;
    setError("");
    const initMap: Record<string, string> = {};
    accounts.forEach((a) => {
      initMap[a.id] = "0";
    });
    setOpeningBalances(initMap);
    const has2027 = fiscalYears.some((f) => f.year === 2027);
    setTab(has2027 ? "manage" : "open_new");
    setTargetYear(String(has2027 ? nextSuggestedYear : 2027));
  }, [open, accounts, fiscalYears, nextSuggestedYear]);

  if (!open) return null;

  const handleOpenYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const yr = Number(targetYear);
    if (!Number.isInteger(yr) || yr < 2024 || yr > 2100) {
      setError("Enter a valid year (2024–2100).");
      return;
    }

    const numericOpening: Record<string, number> = {};
    Object.entries(openingBalances).forEach(([accId, val]) => {
      const n = Number(val);
      numericOpening[accId] = Number.isFinite(n) && n >= 0 ? n : 0;
    });

    setBusy(true);
    try {
      const res = await treasuryFetch<{
        summary: {
          waivedMonthlyCount: number;
          grandfatheredEnrollmentCount: number;
          createdJanInvoices: number;
        };
      }>("/api/treasury/fiscal-years", {
        method: "POST",
        body: JSON.stringify({
          action: "start_fresh_year",
          targetYear: yr,
          setAsActive,
          closePreviousYear,
          carryForwardBalances,
          openingBalancesBdt: carryForwardBalances ? {} : numericOpening,
          waivePriorUnpaidMonthly,
          settleExistingMemberEnrollment,
          generateJanInvoices,
          notes: notes.trim() || undefined,
        }),
      });
      const parts = [`FY ${yr} is now open`];
      if (res.summary?.waivedMonthlyCount) {
        parts.push(`${res.summary.waivedMonthlyCount} prior unpaid monthly dues cleared`);
      }
      if (res.summary?.grandfatheredEnrollmentCount) {
        parts.push(`${res.summary.grandfatheredEnrollmentCount} existing enrollment(s) grandfathered`);
      }
      if (res.summary?.createdJanInvoices) {
        parts.push(`${res.summary.createdJanInvoices} Jan ${yr} invoices created`);
      }
      onUpdated(setAsActive ? yr : undefined, parts.join(" • ") + "!");
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to open fiscal year.");
    } finally {
      setBusy(false);
    }
  };

  const handleSetActive = async (year: number) => {
    setBusy(true);
    setError("");
    try {
      await treasuryFetch("/api/treasury/fiscal-years", {
        method: "POST",
        body: JSON.stringify({ action: "set_active_year", year }),
      });
      onUpdated(year, `FY ${year} is now the active default year.`);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to switch active year.");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLock = async (year: number, currentStatus: "open" | "closed") => {
    setBusy(true);
    setError("");
    const nextStatus = currentStatus === "closed" ? "open" : "closed";
    try {
      await treasuryFetch("/api/treasury/fiscal-years", {
        method: "POST",
        body: JSON.stringify({ action: "toggle_year_lock", year, status: nextStatus }),
      });
      onUpdated(year, `FY ${year} books are now ${nextStatus === "closed" ? "closed (archive)" : "reopened"}.`);
    } catch (err: any) {
      setError(err?.message || "Failed to update fiscal year status.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose} role="dialog" aria-modal="true">
      <div className={styles.modalCard} style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.drawerTitle} style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <CalendarRange size={19} color="#84243a" /> Fiscal Years &amp; Fresh Start
            </h2>
            <p className={styles.drawerSubtitle}>
              Keep 2026 safely archived while starting 2027 income, expenses, and dues completely fresh.
            </p>
          </div>
          <button type="button" className={styles.closeIconBtn} onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "0.75rem 1.4rem 0", borderBottom: "1px solid #e5ded5", background: "#ffffff" }}>
          <div className={styles.tabBar} style={{ background: "transparent", border: "none", padding: 0 }}>
            <button
              type="button"
              className={`${styles.tabBtn} ${tab === "open_new" ? styles.tabBtnActive : ""}`}
              onClick={() => setTab("open_new")}
            >
              <Sparkles size={14} /> Open Fresh Year
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${tab === "manage" ? styles.tabBtnActive : ""}`}
              onClick={() => setTab("manage")}
            >
              Manage Years ({fiscalYears.length})
            </button>
          </div>
        </div>

        {tab === "open_new" ? (
          <form onSubmit={handleOpenYear} style={{ display: "flex", flexDirection: "column", overflow: "hidden", flex: 1 }}>
            <div className={styles.drawerBody}>
              {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>New Fiscal Year</label>
                  <input
                    type="number"
                    min={2024}
                    max={2100}
                    required
                    className={styles.input}
                    style={{ fontFamily: "var(--font-mono)", fontWeight: 800 }}
                    value={targetYear}
                    onChange={(e) => setTargetYear(e.target.value)}
                  />
                </div>
                <div>
                  <label className={styles.label}>Note (Optional)</label>
                  <input
                    className={styles.input}
                    placeholder="e.g. Fresh accounting from Jan 2027"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <span className={styles.label}>Wallet Opening Mode</span>
                <div className={styles.tabBar} style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                  <button
                    type="button"
                    className={`${styles.tabBtn} ${!carryForwardBalances ? styles.tabBtnActive : ""}`}
                    style={{ justifyContent: "center" }}
                    onClick={() => setCarryForwardBalances(false)}
                  >
                    Fresh Start (Custom / ৳0)
                  </button>
                  <button
                    type="button"
                    className={`${styles.tabBtn} ${carryForwardBalances ? styles.tabBtnActive : ""}`}
                    style={{ justifyContent: "center" }}
                    onClick={() => setCarryForwardBalances(true)}
                  >
                    Carry Forward Prior Balance
                  </button>
                </div>
              </div>

              {!carryForwardBalances && (
                <div
                  style={{
                    border: "1px solid #e5ded5",
                    borderRadius: 12,
                    padding: "0.85rem 1rem",
                    background: "#faf8f4",
                  }}
                >
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#5a524b", marginBottom: "0.55rem" }}>
                    Opening Balance for FY {targetYear} (Leave 0 for a completely fresh start)
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.65rem" }}>
                    {accounts.map((acc) => (
                      <div key={acc.id}>
                        <label className={styles.label}>{acc.name}</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          className={styles.input}
                          style={{ fontFamily: "var(--font-mono)" }}
                          value={openingBalances[acc.id] ?? "0"}
                          onChange={(e) =>
                            setOpeningBalances((prev) => ({ ...prev, [acc.id]: e.target.value }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={setAsActive} onChange={(e) => setSetAsActive(e.target.checked)} />
                  <span>
                    <strong>Set FY {targetYear} as active default</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#6f665e" }}>
                      Admin Treasury opens straight on {targetYear} (you can always switch back to view {Number(targetYear) - 1}).
                    </span>
                  </span>
                </label>

                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={closePreviousYear} onChange={(e) => setClosePreviousYear(e.target.checked)} />
                  <span>
                    <strong>Close &amp; lock FY {Number(targetYear) - 1} books as archive</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#6f665e" }}>
                      Prevents accidental edits or backdated entries into {Number(targetYear) - 1} (can be reopened anytime).
                    </span>
                  </span>
                </label>

                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={waivePriorUnpaidMonthly} onChange={(e) => setWaivePriorUnpaidMonthly(e.target.checked)} />
                  <span>
                    <strong>Clear unpaid {Number(targetYear) - 1} monthly dues for a clean slate</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#6f665e" }}>
                      Verified {Number(targetYear) - 1} receipts stay untouched in member history; only uncollected old months are waived.
                    </span>
                  </span>
                </label>

                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={settleExistingMemberEnrollment} onChange={(e) => setSettleExistingMemberEnrollment(e.target.checked)} />
                  <span>
                    <strong>Grandfather existing members&apos; one-time Enrollment Fee</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#6f665e" }}>
                      Existing members won&apos;t see an unpaid 2026 enrollment balance in {targetYear}. New {targetYear} recruits still get billed normally.
                    </span>
                  </span>
                </label>

                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", fontSize: "0.84rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={generateJanInvoices} onChange={(e) => setGenerateJanInvoices(e.target.checked)} />
                  <span>
                    <strong>Also generate January {targetYear} monthly invoices now</strong>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "#6f665e" }}>
                      Creates {targetYear}-01 dues for every non-exempt active member right away.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className={styles.drawerFooter}>
              <button type="button" className={styles.secondaryBtn} onClick={onClose}>Cancel</button>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                <Sparkles size={14} />
                {busy ? "Opening..." : `Open Fresh FY ${targetYear}`}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className={styles.drawerBody}>
              {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}
              {fiscalYears.length === 0 ? (
                <div className={styles.emptyState}>No fiscal years configured yet.</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                  {fiscalYears.map((fy) => (
                    <div
                      key={fy.year}
                      style={{
                        border: `1px solid ${fy.year === activeYear ? "#84243a" : "#e5ded5"}`,
                        background: fy.year === activeYear ? "#fdf2f4" : "#ffffff",
                        borderRadius: 12,
                        padding: "0.9rem 1rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.75rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                          <strong style={{ fontSize: "1rem" }}>{fy.label}</strong>
                          {fy.is_active && <span className={`${styles.badge} ${styles.badgeGreen}`}>Active Default</span>}
                          <span className={`${styles.badge} ${fy.status === "closed" ? styles.badgeGray : styles.badgeBlue}`}>
                            {fy.status === "closed" ? "Closed Archive" : "Open"}
                          </span>
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "#6f665e", marginTop: 3 }}>
                          {fy.carry_forward_balances ? "Carries forward prior closing balance" : "Fresh start opening balances"}
                          {fy.closed_at ? ` • Closed ${new Date(fy.closed_at).toLocaleDateString()}` : ""}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                        {!fy.is_active && (
                          <button type="button" className={styles.successBtn} disabled={busy} onClick={() => handleSetActive(fy.year)}>
                            <CheckCircle2 size={13} /> Set Active
                          </button>
                        )}
                        <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => handleToggleLock(fy.year, fy.status)}>
                          {fy.status === "closed" ? <Unlock size={13} /> : <Lock size={13} />}
                          {fy.status === "closed" ? "Reopen" : "Close Archive"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={styles.drawerFooter}>
              <button type="button" className={styles.secondaryBtn} onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
