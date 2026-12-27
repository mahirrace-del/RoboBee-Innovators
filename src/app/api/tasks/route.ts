import { NextRequest, NextResponse } from "next/server";
import { addDoc, collection, doc, getDoc, increment, serverTimestamp, updateDoc } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { notifyTaskAssigned } from "@/lib/notifications";
import {
  assertSupabaseServiceRole,
  logAudit,
  requireAdminOrPerm,
  requireMemberAuth,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import {
  getDueDateMeta,
  normalizeTaskPriority,
  normalizeTaskStage,
  type LinkedBomLite,
  type SprintTask,
  type TaskAssignee,
  type TaskComment,
  type TaskReservedPart,
  type TaskSubtask,
} from "@/lib/taskTypes";

export const runtime = "nodejs";

function isCallerAssignedToRow(row: any, emailLower: string): boolean {
  if (!emailLower) return false;
  const assignedTo = String(row.assigned_to || "").trim().toLowerCase();
  if (assignedTo === "general") return true;
  if (assignedTo === emailLower || assignedTo.includes(emailLower)) return true;
  if (
    Array.isArray(row.assigned_to_emails) &&
    row.assigned_to_emails.some(
      (e: any) => String(e || "").trim().toLowerCase() === emailLower || String(e || "").toUpperCase() === "GENERAL"
    )
  ) {
    return true;
  }
  if (
    Array.isArray(row.assigned_members) &&
    row.assigned_members.some((m: any) => String(m?.email || "").trim().toLowerCase() === emailLower)
  ) {
    return true;
  }
  return false;
}

function dedupeAssignees(membersInput: any[], emailsInput: string[]): {
  assignedTo: string;
  assignedToName: string | null;
  assignedToEmails: string[];
  assignedMembers: TaskAssignee[];
  isGeneral: boolean;
} {
  const rawEmails = Array.isArray(emailsInput) ? emailsInput : [];
  if (
    rawEmails.some((e) => String(e || "").trim().toUpperCase() === "GENERAL")
  ) {
    return {
      assignedTo: "GENERAL",
      assignedToName: "All Members",
      assignedToEmails: ["GENERAL"],
      assignedMembers: [],
      isGeneral: true,
    };
  }

  const seen = new Set<string>();
  const cleanMembers: TaskAssignee[] = [];
  for (const m of Array.isArray(membersInput) ? membersInput : []) {
    const email = String(m?.email || "").trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    cleanMembers.push({
      id: m?.id ? String(m.id) : undefined,
      name: String(m?.name || m?.username || email.split("@")[0]).trim(),
      email,
      username: m?.username ? String(m.username) : undefined,
    });
  }
  for (const rawEmail of rawEmails) {
    const email = String(rawEmail || "").trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    cleanMembers.push({ name: email.split("@")[0], email });
  }

  if (cleanMembers.length === 0) {
    return {
      assignedTo: "GENERAL",
      assignedToName: "All Members",
      assignedToEmails: ["GENERAL"],
      assignedMembers: [],
      isGeneral: true,
    };
  }

  const assignedToEmails = cleanMembers.map((m) => m.email);
  const assignedTo = assignedToEmails.join(", ");
  const assignedToName =
    cleanMembers.length === 1
      ? cleanMembers[0].name
      : `${cleanMembers.length} Members`;

  return {
    assignedTo,
    assignedToName,
    assignedToEmails,
    assignedMembers: cleanMembers,
    isGeneral: false,
  };
}

export async function GET(req: NextRequest) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();

    const includeDiscussion =
      req.nextUrl.searchParams.get("includeDiscussion") === "true" && caller.role === "admin";
    const isAdmin = caller.role === "admin";
    const callerEmail = caller.email.toLowerCase();

    const [tasksRes, subtasksRes, commentsRes, bomsRes, bomItemsRes] = await Promise.all([
      supabaseAdmin.from("tasks").select("*").order("created_at", { ascending: false }),
      supabaseAdmin
        .from("task_subtasks")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabaseAdmin
        .from("task_comments")
        .select("*")
        .order("created_at", { ascending: true }),
      supabaseAdmin.from("project_boms").select("id, title, funding_source, status, competition_id, competition_name, task_id"),
      supabaseAdmin
        .from("project_bom_items")
        .select("bom_id, source_type, quantity, est_unit_price_bdt, actual_unit_price_bdt, status"),
    ]);

    if (tasksRes.error) throw tasksRes.error;

    const subtasksByTask = new Map<string, TaskSubtask[]>();
    for (const st of subtasksRes.data || []) {
      const list = subtasksByTask.get(st.task_id) || [];
      list.push(st as TaskSubtask);
      subtasksByTask.set(st.task_id, list);
    }

    const commentsByTask = new Map<string, TaskComment[]>();
    for (const cm of commentsRes.data || []) {
      const list = commentsByTask.get(cm.task_id) || [];
      list.push(cm as TaskComment);
      commentsByTask.set(cm.task_id, list);
    }

    // Aggregate BOM totals
    const bomTotals = new Map<string, { est: number; actual: number; count: number }>();
    for (const it of bomItemsRes.data || []) {
      const cur = bomTotals.get(it.bom_id) || { est: 0, actual: 0, count: 0 };
      cur.count += 1;
      if (it.source_type !== "inventory") {
        if (["to_buy", "requested", "approved"].includes(it.status)) {
          cur.est += Number(it.est_unit_price_bdt || 0) * Number(it.quantity || 1);
        }
        if (
          it.actual_unit_price_bdt !== null &&
          ["purchased", "returned_to_shelf", "consumed"].includes(it.status)
        ) {
          cur.actual += Number(it.actual_unit_price_bdt || 0) * Number(it.quantity || 1);
        }
      }
      bomTotals.set(it.bom_id, cur);
    }

    const allBoms: Array<LinkedBomLite & { task_id: string | null }> = (bomsRes.data || []).map((b: any) => {
      const t = bomTotals.get(b.id) || { est: 0, actual: 0, count: 0 };
      return {
        id: b.id,
        title: b.title,
        funding_source: b.funding_source === "competition" ? "competition" : "lab",
        status: b.status,
        competition_id: b.competition_id || null,
        competition_name: b.competition_name || null,
        task_id: b.task_id || null,
        est_to_buy_bdt: t.est,
        actual_spent_bdt: t.actual,
        items_count: t.count,
      };
    });

    const tasks: SprintTask[] = [];
    let backlog = 0;
    let inProgress = 0;
    let inReview = 0;
    let completed = 0;
    let overdue = 0;

    for (const row of tasksRes.data || []) {
      const stage = normalizeTaskStage(row.stage, row.status);
      if (stage === "in_discussion" && !includeDiscussion) continue;
      if (!isAdmin && !isCallerAssignedToRow(row, callerEmail)) continue;

      const linkedBoms = allBoms
        .filter((b) => (row.bom_id && b.id === row.bom_id) || b.task_id === row.id)
        .map(({ task_id: _omit, ...rest }) => rest);

      // Fold any legacy query notes from attachments if task_comments is empty
      const dbComments = commentsByTask.get(row.id) || [];
      let comments: TaskComment[] = dbComments;
      if (Array.isArray(row.attachments) && row.attachments.length > 0) {
        const legacyNotes = row.attachments
          .filter((a: any) => a && typeof a.text === "string" && a.text.trim())
          .map((a: any, idx: number): TaskComment => ({
            id: a.id || `legacy_${row.id}_${idx}`,
            task_id: row.id,
            author_uid: null,
            author_name: String(a.author || "Team Member"),
            author_email: null,
            body: String(a.text),
            created_at: a.createdAt || row.created_at || new Date().toISOString(),
          }));
        if (legacyNotes.length > 0) {
          comments = [...legacyNotes, ...dbComments];
        }
      }

      const assignedToEmails: string[] = Array.isArray(row.assigned_to_emails) && row.assigned_to_emails.length > 0
        ? row.assigned_to_emails.map((e: any) => String(e))
        : row.assigned_to
        ? String(row.assigned_to).split(",").map((s: string) => s.trim()).filter(Boolean)
        : ["GENERAL"];

      const reservedParts: TaskReservedPart[] = Array.isArray(row.reserved_parts)
        ? row.reserved_parts
        : [];

      const dueMeta = getDueDateMeta(row.due_date, stage);
      if (stage === "backlog") backlog += 1;
      else if (stage === "in_progress") inProgress += 1;
      else if (stage === "in_review") inReview += 1;
      else if (stage === "completed") completed += 1;
      if (dueMeta?.tone === "overdue") overdue += 1;

      tasks.push({
        id: row.id,
        title: String(row.title || "Untitled Task"),
        description: String(row.description || ""),
        assignedTo: String(row.assigned_to || "GENERAL"),
        assignedToName: row.assigned_to_name || null,
        assignedToEmails,
        assignedMembers: Array.isArray(row.assigned_members) ? row.assigned_members : [],
        assignedBy: row.assigned_by || null,
        status: String(row.status || "pending"),
        stage,
        priority: normalizeTaskPriority(row.priority),
        dueDate: row.due_date || null,
        competitionId: row.competition_id || null,
        competitionName: row.competition_name || null,
        segmentId: row.segment_id || null,
        segmentName: row.segment_name || null,
        projectId: row.project_id || null,
        projectName: row.project_name || null,
        bomId: row.bom_id || null,
        conversationId: row.conversation_id || null,
        guardianPhone: row.guardian_phone || null,
        studentName: row.student_name || null,
        schoolName: row.school_name || null,
        classGrade: row.class_grade || null,
        budgetBdt: row.budget_bdt !== null && row.budget_bdt !== undefined ? Number(row.budget_bdt) : null,
        reservedParts,
        source: row.source || "portal",
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || row.created_at || null,
        completedAt: row.completed_at || null,
        completedBy: row.completed_by || null,
        subtasks: subtasksByTask.get(row.id) || [],
        comments,
        linkedBoms,
      });
    }

    return NextResponse.json({
      ok: true,
      tasks,
      stats: {
        total: tasks.length,
        backlog,
        inProgress,
        inReview,
        completed,
        overdue,
      },
    });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /token|auth/i.test(err?.message || "")
        ? 401
        : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load tasks." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await requireAdminOrPerm(req, [
      "manage_members",
      "manage_competitions",
      "manage_store",
      "manage_tasks",
    ]);
    assertSupabaseServiceRole();
    const body = await req.json();

    const title = String(body?.title || "").trim();
    if (!title) {
      return NextResponse.json({ ok: false, error: "Task title is required." }, { status: 400 });
    }

    const description = String(body?.description || "").trim();
    const stage = normalizeTaskStage(body?.stage || "backlog");
    const priority = normalizeTaskPriority(body?.priority || "Medium");
    const dueDate = body?.dueDate ? String(body.dueDate).trim() || null : null;
    const competitionId = body?.competitionId ? String(body.competitionId).trim() || null : null;
    const competitionName = competitionId ? String(body?.competitionName || "").trim() || null : null;
    const segmentId = competitionId && body?.segmentId ? String(body.segmentId).trim() || null : null;
    const segmentName = competitionId && body?.segmentName ? String(body.segmentName).trim() || null : null;
    const bomId = body?.bomId ? String(body.bomId).trim() || null : null;

    const assign = dedupeAssignees(
      body?.assignedMembers || [],
      body?.assignedToEmails || (body?.assignedTo ? String(body.assignedTo).split(",") : [])
    );

    // Optional safe hardware reservation in Firestore inventory & checkouts
    const reservedParts: TaskReservedPart[] = [];
    const reservePartId = String(body?.reservePartId || "").trim();
    const reserveQty = Math.max(0, Math.floor(Number(body?.reserveQty || 0)));
    const autoReserveStock = Boolean(body?.autoReserveStock);

    if (reservePartId && reserveQty > 0) {
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      const invRef = doc(db, "inventory", reservePartId);
      const invSnap = await getDoc(invRef);
      if (invSnap.exists()) {
        const invData = invSnap.data() as any;
        let checkoutId: string | undefined;
        if (autoReserveStock) {
          const onShelf = Number(invData.quantity || 0);
          if (reserveQty > onShelf) {
            return NextResponse.json(
              { ok: false, error: `Only ${onShelf} available on shelf for ${invData.name}.` },
              { status: 409 }
            );
          }
          await updateDoc(invRef, { quantity: increment(-reserveQty) });
          const primaryAssignee = assign.assignedMembers[0];
          const chkRef = await addDoc(collection(db, "checkouts"), {
            partId: reservePartId,
            partName: String(invData.name || "Component"),
            category: String(invData.category || "General"),
            quantity: reserveQty,
            checkedOutBy: assign.isGeneral ? caller.email : assign.assignedToEmails[0] || caller.email,
            userId: primaryAssignee?.id || caller.uid,
            userName: assign.isGeneral ? "Open Team Task" : primaryAssignee?.name || assign.assignedToName || "Member",
            checkedOutAt: serverTimestamp(),
            expectedReturnDate: dueDate || null,
            status: "Checked Out",
            competitionId,
            competitionName,
            taskTitle: title,
            notes: `Reserved for task: ${title}`,
          });
          checkoutId = chkRef.id;
        }
        reservedParts.push({
          partId: reservePartId,
          partName: String(invData.name || "Component"),
          quantity: reserveQty,
          checkoutId,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const { data: created, error } = await supabaseAdmin
      .from("tasks")
      .insert({
        title,
        description,
        assigned_to: assign.assignedTo,
        assigned_to_name: assign.assignedToName,
        assigned_to_emails: assign.assignedToEmails,
        assigned_members: assign.assignedMembers,
        assigned_by: caller.email,
        status: stage === "completed" ? "completed" : "pending",
        stage,
        priority,
        due_date: dueDate,
        competition_id: competitionId,
        competition_name: competitionName,
        segment_id: segmentId,
        segment_name: segmentName,
        bom_id: bomId,
        reserved_parts: reservedParts,
        source: String(body?.source || "portal"),
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (error) throw error;

    // Optional initial subtasks checklist
    const initialSubtasks: string[] = Array.isArray(body?.initialSubtasks)
      ? body.initialSubtasks.map((s: any) => String(s || "").trim()).filter(Boolean)
      : [];
    if (initialSubtasks.length > 0) {
      await supabaseAdmin.from("task_subtasks").insert(
        initialSubtasks.map((stTitle, idx) => ({
          task_id: created.id,
          title: stTitle,
          is_done: false,
          sort_order: idx,
        }))
      );
    }

    // If linked to a BOM that doesn't have task_id yet, keep it linked
    if (bomId) {
      await supabaseAdmin
        .from("project_boms")
        .update({ task_id: created.id, task_title: title })
        .eq("id", bomId);
    }

    await logAudit({
      entityType: "task",
      entityId: created.id,
      action: "task_created",
      actorUid: caller.uid,
      actorName: caller.name,
      afterJson: { title, stage, priority, competitionName, assignees: assign.assignedToEmails },
    });

    await notifyTaskAssigned({
      taskId: created.id,
      taskTitle: title,
      priority,
      dueDate: dueDate || undefined,
      assignedToEmails: assign.assignedToEmails,
      assignedMembers: assign.assignedMembers,
      assignedByName: caller.name,
      assignedByEmail: caller.email,
    }).catch(() => {});

    return NextResponse.json({ ok: true, id: created.id, task: created });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /access|token/i.test(err?.message || "")
        ? 403
        : 500;
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to create task." },
      { status }
    );
  }
}
