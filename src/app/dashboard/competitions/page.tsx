"use client";

import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { compressReceiptFile, treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import {
  formatCostLine,
  getRegistrationDeadlineMeta,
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
  type CustomCompetitionField,
} from "@/lib/competitionFormFields";
import { SUB_TEAM_ROLES, type ProjectVaultAsset, type SubTeamRoleType } from "@/lib/portalRelations";
import styles from "@/components/competitions/competitions-ui.module.css";
import {
  Trophy,
  Calendar,
  MapPin,
  Users,
  CheckCircle2,
  FolderGit2,
  FileCode2,
  Box,
  Cpu,
  ExternalLink,
  PlusCircle,
  X,
  ClipboardList,
  ChevronDown,
  ChevronUp,
  Clock,
  Award,
  BookOpen,
  Upload,
} from "lucide-react";

export default function CompetitionsPage() {
  const { user, userData } = useAuth();

  const [activeTab, setActiveTab] = useState<"tournaments" | "subteams" | "vault">("tournaments");
  const [competitions, setCompetitions] = useState<CompetitionRecord[]>([]);
  const [myApplications, setMyApplications] = useState<any[]>([]);
  const [slotCounts, setSlotCounts] = useState<Record<string, Record<string, number>>>({});
  const [myContribs, setMyContribs] = useState<CompetitionContribution[]>([]);
  const [selectedSegments, setSelectedSegments] = useState<Record<string, string>>({});
  const [applyingKey, setApplyingKey] = useState<string | null>(null);

  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  // Dynamic competition apply modal
  const [applyModal, setApplyModal] = useState<{
    comp: CompetitionRecord;
    segment: CompetitionSegment;
    requiredFieldKeys: string[];
    customFields: CustomCompetitionField[];
  } | null>(null);
  const [applyFormValues, setApplyFormValues] = useState<Record<string, string>>({});
  const [applyFormError, setApplyFormError] = useState("");
  const [expandedMyAppId, setExpandedMyAppId] = useState<string | null>(null);

  // Payment submission form state
  const [activePayAppId, setActivePayAppId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"bKash" | "Cash">("bKash");
  const [paymentTxn, setPaymentTxn] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentReceipt, setPaymentReceipt] = useState<string | null>(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Sub-Team Roster
  const [subteamRoster, setSubteamRoster] = useState<any[]>([]);
  const [selectedSubteamCompId, setSelectedSubteamCompId] = useState("");
  const [selectedSubteamSegmentId, setSelectedSubteamSegmentId] = useState("");
  const [selectedSubteamRole, setSelectedSubteamRole] = useState<SubTeamRoleType>("Firmware Engineer");
  const [subteamName, setSubteamName] = useState("");
  const [buildLogNote, setBuildLogNote] = useState("");
  const [submittingRole, setSubmittingRole] = useState(false);

  // Project Vault
  const [vaultAssets, setVaultAssets] = useState<ProjectVaultAsset[]>([]);
  const [vaultTitle, setVaultTitle] = useState("");
  const [vaultType, setVaultType] = useState<"schematic" | "firmware" | "cad" | "documentation">("firmware");
  const [vaultUrl, setVaultUrl] = useState("");
  const [vaultVersion, setVaultVersion] = useState("v1.0");
  const [vaultCompId, setVaultCompId] = useState("");
  const [vaultSegmentId, setVaultSegmentId] = useState("");
  const [vaultNotes, setVaultNotes] = useState("");
  const [submittingVault, setSubmittingVault] = useState(false);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const refreshServerState = useCallback(async () => {
    if (!user) return;
    try {
      const res = await treasuryFetch<{
        slotCounts: Record<string, Record<string, number>>;
        contributions: CompetitionContribution[];
      }>("/api/competitions/my");
      setSlotCounts(res.slotCounts || {});
      setMyContribs(res.contributions || []);
    } catch {
      // Non-fatal fallback
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    const unsubComp = onSnapshot(collection(db, "competitions"), (snap) => {
      const data = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as CompetitionRecord));
      data.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
      setCompetitions(data);
    });

    // Scoped strictly to userId to satisfy tightened Firestore PII rules!
    const myAppQuery = query(collection(db, "competition_participants"), where("userId", "==", user.uid));
    const unsubApp = onSnapshot(myAppQuery, (snap) => {
      setMyApplications(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });

    const unsubSubteams = onSnapshot(collection(db, "competition_subteams"), (snap) => {
      setSubteamRoster(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
    });

    const unsubVault = onSnapshot(collection(db, "project_vault"), (snap) => {
      const assets = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ProjectVaultAsset));
      assets.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      setVaultAssets(assets);
    });

    refreshServerState();

    return () => {
      unsubComp();
      unsubApp();
      unsubSubteams();
      unsubVault();
    };
  }, [user, refreshServerState]);

  const handleOpenApply = (comp: CompetitionRecord) => {
    if (!user) return;
    const segments: CompetitionSegment[] = Array.isArray(comp.segments) && comp.segments.length > 0
      ? comp.segments
      : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];
    const chosenId = selectedSegments[comp.id] || segments[0].id;
    const segment = segments.find((s) => s.id === chosenId) || segments[0];

    const requiredFieldKeys = getCompetitionRequiredFields(comp);
    const customFields = getCompetitionCustomFields(comp);

    if (requiredFieldKeys.length === 0 && customFields.length === 0) {
      submitApplication(comp, segment, {}, undefined);
      return;
    }

    setApplyFormValues(getInitialMemberFormValues(user, userData, requiredFieldKeys, customFields));
    setApplyFormError("");
    setApplyModal({ comp, segment, requiredFieldKeys, customFields });
  };

  const submitApplication = async (
    comp: CompetitionRecord,
    segment: CompetitionSegment,
    formResponses: Record<string, string>,
    customFieldLabels?: Record<string, string>
  ) => {
    if (!user) return;
    const cost = normalizeSegmentCost(segment);
    setApplyingKey(`${comp.id}:${segment.id}`);
    setError("");
    try {
      await addDoc(collection(db, "competition_participants"), {
        competitionId: comp.id,
        competitionName: comp.name,
        segmentId: segment.id,
        segmentName: segment.name,
        fee: cost.totalFeeBdt,
        participationFeeBdt: cost.participationFeeBdt,
        partsFeeBdt: cost.partsFeeBdt,
        otherFeeBdt: cost.otherFeeBdt,
        userId: user.uid,
        userEmail: user.email,
        fullName: formResponses.fullName || userData?.name || user.displayName || user.email,
        contactNumber: formResponses.contactNumber || userData?.phone || "",
        institution: formResponses.institution || userData?.institution || "",
        formResponses,
        ...(customFieldLabels && Object.keys(customFieldLabels).length > 0 ? { customFieldLabels } : {}),
        status: "pending_approval",
        paymentStatus: "unpaid",
        appliedAt: serverTimestamp(),
      });
      setApplyModal(null);
      flash(`Applied for ${comp.name} — ${segment.name}!`);
      await refreshServerState();
    } catch (e: any) {
      setError(e?.message || "Failed to submit application.");
    } finally {
      setApplyingKey(null);
    }
  };

  const handleConfirmApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyModal) return;
    for (const k of applyModal.requiredFieldKeys) {
      if (!(applyFormValues[k] || "").trim()) {
        setApplyFormError(`Please complete ${getFieldLabel(k)}.`);
        return;
      }
    }
    const labels: Record<string, string> = {};
    for (const cf of applyModal.customFields) {
      labels[cf.id] = cf.label;
      if (cf.required && !(applyFormValues[cf.id] || "").trim()) {
        setApplyFormError(`Please complete ${cf.label}.`);
        return;
      }
    }
    await submitApplication(applyModal.comp, applyModal.segment, applyFormValues, labels);
  };

  const handleSubmitPayment = async (e: React.FormEvent, myApp: any) => {
    e.preventDefault();
    setSubmittingPay(true);
    setError("");
    try {
      await treasuryFetch("/api/competitions/my/pay", {
        method: "POST",
        body: JSON.stringify({
          participantDocId: myApp.id,
          competitionId: myApp.competitionId,
          method: paymentMethod,
          trxId: paymentMethod === "bKash" ? paymentTxn.trim() : "",
          notes: paymentNote.trim(),
          receiptDataUrl: paymentReceipt,
        }),
      });
      setActivePayAppId(null);
      setPaymentTxn("");
      setPaymentNote("");
      setPaymentReceipt(null);
      flash("Payment proof submitted to the competition event pool for verification!");
      await refreshServerState();
    } catch (ex: any) {
      setError(ex?.message || "Failed to submit payment.");
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleJoinSubteam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedSubteamCompId || !subteamName.trim()) return;
    setSubmittingRole(true);
    setError("");
    try {
      const compObj = competitions.find((c) => c.id === selectedSubteamCompId);
      await addDoc(collection(db, "competition_subteams"), {
        competitionId: selectedSubteamCompId,
        competitionName: compObj?.name || "Competition",
        segmentId: selectedSubteamSegmentId || null,
        segmentName: compObj?.segments?.find((s) => s.id === selectedSubteamSegmentId)?.name || null,
        subteamName: subteamName.trim(),
        role: selectedSubteamRole,
        buildLog: buildLogNote.trim() || null,
        userId: user.uid,
        userName: userData?.name || user.displayName || user.email,
        userEmail: user.email,
        updatedAt: new Date().toISOString(),
      });
      setSubteamName("");
      setBuildLogNote("");
      flash("Sub-team role & build log saved!");
    } catch (ex: any) {
      setError(ex?.message || "Failed to save sub-team role.");
    } finally {
      setSubmittingRole(false);
    }
  };

  const handleAddVaultAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !vaultTitle.trim() || !vaultUrl.trim()) return;
    setSubmittingVault(true);
    setError("");
    try {
      const compObj = competitions.find((c) => c.id === vaultCompId);
      await addDoc(collection(db, "project_vault"), {
        competitionId: vaultCompId || "general",
        competitionName: compObj ? compObj.name : "General Robotics R&D",
        segmentId: vaultSegmentId || null,
        segmentName: compObj?.segments?.find((s) => s.id === vaultSegmentId)?.name || null,
        title: vaultTitle.trim(),
        assetType: vaultType,
        url: vaultUrl.trim(),
        version: vaultVersion.trim() || "v1.0",
        uploadedByUid: user.uid,
        uploadedByName: userData?.name || user.displayName || user.email || "Engineer",
        notes: vaultNotes.trim() || null,
        createdAt: new Date().toISOString(),
      });
      setVaultTitle("");
      setVaultUrl("");
      setVaultNotes("");
      flash("Engineering asset published to Project Vault!");
    } catch (ex: any) {
      setError(ex?.message || "Failed to publish asset.");
    } finally {
      setSubmittingVault(false);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div className={styles.titleRow}>
            <Trophy size={26} color="#9c6f18" />
            <h1 className={styles.title}>Competition Arena &amp; Team Workbench</h1>
          </div>
          <p className={styles.subtitle}>
            Inspect transparent Reg + Parts fee breakdowns, register for categories, coordinate sub-teams, and publish schematics/CAD.
          </p>
        </div>

        <div className={styles.tabBar}>
          <button type="button" className={`${styles.tabBtn} ${activeTab === "tournaments" ? styles.tabBtnActive : ""}`} onClick={() => setActiveTab("tournaments")}>
            <Trophy size={14} /> Tournaments ({competitions.length})
          </button>
          <button type="button" className={`${styles.tabBtn} ${activeTab === "subteams" ? styles.tabBtnActive : ""}`} onClick={() => setActiveTab("subteams")}>
            <Users size={14} /> Sub-Team Roster ({subteamRoster.length})
          </button>
          <button type="button" className={`${styles.tabBtn} ${activeTab === "vault" ? styles.tabBtnActive : ""}`} onClick={() => setActiveTab("vault")}>
            <FolderGit2 size={14} /> Project Vault ({vaultAssets.length})
          </button>
        </div>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

      {activeTab === "tournaments" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "1.25rem" }}>
          {competitions.map((comp) => {
            const segments: CompetitionSegment[] = Array.isArray(comp.segments) && comp.segments.length > 0
              ? comp.segments
              : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

            const chosenSegId = selectedSegments[comp.id] || segments[0].id;
            const chosenSeg = segments.find((s) => s.id === chosenSegId) || segments[0];
            const myApp = myApplications.find(
              (a) => a.competitionId === comp.id && (a.segmentId || segments[0].id) === chosenSeg.id && a.status !== "rejected"
            );
            const myContrib = myApp
              ? myContribs.find((c) => c.participant_ref_id === myApp.id) || null
              : null;
            const occupied = slotCounts[comp.id]?.[chosenSeg.id] ?? 0;
            const segmentFull = occupied >= Number(chosenSeg.maxParticipants || 30);
            const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);
            const chosenCost = normalizeSegmentCost(chosenSeg);

            return (
              <div key={comp.id} className={styles.compCard}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.6rem" }}>
                    <h2 className={styles.compTitle} style={{ fontSize: "1.24rem" }}>{comp.name}</h2>
                    <span className={`${styles.badge} ${comp.status === "Ongoing" ? styles.badgeGreen : comp.status === "Completed" ? styles.badgeRed : styles.badgeGold}`}>
                      {comp.status}
                    </span>
                  </div>
                  <div className={styles.factStrip} style={{ marginTop: "0.65rem" }}>
                    <span className={styles.factItem}><Calendar size={13} color="#84243a" /> {comp.date || "TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</span>
                    <span className={styles.factItem}><MapPin size={13} color="#84243a" /> {comp.location || "Lab"}</span>
                    {comp.eventHours && <span className={styles.factItem}><Clock size={13} color="#84243a" /> {comp.eventHours}</span>}
                    {Number(comp.prizePoolBdt || 0) > 0 && (
                      <span className={styles.factItem}><Award size={13} color="#9c6f18" /> <strong>{formatBdt(comp.prizePoolBdt)}</strong> Prize Pool</span>
                    )}
                    {deadlineMeta && (
                      <span className={`${styles.badge} ${deadlineMeta.expired ? styles.badgeGray : deadlineMeta.urgent ? styles.badgeRed : styles.badgeBlue}`}>
                        {deadlineMeta.label}
                      </span>
                    )}
                    {comp.rulebookUrl && (
                      <a href={comp.rulebookUrl} target="_blank" rel="noopener noreferrer" className={styles.factItem} style={{ color: "#1d4ed8", fontWeight: 700, textDecoration: "none" }}>
                        <BookOpen size={13} /> Rulebook <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                  {comp.description && (
                    <p style={{ fontSize: "0.84rem", color: "#5c534b", lineHeight: 1.48, margin: "0.7rem 0 0 0" }}>{comp.description}</p>
                  )}
                </div>

                {/* Category Radio Cards */}
                <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                  <div className={styles.label} style={{ textTransform: "uppercase", letterSpacing: "0.45px" }}>
                    Select Competition Category:
                  </div>
                  {segments.map((seg) => {
                    const active = seg.id === chosenSeg.id;
                    const c = normalizeSegmentCost(seg);
                    const segCount = slotCounts[comp.id]?.[seg.id] ?? 0;
                    return (
                      <label key={seg.id} className={`${styles.radioCard} ${active ? styles.radioCardActive : ""}`} style={{ padding: "0.75rem 0.85rem" }}>
                        <input
                          type="radio"
                          name={`seg_${comp.id}`}
                          checked={active}
                          onChange={() => setSelectedSegments((p) => ({ ...p, [comp.id]: seg.id }))}
                          style={{ marginTop: 3 }}
                        />
                        <div style={{ flex: 1 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                            <strong style={{ fontSize: "0.9rem", color: "#27211d" }}>{seg.name}</strong>
                            <strong style={{ fontFamily: "var(--font-mono)", fontSize: "0.88rem", color: "#84243a" }}>
                              {c.totalFeeBdt > 0 ? formatBdt(c.totalFeeBdt) : "Free"}
                            </strong>
                          </div>
                          <div style={{ marginTop: "0.25rem" }}>
                            <span className={styles.segmentCostLine}>{formatCostLine(seg)}</span>
                          </div>
                          <div style={{ fontSize: "0.76rem", color: "#6f665e", marginTop: "0.3rem" }}>
                            {segCount}/{seg.maxParticipants} filled · {seg.description || "Open to club members."}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Action / Status */}
                <div style={{ marginTop: "auto" }}>
                  {!myApp ? (
                    (comp.status === "Upcoming" || comp.status === "Ongoing") && !deadlineMeta?.expired ? (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        style={{ width: "100%" }}
                        disabled={segmentFull || applyingKey === `${comp.id}:${chosenSeg.id}`}
                        onClick={() => handleOpenApply(comp)}
                      >
                        <Trophy size={15} />{" "}
                        {segmentFull
                          ? `${chosenSeg.name} is Full`
                          : `Apply for ${chosenSeg.name} (${chosenCost.totalFeeBdt > 0 ? formatBdt(chosenCost.totalFeeBdt) : "Free"})`}
                      </button>
                    ) : (
                      <div style={{ textAlign: "center", fontSize: "0.82rem", color: "#6f665e", fontStyle: "italic", padding: "0.5rem", background: "#faf8f4", borderRadius: 9 }}>
                        Registration is closed ({comp.status}).
                      </div>
                    )
                  ) : (
                    <div style={{ background: "#faf8f4", border: "1px solid #e5ded5", borderRadius: 12, padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                        <div>
                          <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "#6f665e", textTransform: "uppercase" }}>Your Category</div>
                          <strong style={{ color: "#84243a" }}>{myApp.segmentName}</strong>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "#6f665e", textTransform: "uppercase" }}>Your Fee Due</div>
                          <strong style={{ fontFamily: "var(--font-mono)" }}>
                            {formatBdt(myContrib ? myContrib.total_due_bdt : myApp.fee ?? chosenCost.totalFeeBdt)}
                          </strong>
                        </div>
                      </div>

                      {myContrib && myContrib.custom_adjustment_bdt !== 0 && (
                        <div style={{ fontSize: "0.75rem", color: "#865d10", background: "#fef7e6", border: "1px solid #ebd29b", borderRadius: 7, padding: "0.3rem 0.55rem" }}>
                          Custom Adjustment: {myContrib.custom_adjustment_bdt > 0 ? "+" : ""}{formatBdt(myContrib.custom_adjustment_bdt)}
                          {myContrib.adjustment_note ? ` — ${myContrib.adjustment_note}` : ""}
                        </div>
                      )}

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.4rem" }}>
                        <span className={`${styles.badge} ${myApp.status === "approved" ? styles.badgeGreen : styles.badgeGold}`}>
                          Selection: {myApp.status === "pending_approval" ? "Pending Review" : myApp.status}
                        </span>
                        <span className={`${styles.badge} ${myApp.paymentStatus === "verified" ? styles.badgeGreen : myApp.paymentStatus === "pending_verification" ? styles.badgeGold : styles.badgeRed}`}>
                          Fee: {(myContrib?.status || myApp.paymentStatus || "unpaid").replace("_", " ")}
                        </span>
                      </div>

                      {myApp.formResponses && Object.keys(myApp.formResponses).length > 0 && (
                        <div>
                          <button type="button" className={styles.secondaryBtn} style={{ fontSize: "0.74rem", padding: "0.28rem 0.55rem" }} onClick={() => setExpandedMyAppId(expandedMyAppId === myApp.id ? null : myApp.id)}>
                            {expandedMyAppId === myApp.id ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            {expandedMyAppId === myApp.id ? "Hide submitted info" : "View submitted info"}
                          </button>
                          {expandedMyAppId === myApp.id && (
                            <div style={{ marginTop: "0.45rem", fontSize: "0.76rem", color: "#4a403a", display: "grid", gap: "0.22rem" }}>
                              {Object.entries(myApp.formResponses as Record<string, string>).map(([k, v]) =>
                                v ? <div key={k}><strong>{getFieldLabel(k, myApp.customFieldLabels, comp.customFormFields)}:</strong> {v}</div> : null
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {myApp.status === "approved" && myApp.paymentStatus !== "verified" && (
                        activePayAppId === myApp.id ? (
                          <form onSubmit={(e) => handleSubmitPayment(e, myApp)} style={{ display: "flex", flexDirection: "column", gap: "0.55rem", borderTop: "1px solid #e5ded5", paddingTop: "0.65rem" }}>
                            <select className={styles.select} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)}>
                              <option value="bKash">bKash (01902821018 Personal)</option>
                              <option value="Cash">Cash at RoboBee Lab</option>
                            </select>
                            {paymentMethod === "bKash" && (
                              <input className={styles.input} required placeholder="bKash Transaction ID (TrxID)" value={paymentTxn} onChange={(e) => setPaymentTxn(e.target.value)} />
                            )}
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.76rem", color: "#5c534b", cursor: "pointer" }}>
                              <Upload size={13} /> {paymentReceipt ? "Receipt attached ✓" : "Attach screenshot receipt (optional)"}
                              <input
                                type="file"
                                accept="image/*"
                                style={{ display: "none" }}
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  try {
                                    setPaymentReceipt(await compressReceiptFile(f));
                                  } catch (ex: any) {
                                    setError(ex?.message || "Invalid image.");
                                  }
                                }}
                              />
                            </label>
                            <input className={styles.input} placeholder="Note (optional)" value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} />
                            <div style={{ display: "flex", gap: "0.45rem" }}>
                              <button type="submit" className={styles.successBtn} disabled={submittingPay}>{submittingPay ? "Submitting..." : "Submit Payment"}</button>
                              <button type="button" className={styles.secondaryBtn} onClick={() => setActivePayAppId(null)}>Cancel</button>
                            </div>
                          </form>
                        ) : (
                          <button type="button" className={styles.goldBtn} onClick={() => setActivePayAppId(myApp.id)}>
                            {myApp.paymentStatus === "pending_verification" ? "Update Payment Proof" : `Pay Fee (${formatBdt(myContrib ? myContrib.total_due_bdt : myApp.fee ?? chosenCost.totalFeeBdt)})`}
                          </button>
                        )
                      )}

                      {myApp.paymentStatus === "verified" && (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", color: "#065f46", fontWeight: 700, fontSize: "0.82rem" }}>
                          <CheckCircle2 size={15} /> Enrolled &amp; verified in {myApp.segmentName}!
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {competitions.length === 0 && <div className={styles.emptyState}>No competitions posted yet.</div>}
        </div>
      )}

      {activeTab === "subteams" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))", gap: "1.25rem" }}>
          <form className={styles.compCard} onSubmit={handleJoinSubteam}>
            <h2 className={styles.sectionTitle}><Users size={17} color="#9c6f18" /> Assign Sub-Team Engineering Role</h2>
            <p style={{ fontSize: "0.82rem", color: "#6f665e", margin: 0 }}>
              Coordinate your squad role and log build progress for any competition.
            </p>
            <div className={styles.field}>
              <label className={styles.label}>Target Competition *</label>
              <select className={styles.select} required value={selectedSubteamCompId} onChange={(e) => { setSelectedSubteamCompId(e.target.value); setSelectedSubteamSegmentId(""); }}>
                <option value="">Select Competition...</option>
                {competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {selectedSubteamCompId && (
              <div className={styles.field}>
                <label className={styles.label}>Category / Segment</label>
                <select className={styles.select} value={selectedSubteamSegmentId} onChange={(e) => setSelectedSubteamSegmentId(e.target.value)}>
                  <option value="">General competition team</option>
                  {(competitions.find((c) => c.id === selectedSubteamCompId)?.segments || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className={styles.field}>
              <label className={styles.label}>Sub-Team / Squad Name *</label>
              <input className={styles.input} required placeholder="e.g. RoboBee Alpha Soccer Squad" value={subteamName} onChange={(e) => setSubteamName(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Engineering Role</label>
              <select className={styles.select} value={selectedSubteamRole} onChange={(e) => setSelectedSubteamRole(e.target.value as SubTeamRoleType)}>
                {SUB_TEAM_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Current Build Log / Milestone</label>
              <input className={styles.input} placeholder="e.g. Calibrated 8-channel IR array & PID" value={buildLogNote} onChange={(e) => setBuildLogNote(e.target.value)} />
            </div>
            <button type="submit" className={styles.primaryBtn} disabled={submittingRole}>
              {submittingRole ? "Saving..." : "Register Role & Build Log"}
            </button>
          </form>

          {/* FIXED WARM-IVORY CONTRAST SUB-TEAM CARDS */}
          <div className={styles.compCard}>
            <h2 className={styles.sectionTitle}>Active Competition Sub-Teams ({subteamRoster.length})</h2>
            {subteamRoster.length === 0 ? (
              <div className={styles.emptyState}>No sub-team roles logged yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {subteamRoster.map((member) => (
                  <div
                    key={member.id}
                    style={{
                      padding: "0.9rem 1rem",
                      borderRadius: 12,
                      background: "#faf8f4",
                      border: "1px solid #e5ded5",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <strong style={{ color: "#27211d", fontSize: "0.96rem" }}>{member.subteamName}</strong>
                      <span className={`${styles.badge} ${styles.badgeGold}`}>{member.role}</span>
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "#5c534b", marginTop: "0.35rem" }}>
                      Engineer: <strong style={{ color: "#27211d" }}>{member.userName}</strong> · {member.competitionName}
                      {member.segmentName ? ` · ${member.segmentName}` : ""}
                    </div>
                    {member.buildLog && (
                      <div style={{ fontSize: "0.78rem", color: "#065f46", marginTop: "0.35rem", fontFamily: "var(--font-mono)", fontWeight: 600 }}>
                        ▸ {member.buildLog}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "vault" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))", gap: "1.25rem" }}>
          <form className={styles.compCard} onSubmit={handleAddVaultAsset}>
            <h2 className={styles.sectionTitle}><PlusCircle size={17} color="#9c6f18" /> Publish to Project Vault</h2>
            <div className={styles.field}>
              <label className={styles.label}>Asset Title *</label>
              <input className={styles.input} required placeholder="e.g. Soccer Bot Wiring Schematic" value={vaultTitle} onChange={(e) => setVaultTitle(e.target.value)} />
            </div>
            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <label className={styles.label}>Type</label>
                <select className={styles.select} value={vaultType} onChange={(e) => setVaultType(e.target.value as any)}>
                  <option value="firmware">Firmware / Repo</option>
                  <option value="schematic">Schematic / PCB</option>
                  <option value="cad">3D CAD (.STEP / .STL)</option>
                  <option value="documentation">Datasheet / Doc</option>
                </select>
              </div>
              <div className={styles.field}>
                <label className={styles.label}>Revision</label>
                <input className={styles.input} value={vaultVersion} onChange={(e) => setVaultVersion(e.target.value)} />
              </div>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Repository / File URL *</label>
              <input type="url" required className={styles.input} placeholder="https://github.com/..." value={vaultUrl} onChange={(e) => setVaultUrl(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Linked Competition (Optional)</label>
              <select className={styles.select} value={vaultCompId} onChange={(e) => { setVaultCompId(e.target.value); setVaultSegmentId(""); }}>
                <option value="">General Lab R&amp;D</option>
                {competitions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label className={styles.label}>Release Notes</label>
              <input className={styles.input} placeholder="Key changes, MCU target, or print specs..." value={vaultNotes} onChange={(e) => setVaultNotes(e.target.value)} />
            </div>
            <button type="submit" className={styles.primaryBtn} disabled={submittingVault}>
              {submittingVault ? "Publishing..." : "Publish Asset to Vault"}
            </button>
          </form>

          {/* FIXED WARM-IVORY CONTRAST VAULT CARDS */}
          <div className={styles.compCard}>
            <h2 className={styles.sectionTitle}>Engineering Project Vault ({vaultAssets.length})</h2>
            {vaultAssets.length === 0 ? (
              <div className={styles.emptyState}>No schematics, firmware repos, or CAD files published yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {vaultAssets.map((asset) => (
                  <div
                    key={asset.id}
                    style={{
                      padding: "0.9rem 1rem",
                      borderRadius: 12,
                      background: "#faf8f4",
                      border: "1px solid #e5ded5",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: "0.75rem",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        {asset.assetType === "firmware" ? <FileCode2 size={15} color="#1d4ed8" /> : asset.assetType === "cad" ? <Box size={15} color="#065f46" /> : <Cpu size={15} color="#9c6f18" />}
                        <strong style={{ color: "#27211d", fontSize: "0.94rem" }}>{asset.title}</strong>
                        <span className={`${styles.badge} ${styles.badgeGray}`}>{asset.version || "v1.0"}</span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#5c534b", marginTop: "0.3rem" }}>
                        {asset.competitionName} • Uploaded by {asset.uploadedByName}
                      </div>
                      {asset.notes && <div style={{ fontSize: "0.76rem", color: "#6f665e", marginTop: "0.2rem" }}>{asset.notes}</div>}
                    </div>
                    <a href={asset.url} target="_blank" rel="noopener noreferrer" className={styles.secondaryBtn} style={{ textDecoration: "none", padding: "0.36rem 0.68rem", fontSize: "0.76rem" }}>
                      Open <ExternalLink size={12} />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Apply Modal */}
      {applyModal && (
        <div className={styles.overlay} style={{ justifyContent: "center", alignItems: "center" }} onClick={() => !applyingKey && setApplyModal(null)}>
          <div className={styles.sectionBox} style={{ width: "min(640px, 94vw)", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 55px rgba(0,0,0,0.22)" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.75rem" }}>
              <div>
                <h2 className={styles.drawerTitle}>Apply — {applyModal.comp.name}</h2>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.3rem", flexWrap: "wrap" }}>
                  <span className={`${styles.badge} ${styles.badgeMaroon}`}>{applyModal.segment.name}</span>
                  <span className={styles.segmentCostLine}>{formatCostLine(applyModal.segment)}</span>
                </div>
              </div>
              <button type="button" className={styles.closeBtn} onClick={() => setApplyModal(null)}><X size={16} /></button>
            </div>

            {applyFormError && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{applyFormError}</div>}

            <form onSubmit={handleConfirmApply} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div className={styles.formGrid2}>
                {applyModal.requiredFieldKeys.map((key) => {
                  const def = COMPETITION_FORM_FIELDS.find((f) => f.key === key);
                  if (!def) return null;
                  return (
                    <div key={key} className={styles.field} style={def.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                      <label className={styles.label}>{def.label} *</label>
                      {def.type === "select" ? (
                        <select className={styles.select} required value={applyFormValues[key] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [key]: e.target.value }))}>
                          <option value="">Select...</option>
                          {(def.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : def.type === "textarea" ? (
                        <textarea className={styles.textarea} required rows={2} value={applyFormValues[key] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [key]: e.target.value }))} />
                      ) : (
                        <input type={def.type} className={styles.input} required placeholder={def.placeholder} value={applyFormValues[key] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [key]: e.target.value }))} />
                      )}
                    </div>
                  );
                })}
                {applyModal.customFields.map((cf) => (
                  <div key={cf.id} className={styles.field} style={cf.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                    <label className={styles.label}>{cf.label}{cf.required ? " *" : ""}</label>
                    {cf.type === "select" ? (
                      <select className={styles.select} required={cf.required} value={applyFormValues[cf.id] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [cf.id]: e.target.value }))}>
                        <option value="">Select...</option>
                        {(cf.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : cf.type === "textarea" ? (
                      <textarea className={styles.textarea} required={cf.required} rows={2} value={applyFormValues[cf.id] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [cf.id]: e.target.value }))} />
                    ) : (
                      <input className={styles.input} required={cf.required} value={applyFormValues[cf.id] || ""} onChange={(e) => setApplyFormValues((p) => ({ ...p, [cf.id]: e.target.value }))} />
                    )}
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button type="button" className={styles.secondaryBtn} onClick={() => setApplyModal(null)}>Cancel</button>
                <button type="submit" className={styles.primaryBtn} disabled={Boolean(applyingKey)}>
                  <ClipboardList size={14} /> {applyingKey ? "Submitting..." : "Submit Application"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
