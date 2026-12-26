import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  ensureMemberFeeProfile,
  getAccountsAndCategories,
  requireMemberAuth,
  ROBOBEE_BKASH_NUMBER,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();

    const profile = await ensureMemberFeeProfile(caller.uid, {
      name: caller.name,
      email: caller.email,
      role: caller.role,
    });

    const [{ accounts, categories }, invRes, subRes, ledRes, claimRes] = await Promise.all([
      getAccountsAndCategories(),
      supabaseAdmin
        .from("member_invoices")
        .select("*")
        .eq("member_uid", caller.uid)
        .order("billing_month", { ascending: false, nullsFirst: true })
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("payment_submissions")
        .select("*")
        .eq("member_uid", caller.uid)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("ledger_transactions")
        .select("*")
        .eq("member_uid", caller.uid)
        .eq("direction", "income")
        .eq("status", "posted")
        .order("txn_date", { ascending: false }),
      supabaseAdmin
        .from("expense_claims")
        .select("*")
        .eq("submitted_by_uid", caller.uid)
        .order("created_at", { ascending: false }),
    ]);

    if (invRes.error) throw invRes.error;
    if (subRes.error) throw subRes.error;
    if (ledRes.error) throw ledRes.error;
    if (claimRes.error) throw claimRes.error;

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    const invoices = (invRes.data || []).map((i) => ({
      ...i,
      amount_due_bdt: Number(i.amount_due_bdt || 0),
      amount_paid_bdt: Number(i.amount_paid_bdt || 0),
    }));

    const isExempt = profile.billing_status === "exempt" || caller.role === "admin";
    const unpaidInvoices = isExempt
      ? []
      : invoices.filter((i) => i.status === "unpaid" || i.status === "partial");
    const totalDueBdt = unpaidInvoices.reduce(
      (sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)),
      0
    );

    const allPaths = [
      ...(subRes.data || []).map((s) => s.receipt_path),
      ...(claimRes.data || []).map((c) => c.receipt_path),
    ];
    const signedUrls = await signReceiptUrls(allPaths);

    return NextResponse.json({
      ok: true,
      profile: {
        ...profile,
        enrollment_fee_bdt: Number(profile.enrollment_fee_bdt || 0),
        monthly_fee_bdt: Number(profile.monthly_fee_bdt || 0),
      },
      isExempt,
      invoices,
      unpaidInvoices,
      totalDueBdt,
      submissions: (subRes.data || []).map((s) => ({
        ...s,
        amount_bdt: Number(s.amount_bdt || 0),
        receipt_signed_url: s.receipt_path ? signedUrls[s.receipt_path] || null : null,
      })),
      verifiedPayments: (ledRes.data || []).map((t) => ({
        ...t,
        amount_bdt: Number(t.amount_bdt || 0),
        account_name: accMap.get(t.account_id)?.name || "Account",
        category_name: t.category_id ? catMap.get(t.category_id)?.name || null : null,
      })),
      claims: (claimRes.data || []).map((c) => ({
        ...c,
        amount_bdt: Number(c.amount_bdt || 0),
        category_name: catMap.get(c.category_id)?.name || "Lab Expense",
        receipt_signed_url: c.receipt_path ? signedUrls[c.receipt_path] || null : null,
      })),
      claimableCategories: categories.filter(
        (c) => c.direction === "expense" && c.member_claimable
      ),
      bkashNumber: ROBOBEE_BKASH_NUMBER,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|auth/i.test(err?.message || "") ? 401 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load your fee summary." },
      { status }
    );
  }
}
