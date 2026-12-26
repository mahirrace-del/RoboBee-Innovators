"use client";

import { useState, useEffect } from "react";
import { X, Upload, CheckCircle2 } from "lucide-react";
import styles from "./treasury-ui.module.css";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import type { LedgerDirection, TreasuryAccount, TreasuryCategory } from "@/lib/treasuryTypes";

interface CompetitionOption {
  id: string;
  name: string;
}

export function RecordTransactionDrawer({
  open,
  onClose,
  accounts,
  categories,
  competitions = [],
  defaultDirection = "expense",
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  accounts: TreasuryAccount[];
  categories: TreasuryCategory[];
  competitions?: CompetitionOption[];
  defaultDirection?: LedgerDirection;
  onSaved: () => void;
}) {
  const [direction, setDirection] = useState<LedgerDirection>(defaultDirection);
  const [title, setTitle] = useState("");
  const [amountBdt, setAmountBdt] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [txnRef, setTxnRef] = useState("");
  const [txnDate, setTxnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [competitionId, setCompetitionId] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setDirection(defaultDirection);
    setError("");
    if (accounts.length > 0 && !accountId) {
      setAccountId(accounts[0].id);
    }
    if (accounts.length > 1 && !toAccountId) {
      setToAccountId(accounts[1].id);
    }
  }, [open, defaultDirection, accounts, accountId, toAccountId]);

  const filteredCategories = categories.filter((c) => c.direction === direction);

  useEffect(() => {
    if (direction === "transfer") return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id || "");
    }
  }, [direction, filteredCategories, categoryId]);

  if (!open) return null;

  const handleReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressReceiptFile(file);
      setReceiptDataUrl(dataUrl);
      setError("");
    } catch (err: any) {
      setError(err?.message || "Could not load receipt image.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const amt = Number(amountBdt);
    if (!title.trim()) {
      setError("Please enter a clear title or description.");
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Amount must be greater than 0 BDT.");
      return;
    }
    if (direction === "transfer" && (!toAccountId || toAccountId === accountId)) {
      setError("Pick two different wallets for a transfer.");
      return;
    }

    const chosenAcc = accounts.find((a) => a.id === accountId);
    const chosenComp = competitions.find((c) => c.id === competitionId);
    const method =
      chosenAcc?.account_type === "mobile_money"
        ? "bKash"
        : chosenAcc?.account_type === "bank"
        ? "Bank"
        : "Cash";

    setSaving(true);
    try {
      await treasuryFetch("/api/treasury/ledger", {
        method: "POST",
        body: JSON.stringify({
          direction,
          title: title.trim(),
          amountBdt: amt,
          accountId,
          toAccountId: direction === "transfer" ? toAccountId : null,
          categoryId: direction === "transfer" ? null : categoryId,
          method,
          txnRef: txnRef.trim() || null,
          txnDate: `${txnDate}T12:00:00.000Z`,
          competitionId: chosenComp?.id || null,
          competitionName: chosenComp?.name || null,
          notes: notes.trim() || null,
          receiptDataUrl,
        }),
      });
      setTitle("");
      setAmountBdt("");
      setTxnRef("");
      setCompetitionId("");
      setNotes("");
      setReceiptDataUrl(null);
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to save transaction.");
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
            <h2 className={styles.drawerTitle}>Record Treasury Entry</h2>
            <p className={styles.drawerSubtitle}>
              Posts directly to the immutable ledger with wallet balance &amp; audit trail.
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
            <span className={styles.label}>Entry Type</span>
            <div className={styles.tabBar} style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr 1fr 1fr" }}>
              <button
                type="button"
                className={`${styles.tabBtn} ${direction === "expense" ? styles.tabBtnActive : ""}`}
                style={{ justifyContent: "center" }}
                onClick={() => setDirection("expense")}
              >
                Expense (-)
              </button>
              <button
                type="button"
                className={`${styles.tabBtn} ${direction === "income" ? styles.tabBtnActive : ""}`}
                style={{ justifyContent: "center" }}
                onClick={() => setDirection("income")}
              >
                Income (+)
              </button>
              <button
                type="button"
                className={`${styles.tabBtn} ${direction === "transfer" ? styles.tabBtnActive : ""}`}
                style={{ justifyContent: "center" }}
                onClick={() => setDirection("transfer")}
              >
                Transfer
              </button>
            </div>
          </div>

          <div>
            <label className={styles.label}>Title / Description *</label>
            <input
              type="text"
              required
              className={styles.input}
              placeholder={
                direction === "income"
                  ? "e.g. Heritage School Workshop Fee or Sponsorship"
                  : direction === "transfer"
                  ? "e.g. Withdraw bKash to Lab Cash Box"
                  : "e.g. 5x ESP32 DevKit + PLA+ Filament Spool"
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className={styles.fieldGrid2}>
            <div>
              <label className={styles.label}>Amount (BDT) *</label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                className={styles.input}
                style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}
                placeholder="e.g. 1200"
                value={amountBdt}
                onChange={(e) => setAmountBdt(e.target.value)}
              />
            </div>
            <div>
              <label className={styles.label}>Date *</label>
              <input
                type="date"
                required
                className={styles.input}
                value={txnDate}
                onChange={(e) => setTxnDate(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.fieldGrid2}>
            <div>
              <label className={styles.label}>
                {direction === "transfer" ? "From Wallet *" : "Wallet / Account *"}
              </label>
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

            {direction === "transfer" ? (
              <div>
                <label className={styles.label}>To Wallet *</label>
                <select
                  className={styles.select}
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className={styles.label}>Category *</label>
                <select
                  className={styles.select}
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className={styles.fieldGrid2}>
            <div>
              <label className={styles.label}>Reference / bKash Txn ID</label>
              <input
                type="text"
                className={styles.input}
                placeholder="Optional memo or Txn ID"
                value={txnRef}
                onChange={(e) => setTxnRef(e.target.value)}
              />
            </div>
            <div>
              <label className={styles.label}>Linked Competition</label>
              <select
                className={styles.select}
                value={competitionId}
                onChange={(e) => setCompetitionId(e.target.value)}
              >
                <option value="">General Lab Pool</option>
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={styles.label}>Notes / Vendor Details</label>
            <textarea
              className={styles.textarea}
              placeholder="Optional invoice details, shop name, or breakdown..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div>
            <label className={styles.label}>Receipt Photo (Stored in Private Storage)</label>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.6rem",
                padding: "0.75rem 0.9rem",
                borderRadius: 10,
                border: "1px dashed #c8bca9",
                background: "#faf8f4",
                cursor: "pointer",
                fontSize: "0.84rem",
                color: "#5a524b",
              }}
            >
              {receiptDataUrl ? (
                <>
                  <CheckCircle2 size={16} color="#065f46" />
                  <span style={{ color: "#065f46", fontWeight: 700 }}>Receipt attached (click to replace)</span>
                </>
              ) : (
                <>
                  <Upload size={16} />
                  <span>Upload JPEG, PNG, or WebP receipt</span>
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
        </div>

        <div className={styles.drawerFooter}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={styles.primaryBtn} disabled={saving}>
            {saving ? "Posting..." : direction === "transfer" ? "Post Transfer" : "Post Entry to Ledger"}
          </button>
        </div>
      </form>
    </div>
  );
}
