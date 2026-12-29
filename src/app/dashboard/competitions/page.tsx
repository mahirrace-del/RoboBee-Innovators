"use client";

import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { treasuryFetch } from "@/lib/treasuryClient";
import { formatBdt } from "@/lib/treasuryTypes";
import {
  getRegistrationDeadlineMeta,
  isPreLaunchCompetition,
  normalizeSegmentCost,
  type CompetitionContribution,
  type CompetitionRecord,
  type CompetitionSegment,
} from "@/lib/competitionTypes";
import { SUB_TEAM_ROLES, type ProjectVaultAsset, type SubTeamRoleType } from "@/lib/portalRelations";
import styles from "@/components/competitions/competitions-ui.module.css";
import {
  Trophy,
  Calendar,
  MapPin,
  Users,
  FolderGit2,
  FileCode2,
  Box,
  Cpu,
  ExternalLink,
  PlusCircle,
  Clock,
  Award,
  ArrowRight,
  Building2,
  Globe,
  Lock,
  CheckCircle2,
} from "lucide-react";

export default function CompetitionsPage() {
  const { user, userData } = useAuth();

  const [activeTab, setActiveTab] = useState<"tournaments" | "subteams" | "vault">("tournaments");
  const [competitions, setCompetitions] = useState<CompetitionRecord[]>([]);
  const [myApplications, setMyApplications] = useState<any[]>([]);
  const [slotCounts, setSlotCounts] = useState<Record<string, Record<string, number>>>({});
  const [myContribs, setMyContribs] = useState<CompetitionContribution[]>([]);

  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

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
            <h1 className={styles.title}>Competition Arena</h1>
          </div>
          <p className={styles.subtitle}>
            Browse upcoming tournaments, open any event for full category rules &amp; fee breakdown, or coordinate sub-teams and CAD/code.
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
        competitions.length === 0 ? (
          <div className={styles.compCard}>
            <div className={styles.emptyState}>No competitions posted yet. Check back soon!</div>
          </div>
        ) : (
          <div className={styles.summaryGrid}>
            {competitions.map((comp) => {
              if (isPreLaunchCompetition(comp.status)) {
                return (
                  <article key={comp.id} className={styles.summaryCard}>
                    <div className={styles.badgeRow} style={{ marginTop: 0 }}>
                      <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                        {comp.mode === "hosted" ? "Hosted Tournament" : "Delegation Squad"}
                      </span>
                      <span className={`${styles.badge} ${styles.badgeGold}`}>Upcoming</span>
                      <span className={`${styles.badge} ${styles.badgeGold}`}>
                        <Clock size={11} /> Coming Soon
                      </span>
                    </div>

                    <div>
                      <h2 className={styles.compTitle} style={{ fontSize: "1.22rem", lineHeight: 1.28 }}>{comp.name}</h2>
                    </div>

                    <div
                      style={{
                        padding: "0.95rem 1rem",
                        borderRadius: 12,
                        border: "1px dashed #d6b676",
                        background: "#fcf8ef",
                        fontSize: "0.85rem",
                        color: "#5c534b",
                        lineHeight: 1.55,
                      }}
                    >
                      {comp.teaserNote?.trim() ||
                        "This upcoming competition is in pre-launch. Full details, categories, fees, and registration will unlock when officially announced."}
                    </div>

                    <div style={{ marginTop: "auto", paddingTop: "0.25rem" }}>
                      <Link
                        href={`/dashboard/competitions/${comp.id}`}
                        className={styles.secondaryBtn}
                        style={{ width: "100%", justifyContent: "center" }}
                      >
                        <Lock size={14} />
                        <span>Coming Soon &mdash; Registration Closed</span>
                      </Link>
                    </div>
                  </article>
                );
              }

              const segments: CompetitionSegment[] = Array.isArray(comp.segments) && comp.segments.length > 0
                ? comp.segments
                : [{ id: "default", name: comp.name || "General Contest", fee: comp.fee || 0, maxParticipants: comp.maxParticipants || 30 }];

              const totalSlots = segments.reduce((acc, s) => acc + Math.max(0, Number(s.maxParticipants || 0)), 0);
              const totalFilled = segments.reduce((acc, s) => acc + (slotCounts[comp.id]?.[s.id] ?? 0), 0);
              const fees = segments.map((s) => normalizeSegmentCost(s).totalFeeBdt);
              const minFee = fees.length > 0 ? Math.min(...fees) : 0;
              const maxFee = fees.length > 0 ? Math.max(...fees) : 0;
              const feeLabel =
                maxFee === 0
                  ? "Free entry"
                  : minFee === maxFee
                    ? formatBdt(minFee)
                    : `From ${formatBdt(minFee)}`;

              const myAppsForComp = myApplications.filter(
                (a) => a.competitionId === comp.id && a.status !== "rejected"
              );
              const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);

              return (
                <article key={comp.id} className={styles.summaryCard}>
                  {/* Badges */}
                  <div className={styles.badgeRow} style={{ marginTop: 0 }}>
                    <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                      {comp.mode === "hosted" ? "Hosted Tournament" : "Delegation Squad"}
                    </span>
                    <span className={`${styles.badge} ${comp.visibility === "members_only" ? styles.badgeGray : styles.badgeGreen}`}>
                      {comp.visibility === "members_only" ? <><Lock size={11} /> Members Only</> : <><Globe size={11} /> Public &amp; Members</>}
                    </span>
                    <span className={`${styles.badge} ${comp.status === "Ongoing" ? styles.badgeGreen : comp.status === "Completed" ? styles.badgeGray : styles.badgeGold}`}>
                      {comp.status}
                    </span>
                  </div>

                  {/* Title & Organizer */}
                  <div>
                    <h2 className={styles.compTitle} style={{ fontSize: "1.22rem", lineHeight: 1.28 }}>{comp.name}</h2>
                    {comp.organizer && (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginTop: "0.32rem", fontSize: "0.78rem", color: "#6f665e", fontWeight: 600 }}>
                        <Building2 size={13} color="#84243a" style={{ flexShrink: 0 }} />
                        <span>{comp.organizer}</span>
                      </div>
                    )}
                  </div>

                  {/* Compact Key Facts */}
                  <div className={styles.factStrip} style={{ gap: "0.55rem 0.9rem", padding: "0.65rem 0.8rem", fontSize: "0.8rem" }}>
                    <span className={styles.factItem}>
                      <Calendar size={13} color="#84243a" />
                      <strong>{comp.date || "TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</strong>
                    </span>
                    {comp.eventHours && (
                      <span className={styles.factItem}><Clock size={13} color="#84243a" /> {comp.eventHours}</span>
                    )}
                    <span className={styles.factItem}><MapPin size={13} color="#84243a" /> {comp.location || "Lab"}</span>
                    {Number(comp.prizePoolBdt || 0) > 0 && (
                      <span className={styles.factItem}><Award size={13} color="#9c6f18" /> <strong>{formatBdt(comp.prizePoolBdt)}</strong> Prize</span>
                    )}
                    {deadlineMeta && (
                      <span className={`${styles.badge} ${deadlineMeta.expired ? styles.badgeGray : deadlineMeta.urgent ? styles.badgeRed : styles.badgeBlue}`}>
                        {deadlineMeta.label}
                      </span>
                    )}
                  </div>

                  {comp.description && (
                    <p className={styles.summaryDesc}>{comp.description}</p>
                  )}

                  {/* Compact Category Overview */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.48rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.35rem", fontSize: "0.78rem", color: "#5c534b" }}>
                      <span><strong>{segments.length}</strong> {segments.length === 1 ? "Category" : "Categories"} · <strong>{totalFilled}/{totalSlots}</strong> slots</span>
                      <strong style={{ fontFamily: "var(--font-mono)", color: "#84243a" }}>{feeLabel}</strong>
                    </div>
                    <div className={styles.chipList}>
                      {segments.map((seg) => (
                        <span key={seg.id} className={styles.chip}>{seg.name}</span>
                      ))}
                    </div>
                  </div>

                  {/* Member Applied Status Pill */}
                  {myAppsForComp.length > 0 && (
                    <div style={{ background: "#ecfdf5", border: "1px solid #b8e8d3", borderRadius: 10, padding: "0.55rem 0.75rem", display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      {myAppsForComp.map((app) => {
                        const contrib = myContribs.find((c) => c.participant_ref_id === app.id);
                        return (
                          <div key={app.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.77rem", color: "#065f46" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontWeight: 700 }}>
                              <CheckCircle2 size={13} /> Applied: {app.segmentName}
                            </span>
                            <span style={{ fontWeight: 800, textTransform: "uppercase", fontSize: "0.69rem" }}>
                              {app.status === "pending_approval" ? "Pending Review" : app.status} · {(contrib?.status || app.paymentStatus || "unpaid").replace("_", " ")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Single Clean Primary CTA → Dedicated Competition Page */}
                  <div style={{ marginTop: "auto", paddingTop: "0.25rem" }}>
                    <Link
                      href={`/dashboard/competitions/${comp.id}`}
                      className={styles.primaryBtn}
                      style={{ width: "100%" }}
                    >
                      <span>{myAppsForComp.length > 0 ? "Manage Application & View Details" : "View Details & Apply"}</span>
                      <ArrowRight size={15} />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {activeTab === "subteams" && (
        <div className={styles.twoColWorkbench}>
          <form className={styles.compCard} onSubmit={handleJoinSubteam}>
            <h2 className={styles.sectionTitle}><Users size={17} color="#9c6f18" /> Assign Sub-Team Engineering Role</h2>
            <p style={{ fontSize: "0.82rem", color: "#6f665e", margin: 0 }}>
              Coordinate your squad role and log build progress for any competition.
            </p>
            <div className={styles.field}>
              <label htmlFor="subteam-comp" className={styles.label}>Target Competition *</label>
              <select id="subteam-comp" className={styles.select} required value={selectedSubteamCompId} onChange={(e) => { setSelectedSubteamCompId(e.target.value); setSelectedSubteamSegmentId(""); }}>
                <option value="">Select Competition...</option>
                {competitions.filter((c) => !isPreLaunchCompetition(c.status)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {selectedSubteamCompId && (
              <div className={styles.field}>
                <label htmlFor="subteam-seg" className={styles.label}>Category / Segment</label>
                <select id="subteam-seg" className={styles.select} value={selectedSubteamSegmentId} onChange={(e) => setSelectedSubteamSegmentId(e.target.value)}>
                  <option value="">General competition team</option>
                  {(competitions.find((c) => c.id === selectedSubteamCompId)?.segments || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className={styles.field}>
              <label htmlFor="subteam-name" className={styles.label}>Sub-Team / Squad Name *</label>
              <input id="subteam-name" className={styles.input} required placeholder="e.g. RoboBee Alpha Soccer Squad" value={subteamName} onChange={(e) => setSubteamName(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor="subteam-role" className={styles.label}>Engineering Role</label>
              <select id="subteam-role" className={styles.select} value={selectedSubteamRole} onChange={(e) => setSelectedSubteamRole(e.target.value as SubTeamRoleType)}>
                {SUB_TEAM_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="subteam-log" className={styles.label}>Current Build Log / Milestone</label>
              <input id="subteam-log" className={styles.input} placeholder="e.g. Calibrated 8-channel IR array & PID" value={buildLogNote} onChange={(e) => setBuildLogNote(e.target.value)} />
            </div>
            <button type="submit" className={styles.primaryBtn} disabled={submittingRole}>
              {submittingRole ? "Saving..." : "Register Role & Build Log"}
            </button>
          </form>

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
        <div className={styles.twoColWorkbench}>
          <form className={styles.compCard} onSubmit={handleAddVaultAsset}>
            <h2 className={styles.sectionTitle}><PlusCircle size={17} color="#9c6f18" /> Publish to Project Vault</h2>
            <div className={styles.field}>
              <label htmlFor="vault-title" className={styles.label}>Asset Title *</label>
              <input id="vault-title" className={styles.input} required placeholder="e.g. Soccer Bot Wiring Schematic" value={vaultTitle} onChange={(e) => setVaultTitle(e.target.value)} />
            </div>
            <div className={styles.formGrid2}>
              <div className={styles.field}>
                <label htmlFor="vault-type" className={styles.label}>Type</label>
                <select id="vault-type" className={styles.select} value={vaultType} onChange={(e) => setVaultType(e.target.value as any)}>
                  <option value="firmware">Firmware / Repo</option>
                  <option value="schematic">Schematic / PCB</option>
                  <option value="cad">3D CAD (.STEP / .STL)</option>
                  <option value="documentation">Datasheet / Doc</option>
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="vault-ver" className={styles.label}>Revision</label>
                <input id="vault-ver" className={styles.input} value={vaultVersion} onChange={(e) => setVaultVersion(e.target.value)} />
              </div>
            </div>
            <div className={styles.field}>
              <label htmlFor="vault-url" className={styles.label}>Repository / File URL *</label>
              <input id="vault-url" type="url" required className={styles.input} placeholder="https://github.com/..." value={vaultUrl} onChange={(e) => setVaultUrl(e.target.value)} />
            </div>
            <div className={styles.field}>
              <label htmlFor="vault-comp" className={styles.label}>Linked Competition (Optional)</label>
              <select id="vault-comp" className={styles.select} value={vaultCompId} onChange={(e) => { setVaultCompId(e.target.value); setVaultSegmentId(""); }}>
                <option value="">General Lab R&amp;D</option>
                {competitions.filter((c) => !isPreLaunchCompetition(c.status)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="vault-notes" className={styles.label}>Release Notes</label>
              <input id="vault-notes" className={styles.input} placeholder="Key changes, MCU target, or print specs..." value={vaultNotes} onChange={(e) => setVaultNotes(e.target.value)} />
            </div>
            <button type="submit" className={styles.primaryBtn} disabled={submittingVault}>
              {submittingVault ? "Publishing..." : "Publish Asset to Vault"}
            </button>
          </form>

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
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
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
                    <a href={asset.url} target="_blank" rel="noopener noreferrer" className={styles.secondaryBtn} style={{ padding: "0.36rem 0.68rem", fontSize: "0.76rem" }}>
                      Open <ExternalLink size={12} />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
