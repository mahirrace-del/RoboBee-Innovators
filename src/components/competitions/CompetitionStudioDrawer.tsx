"use client";

import { useEffect, useState } from "react";
import {
  X,
  Plus,
  Trash2,
  Globe,
  Lock,
  Trophy,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  Check,
  Wallet,
  Users,
} from "lucide-react";
import {
  COMPETITION_FORM_FIELDS,
  BASIC_FORM_FIELD_KEYS,
  FULL_MEMBER_FORM_FIELD_KEYS,
  SCIENCE_FEST_FORM_FIELD_KEYS,
  type CustomCompetitionField,
} from "@/lib/competitionFormFields";
import {
  SEGMENT_PRESETS,
  normalizeSegmentCost,
  type CompetitionMode,
  type CompetitionRecord,
  type CompetitionSegment,
  type CompetitionStatus,
  type CompetitionVisibility,
  type SegmentPreset,
} from "@/lib/competitionTypes";
import styles from "./competitions-ui.module.css";

interface Props {
  open: boolean;
  editingComp: CompetitionRecord | null;
  defaultStatus?: CompetitionStatus;
  onClose: () => void;
  onSave: (payload: Omit<CompetitionRecord, "id">) => Promise<void>;
}

const DEFAULT_SEGMENTS = (): CompetitionSegment[] => [
  {
    id: `seg_${Date.now()}_1`,
    name: "",
    description: "",
    teamFormat: "team",
    teamMin: 1,
    teamMax: 3,
    maxParticipants: 16,
    categoryPrizeBdt: 0,
    participationFeeBdt: 0,
    partsFeeBdt: 0,
    otherFeeBdt: 0,
    fee: 0,
    allowCustomMemberAdjustment: true,
  },
];

