"use client";

import { useEffect, useState, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import {
  formatBdt,
  formatMonthShort,
  type MemberFinanceSummary,
  type PaymentMethod,
} from "@/lib/treasuryTypes";
import { generatePaymentReceiptPDF } from "@/lib/treasuryPdf";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import styles from "@/components/treasury/treasury-ui.module.css";
import {
  Wallet,
  Receipt,
  Copy,
  Check,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Download,
} from "lucide-react";

function MemberFinanceContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<"dues" | "claims">(() =>
    searchParams.get("tab") === "claims" ? "claims" : "dues"
  );

  const [data, setData] = useState<MemberFinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [copiedBkash, setCopiedBkash] = useState(false);

  // Payment submission state
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("bKash");
  const [txnRef, setTxnRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payReceiptUrl, setPayReceiptUrl] = useState<string | null>(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Expense claim state
  const [competitions, setCompetitions] = useState<Array<{ id: string; name: string }>>([]);
  const [inventoryItems, setInventoryItems] = useState<Array<{ id: string; name: string }>>([]);
  const [boms, setBoms] = useState<Array<{ id: string; title: string; competition_id: string | null }>>([]);
  const [claimTitle, setClaimTitle] = useState("");
  const [claimCatId, setClaimCatId] = useState("");
  const [claimAmount, setClaimAmount] = useState("");
  const [claimCompId, setClaimCompId] = useState(() => searchParams.get("competitionId") || "");
  const [claimBomId, setClaimBomId] = useState(() => searchParams.get("bomId") || "");
  const [claimQty, setClaimQty] = useState("1");
  const [claimInvId, setClaimInvId] = useState("");
  const [claimReceiptRef, setClaimReceiptRef] = useState("");
  const [claimNotes, setClaimNotes] = useState("");
  const [claimReceiptData, setClaimReceiptData] = useState<string | null>(null);
  const [submittingClaim, setSubmittingClaim] = useState(false);

  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 4000);
  };

  const loadMine = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const res = await treasuryFetch<MemberFinanceSummary & { ok: true }>("/api/treasury/my");
      setData(res);
      if (res.unpaidInvoices.length > 0) {
        setSelectedInvoiceIds(res.unpaidInvoices.map((i) => i.id));
      } else {
        setSelectedInvoiceIds([]);
      }
      if (!claimCatId && res.claimableCategories.length > 0) {
        setClaimCatId(res.claimableCategories[0].id);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load your fee records.");
    } finally {
      setLoading(false);
    }
  }, [user, claimCatId]);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (!user) return;
    getDocs(collection(db, "competitions"))
      .then((s) => setCompetitions(s.docs.map((d) => ({ id: d.id, name: String(d.data().name || "Competition") }))))
      .catch(() => {});
    getDocs(collection(db, "inventory"))
      .then((s) => setInventoryItems(s.docs.map((d) => ({ id: d.id, name: String(d.data().name || "Part") }))))
      .catch(() => {});
    treasuryFetch<{ boms: Array<{ id: string; title: string; competition_id: string | null }> }>("/api/boms")
      .then((res) => setBoms(res.boms || []))
      .catch(() => {});
  }, [user]);

  const selectedTotal = useMemo(() => {
    if (!data) return 0;
    return data.unpaidInvoices
      .filter((i) => selectedInvoiceIds.includes(i.id))
      .reduce((sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)), 0);
  }, [data, selectedInvoiceIds]);

  const toggleInv = (id: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCopyBkash = () => {
    const num = data?.bkashNumber || "01902821018";
    navigator.clipboard.writeText(num);
    setCopiedBkash(true);
    setTimeout(() => setCopiedBkash(false), 2000);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (selectedInvoiceIds.length === 0) {
      setError("Select at least one unpaid fee to pay.");
      return;
    }
    if (payMethod === "bKash" && txnRef.trim().length < 4) {
      setError("Please enter your bKash Transaction ID.");
      return;
    }

    setSubmittingPay(true);
    try {
      await treasuryFetch("/api/treasury/my/pay", {
        method: "POST",
        body: JSON.stringify({
          invoiceIds: selectedInvoiceIds,
          amountBdt: selectedTotal,
          method: payMethod,
          txnRef: txnRef.trim() || null,
          notes: payNotes.trim() || null,
          receiptDataUrl: payReceiptUrl,
        }),
      });
      setTxnRef("");
      setPayNotes("");
      setPayReceiptUrl(null);
      flashToast("Payment submitted! Admin has been notified to verify your receipt.");
      await loadMine();
    } catch (err: any) {
      setError(err?.message || "Failed to submit payment.");
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!claimTitle.trim() || Number(claimAmount) <= 0 || !claimCatId) {
      setError("Enter a title, category, and positive amount.");
      return;
    }
    const comp = competitions.find((c) => c.id === claimCompId);
    const inv = inventoryItems.find((i) => i.id === claimInvId);
    const bomObj = boms.find((b) => b.id === claimBomId);

    setSubmittingClaim(true);
    try {
      await treasuryFetch("/api/treasury/claims", {
        method: "POST",
        body: JSON.stringify({
          title: claimTitle.trim(),
          categoryId: claimCatId,
          amountBdt: Number(claimAmount),
          competitionId: comp?.id || null,
          competitionName: comp?.name || null,
          bomId: bomObj?.id || null,
          bomTitle: bomObj?.title || searchParams.get("bomTitle") || null,
          partQuantity: Math.max(1, parseInt(claimQty, 10) || 1),
          fundingTarget: comp?.id ? "competition" : "lab",
          inventoryItemId: inv?.id || null,
          inventoryItemName: inv?.name || null,
          receiptRef: claimReceiptRef.trim() || null,
          notes: claimNotes.trim() || null,
          receiptDataUrl: claimReceiptData,
        }),
      });
      setClaimTitle("");
      setClaimAmount("");
      setClaimCompId("");
      setClaimBomId("");
      setClaimQty("1");
      setClaimInvId("");
      setClaimReceiptRef("");
      setClaimNotes("");
      setClaimReceiptData(null);
      flashToast("Expense claim submitted for review!");
      await loadMine();
    } catch (err: any) {
      setError(err?.message || "Failed to submit expense claim.");
    } finally {
      setSubmittingClaim(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.title}>My Fees &amp; Claims</h1>
          <p className={styles.subtitle}>
            View your lab dues, submit bKash/Cash payments, download PDF receipts, or claim hardware expenses.
          </p>
        </div>
        <div className={styles.tabBar}>
          <button type="button" className={`${styles.tabBtn} ${tab === "dues" ? styles.tabBtnActive : ""}`} onClick={() => setTab("dues")}>
            <Wallet size={15} /> Membership Dues
          </button>
          <button type="button" className={`${styles.tabBtn} ${tab === "claims" ? styles.tabBtnActive : ""}`} onClick={() => setTab("claims")}>
            <Receipt size={15} /> Expense Claims ({data?.claims.length || 0})
          </button>
        </div>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

      {loading && !data ? (
        <div className={styles.card}>
          <div className={styles.emptyState}>Loading your account...</div>
        </div>
      ) : tab === "dues" && data ? (
        <>
          {/* Role-Aware Top Balance Card */}
          {data.isExempt ? (
            <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
              <span className={styles.kpiLabel}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <ShieldCheck size={15} color="#065f46" /> Billing Status
                </span>
              </span>
              <span className={styles.kpiValue} style={{ color: "#065f46", fontSize: "1.45rem" }}>
                Fee-Exempt Staff Account
              </span>
              <span className={styles.kpiMeta}>
                You do not owe enrollment or monthly membership fees. Use <strong>Expense Claims</strong> to submit reimbursements.
              </span>
            </div>
          ) : (
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard} style={{ borderLeft: `4px solid ${data.totalDueBdt > 0 ? "#dc2626" : "#065f46"}` }}>
                <span className={styles.kpiLabel}>Total Outstanding Due</span>
                <span className={styles.kpiValue} style={{ color: data.totalDueBdt > 0 ? "#b91c1c" : "#065f46" }}>
                  {formatBdt(data.totalDueBdt)}
                </span>
                <span className={styles.kpiMeta}>
                  {data.totalDueBdt === 0 ? "You are completely caught up!" : `${data.unpaidInvoices.length} open invoice(s)`}
                </span>
              </div>

              <div className={styles.kpiCard} style={{ borderLeft: "4px solid #e2136f" }}>
                <span className={styles.kpiLabel}>bKash Send Money</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginTop: 2 }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontWeight: 800, fontSize: "1.35rem", color: "#27211d" }}>
                    {data.bkashNumber}
                  </span>
                  <button type="button" className={styles.secondaryBtn} style={{ padding: "0.3rem 0.65rem", fontSize: "0.76rem" }} onClick={handleCopyBkash}>
                    {copiedBkash ? <Check size={13} color="#065f46" /> : <Copy size={13} />}
                    {copiedBkash ? "Copied" : "Copy"}
                  </button>
                </div>
                <span className={styles.kpiMeta}>Paste your bKash Txn ID below after sending</span>
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1rem" }}>
            {/* Left: Pay Unpaid Invoices */}
            {!data.isExempt && (
              <div className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Submit Payment</h2>
                </div>
                {data.unpaidInvoices.length === 0 ? (
                  <div className={styles.emptyState}>
                    No unpaid fees right now. Thank you for staying current!
                  </div>
                ) : (
                  <form onSubmit={handleSubmitPayment} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                      <span className={styles.label}>Select Invoices to Pay</span>
                      {data.unpaidInvoices.map((inv) => {
                        const bal = Math.max(0, Number(inv.amount_due_bdt) - Number(inv.amount_paid_bdt));
                        const checked = selectedInvoiceIds.includes(inv.id);
                        return (
                          <label
                            key={inv.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "0.7rem 0.85rem",
                              borderRadius: 10,
                              border: `1px solid ${checked ? "#84243a" : "#dfd7cc"}`,
                              background: checked ? "#fdf2f4" : "#ffffff",
                              cursor: "pointer",
                            }}
                          >
                            <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                              <input type="checkbox" checked={checked} onChange={() => toggleInv(inv.id)} />
                              <span>
                                <strong style={{ display: "block", fontSize: "0.86rem" }}>{inv.title}</strong>
                                <span style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                                  {inv.billing_month ? formatMonthShort(inv.billing_month) : "One-Time"}
                                </span>
                              </span>
                            </span>
                            <strong style={{ fontFamily: "var(--font-mono)", color: "#84243a" }}>{formatBdt(bal)}</strong>
                          </label>
                        );
                      })}
                    </div>

                    <div className={styles.fieldGrid2}>
                      <div>
                        <label className={styles.label}>Method</label>
                        <select className={styles.select} value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                          <option value="bKash">bKash ({data.bkashNumber})</option>
                          <option value="Cash">Cash to Lab</option>
                        </select>
                      </div>
                      <div>
                        <label className={styles.label}>Total Selected</label>
                        <input readOnly className={styles.input} style={{ fontFamily: "var(--font-mono)", fontWeight: 800, background: "#faf8f4" }} value={formatBdt(selectedTotal)} />
                      </div>
                    </div>

                    {payMethod === "bKash" && (
                      <div>
                        <label className={styles.label}>bKash Transaction ID *</label>
                        <input
                          required
                          className={styles.input}
                          placeholder="e.g. BL9X2K..."
                          value={txnRef}
                          onChange={(e) => setTxnRef(e.target.value)}
                        />
                      </div>
                    )}

                    <div>
                      <label className={styles.label}>Note (Optional)</label>
                      <input
                        className={styles.input}
                        placeholder="Optional message for verification..."
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                      />
                    </div>

                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.55rem",
                        padding: "0.65rem 0.85rem",
                        borderRadius: 10,
                        border: "1px dashed #c8bca9",
                        background: "#faf8f4",
                        cursor: "pointer",
                        fontSize: "0.82rem",
                        color: "#5a524b",
                      }}
                    >
                      {payReceiptUrl ? (
                        <>
                          <CheckCircle2 size={15} color="#065f46" />
                          <span style={{ color: "#065f46", fontWeight: 700 }}>Screenshot attached</span>
                        </>
                      ) : (
                        <>
                          <Upload size={15} />
                          <span>Optional: upload bKash confirmation screenshot</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        style={{ display: "none" }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            setPayReceiptUrl(await compressReceiptFile(f));
                          } catch (err: any) {
                            setError(err?.message || "Invalid image");
                          }
                        }}
                      />
                    </label>

                    <button type="submit" className={styles.primaryBtn} disabled={submittingPay || selectedInvoiceIds.length === 0}>
                      {submittingPay ? "Submitting..." : `Submit ${formatBdt(selectedTotal)} for Verification`}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* Right: Verified Receipts & Pending Submissions */}
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Payment History &amp; Receipts</h2>
              </div>

              {data.submissions.filter((s) => s.status !== "verified").length > 0 && (
                <div style={{ marginBottom: "1rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  <div className={styles.label}>Submitted Requests</div>
                  {data.submissions.filter((s) => s.status !== "verified").map((s) => (
                    <div key={s.id} style={{ border: "1px solid #e5ded5", borderRadius: 10, padding: "0.65rem 0.85rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                      <div>
                        <strong style={{ fontSize: "0.85rem" }}>{s.method} • {formatBdt(s.amount_bdt)}</strong>
                        <div style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                          {new Date(s.created_at).toLocaleDateString()} • Ref: {s.txn_ref || "N/A"}
                          {s.review_note ? ` • ${s.review_note}` : ""}
                        </div>
                      </div>
                      <span className={`${styles.badge} ${s.status === "pending" ? styles.badgeGold : styles.badgeRed}`}>
                        {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {data.verifiedPayments.length === 0 ? (
                <div className={styles.emptyState}>No verified payment receipts yet.</div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th style={{ textAlign: "right" }}>Amount</th>
                        <th>Receipt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.verifiedPayments.map((vp) => (
                        <tr key={vp.id}>
                          <td>{new Date(vp.txn_date).toLocaleDateString()}</td>
                          <td>
                            <strong>{vp.title}</strong>
                            <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>{vp.method} • {vp.receipt_no}</div>
                          </td>
                          <td style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 800, color: "#065f46" }}>
                            {formatBdt(vp.amount_bdt)}
                          </td>
                          <td>
                            <button type="button" className={styles.secondaryBtn} style={{ padding: "0.3rem 0.6rem", fontSize: "0.74rem" }} onClick={() => generatePaymentReceiptPDF(vp)}>
                              <Download size={12} /> PDF
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Expense Claims Tab — Comfortable 2-column layout (no cramped 3-line selects!) */
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: "1rem" }}>
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h2 className={styles.cardTitle}>Submit Expense Claim</h2>
                <p className={styles.subtitle} style={{ marginTop: 2 }}>
                  Request reimbursement for approved lab hardware, sensors, or competition costs.
                </p>
              </div>
            </div>
            <form onSubmit={handleSubmitClaim} style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              <div>
                <label className={styles.label}>Expense / Purchase Title *</label>
                <input
                  required
                  className={styles.input}
                  placeholder="e.g. 3x N20 Micro Gear Motors + LiPo Charger"
                  value={claimTitle}
                  onChange={(e) => setClaimTitle(e.target.value)}
                />
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Expense Category *</label>
                  <select className={styles.select} value={claimCatId} onChange={(e) => setClaimCatId(e.target.value)}>
                    {(data?.claimableCategories || []).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Total Amount (BDT) *</label>
                  <input
                    required
                    type="number"
                    min={1}
                    step="0.01"
                    className={styles.input}
                    style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}
                    placeholder="e.g. 1450"
                    value={claimAmount}
                    onChange={(e) => setClaimAmount(e.target.value)}
                  />
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Linked Project BOM (Optional)</label>
                  <select className={styles.select} value={claimBomId} onChange={(e) => {
                    setClaimBomId(e.target.value);
                    const b = boms.find((x) => x.id === e.target.value);
                    if (b?.competition_id && !claimCompId) setClaimCompId(b.competition_id);
                  }}>
                    <option value="">None</option>
                    {boms.map((b) => (
                      <option key={b.id} value={b.id}>{b.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Quantity</label>
                  <input
                    type="number"
                    min={1}
                    className={styles.input}
                    value={claimQty}
                    onChange={(e) => setClaimQty(e.target.value)}
                  />
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Linked Competition (Optional)</label>
                  <select className={styles.select} value={claimCompId} onChange={(e) => setClaimCompId(e.target.value)}>
                    <option value="">General Lab</option>
                    {competitions.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Linked Lab Part (Optional)</label>
                  <select className={styles.select} value={claimInvId} onChange={(e) => setClaimInvId(e.target.value)}>
                    <option value="">New Part / Not in Store</option>
                    {inventoryItems.map((i) => (
                      <option key={i.id} value={i.id}>{i.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={styles.label}>Invoice / Vendor Reference (Optional)</label>
                <input
                  className={styles.input}
                  placeholder="Shop memo number or link"
                  value={claimReceiptRef}
                  onChange={(e) => setClaimReceiptRef(e.target.value)}
                />
              </div>

              <div>
                <label className={styles.label}>Notes / Unit Breakdown</label>
                <textarea
                  className={styles.textarea}
                  placeholder="Supplier name, item breakdown..."
                  value={claimNotes}
                  onChange={(e) => setClaimNotes(e.target.value)}
                />
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  padding: "0.65rem 0.85rem",
                  borderRadius: 10,
                  border: "1px dashed #c8bca9",
                  background: "#faf8f4",
                  cursor: "pointer",
                  fontSize: "0.82rem",
                  color: "#5a524b",
                }}
              >
                {claimReceiptData ? (
                  <>
                    <CheckCircle2 size={15} color="#065f46" />
                    <span style={{ color: "#065f46", fontWeight: 700 }}>Receipt photo attached</span>
                  </>
                ) : (
                  <>
                    <Upload size={15} />
                    <span>Upload receipt / cash memo photo</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setClaimReceiptData(await compressReceiptFile(f));
                    } catch (err: any) {
                      setError(err?.message || "Invalid image");
                    }
                  }}
                />
              </label>

              <button type="submit" className={styles.primaryBtn} disabled={submittingClaim}>
                {submittingClaim ? "Submitting..." : "Submit Expense Claim"}
              </button>
            </form>
          </div>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>My Submitted Claims</h2>
            </div>
            {(data?.claims || []).length === 0 ? (
              <div className={styles.emptyState}>You have not submitted any expense claims yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {(data?.claims || []).map((cl) => (
                  <div key={cl.id} style={{ border: "1px solid #e5ded5", borderRadius: 12, padding: "0.85rem 1rem", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
                    <div>
                      <strong style={{ fontSize: "0.9rem" }}>{cl.title}</strong>
                      <div style={{ fontSize: "0.76rem", color: "#6f665e", marginTop: 2 }}>
                        {cl.category_name} • {new Date(cl.created_at).toLocaleDateString()}
                      </div>
                      {cl.review_note && (
                        <div style={{ fontSize: "0.76rem", color: "#5a524b", marginTop: 3 }}>
                          Admin note: {cl.review_note}
                        </div>
                      )}
                      {cl.receipt_signed_url && (
                        <button type="button" className={styles.secondaryBtn} style={{ marginTop: 6, padding: "0.22rem 0.52rem", fontSize: "0.72rem" }} onClick={() => setReceiptView({ url: cl.receipt_signed_url!, title: cl.title })}>
                          View Receipt
                        </button>
                      )}
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontFamily: "var(--font-mono)", fontWeight: 800, color: "#84243a" }}>
                        {formatBdt(cl.amount_bdt)}
                      </div>
                      <span
                        className={`${styles.badge} ${
                          cl.status === "approved"
                            ? styles.badgeGreen
                            : cl.status === "rejected"
                            ? styles.badgeRed
                            : styles.badgeGold
                        }`}
                        style={{ marginTop: 4 }}
                      >
                        {cl.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />
    </div>
  );
}

export default function FinancePage() {
  return (
    <Suspense fallback={<div className={styles.emptyState}>Loading My Fees &amp; Claims...</div>}>
      <MemberFinanceContent />
    </Suspense>
  );
}
