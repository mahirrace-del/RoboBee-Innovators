import fs from "fs";
import path from "path";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, collection, getDocs } from "firebase/firestore";
import { createClient } from "@supabase/supabase-js";

const EXCLUDED_TEST_EXPENSE_IDS = new Set([
  "EADWlp4VWdxYQOQuK6HS", // "yoy8ot8" (756 BDT test entry)
  "slRP51ngJDefO2MwSueX", // "tdyidtityldt" (0 BDT test procurement)
]);

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const env = {};
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^([^=#]+)=(.*)$/);
    if (m) {
      env[m[1].trim()] = m[2].trim().replace(/^['"]|['"]$/g, "");
    }
  }
  return env;
}

function monthFromIso(iso, fallback = "2026-11") {
  if (!iso || typeof iso !== "string") return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function compareMonth(a, b) {
  return a.localeCompare(b);
}

async function run() {
  const env = loadEnv();
  const fbApp = initializeApp({
    apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
  const fbAuth = getAuth(fbApp);
  await signInWithEmailAndPassword(fbAuth, env.FIREBASE_AGENT_EMAIL, env.FIREBASE_AGENT_PASSWORD);
  const db = getFirestore(fbApp, "robobee-db");

  const supabase = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const [accountsRes, categoriesRes, usersSnap, paymentsSnap, expensesSnap] = await Promise.all([
    supabase.from("treasury_accounts").select("id, slug, name"),
    supabase.from("treasury_categories").select("id, slug, name, direction"),
    getDocs(collection(db, "users")),
    getDocs(collection(db, "payments")),
    getDocs(collection(db, "treasury_expenses")),
  ]);

  if (accountsRes.error) throw accountsRes.error;
  if (categoriesRes.error) throw categoriesRes.error;

  const accountBySlug = new Map(accountsRes.data.map((a) => [a.slug, a.id]));
  const catBySlug = new Map(categoriesRes.data.map((c) => [c.slug, c.id]));
  const catByName = new Map(categoriesRes.data.map((c) => [c.name.toLowerCase(), c.id]));

  const usersByUid = new Map();
  const paymentsByUid = new Map();
  paymentsSnap.docs.forEach((docSnap) => {
    const p = { id: docSnap.id, ...docSnap.data() };
    const list = paymentsByUid.get(p.userId) || [];
    list.push(p);
    paymentsByUid.set(p.userId, list);
  });

  // 1. Upsert member_fee_profiles for all Firestore users
  const profileRows = [];
  usersSnap.docs.forEach((docSnap) => {
    const u = docSnap.data();
    const uid = docSnap.id;
    usersByUid.set(uid, u);

    const isExempt = u.role === "admin";
    const userPayments = paymentsByUid.get(uid) || [];
    const months = userPayments
      .filter((p) => p.type === "monthly" && p.month)
      .map((p) => String(p.month))
      .sort(compareMonth);

    const joinedMonth = monthFromIso(u.joinedAt || u.createdAt, "2026-11");
    let startMonth = months.length > 0 ? months[0] : joinedMonth;
    // Clamp future start months to current month 2026-12 for standard members
    if (compareMonth(startMonth, "2026-12") > 0) startMonth = "2026-12";

    profileRows.push({
      member_uid: uid,
      member_code: u.memberCode || null,
      member_name: u.name || u.displayName || u.email || "Member",
      member_email: u.email || null,
      billing_status: isExempt ? "exempt" : "standard",
      enrollment_fee_bdt: isExempt ? 0 : 1000,
      monthly_fee_bdt: isExempt ? 0 : 1000,
      billing_start_month: startMonth,
      access_paused: Boolean(u.accessPaused),
      updated_by_uid: "migration",
    });
  });

  const { error: profErr } = await supabase
    .from("member_fee_profiles")
    .upsert(profileRows, { onConflict: "member_uid" });
  if (profErr) throw profErr;
  console.log(`Upserted ${profileRows.length} member_fee_profiles.`);

  // Ensure any payment userId not present in users still has a profile row
  for (const uid of paymentsByUid.keys()) {
    if (!usersByUid.has(uid)) {
      const { error } = await supabase.from("member_fee_profiles").upsert(
        {
          member_uid: uid,
          member_name: "Migrated Member",
          billing_status: "standard",
          enrollment_fee_bdt: 1000,
          monthly_fee_bdt: 1000,
          billing_start_month: "2026-11",
          updated_by_uid: "migration",
        },
        { onConflict: "member_uid" }
      );
      if (error) throw error;
    }
  }

  // 2. Migrate verified payments -> member_invoices + ledger_transactions (idempotent)
  let migratedPayments = 0;
  let skippedPayments = 0;

  const sortedPayments = paymentsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => p.status === "verified" && Number(p.amount) > 0)
    .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  for (const p of sortedPayments) {
    const legacyId = `pay_${p.id}`;
    const existingLedger = await supabase
      .from("ledger_transactions")
      .select("id")
      .eq("legacy_firestore_id", legacyId)
      .maybeSingle();

    if (existingLedger.data) {
      skippedPayments++;
      continue;
    }

    const user = usersByUid.get(p.userId);
    const memberName = user?.name || user?.email || p.userId;
    const isEnrollment = p.type === "enrollment";
    const billingMonth = !isEnrollment ? (p.month || monthFromIso(p.date, "2026-12")) : null;
    const amount = Number(p.amount) || 1000;
    const method = String(p.method || "Cash").toLowerCase() === "bkash" ? "bKash" : "Cash";
    const accountId = accountBySlug.get(method === "bKash" ? "bkash_main" : "cash_hand");
    const categoryId = catBySlug.get(isEnrollment ? "enrollment_fees" : "monthly_dues");
    const invoiceTitle = isEnrollment ? "Enrollment Fee (One-Time)" : `Monthly Fee — ${billingMonth}`;

    // Upsert/find invoice
    let invoiceId = null;
    if (isEnrollment) {
      const existingInv = await supabase
        .from("member_invoices")
        .select("id")
        .eq("member_uid", p.userId)
        .eq("invoice_type", "enrollment")
        .neq("status", "waived")
        .maybeSingle();

      if (existingInv.data) {
        invoiceId = existingInv.data.id;
        await supabase
          .from("member_invoices")
          .update({ amount_paid_bdt: amount, status: "paid", updated_at: new Date().toISOString() })
          .eq("id", invoiceId);
      } else {
        const ins = await supabase
          .from("member_invoices")
          .insert({
            member_uid: p.userId,
            invoice_type: "enrollment",
            billing_month: null,
            title: invoiceTitle,
            amount_due_bdt: amount,
            amount_paid_bdt: amount,
            status: "paid",
            created_by_uid: "migration",
          })
          .select("id")
          .single();
        if (ins.error) throw ins.error;
        invoiceId = ins.data.id;
      }
    } else {
      const existingInv = await supabase
        .from("member_invoices")
        .select("id")
        .eq("member_uid", p.userId)
        .eq("invoice_type", "monthly")
        .eq("billing_month", billingMonth)
        .neq("status", "waived")
        .maybeSingle();

      if (existingInv.data) {
        invoiceId = existingInv.data.id;
        await supabase
          .from("member_invoices")
          .update({ amount_paid_bdt: amount, status: "paid", updated_at: new Date().toISOString() })
          .eq("id", invoiceId);
      } else {
        const ins = await supabase
          .from("member_invoices")
          .insert({
            member_uid: p.userId,
            invoice_type: "monthly",
            billing_month: billingMonth,
            title: invoiceTitle,
            amount_due_bdt: amount,
            amount_paid_bdt: amount,
            due_date: `${billingMonth}-05`,
            status: "paid",
            created_by_uid: "migration",
          })
          .select("id")
          .single();
        if (ins.error) throw ins.error;
        invoiceId = ins.data.id;
      }
    }

    const { error: ledErr } = await supabase.from("ledger_transactions").insert({
      direction: "income",
      account_id: accountId,
      category_id: categoryId,
      amount_bdt: amount,
      title: `${memberName} — ${invoiceTitle}`,
      txn_date: p.date || new Date().toISOString(),
      method,
      txn_ref: p.txnId || null,
      member_uid: p.userId,
      member_name: memberName,
      invoice_ids: invoiceId ? [invoiceId] : [],
      notes: "Migrated from Firestore payments",
      status: "posted",
      created_by_uid: "migration",
      created_by_name: p.verifiedBy || "Admin (Migrated)",
      approved_by_uid: "migration",
      approved_by_name: p.verifiedBy || "Admin (Migrated)",
      legacy_firestore_id: legacyId,
    });
    if (ledErr) throw ledErr;
    migratedPayments++;
  }
  console.log(`Payments migrated=${migratedPayments}, skipped=${skippedPayments}.`);

  // 3. Ensure every non-exempt member has an Enrollment invoice & a 2026-12 Monthly invoice
  const currentMonth = "2026-12";
  let createdOpenInvoices = 0;
  for (const prof of profileRows) {
    if (prof.billing_status === "exempt") continue;

    // Enrollment check
    const enrCheck = await supabase
      .from("member_invoices")
      .select("id")
      .eq("member_uid", prof.member_uid)
      .eq("invoice_type", "enrollment")
      .neq("status", "waived")
      .maybeSingle();

    if (!enrCheck.data && prof.enrollment_fee_bdt > 0) {
      const { error } = await supabase.from("member_invoices").insert({
        member_uid: prof.member_uid,
        invoice_type: "enrollment",
        billing_month: null,
        title: "Enrollment Fee (One-Time)",
        amount_due_bdt: prof.enrollment_fee_bdt,
        amount_paid_bdt: 0,
        status: "unpaid",
        created_by_uid: "migration",
      });
      if (!error) createdOpenInvoices++;
    }

    // Current month check
    const moCheck = await supabase
      .from("member_invoices")
      .select("id")
      .eq("member_uid", prof.member_uid)
      .eq("invoice_type", "monthly")
      .eq("billing_month", currentMonth)
      .neq("status", "waived")
      .maybeSingle();

    if (!moCheck.data && prof.monthly_fee_bdt > 0) {
      const { error } = await supabase.from("member_invoices").insert({
        member_uid: prof.member_uid,
        invoice_type: "monthly",
        billing_month: currentMonth,
        title: `Monthly Fee — ${currentMonth}`,
        amount_due_bdt: prof.monthly_fee_bdt,
        amount_paid_bdt: 0,
        due_date: `${currentMonth}-05`,
        status: "unpaid",
        created_by_uid: "migration",
      });
      if (!error) createdOpenInvoices++;
    }
  }
  console.log(`Created ${createdOpenInvoices} open enrollment/monthly invoices.`);

  // 4. Migrate ONLY the 2 real treasury_expenses (explicitly exclude test docs)
  let migratedExpenses = 0;
  let skippedExpenses = 0;

  const expenseDocs = expensesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime());

  for (const e of expenseDocs) {
    if (EXCLUDED_TEST_EXPENSE_IDS.has(e.id)) {
      console.log(`Excluded test expense: ${e.id} (${e.title}, ৳${e.amount})`);
      skippedExpenses++;
      continue;
    }
    if (Number(e.amount) <= 0) {
      skippedExpenses++;
      continue;
    }

    const legacyId = `exp_${e.id}`;
    const existing = await supabase
      .from("ledger_transactions")
      .select("id")
      .eq("legacy_firestore_id", legacyId)
      .maybeSingle();

    if (existing.data) {
      skippedExpenses++;
      continue;
    }

    const catId =
      catByName.get(String(e.category || "").toLowerCase()) ||
      catBySlug.get("lab_requisitions");
    const accountId = accountBySlug.get("cash_hand");

    const { error: expErr } = await supabase.from("ledger_transactions").insert({
      direction: "expense",
      account_id: accountId,
      category_id: catId,
      amount_bdt: Number(e.amount),
      title: String(e.title || "Lab Expense").trim(),
      txn_date: e.date || new Date().toISOString(),
      method: "Cash",
      competition_id: e.competitionId || null,
      competition_name: e.competitionName || null,
      project_id: e.projectId || null,
      project_name: e.projectName || null,
      notes: e.notes || "Migrated from Firestore treasury_expenses",
      status: "posted",
      created_by_uid: e.submittedByUid || "migration",
      created_by_name: e.submittedByName || "Admin (Migrated)",
      approved_by_uid: "migration",
      approved_by_name: e.verifiedBy || "Admin (Migrated)",
      legacy_firestore_id: legacyId,
    });
    if (expErr) throw expErr;
    migratedExpenses++;
  }
  console.log(`Expenses migrated=${migratedExpenses}, skipped/excluded=${skippedExpenses}.`);

  // Write migration audit record
  await supabase.from("audit_logs").insert({
    entity_type: "ledger",
    entity_id: "initial_migration",
    action: "firestore_migration_completed",
    actor_uid: "migration",
    actor_name: "System Migration",
    after_json: {
      profiles: profileRows.length,
      migratedPayments,
      migratedExpenses,
      excludedTestExpenseIds: Array.from(EXCLUDED_TEST_EXPENSE_IDS),
      createdOpenInvoices,
    },
    reason: "Migrated real Firestore payments and expenses; excluded 2 test entries.",
  });

  process.exit(0);
}

run().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
