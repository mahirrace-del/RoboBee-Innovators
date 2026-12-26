import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  assertSupabaseServiceRole,
  FounderForbiddenError,
  getAccountsAndCategories,
  getFiscalYearsState,
  logAudit,
  requireFounderOnly,
  resolveAccountForMethod,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

function errorResponse(err: any) {
  const status =
    err instanceof FounderForbiddenError
      ? 403
      : err instanceof TreasuryConfigError
      ? 503
      : /token|access|founder/i.test(err?.message || "")
      ? 403
      : 500;
  return NextResponse.json(
    { ok: false, error: err?.message || "Confidential Founder Vault request failed." },
    { status }
  );
}

export async function GET(req: NextRequest) {
  try {
    await requireFounderOnly(req);
    assertSupabaseServiceRole();

    const [{ fiscalYears, activeYear }, { accounts }, txnsRes, loansRes, entriesRes] =
      await Promise.all([
        getFiscalYearsState(),
        getAccountsAndCategories(),
        supabaseAdmin
          .from("ledger_transactions")
          .select("id, direction, account_id, to_account_id, amount_bdt, status, fiscal_year"),
        supabaseAdmin
          .from("founder_loans")
          .select("*")
          .order("issued_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabaseAdmin
          .from("founder_vault_entries")
          .select("*")
          .order("entry_date", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);

    if (txnsRes.error) throw txnsRes.error;
    if (loansRes.error) throw loansRes.error;
    if (entriesRes.error) throw entriesRes.error;

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const activeFy = fiscalYears.find((f) => f.year === activeYear) || null;

    // Live physical wallet balances across ALL posted transactions (including confidential)
    const balanceMap = new Map<string, number>();
    accounts.forEach((a) => {
      if (activeFy && !activeFy.carry_forward_balances) {
        balanceMap.set(a.id, Number(activeFy.opening_balances_bdt?.[a.id] ?? 0));
      } else {
        balanceMap.set(a.id, Number(a.opening_balance_bdt || 0));
      }
    });

    for (const t of txnsRes.data || []) {
      if (t.status !== "posted") continue;
      if (activeFy && !activeFy.carry_forward_balances && Number(t.fiscal_year) !== activeYear) {
        continue;
      }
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

    const enrichedAccounts = accounts.map((a) => ({
      ...a,
      current_balance_bdt: balanceMap.get(a.id) ?? 0,
    }));
    const availableLabFundBdt = enrichedAccounts.reduce(
      (sum, a) => sum + Number(a.current_balance_bdt || 0),
      0
    );

    const loans = (loansRes.data || []).map((l) => ({
      ...l,
      principal_bdt: Number(l.principal_bdt || 0),
      repaid_bdt: Number(l.repaid_bdt || 0),
      remaining_bdt: Number(l.remaining_bdt || 0),
      wallet_name: accMap.get(l.wallet_id)?.name || "Wallet",
    }));

    const entries = (entriesRes.data || []).map((e) => ({
      ...e,
      amount_bdt: Number(e.amount_bdt || 0),
      wallet_name: accMap.get(e.wallet_id)?.name || "Wallet",
    }));

    const labOwesFounderBdt = loans
      .filter((l) => l.direction === "founder_to_lab" && l.status !== "settled" && l.status !== "voided")
      .reduce((s, l) => s + l.remaining_bdt, 0);

    const founderOwesLabBdt = loans
      .filter((l) => l.direction === "lab_to_founder" && l.status !== "settled" && l.status !== "voided")
      .reduce((s, l) => s + l.remaining_bdt, 0);

    const postedEntries = entries.filter((e) => e.status === "posted");
    const ytdSalaryBdt = postedEntries
      .filter((e) => e.entry_type === "founder_salary" && Number(e.fiscal_year) === activeYear)
      .reduce((s, e) => s + e.amount_bdt, 0);
    const ytdPersonalDrawBdt = postedEntries
      .filter((e) => e.entry_type === "personal_draw" && Number(e.fiscal_year) === activeYear)
      .reduce((s, e) => s + e.amount_bdt, 0);
    const allTimeSalaryBdt = postedEntries
      .filter((e) => e.entry_type === "founder_salary")
      .reduce((s, e) => s + e.amount_bdt, 0);
    const allTimePersonalDrawBdt = postedEntries
      .filter((e) => e.entry_type === "personal_draw")
      .reduce((s, e) => s + e.amount_bdt, 0);

    return NextResponse.json({
      ok: true,
      summary: {
        availableLabFundBdt,
        labOwesFounderBdt,
        founderOwesLabBdt,
        ytdSalaryBdt,
        ytdPersonalDrawBdt,
        allTimeSalaryBdt,
        allTimePersonalDrawBdt,
        activeYear,
      },
      accounts: enrichedAccounts,
      loans,
      entries,
    });
  } catch (err: any) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireFounderOnly(req);
    assertSupabaseServiceRole();
    const body = await req.json();
    const action = String(body?.action || "");

    const { accounts } = await getAccountsAndCategories();
    const resolveWallet = (walletId?: string, method?: string) => {
      if (walletId && accounts.some((a) => a.id === walletId)) {
        return accounts.find((a) => a.id === walletId)!;
      }
      return resolveAccountForMethod(accounts, method || "Cash") || accounts[0];
    };

    const getDhakaYear = (iso: string) =>
      Number(
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric" }).format(new Date(iso))
      );

    if (action === "record_draw") {
      const entryType =
        body?.entryType === "founder_salary" ? "founder_salary" : "personal_draw";
      const amountBdt = Number(body?.amountBdt || 0);
      const title =
        String(body?.title || "").trim() ||
        (entryType === "founder_salary" ? "Founder Salary / Honorarium" : "Founder Personal Draw");
      const method = String(body?.method || "Cash").trim();
      const wallet = resolveWallet(body?.walletId, method);
      const entryDate = body?.entryDate ? new Date(body.entryDate).toISOString() : new Date().toISOString();
      const txnRef = String(body?.txnRef || "").trim() || null;
      const privateNote = String(body?.privateNote || "").trim() || null;

      if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
        return NextResponse.json({ ok: false, error: "Amount must be greater than 0 BDT." }, { status: 400 });
      }
      if (!wallet) {
        return NextResponse.json({ ok: false, error: "No active wallet found." }, { status: 400 });
      }

      const { data: ledgerTx, error: ledErr } = await supabaseAdmin
        .from("ledger_transactions")
        .insert({
          direction: "expense",
          account_id: wallet.id,
          category_id: null,
          amount_bdt: amountBdt,
          title,
          txn_date: entryDate,
          method,
          txn_ref: txnRef,
          notes: privateNote,
          status: "posted",
          is_founder_confidential: true,
          created_by_uid: caller.uid,
          created_by_name: caller.name,
          approved_by_uid: caller.uid,
          approved_by_name: caller.name,
        })
        .select("*")
        .single();
      if (ledErr) throw ledErr;

      const { data: fvEntry, error: fvErr } = await supabaseAdmin
        .from("founder_vault_entries")
        .insert({
          entry_type: entryType,
          amount_bdt: amountBdt,
          wallet_id: wallet.id,
          method,
          txn_ref: txnRef,
          entry_date: entryDate,
          fiscal_year: getDhakaYear(entryDate),
          title,
          private_note: privateNote,
          status: "posted",
          ledger_transaction_id: ledgerTx.id,
        })
        .select("*")
        .single();
      if (fvErr) throw fvErr;

      await supabaseAdmin
        .from("ledger_transactions")
        .update({ founder_entry_id: fvEntry.id })
        .eq("id", ledgerTx.id);

      await logAudit({
        entityType: "founder_vault",
        entityId: fvEntry.id,
        action: entryType,
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { title, amountBdt, wallet: wallet.name },
        isFounderConfidential: true,
      });

      return NextResponse.json({ ok: true, entry: fvEntry });
    }

    if (action === "borrow_from_lab" || action === "give_loan_to_lab") {
      const isBorrowing = action === "borrow_from_lab";
      const amountBdt = Number(body?.amountBdt || 0);
      const title =
        String(body?.title || "").trim() ||
        (isBorrowing ? "Founder Borrowed Loan from Lab Fund" : "Founder Loan to Lab Fund");
      const method = String(body?.method || "Cash").trim();
      const wallet = resolveWallet(body?.walletId, method);
      const issuedDate = body?.entryDate ? new Date(body.entryDate).toISOString() : new Date().toISOString();
      const txnRef = String(body?.txnRef || "").trim() || null;
      const privateNote = String(body?.privateNote || "").trim() || null;

      if (!Number.isFinite(amountBdt) || amountBdt <= 0) {
        return NextResponse.json({ ok: false, error: "Loan amount must be greater than 0 BDT." }, { status: 400 });
      }
      if (!wallet) {
        return NextResponse.json({ ok: false, error: "No active wallet found." }, { status: 400 });
      }

      const { data: loan, error: loanErr } = await supabaseAdmin
        .from("founder_loans")
        .insert({
          direction: isBorrowing ? "lab_to_founder" : "founder_to_lab",
          principal_bdt: amountBdt,
          repaid_bdt: 0,
          remaining_bdt: amountBdt,
          status: "open",
          wallet_id: wallet.id,
          method,
          issued_date: issuedDate,
          title,
          private_note: privateNote,
        })
        .select("*")
        .single();
      if (loanErr) throw loanErr;

      const { data: ledgerTx, error: ledErr } = await supabaseAdmin
        .from("ledger_transactions")
        .insert({
          direction: isBorrowing ? "expense" : "income",
          account_id: wallet.id,
          category_id: null,
          amount_bdt: amountBdt,
          title,
          txn_date: issuedDate,
          method,
          txn_ref: txnRef,
          notes: privateNote,
          status: "posted",
          is_founder_confidential: true,
          created_by_uid: caller.uid,
          created_by_name: caller.name,
          approved_by_uid: caller.uid,
          approved_by_name: caller.name,
        })
        .select("*")
        .single();
      if (ledErr) throw ledErr;

      const { data: fvEntry, error: fvErr } = await supabaseAdmin
        .from("founder_vault_entries")
        .insert({
          entry_type: isBorrowing ? "loan_to_founder" : "loan_from_founder",
          loan_id: loan.id,
          amount_bdt: amountBdt,
          wallet_id: wallet.id,
          method,
          txn_ref: txnRef,
          entry_date: issuedDate,
          fiscal_year: getDhakaYear(issuedDate),
          title,
          private_note: privateNote,
          status: "posted",
          ledger_transaction_id: ledgerTx.id,
        })
        .select("*")
        .single();
      if (fvErr) throw fvErr;

      await supabaseAdmin
        .from("ledger_transactions")
        .update({ founder_entry_id: fvEntry.id })
        .eq("id", ledgerTx.id);

      await logAudit({
        entityType: "founder_loan",
        entityId: loan.id,
        action: isBorrowing ? "loan_to_founder_issued" : "loan_from_founder_received",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { title, amountBdt, wallet: wallet.name },
        isFounderConfidential: true,
      });

      return NextResponse.json({ ok: true, loan, entry: fvEntry });
    }

    if (action === "repay_loan") {
      const loanId = String(body?.loanId || "").trim();
      const amountBdt = Number(body?.amountBdt || 0);
      const method = String(body?.method || "Cash").trim();
      const wallet = resolveWallet(body?.walletId, method);
      const entryDate = body?.entryDate ? new Date(body.entryDate).toISOString() : new Date().toISOString();
      const txnRef = String(body?.txnRef || "").trim() || null;
      const privateNote = String(body?.privateNote || "").trim() || null;

      if (!loanId || !Number.isFinite(amountBdt) || amountBdt <= 0) {
        return NextResponse.json({ ok: false, error: "Select a loan and enter an amount > 0 BDT." }, { status: 400 });
      }

      const { data: loan, error: fetchErr } = await supabaseAdmin
        .from("founder_loans")
        .select("*")
        .eq("id", loanId)
        .single();
      if (fetchErr || !loan) {
        return NextResponse.json({ ok: false, error: "Loan not found." }, { status: 404 });
      }
      if (loan.status === "settled" || loan.status === "voided") {
        return NextResponse.json({ ok: false, error: "This loan is already closed." }, { status: 409 });
      }
      const remaining = Number(loan.remaining_bdt || 0);
      if (amountBdt > remaining + 0.01) {
        return NextResponse.json(
          { ok: false, error: `Repayment cannot exceed remaining balance of ৳${remaining}.` },
          { status: 400 }
        );
      }

      const isFounderReturningToLab = loan.direction === "lab_to_founder";
      const title =
        String(body?.title || "").trim() ||
        (isFounderReturningToLab
          ? `Loan Return to Lab: ${loan.title}`
          : `Lab Repaid Founder: ${loan.title}`);

      const { data: ledgerTx, error: ledErr } = await supabaseAdmin
        .from("ledger_transactions")
        .insert({
          direction: isFounderReturningToLab ? "income" : "expense",
          account_id: wallet.id,
          category_id: null,
          amount_bdt: amountBdt,
          title,
          txn_date: entryDate,
          method,
          txn_ref: txnRef,
          notes: privateNote,
          status: "posted",
          is_founder_confidential: true,
          created_by_uid: caller.uid,
          created_by_name: caller.name,
          approved_by_uid: caller.uid,
          approved_by_name: caller.name,
        })
        .select("*")
        .single();
      if (ledErr) throw ledErr;

      const { data: fvEntry, error: fvErr } = await supabaseAdmin
        .from("founder_vault_entries")
        .insert({
          entry_type: isFounderReturningToLab ? "founder_loan_repayment" : "lab_loan_repayment",
          loan_id: loan.id,
          amount_bdt: amountBdt,
          wallet_id: wallet.id,
          method,
          txn_ref: txnRef,
          entry_date: entryDate,
          fiscal_year: getDhakaYear(entryDate),
          title,
          private_note: privateNote,
          status: "posted",
          ledger_transaction_id: ledgerTx.id,
        })
        .select("*")
        .single();
      if (fvErr) throw fvErr;

      await supabaseAdmin
        .from("ledger_transactions")
        .update({ founder_entry_id: fvEntry.id })
        .eq("id", ledgerTx.id);

      const newRepaid = Number(loan.repaid_bdt || 0) + amountBdt;
      const newRemaining = Math.max(0, Number(loan.principal_bdt || 0) - newRepaid);
      const nextStatus = newRemaining <= 0.01 ? "settled" : "partial";

      const { data: updatedLoan, error: updErr } = await supabaseAdmin
        .from("founder_loans")
        .update({
          repaid_bdt: newRepaid,
          remaining_bdt: newRemaining,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", loan.id)
        .select("*")
        .single();
      if (updErr) throw updErr;

      await logAudit({
        entityType: "founder_loan",
        entityId: loan.id,
        action: isFounderReturningToLab ? "founder_loan_repaid" : "lab_loan_repaid",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { amountBdt, newRemaining, nextStatus },
        isFounderConfidential: true,
      });

      return NextResponse.json({ ok: true, loan: updatedLoan, entry: fvEntry });
    }

    if (action === "void_entry") {
      const entryId = String(body?.entryId || "").trim();
      const voidReason = String(body?.voidReason || "").trim();
      if (!entryId || voidReason.length < 3) {
        return NextResponse.json(
          { ok: false, error: "Provide a brief reason (3+ chars) to void this entry." },
          { status: 400 }
        );
      }

      const { data: entry, error: fetchErr } = await supabaseAdmin
        .from("founder_vault_entries")
        .select("*")
        .eq("id", entryId)
        .single();
      if (fetchErr || !entry) {
        return NextResponse.json({ ok: false, error: "Entry not found." }, { status: 404 });
      }
      if (entry.status === "voided") {
        return NextResponse.json({ ok: false, error: "Entry is already voided." }, { status: 409 });
      }

      await supabaseAdmin
        .from("founder_vault_entries")
        .update({ status: "voided", void_reason: voidReason, voided_at: new Date().toISOString() })
        .eq("id", entry.id);

      if (entry.ledger_transaction_id) {
        await supabaseAdmin
          .from("ledger_transactions")
          .update({
            status: "voided",
            void_reason: voidReason,
            voided_by_uid: caller.uid,
            voided_at: new Date().toISOString(),
          })
          .eq("id", entry.ledger_transaction_id);
      }

      if (entry.loan_id) {
        const { data: loan } = await supabaseAdmin
          .from("founder_loans")
          .select("*")
          .eq("id", entry.loan_id)
          .maybeSingle();
        if (loan) {
          if (entry.entry_type === "loan_to_founder" || entry.entry_type === "loan_from_founder") {
            await supabaseAdmin
              .from("founder_loans")
              .update({ status: "voided", remaining_bdt: 0, updated_at: new Date().toISOString() })
              .eq("id", loan.id);
          } else {
            const newRepaid = Math.max(0, Number(loan.repaid_bdt || 0) - Number(entry.amount_bdt || 0));
            const newRemaining = Math.max(0, Number(loan.principal_bdt || 0) - newRepaid);
            await supabaseAdmin
              .from("founder_loans")
              .update({
                repaid_bdt: newRepaid,
                remaining_bdt: newRemaining,
                status: newRepaid <= 0 ? "open" : newRemaining <= 0.01 ? "settled" : "partial",
                updated_at: new Date().toISOString(),
              })
              .eq("id", loan.id);
          }
        }
      }

      await logAudit({
        entityType: "founder_vault",
        entityId: entry.id,
        action: "founder_entry_voided",
        actorUid: caller.uid,
        actorName: caller.name,
        reason: voidReason,
        isFounderConfidential: true,
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    return errorResponse(err);
  }
}
