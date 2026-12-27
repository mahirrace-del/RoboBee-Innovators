import { NextRequest, NextResponse } from "next/server";
import { deleteDoc, doc, getDoc, increment, updateDoc } from "firebase/firestore";
import { supabaseAdmin } from "@/lib/supabase";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import {
  notifyTaskDeleted,
  notifyTaskStageChanged,
  notifyTaskUpdated,
} from "@/lib/notifications";
import {
  assertSupabaseServiceRole,
  logAudit,
  notifyAdmins,
  requireAdminOrPerm,
  requireMemberAuth,
  TreasuryConfigError,
} from "@/lib/treasuryServer";
import {
  normalizeTaskPriority,
  normalizeTaskStage,
  type TaskAssignee,
} from "@/lib/taskTypes";

export const runtime = "nodejs";

function isCallerAssigned(task: any, emailLower: string): boolean {
  if (!emailLower) return false;
  const assignedTo = String(task.assigned_to || "").trim().toLowerCase();
  if (assignedTo === "general" || assignedTo === emailLower || assignedTo.includes(emailLower)) {
    return true;
  }
  if (
    Array.isArray(task.assigned_to_emails) &&
    task.assigned_to_emails.some(
      (e: any) => String(e || "").trim().toLowerCase() === emailLower || String(e || "").toUpperCase() === "GENERAL"
    )
  ) {
    return true;
  }
  if (
    Array.isArray(task.assigned_members) &&
    task.assigned_members.some((m: any) => String(m?.email || "").trim().toLowerCase() === emailLower)
  ) {
    return true;
  }
  return false;
}

