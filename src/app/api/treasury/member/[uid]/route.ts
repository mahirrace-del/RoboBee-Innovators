import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { getMemberAttendanceStatus, isHeldSession } from "@/lib/scheduleAttendance";
import {
  assertSupabaseServiceRole,
  ensureMemberFeeProfile,
  getAccountsAndCategories,
  requireAdminOrPerm,
  signReceiptUrls,
  TreasuryConfigError,
} from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    await requireAdminOrPerm(req, ["manage_members", "manage_finance"]);
    assertSupabaseServiceRole();
    const { uid } = await context.params;

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const userSnap = await getDoc(doc(db, "users", uid));
    if (!userSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Member not found." }, { status: 404 });
    }
    const memberData = { uid, ...(userSnap.data() as any) };
    const memberEmailLower = String(memberData.email || "").toLowerCase().trim();

    const feeProfile = await ensureMemberFeeProfile(uid, memberData);

    const [
      { accounts, categories },
      invRes,
      subRes,
      ledRes,
      claimRes,
      auditRes,
      supaTasksRes,
      sessionsSnap,
      checkoutsSnap,
      fsTasksSnap,
      profileReqsSnap,
    ] = await Promise.all([
      getAccountsAndCategories(),
      supabaseAdmin
        .from("member_invoices")
        .select("*")
        .eq("member_uid", uid)
        .order("billing_month", { ascending: false, nullsFirst: true })
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("payment_submissions")
        .select("*")
        .eq("member_uid", uid)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("ledger_transactions")
        .select("*")
        .eq("member_uid", uid)
        .eq("direction", "income")
        .eq("status", "posted")
        .eq("is_founder_confidential", false)
        .order("txn_date", { ascending: false }),
      supabaseAdmin
        .from("expense_claims")
        .select("*")
        .eq("submitted_by_uid", uid)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("audit_logs")
        .select("*")
        .eq("member_uid", uid)
        .eq("is_founder_confidential", false)
        .order("created_at", { ascending: false })
        .limit(20),
      supabaseAdmin
        .from("tasks")
        .select("id, title, stage, status, priority, due_date, assigned_to, assigned_to_emails, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      getDocs(collection(db, "sessions")),
      getDocs(collection(db, "checkouts")),
      getDocs(collection(db, "tasks")),
      getDocs(collection(db, "profile_change_requests")),
    ]);

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const accMap = new Map(accounts.map((a) => [a.id, a]));

    const allSessions = sessionsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    const heldSessions = allSessions.filter((s) => isHeldSession(s));
    const attendedSessions = heldSessions.filter((s) => {
      const st = getMemberAttendanceStatus(s, uid, memberEmailLower);
      return st === "present" || st === "late";
    }).length;
    const attendancePct =
      heldSessions.length > 0 ? Math.round((attendedSessions / heldSessions.length) * 100) : 0;

    const activeCheckouts = checkoutsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter(
        (c) =>
          (c.userId === uid || (memberEmailLower && String(c.checkedOutBy || "").toLowerCase() === memberEmailLower)) &&
          String(c.status || "").toLowerCase() !== "returned"
      );

    // Merge Supabase tasks + Firestore tasks assigned to this member
    const seenTaskTitles = new Set<string>();
    const recentTasks: any[] = [];
    for (const t of supaTasksRes.data || []) {
      const assigned =
        (memberEmailLower && String(t.assigned_to || "").toLowerCase().includes(memberEmailLower)) ||
        (Array.isArray(t.assigned_to_emails) &&
          memberEmailLower &&
          t.assigned_to_emails.some((e: string) => String(e).toLowerCase() === memberEmailLower));
      if (assigned) {
        seenTaskTitles.add(String(t.title || "").toLowerCase());
        recentTasks.push({
          id: t.id,
          title: t.title,
          stage: t.stage || t.status || "backlog",
          priority: t.priority || "Medium",
          dueDate: t.due_date || null,
          source: "supabase",
        });
      }
    }
    for (const d of fsTasksSnap.docs) {
      const t = d.data() as any;
      const assigned =
        memberEmailLower &&
        (String(t.assignedTo || "").toLowerCase().includes(memberEmailLower) ||
          (Array.isArray(t.assignedToEmails) &&
            t.assignedToEmails.some((e: string) => String(e).toLowerCase() === memberEmailLower)));
      if (assigned && !seenTaskTitles.has(String(t.title || "").toLowerCase())) {
        recentTasks.push({
          id: d.id,
          title: t.title || "Task",
          stage: t.stage || t.status || "pending",
          priority: t.priority || "Medium",
          dueDate: t.dueDate || null,
          source: "firestore",
        });
      }
    }

    const pendingProfileRequests = profileReqsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((r) => r.uid === uid && r.status === "pending");

    const signedUrls = await signReceiptUrls([
      ...(subRes.data || []).map((s) => s.receipt_path),
      ...(claimRes.data || []).map((c) => c.receipt_path),
    ]);

    return NextResponse.json({
      ok: true,
      member: memberData,
      feeProfile: {
        ...feeProfile,
        enrollment_fee_bdt: Number(feeProfile.enrollment_fee_bdt || 0),
        monthly_fee_bdt: Number(feeProfile.monthly_fee_bdt || 0),
      },
      invoices: (invRes.data || []).map((i) => ({
        ...i,
        amount_due_bdt: Number(i.amount_due_bdt || 0),
        amount_paid_bdt: Number(i.amount_paid_bdt || 0),
      })),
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
      auditLogs: auditRes.data || [],
      accounts,
      attendance: {
        pct: attendancePct,
        attended: attendedSessions,
        total: heldSessions.length,
      },
      activeCheckouts,
      recentTasks: recentTasks.slice(0, 12),
      pendingProfileRequests,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load member snapshot." },
      { status }
    );
  }
}
