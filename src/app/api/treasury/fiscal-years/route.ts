import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  getAccountsAndCategories,
  getFiscalYearsState,
  logAudit,
  requireAdminOrPerm,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import { formatMonthShort } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, "manage_finance");
    assertSupabaseServiceRole();

    const [{ fiscalYears, activeYear }, { accounts }] = await Promise.all([
      getFiscalYearsState(),
      getAccountsAndCategories(),
    ]);

    return NextResponse.json({
      ok: true,
      fiscalYears,
      activeYear,
      accounts,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load fiscal years." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, "manage_finance");
    assertSupabaseServiceRole();
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "start_fresh_year") {
      const targetYear = Number(body?.targetYear || 2027);
      if (!Number.isInteger(targetYear) || targetYear < 2024 || targetYear > 2100) {
        return NextResponse.json({ ok: false, error: "Enter a valid year (2024–2100)." }, { status: 400 });
      }

      const setAsActive = body?.setAsActive !== false;
      const closePreviousYear = body?.closePreviousYear !== false;
      const carryForwardBalances = Boolean(body?.carryForwardBalances);
      const waivePriorUnpaidMonthly = body?.waivePriorUnpaidMonthly !== false;
      const settleExistingMemberEnrollment = body?.settleExistingMemberEnrollment !== false;
      const generateJanInvoices = Boolean(body?.generateJanInvoices);
      const openingBalancesRaw =
        body?.openingBalancesBdt && typeof body.openingBalancesBdt === "object"
          ? body.openingBalancesBdt
          : {};

      const openingBalancesBdt: Record<string, number> = {};
      Object.entries(openingBalancesRaw).forEach(([accId, val]) => {
        const num = Number(val);
        openingBalancesBdt[accId] = Number.isFinite(num) && num >= 0 ? num : 0;
      });

      const nowIso = new Date().toISOString();

      if (setAsActive) {
        await supabaseAdmin
          .from("treasury_fiscal_years")
          .update({ is_active: false })
          .eq("is_active", true);
      }

      // Close previous year(s) if requested
      if (closePreviousYear) {
        await supabaseAdmin
          .from("treasury_fiscal_years")
          .update({
            status: "closed",
            closed_at: nowIso,
            closed_by_name: caller.name,
          })
          .eq("year", targetYear - 1);
      }

      // Upsert target fiscal year
      const { data: fyRow, error: fyErr } = await supabaseAdmin
        .from("treasury_fiscal_years")
        .upsert(
          {
            year: targetYear,
            label: `FY ${targetYear}`,
            status: "open",
            is_active: setAsActive,
            carry_forward_balances: carryForwardBalances,
            opening_balances_bdt: carryForwardBalances ? {} : openingBalancesBdt,
            notes:
              String(body?.notes || "").trim() ||
              (carryForwardBalances
                ? `Opened carrying forward closing balances from ${targetYear - 1}`
                : `Fresh start opened for ${targetYear}`),
            closed_at: null,
            closed_by_name: null,
            opened_at: nowIso,
            opened_by_name: caller.name,
          },
          { onConflict: "year" }
        )
        .select("*")
        .single();
      if (fyErr) throw fyErr;

      let waivedMonthlyCount = 0;
      if (waivePriorUnpaidMonthly) {
        const { data: waived } = await supabaseAdmin
          .from("member_invoices")
          .update({
            status: "waived",
            waive_reason: `Closed prior fiscal year — fresh billing starts ${targetYear}`,
            updated_at: nowIso,
          })
          .eq("invoice_type", "monthly")
          .lt("fiscal_year", targetYear)
          .in("status", ["unpaid", "partial"])
          .select("id");
        waivedMonthlyCount = (waived || []).length;
      }

      let grandfatheredEnrollmentCount = 0;
      if (settleExistingMemberEnrollment) {
        const { data: waivedEnr } = await supabaseAdmin
          .from("member_invoices")
          .update({
            status: "waived",
            waive_reason: `Existing pre-${targetYear} member — grandfathered for fresh year`,
            updated_at: nowIso,
          })
          .eq("invoice_type", "enrollment")
          .lt("fiscal_year", targetYear)
          .in("status", ["unpaid", "partial"])
          .select("id");
        grandfatheredEnrollmentCount = (waivedEnr || []).length;
      }

      let createdJanInvoices = 0;
      if (generateJanInvoices) {
        const janMonth = `${targetYear}-01`;
        const { data: profiles } = await supabaseAdmin
          .from("member_fee_profiles")
          .select("*")
          .neq("billing_status", "exempt");
        for (const prof of profiles || []) {
          const fee = Number(prof.monthly_fee_bdt || 0);
          if (fee <= 0) continue;
          const { error } = await supabaseAdmin.from("member_invoices").insert({
            member_uid: prof.member_uid,
            invoice_type: "monthly",
            billing_month: janMonth,
            title: `Monthly Fee — ${formatMonthShort(janMonth)}`,
            amount_due_bdt: fee,
            amount_paid_bdt: 0,
            due_date: `${janMonth}-05`,
            status: "unpaid",
            created_by_uid: caller.uid,
          });
          if (!error) createdJanInvoices++;
        }
      }

      await logAudit({
        entityType: "fiscal_year",
        entityId: String(targetYear),
        action: "fiscal_year_opened",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: {
          targetYear,
          setAsActive,
          closePreviousYear,
          carryForwardBalances,
          openingBalancesBdt,
          waivedMonthlyCount,
          grandfatheredEnrollmentCount,
          createdJanInvoices,
        },
      });

      const updatedState = await getFiscalYearsState();
      return NextResponse.json({
        ok: true,
        fiscalYear: fyRow,
        ...updatedState,
        summary: {
          waivedMonthlyCount,
          grandfatheredEnrollmentCount,
          createdJanInvoices,
        },
      });
    }

    if (action === "set_active_year") {
      const targetYear = Number(body?.year);
      if (!Number.isInteger(targetYear)) {
        return NextResponse.json({ ok: false, error: "Valid year required." }, { status: 400 });
      }
      await supabaseAdmin
        .from("treasury_fiscal_years")
        .update({ is_active: false })
        .eq("is_active", true);
      const { error } = await supabaseAdmin
        .from("treasury_fiscal_years")
        .update({ is_active: true })
        .eq("year", targetYear);
      if (error) throw error;

      await logAudit({
        entityType: "fiscal_year",
        entityId: String(targetYear),
        action: "fiscal_year_set_active",
        actorUid: caller.uid,
        actorName: caller.name,
      });

      const updatedState = await getFiscalYearsState();
      return NextResponse.json({ ok: true, ...updatedState });
    }

    if (action === "toggle_year_lock") {
      const targetYear = Number(body?.year);
      const nextStatus = body?.status === "closed" ? "closed" : "open";
      const { error } = await supabaseAdmin
        .from("treasury_fiscal_years")
        .update({
          status: nextStatus,
          closed_at: nextStatus === "closed" ? new Date().toISOString() : null,
          closed_by_name: nextStatus === "closed" ? caller.name : null,
        })
        .eq("year", targetYear);
      if (error) throw error;

      await logAudit({
        entityType: "fiscal_year",
        entityId: String(targetYear),
        action: nextStatus === "closed" ? "fiscal_year_closed" : "fiscal_year_reopened",
        actorUid: caller.uid,
        actorName: caller.name,
      });

      const updatedState = await getFiscalYearsState();
      return NextResponse.json({ ok: true, ...updatedState });
    }

    if (action === "update_year_balances") {
      const targetYear = Number(body?.year);
      const carryForwardBalances = Boolean(body?.carryForwardBalances);
      const openingBalancesRaw =
        body?.openingBalancesBdt && typeof body.openingBalancesBdt === "object"
          ? body.openingBalancesBdt
          : {};
      const openingBalancesBdt: Record<string, number> = {};
      Object.entries(openingBalancesRaw).forEach(([accId, val]) => {
        const num = Number(val);
        openingBalancesBdt[accId] = Number.isFinite(num) && num >= 0 ? num : 0;
      });

      const { error } = await supabaseAdmin
        .from("treasury_fiscal_years")
        .update({
          carry_forward_balances: carryForwardBalances,
          opening_balances_bdt: carryForwardBalances ? {} : openingBalancesBdt,
        })
        .eq("year", targetYear);
      if (error) throw error;

      await logAudit({
        entityType: "fiscal_year",
        entityId: String(targetYear),
        action: "fiscal_year_balances_updated",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { carryForwardBalances, openingBalancesBdt },
      });

      const updatedState = await getFiscalYearsState();
      return NextResponse.json({ ok: true, ...updatedState });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to update fiscal year." },
      { status }
    );
  }
}