async function isTaskManager(req: NextRequest): Promise<boolean> {
  try {
    await requireAdminOrPerm(req, [
      "manage_members",
      "manage_competitions",
      "manage_store",
      "manage_tasks",
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireMemberAuth(req);
    assertSupabaseServiceRole();
    const { id: taskId } = await context.params;
    const body = await req.json();
    const action = String(body?.action || "");

    const { data: task, error: fetchErr } = await supabaseAdmin
      .from("tasks")
      .select("*")
      .eq("id", taskId)
      .maybeSingle();

    if (fetchErr || !task) {
      return NextResponse.json({ ok: false, error: "Task not found." }, { status: 404 });
    }

    const canManage = caller.role === "admin" || (await isTaskManager(req));
    const canAct = canManage || isCallerAssigned(task, caller.email.toLowerCase());
    if (!canAct) {
      return NextResponse.json({ ok: false, error: "You are not assigned to this task." }, { status: 403 });
    }

    const nowIso = new Date().toISOString();

    // 1. Move stage (Drag & drop or button)
    if (action === "move_stage") {
      const nextStage = normalizeTaskStage(body?.stage);
      const oldStage = normalizeTaskStage(task.stage, task.status);
      const isDone = nextStage === "completed";

      const { error } = await supabaseAdmin
        .from("tasks")
        .update({
          stage: nextStage,
          status: isDone ? "completed" : nextStage === "in_discussion" ? "in_discussion" : "pending",
          completed_at: isDone ? nowIso : null,
          completed_by: isDone ? caller.email : null,
          updated_at: nowIso,
        })
        .eq("id", taskId);

      if (error) throw error;

      if (oldStage !== nextStage) {
        await notifyTaskStageChanged({
          taskId,
          taskTitle: task.title,
          oldStage,
          newStage: nextStage,
          assignedToEmails: Array.isArray(task.assigned_to_emails) ? task.assigned_to_emails : [task.assigned_to || "GENERAL"],
          actorName: caller.name,
          actorEmail: caller.email,
          assignedByEmail: task.assigned_by || undefined,
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, stage: nextStage });
    }

    // 2. Subtasks CRUD
    if (action === "add_subtask") {
      const title = String(body?.title || "").trim();
      if (!title) {
        return NextResponse.json({ ok: false, error: "Subtask title required." }, { status: 400 });
      }
      const { data: existing } = await supabaseAdmin
        .from("task_subtasks")
        .select("sort_order")
        .eq("task_id", taskId)
        .order("sort_order", { ascending: false })
        .limit(1);
      const nextOrder = existing && existing.length > 0 ? Number(existing[0].sort_order || 0) + 1 : 0;

      const { data: subtask, error } = await supabaseAdmin
        .from("task_subtasks")
        .insert({
          task_id: taskId,
          title,
          is_done: false,
          sort_order: nextOrder,
        })
        .select("*")
        .single();
      if (error) throw error;

      await supabaseAdmin.from("tasks").update({ updated_at: nowIso }).eq("id", taskId);
      return NextResponse.json({ ok: true, subtask });
    }

    if (action === "toggle_subtask") {
      const subtaskId = String(body?.subtaskId || "").trim();
      const isDone = Boolean(body?.isDone);
      const { data: subtask, error } = await supabaseAdmin
        .from("task_subtasks")
        .update({
          is_done: isDone,
          completed_by: isDone ? caller.name : null,
          completed_at: isDone ? nowIso : null,
        })
        .eq("id", subtaskId)
        .eq("task_id", taskId)
        .select("*")
        .single();
      if (error) throw error;

      await supabaseAdmin.from("tasks").update({ updated_at: nowIso }).eq("id", taskId);
      return NextResponse.json({ ok: true, subtask });
    }

    if (action === "delete_subtask") {
      const subtaskId = String(body?.subtaskId || "").trim();
      await supabaseAdmin
        .from("task_subtasks")
        .delete()
        .eq("id", subtaskId)
        .eq("task_id", taskId);
      await supabaseAdmin.from("tasks").update({ updated_at: nowIso }).eq("id", taskId);
      return NextResponse.json({ ok: true });
    }

    // 3. Comments CRUD
    if (action === "add_comment") {
      const commentBody = String(body?.body || "").trim();
      if (!commentBody) {
        return NextResponse.json({ ok: false, error: "Comment cannot be empty." }, { status: 400 });
      }
      const { data: comment, error } = await supabaseAdmin
        .from("task_comments")
        .insert({
          task_id: taskId,
          author_uid: caller.uid,
          author_name: caller.name,
          author_email: caller.email,
          body: commentBody,
        })
        .select("*")
        .single();
      if (error) throw error;

      await supabaseAdmin.from("tasks").update({ updated_at: nowIso }).eq("id", taskId);

      if (caller.role !== "admin") {
        await notifyAdmins({
          title: `Task Comment: ${task.title}`,
          message: `${caller.name}: "${commentBody.slice(0, 120)}"`,
          type: "task_updated",
          link: "/dashboard/tasks",
          senderEmail: caller.email,
          senderName: caller.name,
        }).catch(() => {});
      }

      return NextResponse.json({ ok: true, comment });
    }

    if (action === "delete_comment") {
      const commentId = String(body?.commentId || "").trim();
      const { data: cm } = await supabaseAdmin
        .from("task_comments")
        .select("id, author_uid")
        .eq("id", commentId)
        .eq("task_id", taskId)
        .maybeSingle();
      if (!cm) {
        return NextResponse.json({ ok: false, error: "Comment not found." }, { status: 404 });
      }
      if (!canManage && cm.author_uid !== caller.uid) {
        return NextResponse.json({ ok: false, error: "Cannot delete another member's comment." }, { status: 403 });
      }
      await supabaseAdmin.from("task_comments").delete().eq("id", commentId);
      return NextResponse.json({ ok: true });
    }

    // 4. Update full task details (Admin / Manager only)
    if (action === "update_details") {
      if (!canManage) {
        return NextResponse.json({ ok: false, error: "Manager or Admin access required to edit task details." }, { status: 403 });
      }

      const patch: Record<string, any> = { updated_at: nowIso };
      const updatedFields: string[] = [];

      if (body?.title !== undefined) {
        const nextTitle = String(body.title).trim();
        if (!nextTitle) {
          return NextResponse.json({ ok: false, error: "Task title cannot be empty." }, { status: 400 });
        }
        if (nextTitle !== task.title) updatedFields.push("Title");
        patch.title = nextTitle;
      }
      if (body?.description !== undefined) {
        const nextDesc = String(body.description).trim();
        if (nextDesc !== (task.description || "")) updatedFields.push("Description");
        patch.description = nextDesc;
      }
      if (body?.priority !== undefined) {
        const nextP = normalizeTaskPriority(body.priority);
        if (nextP !== task.priority) updatedFields.push(`Priority (${nextP})`);
        patch.priority = nextP;
      }
      if (body?.dueDate !== undefined) {
        const nextDue = body.dueDate ? String(body.dueDate).trim() || null : null;
        if (nextDue !== (task.due_date || null)) updatedFields.push(`Due date (${nextDue || "None"})`);
        patch.due_date = nextDue;
      }
      if (body?.competitionId !== undefined) {
        const compId = body.competitionId ? String(body.competitionId).trim() || null : null;
        patch.competition_id = compId;
        patch.competition_name = compId ? String(body.competitionName || "").trim() || null : null;
        patch.segment_id = compId && body.segmentId ? String(body.segmentId).trim() || null : null;
        patch.segment_name = compId && body.segmentName ? String(body.segmentName).trim() || null : null;
      }
      if (body?.bomId !== undefined) {
        patch.bom_id = body.bomId ? String(body.bomId).trim() || null : null;
      }
      if (body?.assignedToEmails !== undefined || body?.assignedMembers !== undefined) {
        const rawEmails: string[] = Array.isArray(body?.assignedToEmails) ? body.assignedToEmails : [];
        const isGen = rawEmails.some((e) => String(e || "").toUpperCase() === "GENERAL");
        if (isGen) {
          patch.assigned_to = "GENERAL";
          patch.assigned_to_name = "All Members";
          patch.assigned_to_emails = ["GENERAL"];
          patch.assigned_members = [];
        } else {
          const seen = new Set<string>();
          const members: TaskAssignee[] = [];
          for (const m of Array.isArray(body?.assignedMembers) ? body.assignedMembers : []) {
            const em = String(m?.email || "").trim().toLowerCase();
            if (!em || seen.has(em)) continue;
            seen.add(em);
            members.push({ id: m?.id, name: String(m?.name || em.split("@")[0]), email: em, username: m?.username });
          }
          for (const raw of rawEmails) {
            const em = String(raw || "").trim().toLowerCase();
            if (!em || seen.has(em)) continue;
            seen.add(em);
            members.push({ name: em.split("@")[0], email: em });
          }
          const emails = members.map((m) => m.email);
          patch.assigned_to = emails.length ? emails.join(", ") : "GENERAL";
          patch.assigned_to_name =
            members.length === 0 ? "All Members" : members.length === 1 ? members[0].name : `${members.length} Members`;
          patch.assigned_to_emails = emails.length ? emails : ["GENERAL"];
          patch.assigned_members = members;
        }
        updatedFields.push("Assignees");
      }

      const { data: updated, error } = await supabaseAdmin
        .from("tasks")
        .update(patch)
        .eq("id", taskId)
        .select("*")
        .single();
      if (error) throw error;

      if (patch.bom_id) {
        await supabaseAdmin
          .from("project_boms")
          .update({ task_id: taskId, task_title: updated.title })
          .eq("id", patch.bom_id);
      }

      await logAudit({
        entityType: "task",
        entityId: taskId,
        action: "task_updated",
        actorUid: caller.uid,
        actorName: caller.name,
        afterJson: { updatedFields },
      });

      await notifyTaskUpdated({
        taskId,
        taskTitle: updated.title,
        updatedFields: updatedFields.length ? updatedFields : ["Task details"],
        assignedToEmails: updated.assigned_to_emails || ["GENERAL"],
        actorName: caller.name,
        actorEmail: caller.email,
      }).catch(() => {});

      return NextResponse.json({ ok: true, task: updated });
    }

    return NextResponse.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /token|auth/i.test(err?.message || "")
        ? 401
        : 500;
    return NextResponse.json({ ok: false, error: err?.message || "Task update failed." }, { status });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, [
      "manage_members",
      "manage_competitions",
      "manage_store",
      "manage_tasks",
    ]);
    assertSupabaseServiceRole();
    const { id: taskId } = await context.params;

    const { data: task } = await supabaseAdmin
      .from("tasks")
      .select("*")
      .eq("id", taskId)
      .maybeSingle();

    if (!task) {
      return NextResponse.json({ ok: false, error: "Task not found." }, { status: 404 });
    }

    // Safely return reserved hardware ONLY if its checkout doc still exists (prevents double-return!)
    const reservedParts = Array.isArray(task.reserved_parts) ? task.reserved_parts : [];
    if (reservedParts.length > 0) {
      await ensureAgentAdminAuth();
      const db = getAgentDb();
      for (const rp of reservedParts) {
        if (!rp?.checkoutId) continue;
        const chkRef = doc(db, "checkouts", String(rp.checkoutId));
        const chkSnap = await getDoc(chkRef);
        if (chkSnap.exists()) {
          const chkQty = Number(chkSnap.data()?.quantity || rp.quantity || 0);
          if (chkQty > 0 && rp.partId) {
            const invRef = doc(db, "inventory", String(rp.partId));
            const invSnap = await getDoc(invRef);
            if (invSnap.exists()) {
              await updateDoc(invRef, { quantity: increment(chkQty) });
            }
          }
          await deleteDoc(chkRef);
        }
      }
    }

    const { error } = await supabaseAdmin.from("tasks").delete().eq("id", taskId);
    if (error) throw error;

    await logAudit({
      entityType: "task",
      entityId: taskId,
      action: "task_deleted",
      actorUid: caller.uid,
      actorName: caller.name,
      beforeJson: { title: task.title, stage: task.stage },
    });

    await notifyTaskDeleted({
      taskTitle: task.title,
      assignedToEmails: Array.isArray(task.assigned_to_emails) ? task.assigned_to_emails : ["GENERAL"],
      actorName: caller.name,
    }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    const status =
      err instanceof TreasuryConfigError
        ? 503
        : /access|token/i.test(err?.message || "")
        ? 403
        : 500;
    return NextResponse.json({ ok: false, error: err?.message || "Failed to delete task." }, { status });
  }
}
