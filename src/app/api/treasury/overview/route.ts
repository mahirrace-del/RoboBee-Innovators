import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  getCurrentMonthKey,
  getFiscalYearsState,
  getRecentMonths,
  getYearMonths,
  isFounderIdentity,
  requireAdminOrPerm,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import { formatMonthShort } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_finance");
    const isFounder = isFounderIdentity(caller.email, caller.uid);
    assertSupabaseServiceRole();

    const yearParam = (req.nextUrl.searchParams.get("year") || "").trim().toLowerCase();
    const [{ fiscalYears, activeYear }, { accounts, categories }, txnsRes, unpaidRes, pendingSubRes, pendingClaimRes] =
      await Promise.all([
        getFiscalYearsState(),
        getAccountsAndCategories(),
        supabaseAdmin
          .from("ledger_transactions")
          .select("*")
          .order("txn_date", { ascending: false }),
        supabaseAdmin
          .from("member_invoices")
          .select("id, member_uid, invoice_type, fiscal_year, amount_due_bdt, amount_paid_bdt, status")
          .in("status", ["unpaid", "partial"]),
        supabaseAdmin
          .from("payment_submissions")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabaseAdmin
          .from("expense_claims")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
      ]);

    if (txnsRes.error) throw txnsRes.error;
    if (unpaidRes.error) throw unpaidRes.error;

    const selectedYear: number | "all" =
      yearParam === "all"
        ? "all"
        : /^\d{4}$/.test(yearParam)
        ? Number(yearParam)
        : activeYear;

    const fyRow =
      selectedYear !== "all"
        ? fiscalYears.find((f) => f.year === selectedYear) || null
        : null;

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const allTxns = (txnsRes.data || []).map((t) => ({
      ...t,
      fiscal_year: Number(t.fiscal_year || String(t.txn_date || "").slice(0, 4) || activeYear),
    }));

    const scopedTxns =
      selectedYear === "all"
        ? allTxns
        : allTxns.filter((t) => t.fiscal_year === selectedYear);

    const postedAll = allTxns.filter((t) => t.status === "posted");
    const postedScoped = scopedTxns.filter((t) => t.status === "posted");
    // Strip strictly confidential Founder Vault entries from team P&L charts & recent activity
    const publicScopedTxns = scopedTxns.filter((t) => !t.is_founder_confidential);
    const postedPublicScoped = postedScoped.filter((t) => !t.is_founder_confidential);

    // Compute per-wallet balances respecting Fresh Start vs Carry Forward
    const balanceMap = new Map<string, number>();
    accounts.forEach((a) => {
      if (selectedYear !== "all" && fyRow && !fyRow.carry_forward_balances) {
        balanceMap.set(a.id, Number(fyRow.opening_balances_bdt?.[a.id] ?? 0));
      } else {
        balanceMap.set(a.id, Number(a.opening_balance_bdt || 0));
      }
    });

    const walletTxns =
      selectedYear === "all"
        ? postedAll
        : fyRow && !fyRow.carry_forward_balances
        ? postedScoped
        : postedAll.filter((t) => t.fiscal_year <= selectedYear);

    for (const t of walletTxns) {
      const amt = Number(t.amount_bdt || 0);
      if (t.direction === "income") {
        balanceMap.set(t.account_id, (balanceMap.get(t.account_id) || 0) + amt);
      } else if (t.direction === "expense") {
        balanceMap.set(t.account_id, (balanceMap.get(t.account_id) || 0) - amt);
      } else if (t.direction === "transfer") {
        balanceMap.set(t.account_id, (balanceMap.get(t.account_id) || 0) - amt);
        if (t.to_account_id) {
          balanceMap.set(t.to_account_id, (balanceMap.get(t.to_account_id) || 0) + amt);
        }
      }
    }

    const currentMonth = getCurrentMonthKey();
    const chartMonths = selectedYear === "all" ? getRecentMonths(12) : getYearMonths(selectedYear);
    const cashflowBuckets = new Map<string, { income: number; expense: number }>();
    chartMonths.forEach((m) => cashflowBuckets.set(m, { income: 0, expense: 0 }));

    let totalInflowBdt = 0;
    let totalOutflowBdt = 0;
    let monthInflowBdt = 0;
    let monthOutflowBdt = 0;
    const expenseByCatMap = new Map<string, number>();

    for (const t of postedPublicScoped) {
      const amt = Number(t.amount_bdt || 0);
      const txnMonth = String(t.txn_date || "").slice(0, 7);

      if (t.direction === "income") {
        totalInflowBdt += amt;
        if (txnMonth === currentMonth) monthInflowBdt += amt;
        if (cashflowBuckets.has(txnMonth)) {
          cashflowBuckets.get(txnMonth)!.income += amt;
        }
      } else if (t.direction === "expense") {
        totalOutflowBdt += amt;
        if (txnMonth === currentMonth) monthOutflowBdt += amt;
        if (cashflowBuckets.has(txnMonth)) {
          cashflowBuckets.get(txnMonth)!.expense += amt;
        }
        const catKey = t.category_id || "uncategorized";
        expenseByCatMap.set(catKey, (expenseByCatMap.get(catKey) || 0) + amt);
      }
    }

    const enrichedAccounts = accounts.map((a) => ({
      ...a,
      current_balance_bdt: balanceMap.get(a.id) ?? 0,
    }));

    const netBalanceBdt = enrichedAccounts.reduce(
      (sum, a) => sum + Number(a.current_balance_bdt || 0),
      0
    );

    const unpaidRows = (unpaidRes.data || []).filter((inv) => {
      if (selectedYear === "all") return true;
      return inv.invoice_type === "enrollment" || Number(inv.fiscal_year) === selectedYear;
    });
    const unpaidDuesBdt = unpaidRows.reduce(
      (sum, inv) => sum + Math.max(0, Number(inv.amount_due_bdt || 0) - Number(inv.amount_paid_bdt || 0)),
      0
    );

    const expenseByCategory = Array.from(expenseByCatMap.entries())
      .map(([catId, total]) => ({
        categoryId: catId,
        name: catMap.get(catId)?.name || "Other Lab Expenses",
        total,
        percentage: totalOutflowBdt > 0 ? Math.round((total / totalOutflowBdt) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);

    const recentSlice = publicScopedTxns.slice(0, 10);
    const signedUrls = await signReceiptUrls(recentSlice.map((t) => t.receipt_path));

    const recentTransactions = recentSlice.map((t) => ({
      ...t,
      amount_bdt: Number(t.amount_bdt || 0),
      account_name: accMap.get(t.account_id)?.name || "Account",
      to_account_name: t.to_account_id ? accMap.get(t.to_account_id)?.name || null : null,
      category_name: t.category_id ? catMap.get(t.category_id)?.name || null : null,
      receipt_signed_url: t.receipt_path ? signedUrls[t.receipt_path] || null : null,
    }));

    const pendingSubmissionsCount = pendingSubRes.count || 0;
    const pendingClaimsCount = pendingClaimRes.count || 0;

    return NextResponse.json({
      ok: true,
      isFounder,
      selectedYear,
      activeFiscalYear: activeYear,
      fiscalYears,
      summary: {
        netBalanceBdt,
        totalInflowBdt,
        totalOutflowBdt,
        monthInflowBdt,
        monthOutflowBdt,
        currentMonth,
        unpaidDuesCount: unpaidRows.length,
        unpaidDuesBdt,
        pendingSubmissionsCount,
        pendingClaimsCount,
        totalPendingApprovals: pendingSubmissionsCount + pendingClaimsCount,
      },
      accounts: enrichedAccounts,
      categories,
      cashflowSeries: chartMonths.map((m) => ({
        month: m,
        label: formatMonthShort(m),
        income: cashflowBuckets.get(m)?.income || 0,
        expense: cashflowBuckets.get(m)?.expense || 0,
      })),
      expenseByCategory,
      recentTransactions,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load treasury overview." },
      { status }
    );
  }
}