export function CompetitionStudioDrawer({ open, editingComp, defaultStatus = "Upcoming", onClose, onSave }: Props) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  // Step 1
  const [name, setName] = useState("");
  const [mode, setMode] = useState<CompetitionMode>("delegation");
  const [visibility, setVisibility] = useState<CompetitionVisibility>("public_and_members");
  const [status, setStatus] = useState<CompetitionStatus>("Upcoming");
  const [organizer, setOrganizer] = useState("");
  const [location, setLocation] = useState("");
  const [date, setDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [eventHours, setEventHours] = useState("");
  const [registrationDeadline, setRegistrationDeadline] = useState("");
  const [prizePoolBdt, setPrizePoolBdt] = useState("");
  const [eligibility, setEligibility] = useState("");
  const [rulebookUrl, setRulebookUrl] = useState("");
  const [description, setDescription] = useState("");
  const [teaserNote, setTeaserNote] = useState("");

  // Step 2
  const [segments, setSegments] = useState<CompetitionSegment[]>(DEFAULT_SEGMENTS);

  // Step 3
  const [requiredFormFields, setRequiredFormFields] = useState<string[]>([...BASIC_FORM_FIELD_KEYS]);
  const [customFormFields, setCustomFormFields] = useState<CustomCompetitionField[]>([]);
  const [paymentInstructions, setPaymentInstructions] = useState(
    "Send Money to RoboBee bKash: 01902821018 (Personal) or hand over Cash at RoboBee Lab (75 North Chashara)."
  );

  // Custom field draft
  const [cfLabel, setCfLabel] = useState("");
  const [cfType, setCfType] = useState<"text" | "textarea" | "select">("text");
  const [cfOptions, setCfOptions] = useState("");
  const [cfRequired, setCfRequired] = useState(true);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setErr("");
    if (editingComp) {
      setName(editingComp.name || "");
      setMode(editingComp.mode === "hosted" ? "hosted" : "delegation");
      setVisibility(editingComp.visibility === "members_only" ? "members_only" : "public_and_members");
      setStatus(editingComp.status || "Upcoming");
      setOrganizer(editingComp.organizer || "");
      setLocation(editingComp.location || "");
      setDate(editingComp.date || "");
      setEndDate(editingComp.endDate || "");
      setEventHours(editingComp.eventHours || "");
      setRegistrationDeadline(editingComp.registrationDeadline || "");
      setPrizePoolBdt(editingComp.prizePoolBdt ? String(editingComp.prizePoolBdt) : "");
      setEligibility(editingComp.eligibility || "");
      setRulebookUrl(editingComp.rulebookUrl || "");
      setDescription(editingComp.description || "");
      setTeaserNote(editingComp.teaserNote || "");
      setPaymentInstructions(
        editingComp.paymentInstructions ||
          "Send Money to RoboBee bKash: 01902821018 (Personal) or hand over Cash at RoboBee Lab (75 North Chashara)."
      );
      const rawSegs = Array.isArray(editingComp.segments) && editingComp.segments.length > 0
        ? editingComp.segments
        : [];
      setSegments(
        rawSegs.length > 0
          ? rawSegs.map((s, idx) => {
              const cost = normalizeSegmentCost(s);
              return {
                id: s.id || `seg_${idx + 1}`,
                name: s.name || "",
                description: s.description || "",
                teamFormat: s.teamFormat || "team",
                teamMin: Number(s.teamMin || 1),
                teamMax: Number(s.teamMax || 3),
                maxParticipants: Number(s.maxParticipants || 16),
                categoryPrizeBdt: Number(s.categoryPrizeBdt || 0),
                participationFeeBdt: cost.participationFeeBdt,
                partsFeeBdt: cost.partsFeeBdt,
                otherFeeBdt: cost.otherFeeBdt,
                fee: cost.totalFeeBdt,
                allowCustomMemberAdjustment: s.allowCustomMemberAdjustment !== false,
              };
            })
          : DEFAULT_SEGMENTS()
      );
      setRequiredFormFields(
        Array.isArray(editingComp.requiredFormFields)
          ? [...editingComp.requiredFormFields]
          : [...BASIC_FORM_FIELD_KEYS]
      );
      setCustomFormFields(
        Array.isArray(editingComp.customFormFields) ? [...editingComp.customFormFields] : []
      );
    } else {
      setName("");
      setMode("delegation");
      setVisibility("public_and_members");
      setStatus(defaultStatus || "Upcoming");
      setOrganizer("");
      setLocation("");
      setDate("");
      setEndDate("");
      setEventHours("");
      setRegistrationDeadline("");
      setPrizePoolBdt("");
      setEligibility("");
      setRulebookUrl("");
      setDescription("");
      setTeaserNote("");
      setSegments(DEFAULT_SEGMENTS());
      setRequiredFormFields([...BASIC_FORM_FIELD_KEYS]);
      setCustomFormFields([]);
      setPaymentInstructions(
        "Send Money to RoboBee bKash: 01902821018 (Personal) or hand over Cash at RoboBee Lab (75 North Chashara)."
      );
    }
  }, [open, editingComp, defaultStatus]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const updateSegment = (idx: number, patch: Partial<CompetitionSegment>) => {
    setSegments((prev) =>
      prev.map((seg, i) => {
        if (i !== idx) return seg;
        const next = { ...seg, ...patch };
        const reg = Math.max(0, Number(next.participationFeeBdt || 0));
        const parts = Math.max(0, Number(next.partsFeeBdt || 0));
        const other = Math.max(0, Number(next.otherFeeBdt || 0));
        next.participationFeeBdt = reg;
        next.partsFeeBdt = parts;
        next.otherFeeBdt = other;
        next.fee = reg + parts + other;
        return next;
      })
    );
  };

  const addSegmentFromPreset = (preset?: SegmentPreset) => {
    const id = `seg_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    if (!preset) {
      setSegments((prev) => [
        ...prev,
        {
          id,
          name: "",
          description: "",
          teamFormat: "team",
          teamMin: 1,
          teamMax: 3,
          maxParticipants: 16,
          categoryPrizeBdt: 0,
          participationFeeBdt: 0,
          partsFeeBdt: 0,
          otherFeeBdt: 0,
          fee: 0,
          allowCustomMemberAdjustment: true,
        },
      ]);
      return;
    }
    setSegments((prev) => [
      ...prev,
      {
        id,
        name: preset.name,
        description: preset.description,
        teamFormat: preset.teamFormat,
        teamMin: preset.teamMin,
        teamMax: preset.teamMax,
        maxParticipants: preset.maxParticipants,
        categoryPrizeBdt: 0,
        participationFeeBdt: preset.participationFeeBdt,
        partsFeeBdt: preset.partsFeeBdt,
        otherFeeBdt: 0,
        fee: preset.participationFeeBdt + preset.partsFeeBdt,
        allowCustomMemberAdjustment: true,
      },
    ]);
  };

  const applyPresetToSegment = (idx: number, preset: SegmentPreset) => {
    updateSegment(idx, {
      name: preset.name,
      description: preset.description,
      teamFormat: preset.teamFormat,
      teamMin: preset.teamMin,
      teamMax: preset.teamMax,
      maxParticipants: preset.maxParticipants,
      participationFeeBdt: preset.participationFeeBdt,
      partsFeeBdt: preset.partsFeeBdt,
      otherFeeBdt: 0,
    });
  };

  const toggleFormField = (key: string) => {
    setRequiredFormFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleAddCustomField = () => {
    const label = cfLabel.trim();
    if (!label) return;
    const options =
      cfType === "select"
        ? cfOptions
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    if (cfType === "select" && (!options || options.length === 0)) {
      setErr("Please enter at least one comma-separated dropdown option.");
      return;
    }
    const id = `custom_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 28)}_${Date.now().toString(36).slice(-4)}`;
    setCustomFormFields((prev) => [
      ...prev,
      { id, label, type: cfType, required: cfRequired, ...(options ? { options } : {}) },
    ]);
    setCfLabel("");
    setCfOptions("");
    setCfType("text");
    setErr("");
  };

  const handleSubmit = async () => {
    setErr("");
    const isComingSoon = status === "Coming Soon";
    if (!name.trim()) {
      setStep(1);
      setErr("Competition title is required.");
      return;
    }
    if (!isComingSoon && !date.trim()) {
      setStep(1);
      setErr("Event start date is required.");
      return;
    }
    if (!isComingSoon && !location.trim()) {
      setStep(1);
      setErr("Location / venue is required.");
      return;
    }
    const validSegments = segments
      .map((s, idx) => {
        const reg = Math.max(0, Number(s.participationFeeBdt || 0));
        const parts = Math.max(0, Number(s.partsFeeBdt || 0));
        const other = Math.max(0, Number(s.otherFeeBdt || 0));
        return {
          ...s,
          id: s.id || `seg_${idx + 1}`,
          name: s.name.trim(),
          description: (s.description || "").trim(),
          participationFeeBdt: reg,
          partsFeeBdt: parts,
          otherFeeBdt: other,
          fee: reg + parts + other,
          maxParticipants: Math.max(1, Number(s.maxParticipants || 1)),
          categoryPrizeBdt: Math.max(0, Number(s.categoryPrizeBdt || 0)),
          teamMin: Math.max(1, Number(s.teamMin || 1)),
          teamMax: Math.max(1, Number(s.teamMax || s.teamMin || 1)),
        };
      })
      .filter((s) => s.name.length > 0);

    if (!isComingSoon && validSegments.length === 0) {
      setStep(2);
      setErr("Add at least one named competition category.");
      return;
    }

    setSaving(true);
    try {
      const totalSlots = validSegments.reduce((s, seg) => s + seg.maxParticipants, 0);
      await onSave({
        name: name.trim(),
        mode,
        visibility,
        status,
        organizer: organizer.trim(),
        location: location.trim(),
        date: date.trim(),
        endDate: endDate.trim(),
        eventHours: eventHours.trim(),
        registrationDeadline: registrationDeadline.trim(),
        prizePoolBdt: Math.max(0, Number(prizePoolBdt || 0)),
        eligibility: eligibility.trim(),
        rulebookUrl: rulebookUrl.trim(),
        paymentInstructions: paymentInstructions.trim(),
        description: description.trim(),
        teaserNote: teaserNote.trim(),
        segments: validSegments,
        fee: validSegments.length > 0 ? validSegments[0].fee : 0,
        maxParticipants: totalSlots,
        requiredFormFields,
        customFormFields,
      });
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Failed to save competition.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={() => !saving && onClose()}>
      <div
        className={`${styles.drawer} ${styles.drawerWide}`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={styles.drawerHeader}>
          <div>
            <h2 className={styles.drawerTitle}>
              {editingComp ? `Edit Competition — ${editingComp.name}` : "Launch New Competition"}
            </h2>
            <p className={styles.drawerSub}>
              Structured event details, transparent Participation vs. Parts costing, and an isolated event financial pool.
            </p>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Step Indicator */}
        <div className={styles.stepBar}>
          <button type="button" className={`${styles.stepItem} ${step === 1 ? styles.stepItemActive : ""}`} onClick={() => setStep(1)}>
            <span className={styles.stepNum}>1</span> Event Details &amp; Schedule
          </button>
          <button type="button" className={`${styles.stepItem} ${step === 2 ? styles.stepItemActive : ""}`} onClick={() => setStep(2)}>
            <span className={styles.stepNum}>2</span> Categories &amp; Cost Breakdown
          </button>
          <button type="button" className={`${styles.stepItem} ${step === 3 ? styles.stepItemActive : ""}`} onClick={() => setStep(3)}>
            <span className={styles.stepNum}>3</span> Form &amp; Payment Rules
          </button>
        </div>

        {/* Body */}
        <div className={styles.drawerBody}>
          {err && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{err}</div>}

          {step === 1 && (
            <>
              <div className={styles.sectionBox}>
                <h3 className={styles.sectionTitle}><Trophy size={16} color="#84243a" /> Event Mode &amp; Visibility</h3>
                <div className={styles.radioCardGrid}>
                  <label className={`${styles.radioCard} ${mode === "delegation" ? styles.radioCardActive : ""}`}>
                    <input type="radio" checked={mode === "delegation"} onChange={() => setMode("delegation")} />
                    <div>
                      <div className={styles.radioCardTitle}>External / Delegation Squad</div>
                      <div className={styles.radioCardDesc}>RoboBee teams entering an outside fest (e.g. NRC, KIB Science Fest) with shared parts &amp; registration pool.</div>
                    </div>
                  </label>
                  <label className={`${styles.radioCard} ${mode === "hosted" ? styles.radioCardActive : ""}`}>
                    <input type="radio" checked={mode === "hosted"} onChange={() => setMode("hosted")} />
                    <div>
                      <div className={styles.radioCardTitle}>RoboBee Hosted Tournament</div>
                      <div className={styles.radioCardDesc}>Open competition organized &amp; hosted by RoboBee with public and club participant slots.</div>
                    </div>
                  </label>
                </div>

                <div className={styles.radioCardGrid}>
                  <label className={`${styles.radioCard} ${visibility === "public_and_members" ? styles.radioCardActive : ""}`}>
                    <input type="radio" checked={visibility === "public_and_members"} onChange={() => setVisibility("public_and_members")} />
                    <div>
                      <div className={styles.radioCardTitle}><Globe size={13} style={{ display: "inline", verticalAlign: -2 }} /> Public &amp; Club Members</div>
                      <div className={styles.radioCardDesc}>Shown on the public website landing page and inside the member Competition Arena.</div>
                    </div>
                  </label>
                  <label className={`${styles.radioCard} ${visibility === "members_only" ? styles.radioCardActive : ""}`}>
                    <input type="radio" checked={visibility === "members_only"} onChange={() => setVisibility("members_only")} />
                    <div>
                      <div className={styles.radioCardTitle}><Lock size={13} style={{ display: "inline", verticalAlign: -2 }} /> Members Only</div>
                      <div className={styles.radioCardDesc}>Private to signed-in RoboBee club members only. Hidden from the public site.</div>
                    </div>
                  </label>
                </div>
              </div>

              <div className={styles.sectionBox}>
                <h3 className={styles.sectionTitle}>Identity, Venue &amp; Dates</h3>
                <div className={styles.formGrid2}>
                  <div className={styles.field}>
                    <label htmlFor="cs-name" className={styles.label}>Competition Title *</label>
                    <input id="cs-name" required className={styles.input} placeholder="e.g. National Robotics Championship 2027" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-organizer" className={styles.label}>Organizer / Host Body</label>
                    <input id="cs-organizer" className={styles.input} placeholder="e.g. RoboBee Innovators / IUBAT Robotics Club" value={organizer} onChange={(e) => setOrganizer(e.target.value)} />
                  </div>
                </div>

                <div className={styles.formGrid3}>
                  <div className={styles.field}>
                    <label htmlFor="cs-date" className={styles.label}>Event Start Date *</label>
                    <input id="cs-date" required type="date" className={styles.input} value={date} onChange={(e) => setDate(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-end-date" className={styles.label}>End Date (Optional)</label>
                    <input id="cs-end-date" type="date" className={styles.input} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-deadline" className={styles.label}>Registration Deadline</label>
                    <input id="cs-deadline" type="date" className={styles.input} value={registrationDeadline} onChange={(e) => setRegistrationDeadline(e.target.value)} />
                  </div>
                </div>

                <div className={styles.formGrid3}>
                  <div className={styles.field}>
                    <label htmlFor="cs-location" className={styles.label}>Location / Venue *</label>
                    <input id="cs-location" required className={styles.input} placeholder="e.g. KIB Auditorium, Dhaka" value={location} onChange={(e) => setLocation(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-hours" className={styles.label}>Reporting Hours</label>
                    <input id="cs-hours" className={styles.input} placeholder="e.g. 9:00 AM – 6:00 PM" value={eventHours} onChange={(e) => setEventHours(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-status" className={styles.label}>Status</label>
                    <select id="cs-status" className={styles.select} value={status} onChange={(e) => setStatus(e.target.value as CompetitionStatus)}>
                      <option value="Coming Soon">Coming Soon (Pre-Launch — Hide Info &amp; Lock Reg)</option>
                      <option value="Upcoming">Upcoming (Open for Registration)</option>
                      <option value="Ongoing">Ongoing</option>
                      <option value="Completed">Completed</option>
                    </select>
                  </div>
                </div>

                {status === "Coming Soon" && (
                  <div
                    style={{
                      padding: "0.85rem 1rem",
                      borderRadius: 12,
                      background: "#fcf8ef",
                      border: "1px dashed #d6b676",
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.55rem",
                    }}
                  >
                    <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#78530b", lineHeight: 1.45 }}>
                      Pre-Launch Mode Active: All saved details (dates, venue, prize pool, categories, fees, and form fields) stay private to Admins. Public &amp; club members only see an &ldquo;Upcoming &middot; Coming Soon&rdquo; teaser with registration completely locked.
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="cs-teaser" className={styles.label}>Public Coming Soon Teaser Note (Optional)</label>
                      <input
                        id="cs-teaser"
                        className={styles.input}
                        placeholder="e.g. Official details, categories, and registration will be announced soon."
                        value={teaserNote}
                        onChange={(e) => setTeaserNote(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div className={styles.formGrid3}>
                  <div className={styles.field}>
                    <label htmlFor="cs-prize" className={styles.label}>Total Prize Pool (BDT)</label>
                    <input id="cs-prize" type="number" min={0} className={styles.input} placeholder="e.g. 500000" value={prizePoolBdt} onChange={(e) => setPrizePoolBdt(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-elig" className={styles.label}>Eligibility / Grades</label>
                    <input id="cs-elig" className={styles.input} placeholder="e.g. Class 6–12 & University" value={eligibility} onChange={(e) => setEligibility(e.target.value)} />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="cs-rulebook" className={styles.label}>Official Rulebook URL</label>
                    <input id="cs-rulebook" type="url" className={styles.input} placeholder="https://drive.google.com/..." value={rulebookUrl} onChange={(e) => setRulebookUrl(e.target.value)} />
                  </div>
                </div>

                <div className={styles.field}>
                  <label htmlFor="cs-desc" className={styles.label}>Overview &amp; Highlights</label>
                  <textarea id="cs-desc" className={styles.textarea} rows={3} placeholder="Short summary of the event, tracks, or key requirements." value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <div className={styles.sectionBox}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.75rem" }}>
                <div>
                  <h3 className={styles.sectionTitle}><Wallet size={16} color="#9c6f18" /> Categories &amp; Itemized Cost Breakdown</h3>
                  <p style={{ fontSize: "0.79rem", color: "#6f665e", marginTop: "0.2rem" }}>
                    Break each category fee into <strong>Participation / Reg</strong> + <strong>Parts &amp; Hardware Pool</strong> + <strong>Kit/Other</strong> so participants see every Taka upfront. All collections go into this event&apos;s isolated sub-ledger.
                  </p>
                </div>
                <button type="button" className={styles.goldBtn} onClick={() => addSegmentFromPreset()}>
                  <Plus size={15} /> Add Blank Category
                </button>
              </div>

              <div>
                <div className={styles.label} style={{ marginBottom: "0.35rem" }}>Quick-Add Category Preset:</div>
                <div className={styles.presetRow}>
                  {SEGMENT_PRESETS.filter((p) => p.id !== "blank").map((preset) => (
                    <button key={preset.id} type="button" className={styles.presetPill} onClick={() => addSegmentFromPreset(preset)}>
                      + {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {segments.map((seg, idx) => {
                const cost = normalizeSegmentCost(seg);
                return (
                  <div key={seg.id} style={{ border: "1px solid #dfd7cc", borderRadius: 12, padding: "1rem", background: "#faf8f4", display: "flex", flexDirection: "column", gap: "0.8rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
                      <strong style={{ fontSize: "0.9rem", color: "#84243a" }}>Category #{idx + 1}{seg.name ? ` — ${seg.name}` : ""}</strong>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <select
                          aria-label={`Apply preset to category ${idx + 1}`}
                          className={styles.select}
                          style={{ width: "auto", minHeight: 32, padding: "0.2rem 0.5rem", fontSize: "0.75rem" }}
                          defaultValue=""
                          onChange={(e) => {
                            const found = SEGMENT_PRESETS.find((p) => p.id === e.target.value);
                            if (found) applyPresetToSegment(idx, found);
                            e.target.value = "";
                          }}
                        >
                          <option value="" disabled>Fill from preset...</option>
                          {SEGMENT_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>{p.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={segments.length <= 1}
                          onClick={() => setSegments((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div className={styles.formGrid2}>
                      <div className={styles.field}>
                        <label className={styles.label}>Category Name *</label>
                        <input className={styles.input} placeholder="e.g. Project Showcase / Soccer Bot" value={seg.name} onChange={(e) => updateSegment(idx, { name: e.target.value })} />
                      </div>
                      <div className={styles.formGrid3}>
                        <div className={styles.field}>
                          <label className={styles.label}>Max Slots</label>
                          <input type="number" min={1} className={styles.input} value={seg.maxParticipants} onChange={(e) => updateSegment(idx, { maxParticipants: Number(e.target.value) })} />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Team Min–Max</label>
                          <div style={{ display: "flex", gap: "0.3rem" }}>
                            <input type="number" min={1} className={styles.input} style={{ padding: "0.45rem 0.5rem" }} value={seg.teamMin || 1} onChange={(e) => updateSegment(idx, { teamMin: Number(e.target.value), teamFormat: Number(e.target.value) > 1 || (seg.teamMax || 1) > 1 ? "team" : "individual" })} />
                            <input type="number" min={1} className={styles.input} style={{ padding: "0.45rem 0.5rem" }} value={seg.teamMax || 1} onChange={(e) => updateSegment(idx, { teamMax: Number(e.target.value), teamFormat: Number(e.target.value) > 1 ? "team" : "individual" })} />
                          </div>
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Cat. Prize (BDT)</label>
                          <input type="number" min={0} className={styles.input} value={seg.categoryPrizeBdt || 0} onChange={(e) => updateSegment(idx, { categoryPrizeBdt: Number(e.target.value) })} />
                        </div>
                      </div>
                    </div>

                    <div className={styles.field}>
                      <label htmlFor={`cs-seg-desc-${idx}`} className={styles.label}>Category Rules / Bot Specs Summary (Shown to Participants)</label>
                      <textarea
                        id={`cs-seg-desc-${idx}`}
                        rows={2}
                        className={styles.textarea}
                        style={{ minHeight: 62 }}
                        placeholder="e.g. Working IoT/Robotics prototype, 3-minute judge demo, poster required..."
                        value={seg.description || ""}
                        onChange={(e) => updateSegment(idx, { description: e.target.value })}
                      />
                    </div>

                    {/* Transparent Cost Breakdown Row */}
                    <div style={{ background: "#ffffff", border: "1px solid #e5d5b4", borderRadius: 10, padding: "0.75rem 0.85rem" }}>
                      <div className={styles.formGrid} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", alignItems: "end" }}>
                        <div className={styles.field}>
                          <label className={styles.label}>Participation / Reg Fee (৳)</label>
                          <input type="number" min={0} className={styles.input} value={seg.participationFeeBdt ?? 0} onChange={(e) => updateSegment(idx, { participationFeeBdt: Number(e.target.value) })} />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Parts &amp; Hardware Fee (৳)</label>
                          <input type="number" min={0} className={styles.input} value={seg.partsFeeBdt ?? 0} onChange={(e) => updateSegment(idx, { partsFeeBdt: Number(e.target.value) })} />
                        </div>
                        <div className={styles.field}>
                          <label className={styles.label}>Kit / Logistics Fee (৳)</label>
                          <input type="number" min={0} className={styles.input} value={seg.otherFeeBdt ?? 0} onChange={(e) => updateSegment(idx, { otherFeeBdt: Number(e.target.value) })} />
                        </div>
                        <div style={{ padding: "0.5rem 0.75rem", borderRadius: 9, background: "#fbf1f3", border: "1px solid #e6c6cd", textAlign: "right" }}>
                          <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "#84243a", textTransform: "uppercase" }}>Total Per Participant</div>
                          <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.15rem", fontWeight: 800, color: "#84243a" }}>
                            ৳{cost.totalFeeBdt.toLocaleString("en-US")}
                          </div>
                        </div>
                      </div>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.78rem", color: "#5c534b", marginTop: "0.6rem", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={seg.allowCustomMemberAdjustment !== false}
                          onChange={(e) => updateSegment(idx, { allowCustomMemberAdjustment: e.target.checked })}
                        />
                        Allow custom per-member parts/fee adjustment in Event Pool (useful if members bring their own hardware)
                      </label>
                    </div>
                  </div>
                );
              })}

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", color: "#6f665e", paddingTop: "0.25rem" }}>
                <span>Total Categories: <strong>{segments.length}</strong></span>
                <span><Users size={13} style={{ display: "inline", verticalAlign: -2 }} /> Total Capacity: <strong>{segments.reduce((a, s) => a + (Number(s.maxParticipants) || 0), 0)} slots</strong></span>
              </div>
            </div>
          )}

          {step === 3 && (
            <>
              <div className={styles.sectionBox}>
                <h3 className={styles.sectionTitle}><ClipboardList size={16} color="#84243a" /> Participant Form Fields</h3>
                <div className={styles.presetRow}>
                  <button type="button" className={styles.presetPill} onClick={() => setRequiredFormFields([...BASIC_FORM_FIELD_KEYS])}>Basic (3)</button>
                  <button type="button" className={styles.presetPill} onClick={() => setRequiredFormFields([...FULL_MEMBER_FORM_FIELD_KEYS])}>Full Member Info (10)</button>
                  <button type="button" className={styles.presetPill} onClick={() => setRequiredFormFields([...SCIENCE_FEST_FORM_FIELD_KEYS])}>All Standard (13)</button>
                  <button type="button" className={styles.presetPill} onClick={() => setRequiredFormFields([])}>Clear All</button>
                </div>

                <div className={styles.checkGrid}>
                  {COMPETITION_FORM_FIELDS.map((f) => {
                    const checked = requiredFormFields.includes(f.key);
                    return (
                      <label key={f.key} className={`${styles.checkCard} ${checked ? styles.checkCardActive : ""}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleFormField(f.key)} />
                        <div>
                          <div style={{ fontWeight: 700, color: "#27211d" }}>{f.label}</div>
                          <div style={{ fontSize: "0.7rem", color: "#6f665e" }}>{f.type === "select" ? "Dropdown" : f.type}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Custom Extra Questions */}
                <div style={{ borderTop: "1px solid #efe9df", paddingTop: "0.85rem", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                  <div className={styles.label}>Custom Extra Questions (Optional)</div>
                  {customFormFields.map((cf) => (
                    <div key={cf.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", background: "#faf8f4", padding: "0.5rem 0.75rem", borderRadius: 8, border: "1px solid #e5ded5" }}>
                      <div>
                        <strong style={{ fontSize: "0.83rem" }}>{cf.label}</strong>{" "}
                        <span style={{ fontSize: "0.73rem", color: "#6f665e" }}>({cf.type}{cf.required ? " · required" : ""})</span>
                        {cf.type === "select" && cf.options && cf.options.length > 0 && (
                          <div style={{ fontSize: "0.72rem", color: "#5c534b", marginTop: 2 }}>
                            Options: {cf.options.join(", ")}
                          </div>
                        )}
                      </div>
                      <button type="button" className={styles.dangerBtn} onClick={() => setCustomFormFields((prev) => prev.filter((x) => x.id !== cf.id))}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                  <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr auto auto", gap: "0.5rem", alignItems: "center" }}>
                    <input className={styles.input} placeholder="e.g. Robot Weight / Student ID No." value={cfLabel} onChange={(e) => setCfLabel(e.target.value)} />
                    <select className={styles.select} value={cfType} onChange={(e) => setCfType(e.target.value as any)}>
                      <option value="text">Short Text</option>
                      <option value="textarea">Long Text</option>
                      <option value="select">Dropdown</option>
                    </select>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.76rem", whiteSpace: "nowrap" }}>
                      <input type="checkbox" checked={cfRequired} onChange={(e) => setCfRequired(e.target.checked)} /> Req.
                    </label>
                    <button type="button" className={styles.secondaryBtn} onClick={handleAddCustomField}>
                      <Plus size={14} /> Add
                    </button>
                  </div>
                  {cfType === "select" && (
                    <input className={styles.input} placeholder="Dropdown options (comma-separated, e.g. Group A, Group B)" value={cfOptions} onChange={(e) => setCfOptions(e.target.value)} />
                  )}
                </div>
              </div>

              <div className={styles.sectionBox}>
                <h3 className={styles.sectionTitle}><Wallet size={16} color="#9c6f18" /> Payment Instructions (Shown on Checkout)</h3>
                <textarea className={styles.textarea} rows={4} value={paymentInstructions} onChange={(e) => setPaymentInstructions(e.target.value)} />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className={styles.drawerFooter}>
          <div>
            {step > 1 ? (
              <button type="button" className={styles.secondaryBtn} onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}>
                <ChevronLeft size={15} /> Back
              </button>
            ) : (
              <button type="button" className={styles.secondaryBtn} onClick={onClose} disabled={saving}>Cancel</button>
            )}
          </div>
          <div style={{ display: "flex", gap: "0.6rem" }}>
            {step < 3 ? (
              <button type="button" className={styles.primaryBtn} onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}>
                Next Step <ChevronRight size={15} />
              </button>
            ) : (
              <button type="button" className={styles.primaryBtn} disabled={saving} onClick={handleSubmit}>
                <Check size={15} /> {saving ? "Saving..." : editingComp ? "Save Competition Changes" : status === "Coming Soon" ? "Pre-Launch (Coming Soon)" : "Launch Competition"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
