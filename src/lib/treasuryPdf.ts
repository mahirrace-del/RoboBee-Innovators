"use client";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { LedgerTransaction, TreasuryAccount } from "@/lib/treasuryTypes";
import {
  EXPENSE_CATEGORY_LABELS,
  type CompetitionContribution,
  type CompetitionExpense,
  type CompetitionLedger,
  type CompetitionSettlement,
} from "@/lib/competitionTypes";

const MAROON: [number, number, number] = [107, 15, 36];
const GOLD: [number, number, number] = [156, 111, 24];
const INK: [number, number, number] = [39, 33, 29];
const MUTED: [number, number, number] = [111, 102, 94];

function formatMoney(n: number): string {
  return `BDT ${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function generatePaymentReceiptPDF(txn: LedgerTransaction): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
  const w = doc.internal.pageSize.getWidth();
  const margin = 12;

  // Brand top bar
  doc.setFillColor(...MAROON);
  doc.rect(0, 0, w, 24, "F");
  doc.setFillColor(...GOLD);
  doc.rect(0, 24, w, 2, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("ROBOBEE INNOVATORS", margin, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text("Maker Lab & Robotics Academy • Narayanganj", margin, 17);
  doc.text("PAYMENT RECEIPT", w - margin, 11, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.text(txn.receipt_no || txn.id.slice(0, 8).toUpperCase(), w - margin, 17, { align: "right" });

  let y = 36;
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Received From:", margin, y);
  doc.setFont("helvetica", "normal");
  doc.text(txn.member_name || "RoboBee Member", margin + 30, y);

  doc.setFont("helvetica", "bold");
  doc.text("Date:", w - margin - 42, y);
  doc.setFont("helvetica", "normal");
  doc.text(new Date(txn.txn_date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }), w - margin, y, { align: "right" });

  y += 7;
  doc.setFont("helvetica", "bold");
  doc.text("Method:", margin, y);
  doc.setFont("helvetica", "normal");
  doc.text(`${txn.method}${txn.txn_ref ? ` (Ref: ${txn.txn_ref})` : ""}`, margin + 30, y);

  y += 7;
  doc.setFont("helvetica", "bold");
  doc.text("Status:", margin, y);
  doc.setTextColor(6, 95, 70);
  doc.text(txn.status === "posted" ? "VERIFIED & POSTED" : "VOIDED", margin + 30, y);

  y += 10;
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Description", "Category", "Amount"]],
    body: [
      [txn.title, txn.category_name || "Membership Fee", formatMoney(txn.amount_bdt)],
    ],
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 9 },
    bodyStyles: { textColor: INK, fontSize: 9 },
    columnStyles: { 2: { halign: "right", fontStyle: "bold" } },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || y + 20;
  doc.setFillColor(247, 245, 241);
  doc.rect(margin, finalY + 6, w - margin * 2, 14, "F");
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("TOTAL PAID", margin + 4, finalY + 15);
  doc.setTextColor(...MAROON);
  doc.text(formatMoney(txn.amount_bdt), w - margin - 4, finalY + 15, { align: "right" });

  doc.setTextColor(...MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(`Verified by: ${txn.approved_by_name || txn.created_by_name || "Admin"}`, margin, finalY + 30);
  doc.text("75 North Chashara, Narayanganj • +880 1902-821018", margin, finalY + 36);
  doc.text("Dream. Invent. Experiment. Inspire.", margin, finalY + 42);

  doc.save(`RoboBee_Receipt_${(txn.receipt_no || txn.id.slice(0, 8)).replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`);
}

export function generateMonthlyStatementPDF(params: {
  periodLabel: string;
  accounts: TreasuryAccount[];
  transactions: LedgerTransaction[];
  includeConfidential?: boolean;
}): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;
  const visibleTxns = params.includeConfidential
    ? params.transactions
    : params.transactions.filter((t) => !t.is_founder_confidential);

  doc.setFillColor(...MAROON);
  doc.rect(0, 0, w, 26, "F");
  doc.setFillColor(...GOLD);
  doc.rect(0, 26, w, 2, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("ROBOBEE INNOVATORS", margin, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(`Treasury Statement — ${params.periodLabel}`, margin, 19);
  doc.text(`Generated ${new Date().toLocaleDateString("en-GB")}`, w - margin, 19, { align: "right" });

  const posted = visibleTxns.filter((t) => t.status === "posted");
  const totalIn = posted.filter((t) => t.direction === "income").reduce((s, t) => s + Number(t.amount_bdt), 0);
  const totalOut = posted.filter((t) => t.direction === "expense").reduce((s, t) => s + Number(t.amount_bdt), 0);
  const net = totalIn - totalOut;

  autoTable(doc, {
    startY: 36,
    margin: { left: margin, right: margin },
    head: [["Wallet / Account", "Account No.", "Current Balance"]],
    body: [
      ...params.accounts.map((a) => [
        a.name,
        a.account_number || "—",
        formatMoney(Number(a.current_balance_bdt ?? a.opening_balance_bdt ?? 0)),
      ]),
      ["Period Inflow / Outflow / Net", `${formatMoney(totalIn)} in / ${formatMoney(totalOut)} out`, formatMoney(net)],
    ],
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 9 },
    bodyStyles: { textColor: INK, fontSize: 9 },
    columnStyles: { 2: { halign: "right", fontStyle: "bold" } },
  });

  const nextY = ((doc as any).lastAutoTable?.finalY || 72) + 8;
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`Ledger Transactions (${visibleTxns.length})`, margin, nextY);

  autoTable(doc, {
    startY: nextY + 4,
    margin: { left: margin, right: margin },
    head: [["Date", "Receipt", "Title", "Category", "Account", "Type", "Amount"]],
    body: visibleTxns.map((t) => [
      new Date(t.txn_date).toLocaleDateString("en-GB"),
      t.receipt_no || "—",
      t.title,
      t.category_name || (t.direction === "transfer" ? "Transfer" : "—"),
      t.account_name || "—",
      t.status === "voided" ? "VOIDED" : t.direction.toUpperCase(),
      `${t.direction === "expense" ? "-" : t.direction === "income" ? "+" : ""}${formatMoney(t.amount_bdt)}`,
    ]),
    theme: "striped",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 8 },
    bodyStyles: { textColor: INK, fontSize: 7.5 },
    columnStyles: { 6: { halign: "right", fontStyle: "bold" } },
  });

  doc.save(`RoboBee_Treasury_Statement_${params.periodLabel.replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`);
}

export function generateCompetitionStatementPDF(params: {
  ledger: CompetitionLedger;
  contributions: CompetitionContribution[];
  expenses: CompetitionExpense[];
  settlements: CompetitionSettlement[];
}): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFillColor(...MAROON);
  doc.rect(0, 0, w, 28, "F");
  doc.setFillColor(...GOLD);
  doc.rect(0, 28, w, 2, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("ROBOBEE INNOVATORS", margin, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(`Competition Financial Statement — ${params.ledger.title}`, margin, 18);
  doc.setFontSize(8.5);
  doc.text(`Status: ${params.ledger.status.toUpperCase()} • FY ${params.ledger.fiscal_year}`, margin, 23);
  doc.text(`Generated ${new Date().toLocaleDateString("en-GB")}`, w - margin, 18, { align: "right" });

  const totalCollected = params.contributions.reduce((s, c) => s + Number(c.amount_paid_bdt || 0), 0);
  const postedExpenses = params.expenses.filter((e) => e.status === "posted");
  const totalSpent = postedExpenses.reduce((s, e) => s + Number(e.amount_bdt || 0), 0);
  const netBalance = totalCollected - totalSpent;

  const regPool = params.contributions
    .filter((c) => c.status === "verified")
    .reduce((s, c) => s + Number(c.participation_fee_bdt || 0), 0);
  const partsPool = params.contributions
    .filter((c) => c.status === "verified")
    .reduce((s, c) => s + Number(c.parts_fee_bdt || 0), 0);

  autoTable(doc, {
    startY: 36,
    margin: { left: margin, right: margin },
    head: [["Metric", "Amount (BDT)", "Notes"]],
    body: [
      ["Total Collected (Event Pool)", formatMoney(totalCollected), `Verified Reg Pool: ${formatMoney(regPool)} | Parts Pool: ${formatMoney(partsPool)}`],
      ["Total Competition Expenses", formatMoney(totalSpent), `${postedExpenses.length} posted expense record(s)`],
      [netBalance >= 0 ? "Net Surplus Remaining" : "Net Deficit", formatMoney(Math.abs(netBalance)), params.ledger.status === "settled" ? "Settled & locked" : "Isolated active pool (not yet in Main Treasury)"],
    ],
    theme: "grid",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 9 },
    bodyStyles: { textColor: INK, fontSize: 9 },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
  });

  let y = ((doc as any).lastAutoTable?.finalY || 72) + 8;

  if (params.settlements.length > 0) {
    const latest = params.settlements[0];
    doc.setTextColor(...INK);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text("Settlement Summary", margin, y);
    autoTable(doc, {
      startY: y + 3,
      margin: { left: margin, right: margin },
      head: [["Type", "Wallet", "Voucher", "Amount", "Settled By"]],
      body: params.settlements.map((s) => [
        s.settlement_type.replace("_", " ").toUpperCase(),
        s.wallet_name || "—",
        s.receipt_no || "—",
        formatMoney(s.net_amount_bdt),
        `${s.settled_by_name} (${new Date(s.created_at).toLocaleDateString("en-GB")})`,
      ]),
      theme: "grid",
      headStyles: { fillColor: GOLD, textColor: 255, fontSize: 8.5 },
      bodyStyles: { textColor: INK, fontSize: 8.5 },
    });
    y = ((doc as any).lastAutoTable?.finalY || y + 18) + 8;
    void latest;
  }

  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`Participant Contributions (${params.contributions.length})`, margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    head: [["Participant", "Type", "Category", "Reg", "Parts", "Adj.", "Due", "Paid", "Status"]],
    body: params.contributions.map((c) => [
      c.participant_name,
      c.participant_type,
      c.segment_name || "General",
      String(Number(c.participation_fee_bdt || 0)),
      String(Number(c.parts_fee_bdt || 0)),
      String(Number(c.custom_adjustment_bdt || 0)),
      String(Number(c.total_due_bdt || 0)),
      String(Number(c.amount_paid_bdt || 0)),
      c.status.replace("_", " "),
    ]),
    theme: "striped",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 7.5 },
    bodyStyles: { textColor: INK, fontSize: 7.2 },
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 25) + 8;
  doc.setTextColor(...INK);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`Competition Expenses (${params.expenses.length})`, margin, y);

  autoTable(doc, {
    startY: y + 3,
    margin: { left: margin, right: margin },
    head: [["Date", "Category", "Item / Description", "Vendor", "Via", "Status", "Amount"]],
    body: params.expenses.map((e) => [
      new Date(e.spent_date).toLocaleDateString("en-GB"),
      EXPENSE_CATEGORY_LABELS[e.category] || e.category,
      e.title,
      e.vendor || "—",
      e.paid_via,
      e.status.toUpperCase(),
      formatMoney(e.amount_bdt),
    ]),
    theme: "striped",
    headStyles: { fillColor: MAROON, textColor: 255, fontSize: 7.8 },
    bodyStyles: { textColor: INK, fontSize: 7.5 },
    columnStyles: { 6: { halign: "right", fontStyle: "bold" } },
  });

  const slug = params.ledger.title.replace(/[^a-zA-Z0-9-_]/g, "_").slice(0, 48);
  doc.save(`RoboBee_Competition_Statement_${slug}.pdf`);
}
