"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import {
  COMPETITION_FORM_FIELDS,
  getCompetitionCustomFields,
  getCompetitionRequiredFields,
  getFieldLabel,
} from "@/lib/competitionFormFields";
import {
  formatCostLine,
  formatTeamSize,
  getRegistrationDeadlineMeta,
  isPreLaunchCompetition,
  normalizeSegmentCost,
  type CompetitionRecord,
  type CompetitionSegment,
} from "@/lib/competitionTypes";
import { compressReceiptFile } from "@/lib/treasuryClient";
import styles from "./public-detail.module.css";
import {
  ArrowLeft,
  Award,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  MapPin,
  Phone,
  Trophy,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";

const PUBLIC_BASE_KEYS = ["fullName", "contactNumber", "email", "institution", "teamName"];

export default function PublicCompetitionDetailPage() {
  const params = useParams<{ id: string }>();
  const compId = String(params?.id || "");

  const [comp, setComp] = useState<CompetitionRecord | null>(null);
  const [slotCounts, setSlotCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<"not_found" | "members_only" | "error" | null>(null);

  const [selectedSegId, setSelectedSegId] = useState("");
  const [fullName, setFullName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [institution, setInstitution] = useState("");
  const [teamName, setTeamName] = useState("");
  const [notes, setNotes] = useState("");
  const [extraValues, setExtraValues] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<"bKash" | "Cash">("bKash");
  const [trxId, setTrxId] = useState("");
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState("");
  const [agreed, setAgreed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [successInfo, setSuccessInfo] = useState<{ totalDueBdt: number; segName: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!compId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/competitions/${encodeURIComponent(compId)}/public`);
        if (res.status === 404) {
          if (!cancelled) setErrorState("not_found");
          return;
        }
        if (res.status === 403) {
          if (!cancelled) setErrorState("members_only");
          return;
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          if (!cancelled) setErrorState("error");
          return;
        }
        if (!cancelled) {
          const loaded = data.competition as CompetitionRecord;
          setComp(loaded);
          setSlotCounts(data.slotCounts || {});
          const firstSeg = Array.isArray(loaded.segments) && loaded.segments.length > 0 ? loaded.segments[0].id : "default";
          setSelectedSegId(firstSeg);
          setErrorState(null);
        }
      } catch {
        if (!cancelled) setErrorState("error");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [compId]);

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const renderHeader = () => (
    <header className={styles.topBar}>
      <div className={styles.topBarInner}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <Link href="/#competitions" className={styles.backLink}>
            <ArrowLeft size={14} /> Home
          </Link>
          <Link href="/" className={styles.brandGroup}>
            <Logo width={28} height={28} />
            <span>RoboBee Innovators</span>
          </Link>
        </div>
        <Link href={`/dashboard/competitions/${compId}`} className={styles.memberLink}>
          Club Member? Open Member Arena &rarr;
        </Link>
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className={styles.page}>
        {renderHeader()}
        <main className={styles.container}>
          <div className={styles.stateCard}>
            <Trophy size={32} color="#9c6f18" />
            <strong>Loading competition details...</strong>
          </div>
        </main>
      </div>
    );
  }

  if (errorState === "members_only") {
    return (
      <div className={styles.page}>
        {renderHeader()}
        <main className={styles.container}>
          <div className={styles.stateCard}>
            <Lock size={36} color="#76263a" />
            <h1 style={{ margin: 0, fontSize: "1.35rem" }}>Club Members Only</h1>
            <p style={{ color: "#5c534b", maxWidth: 460, margin: 0 }}>
              This competition is private to signed-in RoboBee Innovators lab members.
            </p>
            <Link href={`/dashboard/competitions/${compId}`} className={styles.primaryBtn}>
              Sign in &amp; Open Member Arena
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (errorState || !comp) {
    return (
      <div className={styles.page}>
        {renderHeader()}
        <main className={styles.container}>
          <div className={styles.stateCard}>
            <Trophy size={36} color="#c7b69b" />
            <h1 style={{ margin: 0, fontSize: "1.35rem" }}>Competition Not Found</h1>
            <p style={{ color: "#5c534b", maxWidth: 460, margin: 0 }}>
              This event link may have expired or been removed. Browse active events on our homepage.
            </p>
            <Link href="/#competitions" className={styles.primaryBtn}>
              Browse All Competitions
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (isPreLaunchCompetition(comp.status)) {
    return (
      <div className={styles.page}>
        {renderHeader()}
        <main className={styles.container}>
          <section className={styles.hero} style={{ alignItems: "center", textAlign: "center", padding: "2.6rem 1.8rem" }}>
            <div className={styles.badgeRow} style={{ justifyContent: "center" }}>
              <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                <Trophy size={11} /> {comp.mode === "hosted" ? "RoboBee Hosted Tournament" : "Delegation Squad"}
              </span>
              <span className={`${styles.badge} ${styles.badgeGold}`}>Upcoming</span>
              <span className={`${styles.badge} ${styles.badgeGold}`}>
                <Clock size={11} /> Coming Soon
              </span>
            </div>

            <h1 className={styles.heroTitle}>{comp.name}</h1>

            <div className={styles.stateCard} style={{ maxWidth: 560, width: "100%", marginTop: "0.75rem", background: "#fcf8ef", border: "1px dashed #d6b676", boxShadow: "none" }}>
              <Lock size={34} color="#9c6f18" />
              <h2 style={{ margin: 0, fontSize: "1.25rem", color: "#27211d" }}>
                Details &amp; Registration Coming Soon
              </h2>
              <p style={{ color: "#5c534b", maxWidth: 470, margin: 0, lineHeight: 1.6 }}>
                {comp.teaserNote?.trim() ||
                  "We are preparing the official details, categories, rules, and registration slots for this upcoming competition. Registration is currently closed and will open once officially announced."}
              </p>
              <span className={`${styles.badge} ${styles.badgeGray}`} style={{ padding: "0.35rem 0.85rem" }}>
                <Lock size={11} /> Registration Turned Off &middot; Coming Soon
              </span>
              <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", justifyContent: "center", marginTop: "0.5rem" }}>
                <Link href="/#competitions" className={styles.primaryBtn}>
                  Back to All Competitions
                </Link>
                <a
                  href={`https://wa.me/8801902821018?text=${encodeURIComponent(`Assalamu Alaikum! I would like to ask about the upcoming competition: ${comp.name}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.secondaryBtn}
                >
                  <Phone size={14} /> Contact RoboBee on WhatsApp
                </a>
              </div>
            </div>
          </section>
        </main>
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
  const showEmail = reqKeys.includes("email");
  const showInstitution = reqKeys.includes("institution");
  const showTeamName = reqKeys.includes("teamName");
  const showNotes = reqKeys.includes("projectDetails");
  const extraFieldKeys = reqKeys.filter(
    (k) => !PUBLIC_BASE_KEYS.includes(k) && k !== "projectDetails"
  );

  const deadlineMeta = getRegistrationDeadlineMeta(comp.registrationDeadline, comp.status);
  const isCompleted = comp.status === "Completed";
  const isClosed = isCompleted || Boolean(deadlineMeta?.expired);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!fullName.trim() || !whatsapp.trim()) {
      setFormError("Please enter your Full Name and WhatsApp Mobile Number.");
      return;
    }
    if (showEmail && !email.trim()) {
      setFormError("Please enter your Email Address.");
      return;
    }
    if (showInstitution && !institution.trim()) {
      setFormError("Please enter your Institution Name.");
      return;
    }
    if (showTeamName && !teamName.trim()) {
      setFormError("Please enter your Team Name.");
      return;
    }
    if (showNotes && !notes.trim()) {
      setFormError("Please enter your Project Details / Abstract.");
      return;
    }

    const formResponses: Record<string, string> = {
      fullName: fullName.trim(),
      contactNumber: whatsapp.trim(),
    };
    if (email.trim()) formResponses.email = email.trim();
    if (institution.trim()) formResponses.institution = institution.trim();
    if (teamName.trim()) formResponses.teamName = teamName.trim();
    if (notes.trim()) formResponses.projectDetails = notes.trim();

    for (const k of extraFieldKeys) {
      const val = (extraValues[k] || "").trim();
      if (!val) {
        setFormError(`Please complete ${getFieldLabel(k)}.`);
        return;
      }
      formResponses[k] = val;
    }

    const customFieldLabels: Record<string, string> = {};
    for (const cf of customFields) {
      customFieldLabels[cf.id] = cf.label;
      const val = (extraValues[cf.id] || "").trim();
      if (cf.required && !val) {
        setFormError(`Please complete ${cf.label}.`);
        return;
      }
      if (val) formResponses[cf.id] = val;
    }

    if (!agreed) {
      setFormError("Please confirm that your details are accurate and agree to WhatsApp updates.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/competitions/public-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          competitionId: comp.id,
          segmentId: chosenSeg.id,
          fullName: fullName.trim(),
          whatsapp: whatsapp.trim(),
          email: email.trim(),
          institution: institution.trim(),
          teamName: teamName.trim(),
          notes: notes.trim(),
          formResponses,
          customFieldLabels,
          paymentMethod: chosenCost.totalFeeBdt > 0 ? paymentMethod : null,
          trxId: paymentMethod === "bKash" ? trxId.trim() : "",
          receiptDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to submit registration.");
      }
      setSuccessInfo({ totalDueBdt: data.totalDueBdt ?? chosenCost.totalFeeBdt, segName: chosenSeg.name });
      setSlotCounts((prev) => ({ ...prev, [chosenSeg.id]: (prev[chosenSeg.id] || 0) + 1 }));
    } catch (ex: any) {
      setFormError(ex?.message || "Failed to submit registration.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      {renderHeader()}

      <main className={styles.container}>
        {/* Hero */}
        <section className={styles.hero}>
          <div className={styles.heroTop}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <div className={styles.badgeRow}>
                <span className={`${styles.badge} ${comp.mode === "hosted" ? styles.badgeBlue : styles.badgeMaroon}`}>
                  <Trophy size={11} /> {comp.mode === "hosted" ? "RoboBee Hosted Tournament" : "Delegation Squad"}
                </span>
                <span className={`${styles.badge} ${comp.status === "Ongoing" ? styles.badgeGreen : isCompleted ? styles.badgeGray : styles.badgeGold}`}>
                  {comp.status}
                </span>
                {deadlineMeta && !isCompleted && (
                  <span className={`${styles.badge} ${deadlineMeta.expired ? styles.badgeGray : deadlineMeta.urgent ? styles.badgeRed : styles.badgeBlue}`}>
                    <Clock size={11} /> {deadlineMeta.label}
                  </span>
                )}
              </div>
              <h1 className={styles.heroTitle}>{comp.name}</h1>
              {comp.organizer && (
                <div className={styles.organizer}>
                  <Building2 size={15} color="#76263a" style={{ flexShrink: 0 }} />
                  <span>Organized by <strong>{comp.organizer}</strong></span>
                </div>
              )}
            </div>

            <div className={styles.heroActions}>
              <button type="button" className={styles.secondaryBtn} onClick={handleCopyLink}>
                {copiedLink ? <><Check size={14} /> Link Copied</> : <><Copy size={14} /> Share Event</>}
              </button>
              {comp.rulebookUrl && (
                <a href={comp.rulebookUrl} target="_blank" rel="noopener noreferrer" className={styles.secondaryBtn}>
                  <BookOpen size={14} color="#76263a" /> Official Rulebook <ExternalLink size={12} />
                </a>
              )}
            </div>
          </div>

          <div className={styles.factStrip}>
            <span className={styles.factItem}><CalendarDays size={15} color="#76263a" /><strong>{comp.date || "Date TBD"}{comp.endDate ? ` – ${comp.endDate}` : ""}</strong></span>
            {comp.eventHours && <span className={styles.factItem}><Clock size={15} color="#76263a" />{comp.eventHours}</span>}
            <span className={styles.factItem}><MapPin size={15} color="#76263a" />{comp.location || "Narayanganj / Dhaka"}</span>
            {Number(comp.prizePoolBdt || 0) > 0 && (
              <span className={styles.factItem}><Award size={15} color="#9c6f18" />Prize Pool: <strong>৳{Number(comp.prizePoolBdt).toLocaleString("en-US")}</strong></span>
            )}
            {comp.eligibility && <span className={styles.factItem}><Users size={15} color="#5c534b" />{comp.eligibility}</span>}
          </div>

          {comp.description && <p className={styles.description}>{comp.description}</p>}
        </section>

        {/* Two-Column Categories + Registration */}
        <div className={styles.layout}>
          <section className={styles.categoryList}>
            <h2 className={styles.sectionHeading}>
              <Trophy size={18} color="#9c6f18" /> Competition Categories ({segments.length})
            </h2>

            {segments.map((seg) => {
              const active = seg.id === chosenSeg.id;
              const cost = normalizeSegmentCost(seg);
              const occupied = slotCounts[seg.id] ?? 0;
              const maxSlots = Math.max(1, Number(seg.maxParticipants || 1));
              const pct = Math.min(100, Math.round((occupied / maxSlots) * 100));
              const full = occupied >= maxSlots;

              return (
                <button
                  key={seg.id}
                  type="button"
                  className={`${styles.categoryCard} ${active ? styles.categoryCardActive : ""}`}
                  onClick={() => {
                    setSelectedSegId(seg.id);
                    setFormError("");
                    setSuccessInfo(null);
                  }}
                >
                  <div className={styles.categoryTop}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <span className={styles.categoryName}>{seg.name}</span>
                      {full && <span className={`${styles.badge} ${styles.badgeRed}`}>Full</span>}
                    </div>
                    <span className={styles.categoryFee}>
                      {cost.totalFeeBdt > 0 ? `৳${cost.totalFeeBdt.toLocaleString("en-US")}` : "Free"}
                    </span>
                  </div>

                  {cost.totalFeeBdt > 0 && (
                    <span className={styles.costPill}>{formatCostLine(seg)}</span>
                  )}

                  {seg.description && <p className={styles.categoryRules}>{seg.description}</p>}

                  <div className={styles.categoryMeta}>
                    <span>
                      <strong>{formatTeamSize(seg)}</strong>
                      {Number(seg.categoryPrizeBdt || 0) > 0 ? ` · Prize ৳${Number(seg.categoryPrizeBdt).toLocaleString("en-US")}` : ""}
                    </span>
                    <span><strong>{occupied}/{maxSlots}</strong> slots filled</span>
                  </div>

                  <div className={styles.slotBar}>
                    <div className={styles.slotFill} style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })}
          </section>

          <aside className={styles.formCard}>
            <div>
              <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "#6f665e", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                Public Registration
              </div>
              <h2 style={{ margin: "0.2rem 0 0", fontSize: "1.18rem", color: "#76263a" }}>
                {chosenSeg.name}
              </h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", marginTop: "0.45rem" }}>
                <span className={styles.costPill}>{formatCostLine(chosenSeg)}</span>
                <span className={`${styles.badge} ${styles.badgeGray}`}>{formatTeamSize(chosenSeg)}</span>
              </div>
            </div>

            {successInfo ? (
              <div className={styles.successCard}>
                <CheckCircle2 size={46} color="#059669" />
                <h3 style={{ margin: 0, color: "#065f46" }}>Registration Received!</h3>
                <p style={{ margin: 0, fontSize: "0.88rem", color: "#4a403a", lineHeight: 1.55 }}>
                  Thank you, <strong>{fullName}</strong>! Your entry for <strong>{successInfo.segName}</strong> has been logged. Our coordinator will contact you on WhatsApp at <strong>{whatsapp}</strong>.
                </p>
                <a
                  href={`https://wa.me/8801902821018?text=${encodeURIComponent(`Assalamu Alaikum! I just registered for ${comp.name} (${successInfo.segName}) as ${fullName}.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.primaryBtn}
                  style={{ width: "100%" }}
                >
                  <Phone size={15} /> Message RoboBee on WhatsApp
                </a>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setSuccessInfo(null)}
                >
                  Register Another Category
                </button>
              </div>
            ) : isClosed ? (
              <div className={styles.paymentBox}>
                <strong>Registration Closed</strong>
                <span className={styles.paymentText}>
                  {isCompleted ? "This competition has concluded." : `Registration closed (${deadlineMeta?.label}).`}
                </span>
              </div>
            ) : chosenFull ? (
              <div className={styles.errorBox}>
                All {chosenSeg.maxParticipants} slots in <strong>{chosenSeg.name}</strong> are currently filled. Choose another category to register.
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                {formError && <div className={styles.errorBox}>{formError}</div>}

                <div className={styles.fieldGrid2}>
                  <div className={styles.field}>
                    <label htmlFor="pub-fullName" className={styles.label}>Full Name *</label>
                    <input id="pub-fullName" type="text" required className={styles.input} placeholder="As per Student ID / Birth Cert." value={fullName} onChange={(e) => setFullName(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="pub-whatsapp" className={styles.label}>WhatsApp Mobile Number *</label>
                    <input id="pub-whatsapp" type="tel" required className={styles.input} placeholder="017XXXXXXXX" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
                  </div>

                  {showEmail && (
                    <div className={styles.field}>
                      <label htmlFor="pub-email" className={styles.label}>Email Address *</label>
                      <input id="pub-email" type="email" required className={styles.input} placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                    </div>
                  )}

                  {showInstitution && (
                    <div className={styles.field}>
                      <label htmlFor="pub-inst" className={styles.label}>School / College / University *</label>
                      <input id="pub-inst" type="text" required className={styles.input} placeholder="Institution name" value={institution} onChange={(e) => setInstitution(e.target.value)} />
                    </div>
                  )}

                  {showTeamName && (
                    <div className={styles.field}>
                      <label htmlFor="pub-team" className={styles.label}>Team Name *</label>
                      <input id="pub-team" type="text" required className={styles.input} placeholder="e.g. RoboBee Alpha" value={teamName} onChange={(e) => setTeamName(e.target.value)} />
                    </div>
                  )}

                  {extraFieldKeys.map((key) => {
                    const def = COMPETITION_FORM_FIELDS.find((f) => f.key === key);
                    if (!def) return null;
                    const id = `pub-extra-${key}`;
                    return (
                      <div key={key} className={styles.field} style={def.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                        <label htmlFor={id} className={styles.label}>{def.label} *</label>
                        {def.type === "select" ? (
                          <select id={id} required className={styles.select} value={extraValues[key] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [key]: e.target.value }))}>
                            <option value="">Select...</option>
                            {(def.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : def.type === "textarea" ? (
                          <textarea id={id} required rows={2} className={styles.textarea} placeholder={def.placeholder} value={extraValues[key] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [key]: e.target.value }))} />
                        ) : (
                          <input id={id} type={def.type} required className={styles.input} placeholder={def.placeholder} value={extraValues[key] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [key]: e.target.value }))} />
                        )}
                      </div>
                    );
                  })}

                  {customFields.map((cf) => {
                    const id = `pub-cf-${cf.id}`;
                    return (
                      <div key={cf.id} className={styles.field} style={cf.type === "textarea" ? { gridColumn: "1 / -1" } : undefined}>
                        <label htmlFor={id} className={styles.label}>{cf.label}{cf.required ? " *" : ""}</label>
                        {cf.type === "select" ? (
                          <select id={id} required={cf.required} className={styles.select} value={extraValues[cf.id] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [cf.id]: e.target.value }))}>
                            <option value="">Select...</option>
                            {(cf.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : cf.type === "textarea" ? (
                          <textarea id={id} required={cf.required} rows={2} className={styles.textarea} placeholder={cf.placeholder} value={extraValues[cf.id] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [cf.id]: e.target.value }))} />
                        ) : (
                          <input id={id} type="text" required={cf.required} className={styles.input} placeholder={cf.placeholder} value={extraValues[cf.id] || ""} onChange={(e) => setExtraValues((p) => ({ ...p, [cf.id]: e.target.value }))} />
                        )}
                      </div>
                    );
                  })}

                  {showNotes && (
                    <div className={styles.field} style={{ gridColumn: "1 / -1" }}>
                      <label htmlFor="pub-notes" className={styles.label}>Project Details / Abstract *</label>
                      <textarea id="pub-notes" required rows={3} className={styles.textarea} placeholder="Brief overview of your project..." value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </div>
                  )}
                </div>

                {/* High-Contrast Payment Instructions & Optional Proof */}
                {chosenCost.totalFeeBdt > 0 && (
                  <div className={styles.paymentBox}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontWeight: 800, fontSize: "0.84rem" }}>
                      <Wallet size={15} /> Payment Instructions &amp; Optional Proof
                    </div>
                    <div className={styles.paymentText}>
                      {comp.paymentInstructions ||
                        "Send Money to RoboBee bKash: 01902821018 (Personal) or pay Cash at RoboBee Lab (75 North Chashara, Narayanganj)."}
                    </div>

                    <div className={styles.fieldGrid2}>
                      <div className={styles.field}>
                        <label htmlFor="pub-pay-method" className={styles.label} style={{ color: "#4a3510" }}>Payment Method</label>
                        <select
                          id="pub-pay-method"
                          className={styles.select}
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value as "bKash" | "Cash")}
                        >
                          <option value="bKash">bKash / Nagad (01902821018)</option>
                          <option value="Cash">Cash at RoboBee Lab</option>
                        </select>
                      </div>
                      {paymentMethod === "bKash" && (
                        <div className={styles.field}>
                          <label htmlFor="pub-trx" className={styles.label} style={{ color: "#4a3510" }}>Transaction ID (Optional now)</label>
                          <input
                            id="pub-trx"
                            type="text"
                            className={styles.input}
                            placeholder="e.g. BL48X9P2K1"
                            value={trxId}
                            onChange={(e) => setTrxId(e.target.value)}
                          />
                        </div>
                      )}
                    </div>

                    <div className={styles.field}>
                      <span className={styles.label} style={{ color: "#4a3510" }}>Upload Payment Screenshot (Optional)</span>
                      <label className={styles.uploadLabel}>
                        <Upload size={15} />
                        <span>{receiptDataUrl ? `Attached: ${receiptName || "Screenshot"}` : "Choose payment screenshot"}</span>
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: "none" }}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              setReceiptDataUrl(await compressReceiptFile(f));
                              setReceiptName(f.name);
                            } catch {
                              setFormError("Receipt must be a valid image file.");
                            }
                          }}
                        />
                      </label>
                      {receiptDataUrl && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ width: "fit-content", fontSize: "0.72rem", padding: "0.25rem 0.55rem" }}
                          onClick={() => { setReceiptDataUrl(null); setReceiptName(""); }}
                        >
                          <X size={12} /> Remove screenshot
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <label className={styles.checkboxLabel}>
                  <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                  <span>I confirm that our registration details are accurate and agree to tournament updates via WhatsApp.</span>
                </label>

                <button type="submit" disabled={submitting} className={styles.primaryBtn}>
                  {submitting ? "Submitting Registration..." : `Confirm Registration — ${chosenSeg.name}`}
                </button>
              </form>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
