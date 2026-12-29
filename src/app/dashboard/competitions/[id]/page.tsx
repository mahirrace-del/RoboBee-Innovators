"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import {
  formatCostLine,
  formatTeamSize,
  getRegistrationDeadlineMeta,
  isPreLaunchCompetition,
  normalizeSegmentCost,
  type CompetitionContribution,
  type CompetitionRecord,
  type CompetitionSegment,
} from "@/lib/competitionTypes";
import {
  COMPETITION_FORM_FIELDS,
  getCompetitionCustomFields,
  getCompetitionRequiredFields,
  getFieldLabel,
  getInitialMemberFormValues,
} from "@/lib/competitionFormFields";
import type { ProjectVaultAsset } from "@/lib/portalRelations";
import styles from "@/components/competitions/competitions-ui.module.css";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Box,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  FolderGit2,
  Globe,
  Lock,
  MapPin,
  Trophy,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";

export default function MemberCompetitionDetailPage() {
  const params = useParams<{ id: string }>();
  const compId = String(params?.id || "");
  const { user, userData } = useAuth();

  const [comp, setComp] = useState<CompetitionRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [myApplications, setMyApplications] = useState<any[]>([]);
  const [slotCounts, setSlotCounts] = useState<Record<string, number>>({});
  const [myContribs, setMyContribs] = useState<CompetitionContribution[]>([]);
  const [subteams, setSubteams] = useState<any[]>([]);
  const [vaultAssets, setVaultAssets] = useState<ProjectVaultAsset[]>([]);

  const [selectedSegId, setSelectedSegId] = useState<string>("");
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<"bKash" | "Cash">("bKash");
  const [paymentTxn, setPaymentTxn] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentReceipt, setPaymentReceipt] = useState<string | null>(null);
  const [paymentReceiptName, setPaymentReceiptName] = useState<string>("");
  const [submittingPay, setSubmittingPay] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3800);
  };

  const refreshServerState = useCallback(async () => {
    if (!user || !compId) return;
    try {
      const res = await treasuryFetch<{
        slotCounts: Record<string, Record<string, number>>;
        contributions: CompetitionContribution[];
      }>("/api/competitions/my");
      setSlotCounts(res.slotCounts?.[compId] || {});
      setMyContribs((res.contributions || []).filter((c) => c.competition_id === compId));
    } catch {
      // Non-fatal fallback
    }
  }, [user, compId]);

  useEffect(() => {
    if (!user || !compId) return;

    const unsubComp = onSnapshot(
      doc(db, "competitions", compId),
      (snap) => {
        if (!snap.exists()) {
          setNotFound(true);
          setComp(null);
          setLoading(false);
          return;
        }
        const data = { id: snap.id, ...(snap.data() as any) } as CompetitionRecord;
        setComp(data);
        setNotFound(false);
        setLoading(false);
        const segs = Array.isArray(data.segments) && data.segments.length > 0 ? data.segments : [];
        setSelectedSegId((prev) => prev || segs[0]?.id || "default");
      },
      () => {
        setNotFound(true);
        setLoading(false);
      }
    );

    const myAppQuery = query(
      collection(db, "competition_participants"),
      where("userId", "==", user.uid)
    );
    const unsubApp = onSnapshot(myAppQuery, (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((r) => r.competitionId === compId);
      setMyApplications(rows);
    });

    const unsubSubteams = onSnapshot(collection(db, "competition_subteams"), (snap) => {
      setSubteams(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((r) => r.competitionId === compId)
      );
    });

    const unsubVault = onSnapshot(collection(db, "project_vault"), (snap) => {
      setVaultAssets(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as ProjectVaultAsset))
          .filter((a) => a.competitionId === compId)
      );
    });

    refreshServerState();

    return () => {
      unsubComp();
      unsubApp();
      unsubSubteams();
      unsubVault();
    };
  }, [user, compId, refreshServerState]);

  // Initialize / prefill member form values whenever competition loads
  useEffect(() => {
    if (!user || !comp) return;
    const reqKeys = getCompetitionRequiredFields(comp);
    const customFields = getCompetitionCustomFields(comp);
    setFormValues((prev) => {
      const initial = getInitialMemberFormValues(user, userData, reqKeys, customFields);
      const merged: Record<string, string> = { ...initial };
      for (const [k, v] of Object.entries(prev)) {
        if (v) merged[k] = v;
      }
      return merged;
    });
  }, [user, userData, comp]);

  const handleCopyShareLink = async () => {
    if (!comp || typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/competitions/${comp.id}`);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setError("Could not copy share link.");
    }
  };

  if (loading) {
    return (
      <div className={styles.page}>
        <Link href="/dashboard/competitions" className={styles.detailBackLink}>
          <ArrowLeft size={14} /> Back to Competition Arena
        </Link>
        <div className={styles.compCard}>
          <div className={styles.emptyState}>Loading competition details...</div>
        </div>
      </div>
    );
  }

  if (notFound || !comp) {
    return (
      <div className={styles.page}>
        <Link href="/dashboard/competitions" className={styles.detailBackLink}>
          <ArrowLeft size={14} /> Back to Competition Arena
        </Link>
        <div className={styles.compCard}>
          <div className={styles.emptyState}>
            <strong style={{ color: "#27211d", display: "block", marginBottom: "0.35rem" }}>Competition not found</strong>
            This competition may have been removed or the link is outdated.
          </div>
        </div>
      </div>
    );
  }

  if (isPreLaunchCompetition(comp.status)) {
    return (
      <div className={styles.page}>
        <Link href="/dashboard/competitions" className={styles.detailBackLink}>
          <ArrowLeft size={14} /> Back to Competition Arena
        </Link>
        <section className={styles.detailHero} style={{ alignItems: "center", textAlign: "center", padding: "2.4rem 1.8rem" }}>
          <div className={styles.badgeRow} style={{ justifyContent: "center", marginTop: 0 }}>
            <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
              {comp.mode === "hosted" ? "Hosted Tournament" : "Delegation Squad"}
            </span>
            <span className={`${styles.badge} ${styles.badgeGold}`}>Upcoming</span>
            <span className={`${styles.badge} ${styles.badgeGold}`}>
              <Clock size={11} /> Coming Soon
            </span>
          </div>
          <h1 className={styles.title} style={{ color: "#84243a" }}>{comp.name}</h1>
          <div
            style={{
              maxWidth: 520,
              width: "100%",
              padding: "1.4rem 1.5rem",
              borderRadius: 14,
              border: "1px dashed #d6b676",
              background: "#fcf8ef",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "0.65rem",
            }}
          >
            <Lock size={30} color="#9c6f18" />
            <strong style={{ fontSize: "1.05rem", color: "#27211d" }}>
              Pre-Launch &mdash; Details &amp; Registration Locked
            </strong>
            <p style={{ margin: 0, fontSize: "0.88rem", color: "#5c534b", lineHeight: 1.58 }}>
              {comp.teaserNote?.trim() ||
                "This upcoming competition is currently in pre-launch. Full details, categories, fees, and applications will unlock when officially announced."}
            </p>
            <span className={`${styles.badge} ${styles.badgeGray}`}>
              <Lock size={11} /> Registration Closed
            </span>
          </div>
        </section>
      </div>
    );
  }

  const segments: CompetitionSegment[] =
    Array.isArray(comp.segments) && comp.segments.length > 0
      ? comp.segments
      : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

  const chosenSeg = segments.find((s) => s.id === selectedSegId) || segments[0];
  const chosenCost = normalizeSegmentCost(chosenSeg);
  const chosenOccupied = slotCounts[chosenSeg.id] ?? 0;
  const chosenFull = chosenOccupied >= Number(chosenSeg.maxParticipants || 30);

  const reqKeys = getCompetitionRequiredFields(comp);
  const customFields = getCompetitionCustomFields(comp);
  const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);
  const isClosed = (comp.status !== "Upcoming" && comp.status !== "Ongoing") || Boolean(deadlineMeta?.expired);

  const myAppForSeg = myApplications.find(
    (a) => (a.segmentId || segments[0].id) === chosenSeg.id && a.status !== "rejected"
  );
  const myContrib = myAppForSeg
    ? myContribs.find((c) => c.participant_ref_id === myAppForSeg.id) || null
    : null;

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !comp || isPreLaunchCompetition(comp.status)) return;
    setFormError("");
    setError("");

    for (const k of reqKeys) {
      if (!(formValues[k] || "").trim()) {
        setFormError(`Please complete ${getFieldLabel(k)}.`);
        return;
      }
    }
    const labels: Record<string, string> = {};
    for (const cf of customFields) {
      labels[cf.id] = cf.label;
      if (cf.required && !(formValues[cf.id] || "").trim()) {
        setFormError(`Please complete ${cf.label}.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      await addDoc(collection(db, "competition_participants"), {
        competitionId: comp.id,
        competitionName: comp.name,
        segmentId: chosenSeg.id,
        segmentName: chosenSeg.name,
        fee: chosenCost.totalFeeBdt,
        participationFeeBdt: chosenCost.participationFeeBdt,
        partsFeeBdt: chosenCost.partsFeeBdt,
        otherFeeBdt: chosenCost.otherFeeBdt,
        userId: user.uid,
        userEmail: user.email,
        fullName: formValues.fullName || userData?.name || user.displayName || user.email,
        contactNumber: formValues.contactNumber || userData?.phone || "",
        institution: formValues.institution || userData?.institution || "",
        formResponses: formValues,
        ...(Object.keys(labels).length > 0 ? { customFieldLabels: labels } : {}),
        status: "pending_approval",
        paymentStatus: "unpaid",
        appliedAt: serverTimestamp(),
      });
      flash(`Application submitted for ${chosenSeg.name}!`);
      await refreshServerState();
    } catch (ex: any) {
      setFormError(ex?.message || "Failed to submit application.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myAppForSeg) return;
    setSubmittingPay(true);
    setError("");
    try {
      await treasuryFetch("/api/competitions/my/pay", {
        method: "POST",
        body: JSON.stringify({
          participantDocId: myAppForSeg.id,
          competitionId: myAppForSeg.competitionId,
          method: paymentMethod,
          trxId: paymentMethod === "bKash" ? paymentTxn.trim() : "",
          notes: paymentNote.trim(),
          receiptDataUrl: paymentReceipt,
        }),
      });
      setPaymentTxn("");
      setPaymentNote("");
      setPaymentReceipt(null);
      setPaymentReceiptName("");
      flash("Payment proof submitted to the competition event pool for verification!");
      await refreshServerState();
    } catch (ex: any) {
      setError(ex?.message || "Failed to submit payment proof.");
    } finally {
      setSubmittingPay(false);
    }
  };

  return (
    <div className={styles.page}>
      {/* Back & Share Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.65rem" }}>
        <Link href="/dashboard/competitions" className={styles.detailBackLink}>
          <ArrowLeft size={14} /> Back to Competition Arena
        </Link>
        {comp.visibility !== "members_only" && (
          <button type="button" className={styles.secondaryBtn} onClick={handleCopyShareLink}>
            {copiedShare ? <><Check size={14} /> Public Link Copied</> : <><Copy size={14} /> Copy Public Share Link</>}
          </button>
        )}
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

      {/* Event Hero */}
      <section className={styles.detailHero}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.85rem" }}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className={styles.badgeRow} style={{ marginTop: 0, marginBottom: "0.55rem" }}>
              <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                {comp.mode === "hosted" ? "Hosted Tournament" : "Delegation Squad"}
              </span>
              <span className={`${styles.badge} ${comp.visibility === "members_only" ? styles.badgeGray : styles.badgeGreen}`}>
                {comp.visibility === "members_only" ? <><Lock size={11} /> Members Only</> : <><Globe size={11} /> Public &amp; Members</>}
              </span>
              <span className={`${styles.badge} ${comp.status === "Ongoing" ? styles.badgeGreen : comp.status === "Completed" ? styles.badgeGray : styles.badgeGold}`}>
                {comp.status}
              </span>
              {deadlineMeta && (
                <span className={`${styles.badge} ${deadlineMeta.expired ? styles.badgeGray : deadlineMeta.urgent ? styles.badgeRed : styles.badgeBlue}`}>
                  <Clock size={11} /> {deadlineMeta.label}
                </span>
              )}
            </div>
            <h1 className={styles.title} style={{ color: "#84243a" }}>{comp.name}</h1>
            {comp.organizer && (
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginTop: "0.35rem", fontSize: "0.86rem", color: "#5c534b", fontWeight: 600 }}>
                <Building2 size={15} color="#84243a" style={{ flexShrink: 0 }} />
                <span>Organized by <strong>{comp.organizer}</strong></span>
              </div>
            )}
          </div>

          {comp.rulebookUrl && (
            <a href={comp.rulebookUrl} target="_blank" rel="noopener noreferrer" className={styles.secondaryBtn}>
              <BookOpen size={15} color="#84243a" /> Official Rulebook <ExternalLink size={13} />
            </a>
          )}
        </div>

        <div className={styles.factStrip}>
          <span className={styles.factItem}><Calendar size={14} color="#84243a" /> <strong>{comp.date || "TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</strong></span>
          {comp.eventHours && <span className={styles.factItem}><Clock size={14} color="#84243a" /> {comp.eventHours}</span>}
          <span className={styles.factItem}><MapPin size={14} color="#84243a" /> {comp.location || "TBD"}</span>
          {Number(comp.prizePoolBdt || 0) > 0 && (
            <span className={styles.factItem}><Award size={14} color="#9c6f18" /> Prize Pool: <strong>{formatBdt(comp.prizePoolBdt)}</strong></span>
          )}
          {comp.eligibility && <span className={styles.factItem}><Users size={14} color="#6f665e" /> {comp.eligibility}</span>}
        </div>

        {comp.description && (
          <p style={{ margin: 0, fontSize: "0.9rem", color: "#4a403a", lineHeight: 1.58 }}>{comp.description}</p>
        )}
      </section>

      {/* Main Two-Column Dedicated Workspace */}
      <div className={styles.detailLayout}>
        {/* Left: Categories List */}
        <section style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "0.5rem" }}>
            <h2 className={styles.sectionTitle} style={{ fontSize: "1.08rem" }}>
              <Trophy size={18} color="#9c6f18" /> Select a Competition Category ({segments.length})
            </h2>
            <span style={{ fontSize: "0.78rem", color: "#6f665e" }}>Click a category to apply or view fee status</span>
          </div>

          {segments.map((seg) => {
            const active = seg.id === chosenSeg.id;
            const c = normalizeSegmentCost(seg);
            const occupied = slotCounts[seg.id] ?? 0;
            const maxSlots = Math.max(1, Number(seg.maxParticipants || 1));
            const pct = Math.min(100, Math.round((occupied / maxSlots) * 100));
            const isFull = occupied >= maxSlots;
            const appForSeg = myApplications.find(
              (a) => (a.segmentId || segments[0].id) === seg.id && a.status !== "rejected"
            );

            return (
              <button
                key={seg.id}
                type="button"
                className={`${styles.categorySelectCard} ${active ? styles.categorySelectCardActive : ""}`}
                onClick={() => {
                  setSelectedSegId(seg.id);
                  setFormError("");
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.65rem", width: "100%" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "1rem", color: active ? "#84243a" : "#27211d" }}>{seg.name}</strong>
                    {appForSeg && (
                      <span className={`${styles.badge} ${styles.badgeGreen}`}>
                        <CheckCircle2 size={11} /> Applied
                      </span>
                    )}
                    {isFull && !appForSeg && (
                      <span className={`${styles.badge} ${styles.badgeRed}`}>Full</span>
                    )}
                  </div>
                  <strong style={{ fontFamily: "var(--font-mono)", fontSize: "1.02rem", color: "#84243a", whiteSpace: "nowrap" }}>
                    {c.totalFeeBdt > 0 ? formatBdt(c.totalFeeBdt) : "Free"}
                  </strong>
                </div>

                <span className={styles.segmentCostLine}>{formatCostLine(seg)}</span>

                {seg.description && (
                  <p style={{ margin: 0, fontSize: "0.83rem", color: "#4a403a", lineHeight: 1.5 }}>{seg.description}</p>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", fontSize: "0.77rem", color: "#6f665e", width: "100%" }}>
                  <span>
                    <Users size={12} style={{ display: "inline", verticalAlign: -1 }} />{" "}
                    <strong>{formatTeamSize(seg)}</strong>
                    {Number(seg.categoryPrizeBdt || 0) > 0 ? ` · Prize ${formatBdt(seg.categoryPrizeBdt)}` : ""}
                  </span>
                  <span><strong>{occupied}/{maxSlots}</strong> slots filled</span>
                </div>

                <div className={styles.slotBarTrack}>
                  <div className={styles.slotBarFill} style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </section>

        {/* Right Sticky: Application & Payment Desk */}
        <aside className={styles.stickyCol}>
          <div className={styles.sectionBox} style={{ borderTop: "3px solid #84243a", boxShadow: "0 8px 24px rgba(61,45,31,0.06)" }}>
            <div>
              <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "#6f665e", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Selected Category
              </div>
              <h2 className={styles.drawerTitle} style={{ fontSize: "1.15rem", color: "#84243a", marginTop: "0.2rem" }}>
                {chosenSeg.name}
              </h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", alignItems: "center", marginTop: "0.45rem" }}>
                <span className={styles.segmentCostLine}>{formatCostLine(chosenSeg)}</span>
                <span className={`${styles.badge} ${styles.badgeGray}`}>{formatTeamSize(chosenSeg)}</span>
              </div>
            </div>

            {/* Always-Visible High-Contrast Payment Instructions (Bug #1 Fix!) */}
            {chosenCost.totalFeeBdt > 0 && (
              <div className={styles.paymentInfoBox}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontWeight: 800, color: "#78530b", marginBottom: "0.3rem" }}>
                  <Wallet size={14} /> Payment Instructions
                </div>
                {comp.paymentInstructions ||
                  "Send Money to RoboBee bKash: 01902821018 (Personal) or pay Cash at RoboBee Lab (75 North Chashara, Narayanganj)."}
              </div>
            )}

            {/* Case A: Already Applied */}
            {myAppForSeg ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                <div style={{ background: "#faf8f4", border: "1px solid #e5ded5", borderRadius: 12, padding: "0.95rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <span style={{ fontSize: "0.78rem", color: "#6f665e", fontWeight: 700 }}>Your Fee Due</span>
                    <strong style={{ fontFamily: "var(--font-mono)", fontSize: "1.12rem", color: "#27211d" }}>
                      {formatBdt(myContrib ? myContrib.total_due_bdt : myAppForSeg.fee ?? chosenCost.totalFeeBdt)}
                    </strong>
                  </div>

                  {myContrib && myContrib.custom_adjustment_bdt !== 0 && (
                    <div style={{ fontSize: "0.76rem", color: "#78530b", background: "#fef7e6", border: "1px solid #e2c278", borderRadius: 8, padding: "0.4rem 0.6rem" }}>
                      Adjustment: <strong>{myContrib.custom_adjustment_bdt > 0 ? "+" : ""}{formatBdt(myContrib.custom_adjustment_bdt)}</strong>
                      {myContrib.adjustment_note ? ` — ${myContrib.adjustment_note}` : ""}
                    </div>
                  )}

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                    <span className={`${styles.badge} ${myAppForSeg.status === "approved" ? styles.badgeGreen : styles.badgeGold}`}>
                      Selection: {myAppForSeg.status === "pending_approval" ? "Pending Review" : myAppForSeg.status}
                    </span>
                    <span className={`${styles.badge} ${myAppForSeg.paymentStatus === "verified" ? styles.badgeGreen : myAppForSeg.paymentStatus === "pending_verification" ? styles.badgeGold : styles.badgeRed}`}>
                      Fee: {(myContrib?.status || myAppForSeg.paymentStatus || "unpaid").replace("_", " ")}
                    </span>
                  </div>

                  {myAppForSeg.formResponses && Object.keys(myAppForSeg.formResponses).length > 0 && (
                    <div>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        style={{ fontSize: "0.76rem", padding: "0.35rem 0.65rem" }}
                        onClick={() => setExpandedAppId(expandedAppId === myAppForSeg.id ? null : myAppForSeg.id)}
                      >
                        {expandedAppId === myAppForSeg.id ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        {expandedAppId === myAppForSeg.id ? "Hide submitted info" : "View submitted info"}
                      </button>
                      {expandedAppId === myAppForSeg.id && (
                        <div style={{ marginTop: "0.55rem", fontSize: "0.78rem", color: "#3d312c", display: "grid", gap: "0.28rem", borderTop: "1px solid #e5ded5", paddingTop: "0.55rem" }}>
                          {Object.entries(myAppForSeg.formResponses as Record<string, string>).map(([k, v]) =>
                            v ? (
                              <div key={k}>
                                <strong>{getFieldLabel(k, myAppForSeg.customFieldLabels, comp.customFormFields)}:</strong> {v}
                              </div>
                            ) : null
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {myAppForSeg.paymentStatus === "verified" ? (
                  <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                      <CheckCircle2 size={16} /> Enrolled &amp; verified in {myAppForSeg.segmentName}!
                    </span>
                  </div>
                ) : myAppForSeg.status === "approved" ? (
                  <form onSubmit={handleSubmitPayment} style={{ display: "flex", flexDirection: "column", gap: "0.7rem", borderTop: "1px solid #ece5da", paddingTop: "0.85rem" }}>
                    <h3 className={styles.sectionTitle} style={{ fontSize: "0.9rem" }}>
                      <Wallet size={15} color="#9c6f18" />
                      {myAppForSeg.paymentStatus === "pending_verification" ? "Update Payment Proof" : "Submit Payment Proof"}
                    </h3>
                    <div className={styles.field}>
                      <label htmlFor="member-pay-method" className={styles.label}>Payment Method</label>
                      <select
                        id="member-pay-method"
                        className={styles.select}
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as "bKash" | "Cash")}
                      >
                        <option value="bKash">bKash / Nagad (01902821018 Personal)</option>
                        <option value="Cash">Cash at RoboBee Lab</option>
                      </select>
                    </div>
                    {paymentMethod === "bKash" && (
                      <div className={styles.field}>
                        <label htmlFor="member-pay-trx" className={styles.label}>Transaction ID (TrxID) *</label>
                        <input
                          id="member-pay-trx"
                          className={styles.input}
                          required
                          placeholder="e.g. BL48X9P2K1"
                          value={paymentTxn}
                          onChange={(e) => setPaymentTxn(e.target.value)}
                        />
                      </div>
                    )}
                    <div className={styles.field}>
                      <span className={styles.label}>Payment Screenshot (Optional)</span>
                      <label className={styles.uploadDropzone}>
                        <Upload size={15} />
                        <span>{paymentReceipt ? `Attached: ${paymentReceiptName || "Receipt image"}` : "Click to upload payment screenshot"}</span>
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: "none" }}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              setPaymentReceipt(await compressReceiptFile(f));
                              setPaymentReceiptName(f.name);
                            } catch (ex: any) {
                              setError(ex?.message || "Invalid image file.");
                            }
                          }}
                        />
                      </label>
                      {paymentReceipt && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ width: "fit-content", fontSize: "0.72rem", padding: "0.25rem 0.55rem" }}
                          onClick={() => { setPaymentReceipt(null); setPaymentReceiptName(""); }}
                        >
                          <X size={12} /> Remove screenshot
                        </button>
                      )}
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="member-pay-note" className={styles.label}>Note (Optional)</label>
                      <input
                        id="member-pay-note"
                        className={styles.input}
                        placeholder="e.g. 50% first installment"
                        value={paymentNote}
                        onChange={(e) => setPaymentNote(e.target.value)}
                      />
                    </div>
                    <button type="submit" className={styles.successBtn} style={{ width: "100%", padding: "0.68rem 1rem" }} disabled={submittingPay}>
                      {submittingPay ? "Submitting..." : "Submit Payment Proof"}
                    </button>
                  </form>
                ) : (
                  <div className={styles.noticeBanner}>
                    Your application is awaiting admin review. Once approved, you can upload payment proof right here.
                  </div>
                )}
              </div>
            ) : isClosed ? (
              <div className={styles.noticeBanner}>
                Registration for this competition is currently closed ({deadlineMeta?.label || comp.status}).
              </div>
            ) : chosenFull ? (
              <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
                All {chosenSeg.maxParticipants} slots in <strong>{chosenSeg.name}</strong> are currently filled. Select another category on the left.
              </div>
            ) : (
              /* Case B: Inline Clean Application Form */
              <form onSubmit={handleSubmitApplication} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                {formError && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{formError}</div>}

                <div className={styles.formGrid2}>
                  {reqKeys.map((key) => {
                    const def = COMPETITION_FORM_FIELDS.find((f) => f.key === key);
                    if (!def) return null;
                    const inputId = `mem-field-${key}`;
                    return (
                      <div key={key} className={styles.field} style={def.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                        <label htmlFor={inputId} className={styles.label}>{def.label} *</label>
                        {def.type === "select" ? (
                          <select
                            id={inputId}
                            className={styles.select}
                            required
                            value={formValues[key] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [key]: e.target.value }))}
                          >
                            <option value="">Select...</option>
                            {(def.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : def.type === "textarea" ? (
                          <textarea
                            id={inputId}
                            className={styles.textarea}
                            required
                            rows={2}
                            placeholder={def.placeholder}
                            value={formValues[key] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [key]: e.target.value }))}
                          />
                        ) : (
                          <input
                            id={inputId}
                            type={def.type}
                            className={styles.input}
                            required
                            placeholder={def.placeholder}
                            value={formValues[key] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [key]: e.target.value }))}
                          />
                        )}
                      </div>
                    );
                  })}

                  {customFields.map((cf) => {
                    const inputId = `mem-custom-${cf.id}`;
                    return (
                      <div key={cf.id} className={styles.field} style={cf.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                        <label htmlFor={inputId} className={styles.label}>
                          {cf.label}{cf.required ? " *" : ""}
                        </label>
                        {cf.type === "select" ? (
                          <select
                            id={inputId}
                            className={styles.select}
                            required={cf.required}
                            value={formValues[cf.id] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [cf.id]: e.target.value }))}
                          >
                            <option value="">Select...</option>
                            {(cf.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : cf.type === "textarea" ? (
                          <textarea
                            id={inputId}
                            className={styles.textarea}
                            required={cf.required}
                            rows={2}
                            placeholder={cf.placeholder}
                            value={formValues[cf.id] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [cf.id]: e.target.value }))}
                          />
                        ) : (
                          <input
                            id={inputId}
                            type="text"
                            className={styles.input}
                            required={cf.required}
                            placeholder={cf.placeholder}
                            value={formValues[cf.id] || ""}
                            onChange={(e) => setFormValues((p) => ({ ...p, [cf.id]: e.target.value }))}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                <button type="submit" className={styles.primaryBtn} style={{ width: "100%", padding: "0.75rem 1rem" }} disabled={submitting}>
                  <Trophy size={15} />
                  <span>
                    {submitting
                      ? "Submitting Application..."
                      : `Submit Application — ${chosenSeg.name}`}
                  </span>
                </button>
              </form>
            )}
          </div>
        </aside>
      </div>

      {/* Scoped Sub-Teams & Engineering Vault */}
      {(subteams.length > 0 || vaultAssets.length > 0) && (
        <section className={styles.twoColWorkbench}>
          {subteams.length > 0 && (
            <div className={styles.compCard}>
              <h2 className={styles.sectionTitle}><Users size={16} color="#9c6f18" /> Sub-Teams for This Event ({subteams.length})</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {subteams.map((m) => (
                  <div key={m.id} style={{ padding: "0.75rem 0.9rem", borderRadius: 10, background: "#faf8f4", border: "1px solid #e5ded5" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
                      <strong style={{ color: "#27211d", fontSize: "0.9rem" }}>{m.subteamName}</strong>
                      <span className={`${styles.badge} ${styles.badgeGold}`}>{m.role}</span>
                    </div>
                    <div style={{ fontSize: "0.78rem", color: "#5c534b", marginTop: "0.25rem" }}>
                      {m.userName}{m.segmentName ? ` · ${m.segmentName}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {vaultAssets.length > 0 && (
            <div className={styles.compCard}>
              <h2 className={styles.sectionTitle}><FolderGit2 size={16} color="#9c6f18" /> Project Vault ({vaultAssets.length})</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {vaultAssets.map((a) => (
                  <div key={a.id} style={{ padding: "0.75rem 0.9rem", borderRadius: 10, background: "#faf8f4", border: "1px solid #e5ded5", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                      {a.assetType === "firmware" ? <FileCode2 size={15} color="#1d4ed8" /> : a.assetType === "cad" ? <Box size={15} color="#065f46" /> : <Cpu size={15} color="#9c6f18" />}
                      <strong style={{ fontSize: "0.88rem", color: "#27211d" }}>{a.title}</strong>
                      <span className={`${styles.badge} ${styles.badgeGray}`}>{a.version || "v1.0"}</span>
                    </div>
                    <a href={a.url} target="_blank" rel="noopener noreferrer" className={styles.secondaryBtn} style={{ fontSize: "0.74rem", padding: "0.3rem 0.6rem" }}>
                      Open <ExternalLink size={12} />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
