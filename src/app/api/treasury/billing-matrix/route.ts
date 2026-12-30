import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { getMemberAttendanceStatus, isHeldSession } from "@/lib/scheduleAttendance";
import {
  assertSupabaseServiceRole,
  ensureMemberFeeProfile,
  getAccountsAndCategories,
  getCurrentMonthKey,
  getFiscalYearsState,
  getRecentMonths,
  logAudit,
  notifyUser,
  requireAdminOrPerm,
  resolveAccountForMethod,
  TreasuryConfigError,
  uploadReceiptDataUrl,
} from "@/lib/treasuryServer";
import { formatBdt, formatMonthShort } from "@/lib/treasuryTypes";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, ["manage_finance", "manage_members"]);
    assertSupabaseServiceRole();

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const yearParam = (req.nextUrl.searchParams.get("year") || "").trim().toLowerCase();
    const { activeYear } = await getFiscalYearsState();
    const selectedYear: number | "all" =
      yearParam === "all"
        ? "all"
        : /^\d{4}$/.test(yearParam)
        ? Number(yearParam)
        : activeYear;

    const currentMonth = getCurrentMonthKey();

    const [usersSnap, sessionsSnap, checkoutsSnap, profilesRes, invoicesRes, subsRes] =
      await Promise.all([
        getDocs(collection(db, "users")),
        getDocs(collection(db, "sessions")),
        getDocs(collection(db, "checkouts")),
        supabaseAdmin.from("member_fee_profiles").select("*"),
        supabaseAdmin.from("member_invoices").select("*").order("created_at", { ascending: true }),
        supabaseAdmin
          .from("payment_submissions")
          .select("id, member_uid, status")
          .eq("status", "pending"),
      ]);

    if (profilesRes.error) throw profilesRes.error;
    if (invoicesRes.error) throw invoicesRes.error;

    // Build month columns scoped cleanly to selectedYear
    let months: string[];
    if (selectedYear === "all") {
      const monthCount = Number(req.nextUrl.searchParams.get("months") || 6);
      months = getRecentMonths(Math.min(12, Math.max(3, monthCount)));
    } else {
      const billedMonths = new Set<string>();
      (invoicesRes.data || []).forEach((inv) => {
        if (
          inv.invoice_type === "monthly" &&
          typeof inv.billing_month === "string" &&
          inv.billing_month.startsWith(`${selectedYear}-`)
        ) {
          billedMonths.add(inv.billing_month);
        }
      });
      if (billedMonths.size === 0) {
        months = [`${selectedYear}-01`, `${selectedYear}-02`, `${selectedYear}-03`, `${selectedYear}-04`];
      } else {
        months = Array.from(billedMonths).sort();
      }
    }

    const profilesByUid = new Map((profilesRes.data || []).map((p) => [p.member_uid, p]));
    const invoicesByUid = new Map<string, any[]>();
    (invoicesRes.data || []).forEach((inv) => {
      const list = invoicesByUid.get(inv.member_uid) || [];
      list.push({
        ...inv,
        amount_due_bdt: Number(inv.amount_due_bdt || 0),
        amount_paid_bdt: Number(inv.amount_paid_bdt || 0),
      });
      invoicesByUid.set(inv.member_uid, list);
    });

    const pendingSubCountByUid = new Map<string, number>();
    (subsRes.data || []).forEach((s) => {
      pendingSubCountByUid.set(s.member_uid, (pendingSubCountByUid.get(s.member_uid) || 0) + 1);
    });

    const allSessions = sessionsSnap.docs.map((d) => d.data() as any);
    const heldSessions = allSessions.filter((s) => isHeldSession(s));
    const totalSessions = heldSessions.length;

    const nowMs = Date.now();
    const checkouts = checkoutsSnap.docs.map((d) => d.data());

    const activeUsers = usersSnap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as any) }))
      .filter((u) => u.role === "member" || u.role === "admin");

    // Ensure every active user has a Supabase member_fee_profile row
    for (const u of activeUsers) {
      if (!profilesByUid.has(u.uid)) {
        const created = await ensureMemberFeeProfile(u.uid, u);
        profilesByUid.set(u.uid, created);
      }
    }

    const rows = activeUsers.map((u) => {
      const prof = profilesByUid.get(u.uid)!;
      const memberInvs = invoicesByUid.get(u.uid) || [];
      const enrollmentInvoice =
        memberInvs.find((i) => i.invoice_type === "enrollment" && i.status !== "waived") || null;

      const monthlyInvoices: Record<string, any | null> = {};
      months.forEach((m) => {
        monthlyInvoices[m] =
          memberInvs.find(
            (i) => i.invoice_type === "monthly" && i.billing_month === m && i.status !== "waived"
          ) || null;
      });

      const customInvoices = memberInvs.filter(
        (i) => i.invoice_type !== "enrollment" && i.invoice_type !== "monthly"
      );

      const unpaidInvs = memberInvs.filter((i) => {
        if (i.status !== "unpaid" && i.status !== "partial") return false;
        if (selectedYear === "all") return true;
        return i.invoice_type === "enrollment" || Number(i.fiscal_year) === selectedYear;
      });
      const totalDueBdt =
        prof.billing_status === "exempt"
          ? 0
          : unpaidInvs.reduce(
              (sum, i) => sum + Math.max(0, Number(i.amount_due_bdt) - Number(i.amount_paid_bdt)),
              0
            );

      const attendedSessions = heldSessions.filter((s) => {
        const st = getMemberAttendanceStatus(s, u.uid, u.email);
        return st === "present" || st === "late";
      }).length;
      const attendancePct =
        totalSessions > 0 ? Math.round((attendedSessions / totalSessions) * 100) : 0;

      const memberCheckouts = checkouts.filter(
        (c) =>
          (c.userId === u.uid || (u.email && String(c.checkedOutBy || "").toLowerCase() === String(u.email).toLowerCase())) &&
          String(c.status || "").toLowerCase() !== "returned"
      );
      const overdueCheckoutsCount = memberCheckouts.filter((c) => {
        if (!c.expectedReturnDate) return false;
        const dueMs = new Date(`${c.expectedReturnDate}T23:59:59`).getTime();
        return !Number.isNaN(dueMs) && nowMs > dueMs;
      }).length;

      return {
        uid: u.uid,
        name: u.name || u.displayName || u.email || "Member",
        email: u.email || "",
        username: u.username || "",
        phone: u.phone || "",
        memberCode: u.memberCode || "",
        role: u.role || "member",
        roleTitle: u.roleTitle || "",
        rolePreset: u.rolePreset || "",
        permissions: Array.isArray(u.permissions) ? u.permissions : [],
        allowedCourses: Array.isArray(u.allowedCourses) ? u.allowedCourses : [],
        unlockAllClasses: Boolean(u.unlockAllClasses),
        unlockedClassIds: Array.isArray(u.unlockedClassIds) ? u.unlockedClassIds : [],
        accessPaused: Boolean(u.accessPaused ?? prof.access_paused),
        classLevel: u.classLevel || "",
        institution: u.institution || "",
        joinedAt: u.joinedAt || u.createdAt || "",
        feeProfile: {
          ...prof,
          enrollment_fee_bdt: Number(prof.enrollment_fee_bdt || 0),
          monthly_fee_bdt: Number(prof.monthly_fee_bdt || 0),
        },
        enrollmentInvoice,
        monthlyInvoices,
        customInvoices,
        allInvoices: memberInvs,
        totalDueBdt,
        unpaidCount: unpaidInvs.length,
        pendingSubmissionCount: pendingSubCountByUid.get(u.uid) || 0,
        attendancePct,
        attendedSessions,
        totalSessions,
        activeCheckoutsCount: memberCheckouts.length,
        overdueCheckoutsCount,
      };
    });

    // Sort: admins first or members with dues? Alphabetical with admins at bottom feels cleanest for billing
    rows.sort((a, b) => {
      if (a.role === "admin" && b.role !== "admin") return -1;
      if (a.role !== "admin" && b.role === "admin") return 1;
      return a.name.localeCompare(b.name);
    });

    return NextResponse.json({
      ok: true,
      currentMonth,
      months,
      rows,
    });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load billing matrix." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_finance", "manage_members"]);
    assertSupabaseServiceRole();
    const body = await req.json();
    const action = String(body?.action || "");

    // 1. Ensure profile + initial invoices (called when approving recruit or creating member)
    if (action === "init_member") {
      const memberUid = String(body?.memberUid || "").trim();
      if (!memberUid) {
        return NextResponse.json({ ok: false, error: "memberUid is required." }, { status: 400 });
      }
      const currentMonth = getCurrentMonthKey();
      const rawStartMonth = String(body?.billingStartMonth || "").trim();
      const billingStartMonth = /^\d{4}-\d{2}$/.test(rawStartMonth) ? rawStartMonth : currentMonth;

      const prof = await ensureMemberFeeProfile(memberUid, {
        name: body?.name,
        email: body?.email,
        memberCode: body?.memberCode,
        role: body?.role || "member",
        billingStartMonth,
      });

      let createdCount = 0;
      if (prof.billing_status !== "exempt") {
        if (Number(prof.enrollment_fee_bdt) > 0) {
          const { error } = await supabaseAdmin.from("member_invoices").insert({
            member_uid: memberUid,
            invoice_type: "enrollment",
            billing_month: null,
            title: "Enrollment Fee (One-Time)",
            amount_due_bdt: Number(prof.enrollment_fee_bdt),
            amount_paid_bdt: 0,
            status: "unpaid",
            created_by_uid: caller.uid,
          });
          if (!error) createdCount++;
        }
        // Only bill the monthly fee immediately if their start month is current or earlier.
        // Future start months (e.g. joining Dec 27, starting Jan 2027) get billed when that month is generated.
        if (Number(prof.monthly_fee_bdt) > 0 && billingStartMonth <= currentMonth) {
          const { error } = await supabaseAdmin.from("member_invoices").insert({
            member_uid: memberUid,
            invoice_type: "monthly",
            billing_month: billingStartMonth,
            title: `Monthly Fee — ${formatMonthShort(billingStartMonth)}`,
            amount_due_bdt: Number(prof.monthly_fee_bdt),
            amount_paid_bdt: 0,
            due_date: `${billingStartMonth}-05`,
            status: "unpaid",
            created_by_uid: caller.uid,
          });
          if (!error) createdCount++;
        }
      }

      if (body?.sendWelcomeNotification) {
        await notifyUser({
          userId: memberUid,
          recipientEmail: body?.email || prof.member_email,
          recipientName: body?.name || prof.member_name,
          title: "Welcome to RoboBee Innovators!",
          message:
            billingStartMonth > currentMonth
              ? `Your membership is now active. Enrollment fee is ready in My Fees & Claims, and monthly fees start ${formatMonthShort(billingStartMonth)}.`
              : "Your membership is now active. Check your Classes to start learning and My Fees & Claims for your lab dues.",
          type: "membership_approved",
          link: "/dashboard",
          senderEmail: caller.email,
          senderName: caller.name,
        });
      }

      await logAudit({
        entityType: "member",
        entityId: memberUid,
        memberUid,
        action: "billing_initialized",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { createdInvoices: createdCount, billingStatus: prof.billing_status, billingStartMonth },
      });

      return NextResponse.json({ ok: true, profile: prof, createdInvoices: createdCount, billingStartMonth });
    }

    // 2. Bulk-generate monthly invoices for all non-exempt active members
    if (action === "generate_month") {
      const billingMonth = String(body?.billingMonth || getCurrentMonthKey()).trim();
      if (!/^\d{4}-\d{2}$/.test(billingMonth)) {
        return NextResponse.json({ ok: false, error: "billingMonth must be YYYY-MM." }, { status: 400 });
      }

      const { data: profiles, error: pErr } = await supabaseAdmin
        .from("member_fee_profiles")
        .select("*")
        .neq("billing_status", "exempt");
      if (pErr) throw pErr;

      let created = 0;
      let skipped = 0;
      for (const prof of profiles || []) {
        const fee = Number(prof.monthly_fee_bdt || 0);
        if (fee <= 0) {
          skipped++;
          continue;
        }
        // Respect each member's billing_start_month so future joiners aren't billed early
        const startMonth = typeof prof.billing_start_month === "string" ? prof.billing_start_month.trim() : "";
        if (/^\d{4}-\d{2}$/.test(startMonth) && billingMonth < startMonth) {
          skipped++;
          continue;
        }
        const { error } = await supabaseAdmin.from("member_invoices").insert({
          member_uid: prof.member_uid,
          invoice_type: "monthly",
          billing_month: billingMonth,
          title: `Monthly Fee — ${formatMonthShort(billingMonth)}`,
          amount_due_bdt: fee,
          amount_paid_bdt: 0,
          due_date: `${billingMonth}-05`,
          status: "unpaid",
          created_by_uid: caller.uid,
        });
        if (error) skipped++;
        else created++;
      }

      await logAudit({
        entityType: "invoice",
        entityId: billingMonth,
        action: "bulk_monthly_invoices_generated",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { billingMonth, created, skipped },
      });

      return NextResponse.json({ ok: true, billingMonth, created, skipped });
    }

    // 3. Create a custom or single invoice for a member
    if (action === "create_invoice") {
      const memberUid = String(body?.memberUid || "").trim();
      const invoiceType = String(body?.invoiceType || "other");
      const billingMonth = body?.billingMonth ? String(body.billingMonth).trim() : null;
      const title = String(body?.title || "").trim();
      const amountDue = Number(body?.amountDueBdt || 0);

      if (!memberUid || !title || amountDue <= 0) {
        return NextResponse.json(
          { ok: false, error: "Member, title, and a positive BDT amount are required." },
          { status: 400 }
        );
      }

      await ensureMemberFeeProfile(memberUid, {
        name: body?.memberName,
        email: body?.memberEmail,
      });

      const { data: inv, error } = await supabaseAdmin
        .from("member_invoices")
        .insert({
          member_uid: memberUid,
          invoice_type: invoiceType,
          billing_month: invoiceType === "monthly" ? billingMonth || getCurrentMonthKey() : null,
          title,
          amount_due_bdt: amountDue,
          amount_paid_bdt: 0,
          due_date: body?.dueDate || null,
          notes: String(body?.notes || "").trim() || null,
          status: "unpaid",
          created_by_uid: caller.uid,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") {
          return NextResponse.json(
            { ok: false, error: "An active invoice of this type/month already exists for this member." },
            { status: 409 }
          );
        }
        throw error;
      }

      await logAudit({
        entityType: "invoice",
        entityId: inv.id,
        memberUid,
        action: "invoice_created",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: inv,
      });

      return NextResponse.json({ ok: true, invoice: inv });
    }

    // 4. Update member fee profile + optional access pause synced to Firestore
    if (action === "update_profile") {
      const memberUid = String(body?.memberUid || "").trim();
      if (!memberUid) {
        return NextResponse.json({ ok: false, error: "memberUid is required." }, { status: 400 });
      }

      const { data: before } = await supabaseAdmin
        .from("member_fee_profiles")
        .select("*")
        .eq("member_uid", memberUid)
        .maybeSingle();

      const billingStatus = ["standard", "scholarship", "exempt"].includes(body?.billingStatus)
        ? body.billingStatus
        : before?.billing_status || "standard";

      const updates: Record<string, any> = {
        billing_status: billingStatus,
        enrollment_fee_bdt:
          billingStatus === "exempt"
            ? 0
            : Math.max(0, Number(body?.enrollmentFeeBdt ?? before?.enrollment_fee_bdt ?? 1000)),
        monthly_fee_bdt:
          billingStatus === "exempt"
            ? 0
            : Math.max(0, Number(body?.monthlyFeeBdt ?? before?.monthly_fee_bdt ?? 1000)),
        billing_start_month: body?.billingStartMonth ?? before?.billing_start_month ?? getCurrentMonthKey(),
        notes: body?.notes !== undefined ? String(body.notes || "").trim() || null : before?.notes || null,
        updated_at: new Date().toISOString(),
        updated_by_uid: caller.uid,
      };

      const accessPauseProvided = typeof body?.accessPaused === "boolean";
      if (accessPauseProvided) {
        updates.access_paused = body.accessPaused;
      }

      const { data: updated, error } = await supabaseAdmin
        .from("member_fee_profiles")
        .upsert({ member_uid: memberUid, ...updates }, { onConflict: "member_uid" })
        .select("*")
        .single();

      if (error) throw error;

      // Sync accessPaused to Firestore users/{uid} so curriculum guards enforce it immediately
      if (accessPauseProvided) {
        await ensureAgentAdminAuth();
        const db = getAgentDb();
        await updateDoc(doc(db, "users", memberUid), {
          accessPaused: body.accessPaused,
          updatedAt: new Date().toISOString(),
        });

        if (before && Boolean(before.access_paused) !== body.accessPaused) {
          await notifyUser({
            userId: memberUid,
            recipientEmail: updated.member_email,
            recipientName: updated.member_name,
            title: body.accessPaused ? "Class Access Paused" : "Class Access Restored",
            message: body.accessPaused
              ? "Your portal class slides have been temporarily paused by Admin. Please check your dues or contact RoboBee Lab."
              : "Your access to RoboBee portal class slides has been restored. Happy building!",
            type: "access_updated",
            link: body.accessPaused ? "/dashboard/finance" : "/dashboard/curriculum",
            senderEmail: caller.email,
            senderName: caller.name,
          });
        }
      }

      await logAudit({
        entityType: "member_fee_profile",
        entityId: memberUid,
        memberUid,
        action: accessPauseProvided && before && Boolean(before.access_paused) !== body.accessPaused
          ? body.accessPaused
            ? "class_access_paused"
            : "class_access_restored"
          : "fee_profile_updated",
        actorUid: caller.uid,
        actorName: caller.name,
        beforeJson: before,
        afterJson: updated,
      });

      return NextResponse.json({ ok: true, profile: updated });
    }

    // 5. Waive invoice with reason
    if (action === "waive_invoice") {
      const invoiceId = String(body?.invoiceId || "").trim();
      const reason = String(body?.reason || "").trim();
      if (!invoiceId || reason.length < 2) {
        return NextResponse.json(
          { ok: false, error: "invoiceId and a brief reason are required." },
          { status: 400 }
        );
      }

      const { data: before } = await supabaseAdmin
        .from("member_invoices")
        .select("*")
        .eq("id", invoiceId)
        .single();
      if (!before) {
        return NextResponse.json({ ok: false, error: "Invoice not found." }, { status: 404 });
      }

      const { data: updated, error } = await supabaseAdmin
        .from("member_invoices")
        .update({
          status: "waived",
          waive_reason: reason,
          updated_at: new Date().toISOString(),
        })
        .eq("id", invoiceId)
        .select("*")
        .single();
      if (error) throw error;

      await logAudit({
        entityType: "invoice",
        entityId: invoiceId,
        memberUid: before.member_uid,
        action: "invoice_waived",
        actorUid: caller.uid,
        actorName: caller.name,
        beforeJson: before,
        afterJson: updated,
        reason,
      });

      return NextResponse.json({ ok: true, invoice: updated });
    }

    // 5b. Delete an unpaid mistaken invoice (never allows deleting paid/partial invoices)
    if (action === "delete_invoice") {
      const invoiceId = String(body?.invoiceId || "").trim();
      if (!invoiceId) {
        return NextResponse.json({ ok: false, error: "invoiceId is required." }, { status: 400 });
      }
      const { data: before } = await supabaseAdmin
        .from("member_invoices")
        .select("*")
        .eq("id", invoiceId)
        .maybeSingle();
      if (!before) {
        return NextResponse.json({ ok: false, error: "Invoice not found." }, { status: 404 });
      }
      if (before.status !== "unpaid" || Number(before.amount_paid_bdt || 0) > 0) {
        return NextResponse.json(
          { ok: false, error: "Only completely unpaid invoices can be deleted. Waive or void paid items instead." },
          { status: 409 }
        );
      }

      const { error: delErr } = await supabaseAdmin
        .from("member_invoices")
        .delete()
        .eq("id", invoiceId);
      if (delErr) throw delErr;

      await logAudit({
        entityType: "invoice",
        entityId: invoiceId,
        memberUid: before.member_uid,
        action: "invoice_deleted",
        actorUid: caller.uid,
        actorName: caller.name,
        beforeJson: before,
        reason: String(body?.reason || "Removed unpaid invoice").trim() || null,
      });

      return NextResponse.json({ ok: true, deletedId: invoiceId });
    }

    // 6. Admin 1-click Collect Fee (Cash / bKash / Bank) across 1+ invoices
    if (action === "record_payment") {
      const memberUid = String(body?.memberUid || "").trim();
      const method = ["bKash", "Cash", "Bank"].includes(body?.method) ? body.method : "Cash";
      const txnRef = String(body?.txnRef || "").trim() || null;
      const notes = String(body?.notes || "").trim() || null;
      const txnDate = body?.txnDate ? new Date(body.txnDate).toISOString() : new Date().toISOString();
      const invoiceIdsInput: string[] = Array.isArray(body?.invoiceIds)
        ? body.invoiceIds.filter(Boolean)
        : [];

      if (!memberUid) {
        return NextResponse.json({ ok: false, error: "memberUid is required." }, { status: 400 });
      }

      const prof = await ensureMemberFeeProfile(memberUid, {
        name: body?.memberName,
        email: body?.memberEmail,
      });
      const { accounts, categories } = await getAccountsAndCategories();
      const accountId =
        body?.accountId && accounts.some((a) => a.id === body.accountId)
          ? body.accountId
          : resolveAccountForMethod(accounts, method)?.id;

      if (!accountId) {
        return NextResponse.json({ ok: false, error: "Treasury account not found." }, { status: 400 });
      }

      let targetInvoices: any[] = [];
      if (invoiceIdsInput.length > 0) {
        const { data, error } = await supabaseAdmin
          .from("member_invoices")
          .select("*")
          .eq("member_uid", memberUid)
          .in("id", invoiceIdsInput);
        if (error) throw error;
        targetInvoices = data || [];
      } else if (body?.adHocTitle && Number(body?.amountBdt) > 0) {
        // Create invoice on the fly so billing matrix stays synced
        const adHocType = body?.adHocType || "other";
        const { data: createdInv, error } = await supabaseAdmin
          .from("member_invoices")
          .insert({
            member_uid: memberUid,
            invoice_type: adHocType,
            billing_month: adHocType === "monthly" ? body?.adHocMonth || getCurrentMonthKey() : null,
            title: String(body.adHocTitle).trim(),
            amount_due_bdt: Number(body.amountBdt),
            amount_paid_bdt: 0,
            status: "unpaid",
            created_by_uid: caller.uid,
          })
          .select("*")
          .single();
        if (error) throw error;
        targetInvoices = [createdInv];
      }

      if (targetInvoices.length === 0) {
        return NextResponse.json({ ok: false, error: "Select at least one invoice to collect." }, { status: 400 });
      }

      const computedTotal = targetInvoices.reduce(
        (sum, inv) => sum + Math.max(0, Number(inv.amount_due_bdt) - Number(inv.amount_paid_bdt)),
        0
      );
      const amountBdt = Number(body?.amountBdt || computedTotal);
      if (amountBdt <= 0) {
        return NextResponse.json({ ok: false, error: "Amount must be greater than 0 BDT." }, { status: 400 });
      }

      let receiptPath: string | null = null;
      if (body?.receiptDataUrl && typeof body.receiptDataUrl === "string") {
        receiptPath = await uploadReceiptDataUrl(body.receiptDataUrl, "ledger");
      }

      const primaryType = targetInvoices[0].invoice_type;
      const catSlug =
        primaryType === "enrollment"
          ? "enrollment_fees"
          : primaryType === "monthly"
          ? "monthly_dues"
          : primaryType === "workshop"
          ? "workshop_revenue"
          : primaryType === "competition"
          ? "competition_income"
          : "other_income";
      const categoryId = categories.find((c) => c.slug === catSlug)?.id || null;

      const labelList = targetInvoices.map((i) => i.title).join(", ");
      const ledgerTitle = `${prof.member_name || "Member"} — ${labelList}`;

      const { data: ledgerRow, error: ledErr } = await supabaseAdmin
        .from("ledger_transactions")
        .insert({
          direction: "income",
          account_id: accountId,
          category_id: categoryId,
          amount_bdt: amountBdt,
          title: ledgerTitle,
          txn_date: txnDate,
          method,
          txn_ref: txnRef,
          member_uid: memberUid,
          member_name: prof.member_name || "Member",
          invoice_ids: targetInvoices.map((i) => i.id),
          receipt_path: receiptPath,
          notes,
          status: "posted",
          created_by_uid: caller.uid,
          created_by_name: caller.name,
          approved_by_uid: caller.uid,
          approved_by_name: caller.name,
        })
        .select("*")
        .single();

      if (ledErr) {
        if (ledErr.code === "23505") {
          return NextResponse.json(
            { ok: false, error: `Transaction ID "${txnRef}" was already used.` },
            { status: 409 }
          );
        }
        throw ledErr;
      }

      // Allocate paid amount across target invoices
      let remaining = amountBdt;
      for (const inv of targetInvoices) {
        const balance = Math.max(0, Number(inv.amount_due_bdt) - Number(inv.amount_paid_bdt));
        if (remaining <= 0) break;
        const apply = Math.min(remaining, balance > 0 ? balance : remaining);
        const newPaid = Number(inv.amount_paid_bdt) + apply;
        const newStatus = newPaid >= Number(inv.amount_due_bdt) ? "paid" : "partial";
        remaining -= apply;
        await supabaseAdmin
          .from("member_invoices")
          .update({
            amount_paid_bdt: newPaid,
            status: newStatus,
            updated_at: new Date().toISOString(),
          })
          .eq("id", inv.id);
      }

      await logAudit({
        entityType: "ledger",
        entityId: ledgerRow.id,
        memberUid,
        action: "fee_collected_by_admin",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { amountBdt, method, txnRef, invoiceIds: targetInvoices.map((i) => i.id) },
      });

      await notifyUser({
        userId: memberUid,
        recipientEmail: prof.member_email,
        recipientName: prof.member_name,
        title: `Payment Verified: ${formatBdt(amountBdt)}`,
        message: `Your ${method} payment for ${labelList} has been verified (Receipt ${ledgerRow.receipt_no}). Download your PDF receipt anytime in My Fees & Claims.`,
        type: "payment_verified",
        link: "/dashboard/finance",
        senderEmail: caller.email,
        senderName: caller.name,
        metadata: { ledgerId: ledgerRow.id, receiptNo: ledgerRow.receipt_no, amountBdt },
      });

      return NextResponse.json({
        ok: true,
        transaction: { ...ledgerRow, amount_bdt: Number(ledgerRow.amount_bdt) },
      });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const status = err instanceof TreasuryConfigError ? 503 : /token|access/i.test(err?.message || "") ? 403 : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to execute billing action." },
      { status }
    );
  }
}
