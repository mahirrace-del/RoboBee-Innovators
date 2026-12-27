"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import { normalizeInventoryItem, type RelationalInventoryItem } from "@/lib/portalRelations";
import type { BomsPayload, ProjectBom } from "@/lib/bomTypes";
import {
  BOARD_STAGES,
  getDueDateMeta,
  getTaskProgressPct,
  STAGE_LABELS,
  stripPlainExcerpt,
  type CanonicalTaskStage,
  type SprintTask,
  type TaskPriorityLevel,
  type TasksPayload,
  type TasksStats,
} from "@/lib/taskTypes";
import styles from "./tasks.module.css";
import {
  CheckSquare,
  Plus,
  Columns,
  List,
  GanttChart,
  Search,
  X,
  Calendar,
  Layers,
  MessageSquare,
  Cpu,
  Trash2,
  Pencil,
  Copy,
  Check,
  ArrowRight,
  ExternalLink,
  Users,
  Trophy,
} from "lucide-react";

type ViewMode = "board" | "list" | "timeline";

function priorityClass(priority: TaskPriorityLevel): string {
  if (priority === "Critical") return styles.pCritical;
  if (priority === "High") return styles.pHigh;
  if (priority === "Low") return styles.pLow;
  return styles.pMedium;
}

function dueClass(tone?: "overdue" | "soon" | "normal" | "done"): string {
  if (tone === "overdue") return styles.dueOverdue;
  if (tone === "soon") return styles.dueSoon;
  if (tone === "done") return styles.dueDone;
  return styles.dueNormal;
}

function nextStageOf(stage: CanonicalTaskStage): { stage: CanonicalTaskStage; label: string } | null {
  if (stage === "backlog") return { stage: "in_progress", label: "Start" };
  if (stage === "in_progress") return { stage: "in_review", label: "Review" };
  if (stage === "in_review") return { stage: "completed", label: "Done" };
  return null;
}

