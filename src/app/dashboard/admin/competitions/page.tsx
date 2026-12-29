"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import {
  formatCostLine,
  formatTeamSize,
  getRegistrationDeadlineMeta,
  normalizeSegmentCost,
  type CompetitionLedgerSummary,
  type CompetitionRecord,
  type CompetitionSegment,
  type CompetitionStatus,
} from "@/lib/competitionTypes";
import {
  getCompetitionCustomFields,
  getCompetitionRequiredFields,
  getFieldLabel,
  type CustomCompetitionField,
} from "@/lib/competitionFormFields";
import { CompetitionStudioDrawer } from "@/components/competitions/CompetitionStudioDrawer";
import { CompetitionFinanceDrawer } from "@/components/competitions/CompetitionFinanceDrawer";
import { ReceiptLightbox } from "@/components/treasury/ReceiptLightbox";
import styles from "@/components/competitions/competitions-ui.module.css";
import {
  Trophy,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  MapPin,
  Clock,
  Globe,
  Lock,
  Users,
  Wallet,
  ExternalLink,
  Download,
  PhoneCall,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Award,
  BookOpen,
  Building2,
} from "lucide-react";

export default function AdminCompetitionsPage() {
  const { role, canManage } = useAuth();
  const canAccess = role === "admin" || canManage("manage_competitions");

  const [competitions, setCompetitions] = useState<CompetitionRecord[]>([]);
  const [memberParticipants, setMemberParticipants] = useState<any[]>([]);
  const [publicRegistrations, setPublicRegistrations] = useState<any[]>([]);
  const [ledgerSummaries, setLedgerSummaries] = useState<Record<string, CompetitionLedgerSummary>>({});
  const [ledgersLoaded, setLedgersLoaded] = useState(false);

  const [activeTabs, setActiveTabs] = useState<Record<string, "public" | "members">>({});
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [expandedPublicId, setExpandedPublicId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [studioOpen, setStudioOpen] = useState(false);
  const [studioDefaultStatus, setStudioDefaultStatus] = useState<CompetitionStatus>("Upcoming");
  const [editingComp, setEditingComp] = useState<CompetitionRecord | null>(null);
  const [financeComp, setFinanceComp] = useState<{ id: string; title: string } | null>(null);
  const [receiptView, setReceiptView] = useState<{ url: string; title?: string } | null>(null);

  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadLedgerSummaries = useCallback(async () => {
    if (!canAccess) return;
    try {
      const res = await treasuryFetch<{ summaries: Record<string, CompetitionLedgerSummary> }>(
        "/api/competitions/ledgers"
      );
      setLedgerSummaries(res.summaries || {});
    } catch {
      // Non-blocking if finance summaries not initialized yet
    } finally {
      setLedgersLoaded(true);
    }
  }, [canAccess]);

  useEffect(() => {
    if (!canAccess) return;

    const unsubComps = onSnapshot(collection(db, "competitions"), (snap) => {
      const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as CompetitionRecord));
      data.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
      setCompetitions(data);
    });

    const unsubMembers = onSnapshot(collection(db, "competition_participants"), (snap) => {
      setMemberParticipants(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });

    const unsubPublic = onSnapshot(collection(db, "public_competition_registrations"), (snap) => {
      const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
      data.sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0));
      setPublicRegistrations(data);
    });

    loadLedgerSummaries();

    return () => {
      unsubComps();
      unsubMembers();
      unsubPublic();
    };
  }, [canAccess, loadLedgerSummaries]);

  if (!canAccess) {
    return (
      <div className={styles.page}>
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          Access restricted. Competition Management or Administrator privileges required.
        </div>
      </div>
    );
  }

  const handleSaveCompetition = async (payload: Omit<CompetitionRecord, "id">) => {
    setError("");
    if (editingComp) {
      await updateDoc(doc(db, "competitions", editingComp.id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      flash(`Updated "${payload.name}" successfully.`);
    } else {
      await addDoc(collection(db, "competitions"), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      flash(`Launched "${payload.name}" successfully.`);
    }
    await loadLedgerSummaries();
  };

  const handleStatusChange = async (compId: string, nextStatus: string) => {
    try {
      await updateDoc(doc(db, "competitions", compId), { status: nextStatus, updatedAt: serverTimestamp() });
      flash(`Competition status changed to ${nextStatus}.`);
    } catch (e: any) {
      setError(e?.message || "Failed to update status.");
    }
  };

  const handleVisibilityChange = async (compId: string, visibility: string) => {
    try {
      await updateDoc(doc(db, "competitions", compId), { visibility, updatedAt: serverTimestamp() });
      flash(`Visibility set to ${visibility === "members_only" ? "Members Only" : "Public & Members"}.`);
    } catch (e: any) {
      setError(e?.message || "Failed to update visibility.");
    }
  };

  const handleDeleteCompetition = async (comp: CompetitionRecord) => {
    if (!window.confirm(`Permanently delete "${comp.name}" and its participant registrations?`)) return;
    try {
      await deleteDoc(doc(db, "competitions", comp.id));
      const [partSnap, pubSnap] = await Promise.all([
        getDocs(query(collection(db, "competition_participants"), where("competitionId", "==", comp.id))),
        getDocs(query(collection(db, "public_competition_registrations"), where("competitionId", "==", comp.id))),
      ]);
      await Promise.all([
        ...partSnap.docs.map((d) => deleteDoc(doc(db, "competition_participants", d.id))),
        ...pubSnap.docs.map((d) => deleteDoc(doc(db, "public_competition_registrations", d.id))),
      ]);
      flash(`Removed "${comp.name}".`);
    } catch (e: any) {
      setError(e?.message || "Failed to delete competition.");
    }
  };

  const handleParticipantAction = async (partId: string, label: string, patch: Record<string, any>) => {
    try {
      await updateDoc(doc(db, "competition_participants", partId), patch);
      flash(`Participant ${label}.`);
      await loadLedgerSummaries();
    } catch (e: any) {
      setError(e?.message || `Failed to ${label}.`);
    }
  };

  const handlePublicStatusChange = async (regId: string, status: string) => {
    try {
      await updateDoc(doc(db, "public_competition_registrations", regId), {
        status,
        updatedAt: serverTimestamp(),
      });
      flash(`Public applicant marked ${status}.`);
      await loadLedgerSummaries();
    } catch (e: any) {
      setError(e?.message || "Failed to update applicant status.");
    }
  };

  const handleDeletePublic = async (regId: string, name: string) => {
    if (!window.confirm(`Delete public registration for "${name}"?`)) return;
    try {
      await deleteDoc(doc(db, "public_competition_registrations", regId));
      flash(`Deleted registration for ${name}.`);
    } catch (e: any) {
      setError(e?.message || "Failed to delete applicant.");
    }
  };

  const handleCopyDetails = async (
    recordId: string,
    responses: Record<string, string>,
    customLabels?: Record<string, string>,
    compCustomFields?: CustomCompetitionField[],
    headerLine?: string
  ) => {
    const lines: string[] = [];
    if (headerLine) lines.push(headerLine);
    for (const [k, v] of Object.entries(responses)) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        lines.push(`${getFieldLabel(k, customLabels, compCustomFields)}: ${v}`);
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedId(recordId);
      setTimeout(() => setCopiedId((c) => (c === recordId ? null : c)), 1800);
    } catch {
      setError("Could not copy details to clipboard.");
    }
  };

  const handleExportMembersCsv = (comp: CompetitionRecord, rowsData: any[]) => {
    const configuredKeys = getCompetitionRequiredFields(comp);
    const compCustomFields = getCompetitionCustomFields(comp);
    const labelMap: Record<string, string> = {};
    compCustomFields.forEach((c) => { labelMap[c.id] = c.label; });
    rowsData.forEach((p) => {
      if (p.customFieldLabels) Object.assign(labelMap, p.customFieldLabels);
    });
    const keys = [...configuredKeys, ...compCustomFields.map((c) => c.id)];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
    const headers = ["Email", "Category", "Total Fee (BDT)", "App Status", "Pay Status", "Method", "TrxID", ...keys.map((k) => getFieldLabel(k, labelMap, compCustomFields))];
    const csvRows = rowsData.map((p) => {
      const r = p.formResponses || {};
      return [p.userEmail || "", p.segmentName || "", p.fee ?? "", p.status || "", p.paymentStatus || "", p.method || "", p.txnId || "", ...keys.map((k) => r[k] || "")]
        .map(escape)
        .join(",");
    });
    const blob = new Blob(["\uFEFF" + [headers.map(escape).join(","), ...csvRows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(comp.name || "competition").replace(/[^a-z0-9]+/gi, "_")}_members.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getWhatsAppHref = (phone: string, applicant: string, compName: string, segName: string) => {
    let clean = String(phone || "").replace(/[^0-9]/g, "");
    if (clean.startsWith("01")) clean = `88${clean}`;
    const text = encodeURIComponent(`Assalamu Alaikum ${applicant}, this is RoboBee Innovators regarding your registration for ${compName} (${segName}).`);
    return `https://wa.me/${clean}?text=${text}`;
  };

  const activePools = Object.values(ledgerSummaries).filter((s) => s.status === "active");
  const isolatedCashTotal = activePools.reduce((s, p) => s + p.netBalanceBdt, 0);
  const liveEventsCount = competitions.filter((c) => c.status === "Upcoming" || c.status === "Ongoing").length;
  const comingSoonCount = competitions.filter((c) => c.status === "Coming Soon").length;
  const totalParticipants = memberParticipants.filter((m) => m.status !== "rejected").length + publicRegistrations.filter((r) => r.status !== "rejected").length;

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.titleRow}>
            <Trophy size={26} color="#9c6f18" />
            <h1 className={styles.title}>Competition Studio</h1>
          </div>
          <p className={styles.subtitle}>
            Pre-launch Coming Soon teasers or launch live events with transparent Reg + Parts breakdowns and isolated event pools.
          </p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.goldBtn}
            onClick={() => {
              setEditingComp(null);
              setStudioDefaultStatus("Coming Soon");
              setStudioOpen(true);
            }}
          >
            <Clock size={16} /> Pre-Launch (Coming Soon)
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              setEditingComp(null);
              setStudioDefaultStatus("Upcoming");
              setStudioOpen(true);
            }}
          >
            <Plus size={16} /> Launch Competition
          </button>
        </div>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

      {/* Top KPIs */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #84243a" }}>
          <span className={styles.kpiLabel}>Competitions</span>
          <span className={styles.kpiValue}>{competitions.length}</span>
          <span className={styles.kpiMeta}>{liveEventsCount} live &middot; {comingSoonCount} coming soon</span>
        </div>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #065f46" }}>
          <span className={styles.kpiLabel}>Total Entrants</span>
          <span className={styles.kpiValue}>{totalParticipants}</span>
          <span className={styles.kpiMeta}>
            {memberParticipants.filter((m) => m.status !== "rejected").length} members · {publicRegistrations.filter((r) => r.status !== "rejected").length} public
          </span>
        </div>
        <div className={styles.kpiCard} style={{ borderLeft: "4px solid #9c6f18" }}>
          <span className={styles.kpiLabel}>Isolated Active Pools</span>
          <span className={styles.kpiValue} style={{ color: "#865d10" }}>{ledgersLoaded ? formatBdt(isolatedCashTotal) : "—"}</span>
          <span className={styles.kpiMeta}>{ledgersLoaded ? `${activePools.length} unsettled event pool(s)` : "Loading pools..."}</span>
        </div>
      </div>

      {/* Competition Cards */}
      {competitions.length === 0 ? (
        <div className={styles.compCard} style={{ textAlign: "center", padding: "3rem" }}>
          <Trophy size={42} color="#c7b69b" style={{ margin: "0 auto" }} />
          <h3 style={{ margin: "0.5rem 0 0 0" }}>No competitions yet</h3>
          <p style={{ color: "#6f665e", fontSize: "0.88rem" }}>Click &ldquo;Launch Competition&rdquo; to create your first event with itemized costing.</p>
        </div>
      ) : (
        competitions.map((comp) => {
          const segments: CompetitionSegment[] = Array.isArray(comp.segments) && comp.segments.length > 0
            ? comp.segments
            : [{ id: "default", name: comp.name || "General", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

          const membersForComp = memberParticipants.filter((p) => p.competitionId === comp.id);
          const publicForComp = publicRegistrations.filter((r) => r.competitionId === comp.id);
          const activeTab = activeTabs[comp.id] || (publicForComp.length > 0 ? "public" : "members");
          const compCustomFields = getCompetitionCustomFields(comp);
          const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);
          const pool = ledgerSummaries[comp.id];

          return (
            <article key={comp.id} className={styles.compCard}>
              {/* Header */}
              <div className={styles.compCardTop}>
                <div style={{ flex: 1, minWidth: 260 }}>
                  <h2 className={styles.compTitle}>{comp.name}</h2>
                  {comp.organizer && (
                    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginTop: "0.3rem", fontSize: "0.82rem", color: "#5c534b", fontWeight: 600 }}>
                      <Building2 size={14} color="#84243a" style={{ flexShrink: 0 }} />
                      <span>{comp.organizer}</span>
                    </div>
                  )}
                  <div className={styles.badgeRow}>
                    <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                      {comp.mode === "hosted" ? "Hosted Tournament" : "Delegation Squad"}
                    </span>
                    <span className={`${styles.badge} ${comp.visibility === "members_only" ? styles.badgeGray : styles.badgeGreen}`}>
                      {comp.visibility === "members_only" ? <><Lock size={11} /> Members Only</> : <><Globe size={11} /> Public &amp; Members</>}
                    </span>
                    <span className={`${styles.badge} ${comp.status === "Ongoing" ? styles.badgeGreen : comp.status === "Completed" ? styles.badgeRed : styles.badgeGold}`}>
                      {comp.status === "Coming Soon" ? <><Clock size={11} /> Coming Soon (Pre-Launch)</> : comp.status}
                    </span>
                    {deadlineMeta && (
                      <span className={`${styles.badge} ${deadlineMeta.expired ? styles.badgeGray : deadlineMeta.urgent ? styles.badgeRed : styles.badgeBlue}`}>
                        <Clock size={11} /> {deadlineMeta.label}
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                  {comp.status === "Coming Soon" && (
                    <button
                      type="button"
                      className={styles.successBtn}
                      onClick={() => handleStatusChange(comp.id, "Upcoming")}
                    >
                      <Globe size={14} /> Go Live (Open Reg)
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.goldBtn}
                    onClick={() => setFinanceComp({ id: comp.id, title: comp.name })}
                  >
                    <Wallet size={14} /> Event Pool &amp; Expenses
                  </button>
                  <Link
                    href={`/dashboard/bom?competitionId=${comp.id}`}
                    className={styles.secondaryBtn}
                    style={{ textDecoration: "none" }}
                  >
                    <BookOpen size={13} /> BOM &amp; Parts
                  </Link>
                  {comp.visibility !== "members_only" && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(`${window.location.origin}/competitions/${comp.id}`);
                          setCopiedId(`share_${comp.id}`);
                          setTimeout(() => setCopiedId((c) => (c === `share_${comp.id}` ? null : c)), 2000);
                        } catch {
                          setError("Could not copy share link.");
                        }
                      }}
                    >
                      {copiedId === `share_${comp.id}` ? <><Check size={13} /> Copied Link</> : <><Copy size={13} /> Share Link</>}
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setEditingComp(comp);
                      setStudioOpen(true);
                    }}
                  >
                    <Pencil size={13} /> Edit
                  </button>
                  <select
                    aria-label="Visibility"
                    className={styles.select}
                    style={{ width: "auto", minHeight: 35, padding: "0.25rem 0.55rem", fontSize: "0.78rem" }}
                    value={comp.visibility || "public_and_members"}
                    onChange={(e) => handleVisibilityChange(comp.id, e.target.value)}
                  >
                    <option value="public_and_members">Public &amp; Members</option>
                    <option value="members_only">Members Only</option>
                  </select>
                  <select
                    aria-label="Status"
                    className={styles.select}
                    style={{ width: "auto", minHeight: 35, padding: "0.25rem 0.55rem", fontSize: "0.78rem" }}
                    value={comp.status}
                    onChange={(e) => handleStatusChange(comp.id, e.target.value)}
                  >
                    <option value="Coming Soon">Coming Soon (Pre-Launch)</option>
                    <option value="Upcoming">Upcoming</option>
                    <option value="Ongoing">Ongoing</option>
                    <option value="Completed">Completed</option>
                  </select>
                  <button type="button" className={styles.dangerBtn} onClick={() => handleDeleteCompetition(comp)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* Structured Fact Strip */}
              <div className={styles.factStrip}>
                <span className={styles.factItem}><Calendar size={14} color="#84243a" /> <strong>{comp.date || "TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</strong></span>
                {comp.eventHours && <span className={styles.factItem}><Clock size={14} color="#84243a" /> {comp.eventHours}</span>}
                <span className={styles.factItem}><MapPin size={14} color="#84243a" /> {comp.location || "TBD"}</span>
                {Number(comp.prizePoolBdt || 0) > 0 && (
                  <span className={styles.factItem}><Award size={14} color="#9c6f18" /> Prize Pool: <strong>{formatBdt(comp.prizePoolBdt)}</strong></span>
                )}
                {comp.eligibility && <span className={styles.factItem}><Users size={14} color="#6f665e" /> {comp.eligibility}</span>}
                {comp.rulebookUrl && (
                  <a href={comp.rulebookUrl} target="_blank" rel="noopener noreferrer" className={styles.factItem} style={{ color: "#1d4ed8", fontWeight: 700, textDecoration: "none" }}>
                    <BookOpen size={14} /> Rulebook <ExternalLink size={11} />
                  </a>
                )}
              </div>

              {comp.description && (
                <p style={{ margin: 0, fontSize: "0.86rem", color: "#5c534b", lineHeight: 1.5 }}>{comp.description}</p>
              )}

              {/* Isolated Event Financial Pool Strip */}
              <div className={styles.poolStrip}>
                <div className={styles.poolMetrics}>
                  <div className={styles.poolMetric}>
                    <span className={styles.poolMetricLabel}>Event Pool Status</span>
                    <span className={`${styles.badge} ${pool?.status === "settled" ? styles.badgeGreen : styles.badgeGold}`} style={{ width: "fit-content" }}>
                      {pool?.status === "settled" ? <><Lock size={10} /> Settled</> : "Isolated Active"}
                    </span>
                  </div>
                  <div className={styles.poolMetric}>
                    <span className={styles.poolMetricLabel}>Collected</span>
                    <span className={styles.poolMetricVal} style={{ color: "#065f46" }}>{formatBdt(pool?.totalCollectedBdt || 0)}</span>
                  </div>
                  <div className={styles.poolMetric}>
                    <span className={styles.poolMetricLabel}>Spent</span>
                    <span className={styles.poolMetricVal} style={{ color: "#b91c1c" }}>{formatBdt(pool?.totalSpentBdt || 0)}</span>
                  </div>
                  <div className={styles.poolMetric}>
                    <span className={styles.poolMetricLabel}>Event Balance</span>
                    <span className={styles.poolMetricVal} style={{ color: (pool?.netBalanceBdt || 0) >= 0 ? "#84243a" : "#b91c1c" }}>
                      {(pool?.netBalanceBdt || 0) >= 0 ? "+" : ""}{formatBdt(pool?.netBalanceBdt || 0)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setFinanceComp({ id: comp.id, title: comp.name })}
                >
                  Open Pool &amp; Settlement &rarr;
                </button>
              </div>

              {/* Categories with Transparent Costing */}
              <div className={styles.segmentGrid}>
                {segments.map((seg) => {
                  const cost = normalizeSegmentCost(seg);
                  const filled =
                    membersForComp.filter((m) => m.segmentId === seg.id && m.status !== "rejected").length +
                    publicForComp.filter((p) => p.segmentId === seg.id && p.status !== "rejected").length;
                  return (
                    <div key={seg.id} className={styles.segmentCard}>
                      <div className={styles.segmentCardTop}>
                        <span className={styles.segmentName}>{seg.name}</span>
                        <span className={styles.segmentFeeTotal}>{cost.totalFeeBdt > 0 ? formatBdt(cost.totalFeeBdt) : "Free"}</span>
                      </div>
                      <span className={styles.segmentCostLine}>{formatCostLine(seg)}</span>
                      {seg.description && <div className={styles.segmentDesc}>{seg.description}</div>}
                      <div style={{ fontSize: "0.73rem", color: "#6f665e", marginTop: "auto" }}>
                        {filled}/{seg.maxParticipants} slots · {formatTeamSize(seg)}
                        {Number(seg.categoryPrizeBdt || 0) > 0 ? ` · Prize ${formatBdt(seg.categoryPrizeBdt)}` : ""}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Registrations Tabs */}
              <div style={{ borderTop: "1px solid #efe9df", paddingTop: "1rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
                  <div className={styles.tabBar}>
                    <button
                      type="button"
                      className={`${styles.tabBtn} ${activeTab === "public" ? styles.tabBtnActive : ""}`}
                      onClick={() => setActiveTabs((p) => ({ ...p, [comp.id]: "public" }))}
                    >
                      <Globe size={14} /> Public Applicants ({publicForComp.length})
                    </button>
                    <button
                      type="button"
                      className={`${styles.tabBtn} ${activeTab === "members" ? styles.tabBtnActive : ""}`}
                      onClick={() => setActiveTabs((p) => ({ ...p, [comp.id]: "members" }))}
                    >
                      <Users size={14} /> Club Members ({membersForComp.length})
                    </button>
                  </div>
                  {activeTab === "members" && membersForComp.length > 0 && (
                    <button type="button" className={styles.secondaryBtn} onClick={() => handleExportMembersCsv(comp, membersForComp)}>
                      <Download size={13} /> Export CSV
                    </button>
                  )}
                </div>

                {activeTab === "public" ? (
                  publicForComp.length === 0 ? (
                    <div className={styles.emptyState}>No public registrations yet.</div>
                  ) : (
                    <div className={styles.tableWrap}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th>Applicant</th>
                            <th>WhatsApp</th>
                            <th>Category</th>
                            <th>Status</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {publicForComp.map((reg) => (
                            <Fragment key={reg.id}>
                              <tr>
                                <td>
                                  <strong>{reg.fullName}</strong>
                                  <div style={{ fontSize: "0.75rem", color: "#6f665e" }}>{reg.email || reg.location || ""}</div>
                                </td>
                                <td>
                                  <a href={getWhatsAppHref(reg.whatsapp, reg.fullName, comp.name, reg.segmentName || "General")} target="_blank" rel="noopener noreferrer" className={styles.successBtn} style={{ textDecoration: "none", padding: "0.28rem 0.6rem", fontSize: "0.74rem" }}>
                                    <PhoneCall size={12} /> {reg.whatsapp}
                                  </a>
                                </td>
                                <td>
                                  <strong>{reg.segmentName || "General"}</strong>
                                  <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>{formatBdt(reg.fee || 0)} · Pay: {reg.paymentStatus || "unpaid"}</div>
                                </td>
                                <td>
                                  <span className={`${styles.badge} ${reg.status === "accepted" ? styles.badgeGreen : reg.status === "rejected" ? styles.badgeRed : styles.badgeGold}`}>
                                    {reg.status || "pending"}
                                  </span>
                                </td>
                                <td>
                                  <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
                                    <select className={styles.select} style={{ width: "auto", minHeight: 31, padding: "0.18rem 0.45rem", fontSize: "0.76rem" }} value={reg.status || "pending"} onChange={(e) => handlePublicStatusChange(reg.id, e.target.value)}>
                                      <option value="pending">Pending</option>
                                      <option value="contacted">Contacted</option>
                                      <option value="accepted">Accepted</option>
                                      <option value="rejected">Rejected</option>
                                    </select>
                                    <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.55rem", fontSize: "0.74rem" }} onClick={() => setFinanceComp({ id: comp.id, title: comp.name })}>
                                      Fee
                                    </button>
                                    {reg.formResponses && Object.keys(reg.formResponses).length > 0 && (
                                      <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.5rem" }} onClick={() => setExpandedPublicId(expandedPublicId === reg.id ? null : reg.id)}>
                                        {expandedPublicId === reg.id ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                      </button>
                                    )}
                                    <button type="button" className={styles.dangerBtn} style={{ padding: "0.28rem 0.5rem" }} onClick={() => handleDeletePublic(reg.id, reg.fullName)}>
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {expandedPublicId === reg.id && reg.formResponses && (
                                <tr>
                                  <td colSpan={5} style={{ background: "#faf8f4" }}>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "0.65rem", fontSize: "0.79rem" }}>
                                      {Object.entries(reg.formResponses as Record<string, string>).map(([k, v]) =>
                                        v ? <div key={k}><strong>{getFieldLabel(k, reg.customFieldLabels, compCustomFields)}:</strong> {v}</div> : null
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : membersForComp.length === 0 ? (
                  <div className={styles.emptyState}>No club members have applied yet.</div>
                ) : (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Category</th>
                          <th>App Status</th>
                          <th>Fee Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {membersForComp.map((part) => {
                          const responses = (part.formResponses || {}) as Record<string, string>;
                          const entries = Object.entries(responses).filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "");
                          const displayName = responses.fullName || part.fullName || part.userEmail;
                          const isExp = expandedMemberId === part.id;
                          return (
                            <Fragment key={part.id}>
                              <tr>
                                <td>
                                  <strong>{displayName}</strong>
                                  <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>{part.userEmail}{responses.contactNumber ? ` · ${responses.contactNumber}` : ""}</div>
                                </td>
                                <td>
                                  <strong>{part.segmentName || "General"}</strong>
                                  <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>Fee: {formatBdt(part.fee || 0)}</div>
                                </td>
                                <td>
                                  <span className={`${styles.badge} ${part.status === "approved" ? styles.badgeGreen : part.status === "rejected" ? styles.badgeRed : styles.badgeGold}`}>
                                    {part.status?.replace("_", " ")}
                                  </span>
                                </td>
                                <td>
                                  <span className={`${styles.badge} ${part.paymentStatus === "verified" ? styles.badgeGreen : part.paymentStatus === "pending_verification" ? styles.badgeGold : styles.badgeRed}`}>
                                    {part.paymentStatus?.replace("_", " ")}
                                  </span>
                                  {part.method && <div style={{ fontSize: "0.71rem", color: "#6f665e", marginTop: 2 }}>{part.method} {part.txnId ? `(${part.txnId})` : ""}</div>}
                                </td>
                                <td>
                                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                                    {part.status === "pending_approval" && (
                                      <>
                                        <button type="button" className={styles.successBtn} style={{ padding: "0.28rem 0.58rem", fontSize: "0.74rem" }} onClick={() => handleParticipantAction(part.id, "approved", { status: "approved" })}>Approve</button>
                                        <button type="button" className={styles.dangerBtn} style={{ padding: "0.28rem 0.58rem", fontSize: "0.74rem" }} onClick={() => handleParticipantAction(part.id, "rejected", { status: "rejected" })}>Reject</button>
                                      </>
                                    )}
                                    <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.58rem", fontSize: "0.74rem" }} onClick={() => setFinanceComp({ id: comp.id, title: comp.name })}>
                                      <Wallet size={12} /> Fee Pool
                                    </button>
                                    {entries.length > 0 && (
                                      <button type="button" className={styles.secondaryBtn} style={{ padding: "0.28rem 0.58rem", fontSize: "0.74rem" }} onClick={() => setExpandedMemberId(isExp ? null : part.id)}>
                                        {isExp ? <ChevronUp size={13} /> : <ChevronDown size={13} />} Form ({entries.length})
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isExp && (
                                <tr>
                                  <td colSpan={5} style={{ background: "#faf8f4" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
                                      <strong style={{ fontSize: "0.82rem" }}>Submitted Details — {displayName}</strong>
                                      <button type="button" className={styles.secondaryBtn} style={{ padding: "0.26rem 0.55rem", fontSize: "0.73rem" }} onClick={() => handleCopyDetails(part.id, responses, part.customFieldLabels, compCustomFields, `${comp.name} — ${displayName}`)}>
                                        {copiedId === part.id ? <Check size={12} /> : <Copy size={12} />} {copiedId === part.id ? "Copied" : "Copy"}
                                      </button>
                                    </div>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "0.6rem", fontSize: "0.79rem" }}>
                                      {entries.map(([k, v]) => (
                                        <div key={k}><span style={{ color: "#6f665e" }}>{getFieldLabel(k, part.customFieldLabels, compCustomFields)}:</span> <strong>{v}</strong></div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </article>
          );
        })
      )}

      <CompetitionStudioDrawer
        open={studioOpen}
        editingComp={editingComp}
        defaultStatus={studioDefaultStatus}
        onClose={() => {
          setStudioOpen(false);
          setEditingComp(null);
        }}
        onSave={handleSaveCompetition}
      />

      <CompetitionFinanceDrawer
        competitionId={financeComp?.id || null}
        competitionTitle={financeComp?.title}
        onClose={() => setFinanceComp(null)}
        onUpdated={loadLedgerSummaries}
        onOpenReceipt={(url, title) => setReceiptView({ url, title })}
      />

      <ReceiptLightbox
        url={receiptView?.url || null}
        title={receiptView?.title}
        onClose={() => setReceiptView(null)}
      />
    </div>
  );
}
