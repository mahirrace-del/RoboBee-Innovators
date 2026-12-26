"use client";

import { useState, useEffect, useMemo } from "react";
import { X, Upload, CheckCircle2 } from "lucide-react";
import styles from "./treasury-ui.module.css";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import {
  formatBdt,
  type BillingMatrixRow,
  type PaymentMethod,
  type TreasuryAccount,
} from "@/lib/treasuryTypes";

export function CollectFeeDrawer({
  open,
  onClose,
  members,
  accounts,
  initialMemberUid,
  initialInvoiceIds = [],
  onCollected,
}: {
  open: boolean;
  onClose: () => void;
  members: BillingMatrixRow[];
  accounts: TreasuryAccount[];
  initialMemberUid?: string;
  initialInvoiceIds?: string[];
  onCollected: () => void;
}) {
  const [memberUid, setMemberUid] = useState(initialMemberUid || "");
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>(initialInvoiceIds);
  const [useAdHoc, setUseAdHoc] = useState(false);
  const [adHocType, setAdHocType] = useState<"workshop" | "competition" | "kit" | "monthly" | "other">("workshop");
  const [adHocTitle, setAdHocTitle] = useState("");
  const [amountOverride, setAmountOverride] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [accountId, setAccountId] = useState("");
  const [txnRef, setTxnRef] = useState("");
  const [txnDate, setTxnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    const targetUid = initialMemberUid || members.find((m) => m.role !== "admin")?.uid || members[0]?.uid || "";
    setMemberUid(targetUid);
    setSelectedInvoiceIds(initialInvoiceIds);
    setUseAdHoc(false);
    setAmountOverride("");
    setTxnRef("");
    setNotes("");
    setReceiptDataUrl(null);
  }, [open, initialMemberUid, initialInvoiceIds, members]);

  // Match wallet to selected method
  useEffect(() => {
    if (accounts.length === 0) return;
    const target =
      method === "bKash"
        ? accounts.find((a) => a.account_type === "mobile_money")
        : method === "Bank"
        ? accounts.find((a) => a.account_type === "bank")
        : accounts.find((a) => a.account_type === "cash");
    setAccountId(target?.id || accounts[0].id);
  }, [method, accounts]);

  const activeMember = useMemo(
    () => members.find((m) => m.uid === memberUid) || null,
    [members, memberUid]
  );

  const unpaidInvoices = useMemo(
    () =>
      (activeMember?.allInvoices || []).filter(
        (i) => i.status === "unpaid" || i.status === "partial" || i.status === "pending_verification"
      ),
    [activeMember]
  );

  useEffect(() => {
    if (open && !useAdHoc && initialInvoiceIds.length === 0 && unpaidInvoices.length > 0 && selectedInvoiceIds.length === 0) {
      setSelectedInvoiceIds([unpaidInvoices[0].id]);
    }
  }, [open, useAdHoc, unpaidInvoices, initialInvoiceIds.length, selectedInvoiceIds.length]);

  const computedTotal = useMemo(() => {
    if (useAdHoc) return Number(amountOverride || 0);
    return unpaidInvoices
      .filter((i) => selectedInvoiceIds.includes(i.id))
      .reduce((sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)), 0);
  }, [useAdHoc, amountOverride, unpaidInvoices, selectedInvoiceIds]);

  if (!open) return null;

  const toggleInvoice = (id: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressReceiptFile(file);
      setReceiptDataUrl(dataUrl);
    } catch (err: any) {
      setError(err?.message || "Invalid image.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!memberUid) {
      setError("Please select a member.");
      return;
    }
    const finalAmt = Number(amountOverride || computedTotal);
    if (!Number.isFinite(finalAmt) || finalAmt <= 0) {
      setError("Enter a valid positive BDT amount.");
      return;
    }
    if (!useAdHoc && selectedInvoiceIds.length === 0) {
      setError("Select at least one unpaid invoice or switch to Custom Fee.");
      return;
    }
    if (useAdHoc && !adHocTitle.trim()) {
      setError("Enter a title for the custom fee.");
      return;
    }

    setSaving(true);
    try {
      await treasuryFetch("/api/treasury/billing-matrix", {
        method: "POST",
        body: JSON.stringify({
          action: "record_payment",
          memberUid,
          memberName: activeMember?.name,
          memberEmail: activeMember?.email,
          invoiceIds: useAdHoc ? [] : selectedInvoiceIds,
          adHocType: useAdHoc ? adHocType : undefined,
          adHocTitle: useAdHoc ? adHocTitle.trim() : undefined,
          amountBdt: finalAmt,
          method,
          accountId,
          txnRef: txnRef.trim() || null,
          txnDate: `${txnDate}T12:00:00.000Z`,
          notes: notes.trim() || null,
          receiptDataUrl,
        }),
      });
      onCollected();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to record fee collection.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.drawerOverlay} onClick={onClose} role="dialog" aria-modal="true">
      <form
        className={styles.drawerPanel}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.drawerTitle}>Collect Member Fee</h2>
            <p className={styles.drawerSubtitle}>
              Marks invoices paid, posts to the wallet ledger, and notifies the member.
            </p>
          </div>
          <button type="button" className={styles.closeIconBtn} onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className={styles.drawerBody}>
          {error && (
            <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>
          )}

          <div>
            <label className={styles.label}>Member *</label>
            <select
              className={styles.select}
              value={memberUid}
              onChange={(e) => {
                setMemberUid(e.target.value);
                setSelectedInvoiceIds([]);
              }}
            >
              {members.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.name} {m.memberCode ? `(${m.memberCode})` : ""} — {m.totalDueBdt > 0 ? `Due ${formatBdt(m.totalDueBdt)}` : m.feeProfile.billing_status === "exempt" ? "Exempt" : "Clear"}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.tabBar} style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr" }}>
            <button
              type="button"
              className={`${styles.tabBtn} ${!useAdHoc ? styles.tabBtnActive : ""}`}
              style={{ justifyContent: "center" }}
              onClick={() => setUseAdHoc(false)}
            >
              Open Invoices ({unpaidInvoices.length})
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${useAdHoc ? styles.tabBtnActive : ""}`}
              style={{ justifyContent: "center" }}
              onClick={() => setUseAdHoc(true)}
            >
              Custom Fee / Kit
            </button>
          </div>

          {!useAdHoc ? (
            unpaidInvoices.length === 0 ? (
              <div className={styles.noticeBanner}>
                <span>No open invoices for {activeMember?.name}. Switch to <strong>Custom Fee / Kit</strong> to record an extra payment.</span>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {unpaidInvoices.map((inv) => {
                  const balance = Math.max(0, Number(inv.amount_due_bdt) - Number(inv.amount_paid_bdt));
                  const checked = selectedInvoiceIds.includes(inv.id);
                  return (
                    <label
                      key={inv.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        padding: "0.7rem 0.85rem",
                        borderRadius: 10,
                        border: `1px solid ${checked ? "#84243a" : "#dfd7cc"}`,
                        background: checked ? "#fdf2f4" : "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleInvoice(inv.id)}
                        />
                        <span>
                          <strong style={{ fontSize: "0.86rem", display: "block" }}>{inv.title}</strong>
                          <span style={{ fontSize: "0.74rem", color: "#6f665e", textTransform: "capitalize" }}>
                            {inv.status.replace("_", " ")}
                          </span>
                        </span>
                      </span>
                      <span style={{ fontFamily: "var(--font-mono)", fontWeight: 800, color: "#84243a" }}>
                        {formatBdt(balance)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )
          ) : (
            <div className={styles.fieldGrid2}>
              <div>
                <label className={styles.label}>Fee Type</label>
                <select
                  className={styles.select}
                  value={adHocType}
                  onChange={(e) => setAdHocType(e.target.value as any)}
                >
                  <option value="workshop">Workshop Fee</option>
                  <option value="competition">Competition Fee</option>
                  <option value="kit">Hardware Kit</option>
                  <option value="monthly">Monthly Fee</option>
                  <option value="other">Other Fee</option>
                </select>
              </div>
              <div>
                <label className={styles.label}>Fee Title *</label>
                <input
                  type="text"
                  className={styles.input}
                  placeholder="e.g. Starter Arduino Kit"
                  value={adHocTitle}
                  onChange={(e) => setAdHocTitle(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className={styles.fieldGrid2}>
            <div>
              <label className={styles.label}>Amount Received (BDT) *</label>
              <input
                type="number"
                min={1}
                step="0.01"
                className={styles.input}
                style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}
                placeholder={computedTotal > 0 ? String(computedTotal) : "e.g. 1000"}
                value={amountOverride}
                onChange={(e) => setAmountOverride(e.target.value)}
              />
            </div>
            <div>
              <label className={styles.label}>Payment Date</label>
              <input
                type="date"
                className={styles.input}
                value={txnDate}
                onChange={(e) => setTxnDate(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.fieldGrid2}>
            <div>
              <label className={styles.label}>Payment Method</label>
              <select
                className={styles.select}
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              >
                <option value="Cash">Cash</option>
                <option value="bKash">bKash (01902821018)</option>
                <option value="Bank">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className={styles.label}>Deposit Wallet</label>
              <select
                className={styles.select}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={styles.label}>bKash Txn ID / Receipt Reference</label>
            <input
              type="text"
              className={styles.input}
              placeholder={method === "bKash" ? "e.g. BL98XYZ123" : "Optional note / ref"}
              value={txnRef}
              onChange={(e) => setTxnRef(e.target.value)}
            />
          </div>

          <div>
            <label className={styles.label}>Notes</label>
            <input
              type="text"
              className={styles.input}
              placeholder="Optional payment note..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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
            {receiptDataUrl ? (
              <>
                <CheckCircle2 size={15} color="#065f46" />
                <span style={{ color: "#065f46", fontWeight: 700 }}>Screenshot attached</span>
              </>
            ) : (
              <>
                <Upload size={15} />
                <span>Optional: attach bKash/cash receipt screenshot</span>
              </>
            )}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleReceiptChange}
              style={{ display: "none" }}
            />
          </label>
        </div>

        <div className={styles.drawerFooter}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={styles.primaryBtn} disabled={saving}>
            {saving
              ? "Recording..."
              : `Confirm ${formatBdt(Number(amountOverride || computedTotal))}`}
          </button>
        </div>
      </form>
    </div>
  );
}