export default function TasksPage() {
  const { user, role, canManage } = useAuth();
  const isManager =
    role === "admin" ||
    canManage("manage_members") ||
    canManage("manage_competitions") ||
    canManage("manage_store");

  const [tasks, setTasks] = useState<SprintTask[]>([]);
  const [stats, setStats] = useState<TasksStats>({
    total: 0,
    backlog: 0,
    inProgress: 0,
    inReview: 0,
    completed: 0,
    overdue: 0,
  });
  const [loading, setLoading] = useState(true);

  const [competitions, setCompetitions] = useState<any[]>([]);
  const [subteams, setSubteams] = useState<any[]>([]);
  const [inventory, setInventory] = useState<RelationalInventoryItem[]>([]);
  const [members, setMembers] = useState<Array<{ id: string; name: string; email: string; role: string; roleTitle?: string }>>([]);
  const [boms, setBoms] = useState<ProjectBom[]>([]);

  // View & Filters
  const [viewMode, setViewMode] = useState<ViewMode>("board");
  const [search, setSearch] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [compFilter, setCompFilter] = useState("ALL");
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [assigneeFilter, setAssigneeFilter] = useState("ALL");

  // Drag & Drop state
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<CanonicalTaskStage | null>(null);

  // Toast
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const flash = useCallback((text: string, error = false) => {
    setToast({ text, error });
    setTimeout(() => setToast(null), 3500);
  }, []);

  // Create Task Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [cTitle, setCTitle] = useState("");
  const [cDesc, setCDesc] = useState("");
  const [cPriority, setCPriority] = useState<TaskPriorityLevel>("Medium");
  const [cDueDate, setCDueDate] = useState("");
  const [cCompId, setCCompId] = useState("");
  const [cSegmentId, setCSegmentId] = useState("");
  const [cBomId, setCBomId] = useState("");
  const [cChecklistText, setCChecklistText] = useState("");
  const [cIsGeneral, setCIsGeneral] = useState(false);
  const [cSelectedEmails, setCSelectedEmails] = useState<string[]>([]);
  const [cMemberSearch, setCMemberSearch] = useState("");
  const [cReservePartId, setCReservePartId] = useState("");
  const [cReserveQty, setCReserveQty] = useState(1);
  const [cAutoReserve, setCAutoReserve] = useState(true);
  const [creating, setCreating] = useState(false);

  // Slide-Over Task Command Drawer
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [newCommentBody, setNewCommentBody] = useState("");
  const [copiedDesc, setCopiedDesc] = useState(false);

  // Edit mode inside Drawer
  const [isEditingDrawer, setIsEditingDrawer] = useState(false);
  const [eTitle, setETitle] = useState("");
  const [eDesc, setEDesc] = useState("");
  const [ePriority, setEPriority] = useState<TaskPriorityLevel>("Medium");
  const [eDueDate, setEDueDate] = useState("");
  const [eCompId, setECompId] = useState("");
  const [eSegmentId, setESegmentId] = useState("");
  const [eBomId, setEBomId] = useState("");
  const [eIsGeneral, setEIsGeneral] = useState(false);
  const [eSelectedEmails, setESelectedEmails] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadTasks = useCallback(async () => {
    if (!user) return;
    try {
      const res = await treasuryFetch<TasksPayload>("/api/tasks");
      setTasks(res.tasks || []);
      setStats(
        res.stats || { total: 0, backlog: 0, inProgress: 0, inReview: 0, completed: 0, overdue: 0 }
      );
    } catch (err: any) {
      flash(err?.message || "Failed to load tasks.", true);
    } finally {
      setLoading(false);
    }
  }, [user, flash]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (!user) return;
    treasuryFetch<BomsPayload>("/api/boms")
      .then((res) => setBoms(res.boms || []))
      .catch(() => {});

    const uComp = onSnapshot(collection(db, "competitions"), (snap) => {
      setCompetitions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    }, () => {});
    const uSub = onSnapshot(collection(db, "competition_subteams"), (snap) => {
      setSubteams(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    }, () => {});
    const uInv = onSnapshot(collection(db, "inventory"), (snap) => {
      setInventory(snap.docs.map((d) => normalizeInventoryItem({ id: d.id, ...d.data() })));
    }, () => {});

    let uUsers = () => {};
    if (isManager) {
      uUsers = onSnapshot(collection(db, "users"), (snap) => {
        const seen = new Set<string>();
        const clean: Array<{ id: string; name: string; email: string; role: string; roleTitle?: string }> = [];
        const sortedDocs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((u) => u.role !== "pending" && u.role !== "declined" && u.email)
          .sort((a, b) => (a.role === "admin" ? -1 : 1) - (b.role === "admin" ? -1 : 1));
        for (const u of sortedDocs) {
          const email = String(u.email).trim().toLowerCase();
          if (seen.has(email)) continue;
          seen.add(email);
          clean.push({
            id: u.id,
            name: String(u.name || u.displayName || email.split("@")[0]).trim(),
            email,
            role: String(u.role || "member"),
            roleTitle: u.roleTitle || undefined,
          });
        }
        clean.sort((a, b) => a.name.localeCompare(b.name));
        setMembers(clean);
      }, () => {});
    }

    return () => {
      uComp();
      uSub();
      uInv();
      uUsers();
    };
  }, [user, isManager]);

  // Close drawer/modal on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (createOpen) setCreateOpen(false);
        else if (activeTaskId) {
          setActiveTaskId(null);
          setIsEditingDrawer(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [createOpen, activeTaskId]);

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeTaskId) || null,
    [tasks, activeTaskId]
  );

  // Filtered tasks
  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const myEmail = (user?.email || "").toLowerCase();
    return tasks.filter((t) => {
      if (onlyMine) {
        const mine =
          t.assignedTo === "GENERAL" ||
          t.assignedToEmails.some((e) => e.toLowerCase() === myEmail);
        if (!mine) return false;
      }
      if (compFilter === "UNLINKED" && t.competitionId) return false;
      if (compFilter !== "ALL" && compFilter !== "UNLINKED" && t.competitionId !== compFilter) return false;
      if (priorityFilter !== "ALL" && t.priority !== priorityFilter) return false;
      if (assigneeFilter !== "ALL") {
        if (assigneeFilter === "GENERAL" && t.assignedTo !== "GENERAL") return false;
        if (
          assigneeFilter !== "GENERAL" &&
          !t.assignedToEmails.some((e) => e.toLowerCase() === assigneeFilter.toLowerCase())
        ) {
          return false;
        }
      }
      if (q) {
        const hay = [
          t.title,
          t.description,
          t.competitionName,
          t.segmentName,
          t.assignedToName,
          t.studentName,
          t.schoolName,
          ...t.assignedToEmails,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, search, onlyMine, compFilter, priorityFilter, assigneeFilter, user?.email]);

  const timelineGroups = useMemo(() => {
    const map = new Map<string, { label: string; tasks: SprintTask[] }>();
    for (const t of filteredTasks) {
      const key = t.competitionId || "__general__";
      const label = t.competitionName || "General Lab Sprints";
      const group = map.get(key) || { label, tasks: [] };
      group.tasks.push(t);
      map.set(key, group);
    }
    return Array.from(map.entries());
  }, [filteredTasks]);

  const selectedCreateComp = competitions.find((c) => c.id === cCompId);
  const createSegments: any[] = Array.isArray(selectedCreateComp?.segments) ? selectedCreateComp.segments : [];
  const selectedEditComp = competitions.find((c) => c.id === eCompId);
  const editSegments: any[] = Array.isArray(selectedEditComp?.segments) ? selectedEditComp.segments : [];

  const filteredModalMembers = useMemo(() => {
    const q = cMemberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.roleTitle || "").toLowerCase().includes(q)
    );
  }, [members, cMemberSearch]);

  // 1-click Assign Competition Squad
  const handleAssignSquad = () => {
    if (!cCompId) return;
    const squadEmails = subteams
      .filter((st) => st.competitionId === cCompId && (!cSegmentId || st.segmentId === cSegmentId))
      .map((st) => String(st.memberEmail || "").trim().toLowerCase())
      .filter(Boolean);
    const unique = Array.from(new Set(squadEmails));
    if (unique.length === 0) {
      flash("No sub-team members registered for this competition yet.", true);
      return;
    }
    setCIsGeneral(false);
    setCSelectedEmails(unique);
    flash(`Selected ${unique.length} squad member(s).`);
  };

  const resetCreateForm = () => {
    setCTitle("");
    setCDesc("");
    setCPriority("Medium");
    setCDueDate("");
    setCCompId("");
    setCSegmentId("");
    setCBomId("");
    setCChecklistText("");
    setCIsGeneral(false);
    setCSelectedEmails([]);
    setCMemberSearch("");
    setCReservePartId("");
    setCReserveQty(1);
    setCAutoReserve(true);
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cTitle.trim()) return;
    if (!cIsGeneral && cSelectedEmails.length === 0) {
      flash("Assign at least one member or select Open to All Members.", true);
      return;
    }

    const comp = competitions.find((c) => c.id === cCompId);
    const seg = createSegments.find((s) => s.id === cSegmentId);
    const chosenMembers = cIsGeneral
      ? []
      : members.filter((m) => cSelectedEmails.includes(m.email));
    const initialSubtasks = cChecklistText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    setCreating(true);
    try {
      await treasuryFetch("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: cTitle.trim(),
          description: cDesc.trim(),
          priority: cPriority,
          dueDate: cDueDate || null,
          stage: "backlog",
          competitionId: comp?.id || null,
          competitionName: comp?.name || null,
          segmentId: seg?.id || null,
          segmentName: seg?.name || null,
          bomId: cBomId || null,
          assignedToEmails: cIsGeneral ? ["GENERAL"] : cSelectedEmails,
          assignedMembers: chosenMembers,
          initialSubtasks,
          reservePartId: cReservePartId || undefined,
          reserveQty: cReservePartId ? cReserveQty : 0,
          autoReserveStock: cAutoReserve,
        }),
      });
      resetCreateForm();
      setCreateOpen(false);
      flash("Task created.");
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Failed to create task.", true);
    } finally {
      setCreating(false);
    }
  };

  const handleMoveStage = async (taskId: string, nextStage: CanonicalTaskStage) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target || target.stage === nextStage) return;

    // Optimistic update
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, stage: nextStage } : t)));
    try {
      await treasuryFetch(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "move_stage", stage: nextStage }),
      });
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Could not move task.", true);
      await loadTasks();
    }
  };

  const handleDeleteTask = async (task: SprintTask) => {
    if (!window.confirm(`Delete "${task.title}"? Reserved gear (if still checked out) will be returned.`)) return;
    try {
      await treasuryFetch(`/api/tasks/${task.id}`, { method: "DELETE" });
      if (activeTaskId === task.id) {
        setActiveTaskId(null);
        setIsEditingDrawer(false);
      }
      flash(`Deleted "${task.title}".`);
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Delete failed.", true);
    }
  };

  const openDrawer = (task: SprintTask) => {
    setActiveTaskId(task.id);
    setIsEditingDrawer(false);
    setNewSubtaskTitle("");
    setNewCommentBody("");
  };

  const startEditing = (task: SprintTask) => {
    setETitle(task.title);
    setEDesc(task.description);
    setEPriority(task.priority);
    setEDueDate(task.dueDate || "");
    setECompId(task.competitionId || "");
    setESegmentId(task.segmentId || "");
    setEBomId(task.bomId || "");
    const isGen = task.assignedTo === "GENERAL" || task.assignedToEmails.includes("GENERAL");
    setEIsGeneral(isGen);
    setESelectedEmails(isGen ? [] : task.assignedToEmails.map((e) => e.toLowerCase()));
    setIsEditingDrawer(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !eTitle.trim()) return;
    const comp = competitions.find((c) => c.id === eCompId);
    const seg = editSegments.find((s) => s.id === eSegmentId);
    const chosenMembers = eIsGeneral
      ? []
      : members.filter((m) => eSelectedEmails.includes(m.email));

    setSavingEdit(true);
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "update_details",
          title: eTitle.trim(),
          description: eDesc.trim(),
          priority: ePriority,
          dueDate: eDueDate || null,
          competitionId: comp?.id || null,
          competitionName: comp?.name || null,
          segmentId: seg?.id || null,
          segmentName: seg?.name || null,
          bomId: eBomId || null,
          assignedToEmails: eIsGeneral ? ["GENERAL"] : eSelectedEmails,
          assignedMembers: chosenMembers,
        }),
      });
      setIsEditingDrawer(false);
      flash("Task updated.");
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Update failed.", true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !newSubtaskTitle.trim()) return;
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "add_subtask", title: newSubtaskTitle.trim() }),
      });
      setNewSubtaskTitle("");
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Failed to add checklist item.", true);
    }
  };

  const handleToggleSubtask = async (subtaskId: string, nextDone: boolean) => {
    if (!activeTask) return;
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "toggle_subtask", subtaskId, isDone: nextDone }),
      });
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Failed to update checklist item.", true);
    }
  };

  const handleDeleteSubtask = async (subtaskId: string) => {
    if (!activeTask) return;
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "delete_subtask", subtaskId }),
      });
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Failed to delete item.", true);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !newCommentBody.trim()) return;
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "add_comment", body: newCommentBody.trim() }),
      });
      setNewCommentBody("");
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Failed to post comment.", true);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!activeTask || commentId.startsWith("legacy_")) return;
    try {
      await treasuryFetch(`/api/tasks/${activeTask.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "delete_comment", commentId }),
      });
      await loadTasks();
    } catch (err: any) {
      flash(err?.message || "Could not delete comment.", true);
    }
  };

  const activeCount = stats.backlog + stats.inProgress + stats.inReview;

  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.header}>
        <div>
          <div className={styles.titleRow}>
            <CheckSquare size={25} color="#84243a" />
            <h1 className={styles.title}>Tasks &amp; Sprints</h1>
          </div>
          <p className={styles.subtitle}>
            Track sprint cards, checklists, linked BOMs, and competition deadlines.
          </p>
        </div>

        <div className={styles.headerActions}>
          <div className={styles.viewToggle} role="tablist" aria-label="Task view mode">
            <button
              type="button"
              className={`${styles.viewBtn} ${viewMode === "board" ? styles.viewBtnActive : ""}`}
              onClick={() => setViewMode("board")}
            >
              <Columns size={14} /> Board
            </button>
            <button
              type="button"
              className={`${styles.viewBtn} ${viewMode === "list" ? styles.viewBtnActive : ""}`}
              onClick={() => setViewMode("list")}
            >
              <List size={14} /> List
            </button>
            <button
              type="button"
              className={`${styles.viewBtn} ${viewMode === "timeline" ? styles.viewBtnActive : ""}`}
              onClick={() => setViewMode("timeline")}
            >
              <GanttChart size={14} /> Timeline
            </button>
          </div>
          {isManager && (
            <button type="button" className={styles.primaryBtn} onClick={() => setCreateOpen(true)}>
              <Plus size={15} /> New Task
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div className={`${styles.toast} ${toast.error ? styles.toastError : ""}`}>{toast.text}</div>
      )}

      {/* Compact KPI Strip */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #84243a" }}>
          <span className={styles.kpiLabel}>Active</span>
          <span className={styles.kpiValue}>{activeCount}</span>
        </div>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #1d4ed8" }}>
          <span className={styles.kpiLabel}>In Review</span>
          <span className={styles.kpiValue} style={{ color: "#1d4ed8" }}>{stats.inReview}</span>
        </div>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #b91c1c" }}>
          <span className={styles.kpiLabel}>Overdue</span>
          <span className={styles.kpiValue} style={{ color: stats.overdue > 0 ? "#b91c1c" : "#27211d" }}>
            {stats.overdue}
          </span>
        </div>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
          <span className={styles.kpiLabel}>Completed</span>
          <span className={styles.kpiValue} style={{ color: "#065f46" }}>{stats.completed}</span>
        </div>
      </div>

      {/* Single-Row Filter Toolbar */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <Search size={15} className={styles.searchIcon} />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={`${styles.filterPill} ${onlyMine ? styles.filterPillActive : ""}`}
          onClick={() => setOnlyMine((v) => !v)}
        >
          My Tasks
        </button>
        <select
          className={styles.filterSelect}
          aria-label="Filter by competition"
          value={compFilter}
          onChange={(e) => setCompFilter(e.target.value)}
        >
          <option value="ALL">All Competitions</option>
          <option value="UNLINKED">General Lab</option>
          {competitions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          className={styles.filterSelect}
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
        >
          <option value="ALL">All Priorities</option>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        {isManager && members.length > 0 && (
          <select
            className={styles.filterSelect}
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
          >
            <option value="ALL">All Assignees</option>
            <option value="GENERAL">Open Team</option>
            {members.map((m) => (
              <option key={m.email} value={m.email}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Main Content */}
      {loading ? (
        <div className={styles.emptyState}>Loading tasks...</div>
      ) : viewMode === "board" ? (
        <div className={styles.board}>
          {BOARD_STAGES.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.stage === col.stage);
            const isDropTarget = dropStage === col.stage;

            return (
              <div
                key={col.stage}
                className={`${styles.column} ${isDropTarget ? styles.columnDropActive : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropStage(col.stage);
                }}
                onDragLeave={() => setDropStage((cur) => (cur === col.stage ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  const taskId = e.dataTransfer.getData("text/plain") || dragTaskId;
                  setDropStage(null);
                  setDragTaskId(null);
                  if (taskId) handleMoveStage(taskId, col.stage);
                }}
              >
                <div className={styles.colHeader} style={{ borderBottomColor: col.color }}>
                  <span className={styles.colTitleWrap} style={{ color: col.color }}>
                    <span className={styles.colDot} style={{ background: col.color }} />
                    {col.title}
                  </span>
                  <span className={styles.colCount}>{colTasks.length}</span>
                </div>

                <div className={styles.cardList}>
                  {colTasks.length === 0 ? (
                    <div className={styles.emptyCol}>No tasks in {col.title}</div>
                  ) : (
                    colTasks.map((task) => {
                      const excerpt = stripPlainExcerpt(task.description, 130);
                      const dueMeta = getDueDateMeta(task.dueDate, task.stage);
                      const subDone = task.subtasks.filter((s) => s.is_done).length;
                      const subTotal = task.subtasks.length;
                      const pct = subTotal > 0 ? Math.round((subDone / subTotal) * 100) : 0;
                      const primaryBom = task.linkedBoms[0];
                      const bomAmount = primaryBom
                        ? primaryBom.actual_spent_bdt > 0
                          ? primaryBom.actual_spent_bdt
                          : primaryBom.est_to_buy_bdt
                        : 0;
                      const adv = nextStageOf(task.stage);

                      return (
                        <article
                          key={task.id}
                          draggable
                          onDragStart={(e) => {
                            setDragTaskId(task.id);
                            e.dataTransfer.setData("text/plain", task.id);
                          }}
                          onDragEnd={() => {
                            setDragTaskId(null);
                            setDropStage(null);
                          }}
                          onClick={() => openDrawer(task)}
                          className={`${styles.card} ${dragTaskId === task.id ? styles.cardDragging : ""}`}
                        >
                          <div className={styles.cardTopRow}>
                            <div className={styles.cardTopLeft}>
                              <span className={`${styles.priorityPill} ${priorityClass(task.priority)}`}>
                                {task.priority}
                              </span>
                              {task.competitionName && (
                                <span className={styles.compTag} title={task.competitionName}>
                                  {task.competitionName}
                                </span>
                              )}
                            </div>
                            {dueMeta && (
                              <span className={`${styles.dueTag} ${dueClass(dueMeta.tone)}`}>
                                {dueMeta.label}
                              </span>
                            )}
                          </div>

                          <h3 className={styles.cardTitle}>{task.title}</h3>
                          {excerpt && <p className={styles.cardExcerpt}>{excerpt}</p>}

                          {(subTotal > 0 || primaryBom || task.reservedParts.length > 0 || task.comments.length > 0) && (
                            <div className={styles.cardSignals}>
                              {subTotal > 0 && (
                                <span className={styles.signalChip}>
                                  <CheckSquare size={11} /> {subDone}/{subTotal}
                                </span>
                              )}
                              {primaryBom && (
                                <span className={`${styles.signalChip} ${styles.signalBom}`}>
                                  <Layers size={11} /> BOM{bomAmount > 0 ? ` · ${formatBdt(bomAmount)}` : ""}
                                </span>
                              )}
                              {task.reservedParts.length > 0 && (
                                <span className={`${styles.signalChip} ${styles.signalGear}`}>
                                  <Cpu size={11} /> {task.reservedParts.length}
                                </span>
                              )}
                              {task.comments.length > 0 && (
                                <span className={styles.signalChip}>
                                  <MessageSquare size={11} /> {task.comments.length}
                                </span>
                              )}
                            </div>
                          )}

                          {subTotal > 0 && (
                            <div className={styles.miniProgressTrack}>
                              <div className={styles.miniProgressFill} style={{ width: `${pct}%` }} />
                            </div>
                          )}

                          <div className={styles.cardFooter}>
                            {task.assignedTo === "GENERAL" ? (
                              <span className={styles.openTeamTag}>Open Team</span>
                            ) : (
                              <div className={styles.avatarStack} title={task.assignedMembers.map((m) => m.name).join(", ") || task.assignedTo}>
                                {task.assignedMembers.slice(0, 3).map((m) => (
                                  <span key={m.email} className={styles.avatarDot}>
                                    {(m.name || m.email).charAt(0).toUpperCase()}
                                  </span>
                                ))}
                                {task.assignedMembers.length > 3 && (
                                  <span className={`${styles.avatarDot} ${styles.avatarMore}`}>
                                    +{task.assignedMembers.length - 3}
                                  </span>
                                )}
                                {task.assignedMembers.length === 0 && (
                                  <span className={styles.avatarDot}>
                                    {task.assignedTo.charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </div>
                            )}

                            {adv && (
                              <button
                                type="button"
                                className={styles.advanceBtn}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveStage(task.id, adv.stage);
                                }}
                              >
                                {adv.label} →
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === "list" ? (
        <div className={styles.tableWrap}>
          {filteredTasks.length === 0 ? (
            <div className={styles.emptyState}>No tasks match your filters.</div>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Competition</th>
                  <th>Assignees</th>
                  <th style={{ textAlign: "center" }}>Subtasks</th>
                  <th>BOM</th>
                  <th>Priority</th>
                  <th>Stage</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((t) => {
                  const subDone = t.subtasks.filter((s) => s.is_done).length;
                  const dueMeta = getDueDateMeta(t.dueDate, t.stage);
                  const primaryBom = t.linkedBoms[0];
                  return (
                    <tr key={t.id} onClick={() => openDrawer(t)}>
                      <td className={styles.tableTaskCell}>
                        <div className={styles.tableTaskTitle}>{t.title}</div>
                        {t.description && (
                          <div className={styles.tableTaskSub}>{stripPlainExcerpt(t.description, 85)}</div>
                        )}
                      </td>
                      <td>
                        {t.competitionName ? (
                          <span className={styles.compTag}>{t.competitionName}</span>
                        ) : (
                          <span style={{ color: "#8a7f74" }}>General Lab</span>
                        )}
                      </td>
                      <td style={{ fontSize: "0.78rem" }}>
                        {t.assignedTo === "GENERAL"
                          ? "Open Team"
                          : t.assignedMembers.map((m) => m.name).slice(0, 2).join(", ") +
                            (t.assignedMembers.length > 2 ? ` +${t.assignedMembers.length - 2}` : "")}
                      </td>
                      <td style={{ textAlign: "center", fontWeight: 700 }}>
                        {t.subtasks.length > 0 ? `${subDone}/${t.subtasks.length}` : "—"}
                      </td>
                      <td>
                        {primaryBom ? (
                          <span className={`${styles.signalChip} ${styles.signalBom}`}>
                            {primaryBom.title.slice(0, 18)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <span className={`${styles.priorityPill} ${priorityClass(t.priority)}`}>
                          {t.priority}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          className={styles.filterSelect}
                          style={{ padding: "0.24rem 0.45rem", fontSize: "0.75rem" }}
                          value={t.stage}
                          onChange={(e) => handleMoveStage(t.id, e.target.value as CanonicalTaskStage)}
                        >
                          {BOARD_STAGES.map((s) => (
                            <option key={s.stage} value={s.stage}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {dueMeta ? (
                          <span className={`${styles.dueTag} ${dueClass(dueMeta.tone)}`}>
                            {dueMeta.label}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className={styles.timelineWrap}>
          {timelineGroups.length === 0 ? (
            <div className={styles.emptyState}>No tasks available for timeline view.</div>
          ) : (
            timelineGroups.map(([key, group]) => {
              const doneCount = group.tasks.filter((t) => t.stage === "completed").length;
              return (
                <div key={key} className={styles.timelineGroup}>
                  <div className={styles.timelineHeader}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {key === "__general__" ? <CheckSquare size={15} /> : <Trophy size={15} />}
                      {group.label}
                    </span>
                    <span style={{ fontSize: "0.76rem", color: "#5c534b" }}>
                      {doneCount}/{group.tasks.length} completed
                    </span>
                  </div>
                  {group.tasks.map((t) => {
                    const pct = getTaskProgressPct(t);
                    const dueMeta = getDueDateMeta(t.dueDate, t.stage);
                    const barColor =
                      t.stage === "completed"
                        ? "#065f46"
                        : t.stage === "in_review"
                        ? "#1d4ed8"
                        : t.stage === "in_progress"
                        ? "#9c6f18"
                        : "#6f665e";
                    return (
                      <div key={t.id} className={styles.timelineRow} onClick={() => openDrawer(t)}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: "0.88rem", color: "#27211d" }}>
                            {t.title}
                          </div>
                          <div style={{ fontSize: "0.74rem", color: "#6f665e", marginTop: 2 }}>
                            {STAGE_LABELS[t.stage]}
                            {t.segmentName ? ` · ${t.segmentName}` : ""}
                            {t.assignedTo === "GENERAL"
                              ? " · Open Team"
                              : t.assignedMembers.length > 0
                              ? ` · ${t.assignedMembers.map((m) => m.name).join(", ")}`
                              : ""}
                          </div>
                        </div>
                        <div>
                          {dueMeta ? (
                            <span className={`${styles.dueTag} ${dueClass(dueMeta.tone)}`}>
                              <Calendar size={11} style={{ marginRight: 3, verticalAlign: -1 }} />
                              {dueMeta.label}
                            </span>
                          ) : (
                            <span style={{ fontSize: "0.75rem", color: "#8a7f74" }}>No deadline</span>
                          )}
                        </div>
                        <div className={styles.track}>
                          <div className={styles.trackFill} style={{ width: `${pct}%`, background: barColor }}>
                            {pct}%
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Slide-Over Task Command Drawer */}
      {activeTask && (
        <div
          className={styles.drawerOverlay}
          onClick={() => {
            setActiveTaskId(null);
            setIsEditingDrawer(false);
          }}
        >
          <aside className={styles.drawer} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Task details">
            <div className={styles.drawerHeader}>
              <div className={styles.drawerTopBar}>
                <div className={styles.stagePills}>
                  {BOARD_STAGES.map((s) => (
                    <button
                      key={s.stage}
                      type="button"
                      className={`${styles.stagePill} ${activeTask.stage === s.stage ? styles.stagePillActive : ""}`}
                      onClick={() => handleMoveStage(activeTask.id, s.stage)}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                  {isManager && !isEditingDrawer && (
                    <button type="button" className={styles.secondaryBtn} style={{ minHeight: 32, padding: "0.28rem 0.58rem" }} onClick={() => startEditing(activeTask)}>
                      <Pencil size={13} /> Edit
                    </button>
                  )}
                  {isManager && (
                    <button type="button" className={styles.dangerBtn} style={{ minHeight: 32, padding: "0.28rem 0.52rem" }} onClick={() => handleDeleteTask(activeTask)}>
                      <Trash2 size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.closeBtn}
                    onClick={() => {
                      setActiveTaskId(null);
                      setIsEditingDrawer(false);
                    }}
                    aria-label="Close drawer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {!isEditingDrawer && (
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 800, color: "#27211d", lineHeight: 1.3 }}>
                    {activeTask.title}
                  </h2>
                  <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.4rem" }}>
                    <span className={`${styles.priorityPill} ${priorityClass(activeTask.priority)}`}>
                      {activeTask.priority}
                    </span>
                    {activeTask.competitionName && (
                      <span className={styles.compTag}>
                        {activeTask.competitionName}
                        {activeTask.segmentName ? ` · ${activeTask.segmentName}` : ""}
                      </span>
                    )}
                    {getDueDateMeta(activeTask.dueDate, activeTask.stage) && (
                      <span className={`${styles.dueTag} ${dueClass(getDueDateMeta(activeTask.dueDate, activeTask.stage)?.tone)}`}>
                        {getDueDateMeta(activeTask.dueDate, activeTask.stage)?.label}
                      </span>
                    )}
                    <span style={{ fontSize: "0.75rem", color: "#6f665e" }}>
                      {activeTask.assignedTo === "GENERAL"
                        ? "Open Team"
                        : activeTask.assignedMembers.map((m) => m.name).join(", ") || activeTask.assignedTo}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className={styles.drawerBody}>
              {isEditingDrawer ? (
                <form className={styles.drawerSection} onSubmit={handleSaveEdit}>
                  <div className={styles.sectionLabel}>Edit Task</div>
                  <div>
                    <label className={styles.label}>Title *</label>
                    <input className={styles.input} required value={eTitle} onChange={(e) => setETitle(e.target.value)} />
                  </div>
                  <div>
                    <label className={styles.label}>Description</label>
                    <textarea className={styles.textarea} rows={5} value={eDesc} onChange={(e) => setEDesc(e.target.value)} />
                  </div>
                  <div className={styles.formGrid2}>
                    <div>
                      <label className={styles.label}>Priority</label>
                      <select className={styles.select} value={ePriority} onChange={(e) => setEPriority(e.target.value as TaskPriorityLevel)}>
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>
                    <div>
                      <label className={styles.label}>Due Date</label>
                      <input type="date" className={styles.input} value={eDueDate} onChange={(e) => setEDueDate(e.target.value)} />
                    </div>
                  </div>
                  <div className={styles.formGrid2}>
                    <div>
                      <label className={styles.label}>Competition</label>
                      <select
                        className={styles.select}
                        value={eCompId}
                        onChange={(e) => {
                          setECompId(e.target.value);
                          setESegmentId("");
                        }}
                      >
                        <option value="">General Lab</option>
                        {competitions.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={styles.label}>Squad / Segment</label>
                      <select className={styles.select} value={eSegmentId} onChange={(e) => setESegmentId(e.target.value)} disabled={!eCompId}>
                        <option value="">All / Shared</option>
                        {editSegments.map((s) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className={styles.label}>Linked Project BOM</label>
                    <select className={styles.select} value={eBomId} onChange={(e) => setEBomId(e.target.value)}>
                      <option value="">None</option>
                      {boms.map((b) => (
                        <option key={b.id} value={b.id}>{b.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.label} style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>Assignees</span>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 600, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={eIsGeneral}
                          onChange={(e) => {
                            setEIsGeneral(e.target.checked);
                            if (e.target.checked) setESelectedEmails([]);
                          }}
                        />
                        Open to All Members
                      </label>
                    </label>
                    {!eIsGeneral && (
                      <div className={styles.memberList}>
                        {members.map((m) => {
                          const on = eSelectedEmails.includes(m.email);
                          return (
                            <div
                              key={m.email}
                              className={`${styles.memberRow} ${on ? styles.memberRowSelected : ""}`}
                              onClick={() =>
                                setESelectedEmails((prev) =>
                                  prev.includes(m.email) ? prev.filter((x) => x !== m.email) : [...prev, m.email]
                                )
                              }
                            >
                              <span style={{ fontWeight: 600 }}>{m.name}</span>
                              <span style={{ fontSize: "0.73rem", color: "#6f665e" }}>{m.email}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                    <button type="button" className={styles.secondaryBtn} onClick={() => setIsEditingDrawer(false)}>
                      Cancel
                    </button>
                    <button type="submit" className={styles.primaryBtn} disabled={savingEdit}>
                      {savingEdit ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Student / School Metadata (if from WhatsApp/School) */}
                  {(activeTask.studentName || activeTask.schoolName || activeTask.classGrade || activeTask.budgetBdt) && (
                    <div className={styles.drawerSection} style={{ flexDirection: "row", flexWrap: "wrap", gap: "0.9rem", fontSize: "0.82rem" }}>
                      {activeTask.studentName && <span><strong>Student:</strong> {activeTask.studentName}</span>}
                      {(activeTask.classGrade || activeTask.schoolName) && (
                        <span><strong>School:</strong> {[activeTask.classGrade, activeTask.schoolName].filter(Boolean).join(" · ")}</span>
                      )}
                      {activeTask.budgetBdt !== null && <span><strong>Budget:</strong> {formatBdt(activeTask.budgetBdt)}</span>}
                    </div>
                  )}

                  {/* Full Description */}
                  <div className={styles.drawerSection}>
                    <div className={styles.sectionLabel}>
                      <span>Description</span>
                      {activeTask.description && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ minHeight: 26, padding: "0.14rem 0.48rem", fontSize: "0.71rem" }}
                          onClick={() => {
                            navigator.clipboard.writeText(activeTask.description);
                            setCopiedDesc(true);
                            setTimeout(() => setCopiedDesc(false), 1800);
                          }}
                        >
                          {copiedDesc ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
                        </button>
                      )}
                    </div>
                    <div className={styles.fullDesc}>
                      {activeTask.description || "No description added."}
                    </div>
                  </div>

                  {/* Interactive Checklist / Subtasks */}
                  <div className={styles.drawerSection}>
                    <div className={styles.sectionLabel}>
                      <span>Checklist ({activeTask.subtasks.filter((s) => s.is_done).length}/{activeTask.subtasks.length})</span>
                      {activeTask.subtasks.length > 0 && (
                        <span style={{ color: "#84243a" }}>
                          {Math.round((activeTask.subtasks.filter((s) => s.is_done).length / activeTask.subtasks.length) * 100)}%
                        </span>
                      )}
                    </div>
                    {activeTask.subtasks.length > 0 && (
                      <div className={styles.miniProgressTrack}>
                        <div
                          className={styles.miniProgressFill}
                          style={{
                            width: `${Math.round((activeTask.subtasks.filter((s) => s.is_done).length / activeTask.subtasks.length) * 100)}%`,
                          }}
                        />
                      </div>
                    )}
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                      {activeTask.subtasks.map((st) => (
                        <div key={st.id} className={styles.subtaskRow}>
                          <label className={styles.subtaskLabel}>
                            <input
                              type="checkbox"
                              checked={st.is_done}
                              onChange={(e) => handleToggleSubtask(st.id, e.target.checked)}
                            />
                            <span className={st.is_done ? styles.subtaskDone : ""}>{st.title}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtask(st.id)}
                            style={{ background: "none", border: "none", color: "#9a8f85", cursor: "pointer" }}
                            aria-label="Delete checklist item"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddSubtask} style={{ display: "flex", gap: "0.45rem" }}>
                      <input
                        className={styles.input}
                        placeholder="Add checklist step..."
                        value={newSubtaskTitle}
                        onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      />
                      <button type="submit" className={styles.secondaryBtn} disabled={!newSubtaskTitle.trim()}>
                        Add
                      </button>
                    </form>
                  </div>

                  {/* Connected Project BOMs */}
                  <div className={styles.drawerSection}>
                    <div className={styles.sectionLabel}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <Layers size={13} color="#84243a" /> Project BOM
                      </span>
                      <Link
                        href={`/dashboard/bom?new=1&taskId=${activeTask.id}&taskTitle=${encodeURIComponent(activeTask.title)}${activeTask.competitionId ? `&competitionId=${activeTask.competitionId}` : ""}`}
                        className={styles.secondaryBtn}
                        style={{ minHeight: 28, padding: "0.2rem 0.55rem", fontSize: "0.73rem" }}
                      >
                        <Plus size={12} /> Create Linked BOM
                      </Link>
                    </div>
                    {activeTask.linkedBoms.length === 0 ? (
                      <div style={{ fontSize: "0.8rem", color: "#6f665e" }}>No BOM linked to this task.</div>
                    ) : (
                      activeTask.linkedBoms.map((b) => (
                        <Link
                          key={b.id}
                          href={`/dashboard/bom${b.competition_id ? `?competitionId=${b.competition_id}` : ""}`}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "0.6rem 0.75rem",
                            borderRadius: 9,
                            border: "1px solid #d5e6dc",
                            background: "#f3faf6",
                            textDecoration: "none",
                            color: "#27211d",
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: "0.84rem" }}>{b.title}</div>
                            <div style={{ fontSize: "0.73rem", color: "#5c534b" }}>
                              {b.items_count} parts · {b.status}
                            </div>
                          </div>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 800, color: "#065f46", fontSize: "0.84rem" }}>
                            {formatBdt(b.actual_spent_bdt > 0 ? b.actual_spent_bdt : b.est_to_buy_bdt)}
                            <ExternalLink size={13} />
                          </span>
                        </Link>
                      ))
                    )}
                  </div>

                  {/* Reserved Lab Gear */}
                  {activeTask.reservedParts.length > 0 && (
                    <div className={styles.drawerSection}>
                      <div className={styles.sectionLabel}>
                        <span><Cpu size={12} style={{ marginRight: 4 }} /> Reserved Hardware</span>
                      </div>
                      {activeTask.reservedParts.map((rp, i) => (
                        <div key={`${rp.partId}_${i}`} style={{ fontSize: "0.83rem", display: "flex", justifyContent: "space-between" }}>
                          <strong>{rp.partName}</strong>
                          <span style={{ color: "#1d4ed8", fontWeight: 700 }}>{rp.quantity} pcs</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Comments & Updates */}
                  <div className={styles.drawerSection}>
                    <div className={styles.sectionLabel}>
                      <span>Comments ({activeTask.comments.length})</span>
                    </div>
                    {activeTask.comments.length === 0 ? (
                      <div style={{ fontSize: "0.8rem", color: "#6f665e" }}>No comments yet.</div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                        {activeTask.comments.map((cm) => (
                          <div key={cm.id} className={styles.commentItem}>
                            <div className={styles.commentMeta}>
                              <strong style={{ color: "#27211d" }}>{cm.author_name}</strong>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                {cm.created_at
                                  ? new Date(cm.created_at).toLocaleString([], {
                                      month: "short",
                                      day: "numeric",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })
                                  : ""}
                                {(isManager || cm.author_uid === user?.uid) && !cm.id.startsWith("legacy_") && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(cm.id)}
                                    style={{ background: "none", border: "none", color: "#b91c1c", cursor: "pointer", padding: 0 }}
                                    aria-label="Delete comment"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </span>
                            </div>
                            <div style={{ fontSize: "0.83rem", color: "#27211d", whiteSpace: "pre-wrap" }}>
                              {cm.body}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleAddComment} style={{ display: "flex", gap: "0.45rem" }}>
                      <input
                        className={styles.input}
                        placeholder="Write an update or question..."
                        value={newCommentBody}
                        onChange={(e) => setNewCommentBody(e.target.value)}
                      />
                      <button type="submit" className={styles.primaryBtn} disabled={!newCommentBody.trim()}>
                        <ArrowRight size={14} /> Post
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Centered Create Task Modal */}
      {createOpen && (
        <div className={styles.modalOverlay} onClick={() => setCreateOpen(false)}>
          <form className={styles.modalBox} onClick={(e) => e.stopPropagation()} onSubmit={handleCreateTask}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>New Task</h2>
              <button type="button" className={styles.closeBtn} onClick={() => setCreateOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <div>
              <label className={styles.label}>Title *</label>
              <input
                required
                className={styles.input}
                placeholder="Task title"
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
              />
            </div>

            <div>
              <label className={styles.label}>Description</label>
              <textarea
                className={styles.textarea}
                rows={3}
                placeholder="Details or requirements..."
                value={cDesc}
                onChange={(e) => setCDesc(e.target.value)}
              />
            </div>

            <div className={styles.formGrid2}>
              <div>
                <label className={styles.label}>Priority</label>
                <select className={styles.select} value={cPriority} onChange={(e) => setCPriority(e.target.value as TaskPriorityLevel)}>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
              <div>
                <label className={styles.label}>Due Date</label>
                <input type="date" className={styles.input} value={cDueDate} onChange={(e) => setCDueDate(e.target.value)} />
              </div>
            </div>

            <div className={styles.formGrid2}>
              <div>
                <label className={styles.label}>Competition</label>
                <select
                  className={styles.select}
                  value={cCompId}
                  onChange={(e) => {
                    setCCompId(e.target.value);
                    setCSegmentId("");
                  }}
                >
                  <option value="">General Lab</option>
                  {competitions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={styles.label}>Squad / Segment</label>
                <select className={styles.select} value={cSegmentId} onChange={(e) => setCSegmentId(e.target.value)} disabled={!cCompId}>
                  <option value="">All / Shared</option>
                  {createSegments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Assignees Picker */}
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.3rem", flexWrap: "wrap", gap: "0.4rem" }}>
                <label className={styles.label} style={{ margin: 0 }}>Assign To *</label>
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`${styles.filterPill} ${cIsGeneral ? styles.filterPillActive : ""}`}
                    style={{ padding: "0.22rem 0.6rem", fontSize: "0.73rem" }}
                    onClick={() => {
                      setCIsGeneral(true);
                      setCSelectedEmails([]);
                    }}
                  >
                    Open to All Members
                  </button>
                  {cCompId && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      style={{ minHeight: 28, padding: "0.18rem 0.55rem", fontSize: "0.72rem" }}
                      onClick={handleAssignSquad}
                    >
                      <Users size={12} /> Assign Competition Squad
                    </button>
                  )}
                </div>
              </div>

              {!cIsGeneral && (
                <div className={styles.memberBox}>
                  {cSelectedEmails.length > 0 && (
                    <div className={styles.chipRow}>
                      {cSelectedEmails.map((em) => {
                        const m = members.find((x) => x.email === em);
                        return (
                          <span key={em} className={styles.chip}>
                            {m?.name || em.split("@")[0]}
                            <button
                              type="button"
                              onClick={() => setCSelectedEmails((prev) => prev.filter((x) => x !== em))}
                              style={{ background: "none", border: "none", color: "#84243a", cursor: "pointer", padding: 0 }}
                            >
                              <X size={11} />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <input
                    className={styles.input}
                    style={{ background: "#fff" }}
                    placeholder="Filter members..."
                    value={cMemberSearch}
                    onChange={(e) => setCMemberSearch(e.target.value)}
                  />
                  <div className={styles.memberList}>
                    {filteredModalMembers.map((m) => {
                      const on = cSelectedEmails.includes(m.email);
                      return (
                        <div
                          key={m.email}
                          className={`${styles.memberRow} ${on ? styles.memberRowSelected : ""}`}
                          onClick={() =>
                            setCSelectedEmails((prev) =>
                              prev.includes(m.email) ? prev.filter((x) => x !== m.email) : [...prev, m.email]
                            )
                          }
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                            <input type="checkbox" checked={on} readOnly />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 700, color: "#27211d" }}>{m.name}</div>
                              <div style={{ fontSize: "0.72rem", color: "#6f665e" }}>{m.email}</div>
                            </div>
                          </div>
                          {m.role === "admin" && (
                            <span className={styles.compTag}>Admin</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className={styles.label}>Initial Checklist Items (one per line)</label>
              <textarea
                className={styles.textarea}
                rows={2}
                placeholder="One item per line"
                value={cChecklistText}
                onChange={(e) => setCChecklistText(e.target.value)}
              />
            </div>

            <details className={styles.detailsBox}>
              <summary>Optional: Link BOM &amp; Reserve Lab Hardware</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", marginTop: "0.65rem" }}>
                <div>
                  <label className={styles.label}>Link Existing Project BOM</label>
                  <select className={styles.select} style={{ background: "#fff" }} value={cBomId} onChange={(e) => setCBomId(e.target.value)}>
                    <option value="">None</option>
                    {boms.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.formGrid2}>
                  <div>
                    <label className={styles.label}>Reserve Lab Component</label>
                    <select className={styles.select} style={{ background: "#fff" }} value={cReservePartId} onChange={(e) => setCReservePartId(e.target.value)}>
                      <option value="">None</option>
                      {inventory.map((it) => (
                        <option key={it.id} value={it.id} disabled={it.quantity <= 0}>
                          {it.name} ({it.quantity} on shelf)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.label}>Quantity</label>
                    <input
                      type="number"
                      min={1}
                      className={styles.input}
                      style={{ background: "#fff" }}
                      value={cReserveQty}
                      disabled={!cReservePartId}
                      onChange={(e) => setCReserveQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    />
                  </div>
                </div>
                {cReservePartId && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.78rem", color: "#5c534b" }}>
                    <input type="checkbox" checked={cAutoReserve} onChange={(e) => setCAutoReserve(e.target.checked)} />
                    Deduct from shelf &amp; create Equipment Checkout record
                  </label>
                )}
              </div>
            </details>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={creating}>
                {creating ? "Creating..." : "Create Task"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
