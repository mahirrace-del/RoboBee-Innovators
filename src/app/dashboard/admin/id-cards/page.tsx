"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { treasuryFetch } from "@/lib/treasuryClient";
import { BLOOD_GROUP_OPTIONS } from "@/lib/memberOptions";
import {
  buildCredentialCode,
  deriveMemberIdCardData,
  type MemberIdCardData,
} from "@/lib/memberIdCardTypes";
import {
  compressPortraitPhoto,
  downloadMemberIdCardPng,
  exportMemberIdCardsPDF,
  type IdCardPdfFormat,
} from "@/lib/memberIdCardGenerator";
import { IdCardCanvasStage } from "@/components/members/IdCardCanvasStage";
import styles from "@/components/treasury/treasury-ui.module.css";
import studioStyles from "./id-cards.module.css";
import {
  ArrowLeft,
  Check,
  CheckSquare,
  Download,
  FileText,
  Image as ImageIcon,
  Layers,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Square,
  Trash2,
  Upload,
  Users,
} from "lucide-react";

type FsMemberDoc = Record<string, unknown> & {
  id: string;
  uid: string;
  role?: string;
  name?: string;
  email?: string;
  memberCode?: string;
  phone?: string;
  classLevel?: string;
  institution?: string;
  bloodGroup?: string;
  idCard?: Record<string, unknown>;
};

function getErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function MemberIdStudioInner() {
  const { role, canManage, user: currentUser } = useAuth();
  const canManageAllMembers = role === "admin" || canManage("manage_members");
  const canAccess = canManageAllMembers || canManage("manage_id_cards");
  const searchParams = useSearchParams();
  const initialUidParam = searchParams.get("uid") || "";

  const [fsUsers, setFsUsers] = useState<FsMemberDoc[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedUid, setSelectedUid] = useState(initialUidParam);
  const [selectedForBatch, setSelectedForBatch] = useState<Set<string>>(new Set());

  const [draftState, setDraftState] = useState<{
    uid: string;
    data: MemberIdCardData;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [showPunchGuide, setShowPunchGuide] = useState(true);
  const [pdfFormat, setPdfFormat] = useState<IdCardPdfFormat>("bleed");
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3800);
  };

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    setError("");
    try {
      const res = await treasuryFetch<{ ok: boolean; members: FsMemberDoc[] }>(
        "/api/members/id-cards"
      );
      if (Array.isArray(res.members)) {
        setFsUsers(res.members);
      }
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to load members directory."));
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  useEffect(() => {
    if (!canAccess) return;
    let cancelled = false;
    treasuryFetch<{ ok: boolean; members: FsMemberDoc[] }>("/api/members/id-cards")
      .then((res) => {
        if (!cancelled && Array.isArray(res.members)) {
          setFsUsers(res.members);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(getErrorMessage(err, "Failed to load members directory."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canAccess]);

  const activeUserDoc = useMemo(() => {
    if (!fsUsers.length) return null;
    if (selectedUid) {
      const found = fsUsers.find((u) => u.uid === selectedUid);
      if (found) return found;
    }
    if (initialUidParam) {
      const paramMatch = fsUsers.find((u) => u.uid === initialUidParam);
      if (paramMatch) return paramMatch;
    }
    const selfUid = currentUser?.uid || "";
    const selfMatch = selfUid ? fsUsers.find((u) => u.uid === selfUid) : null;
    return selfMatch || fsUsers[0];
  }, [fsUsers, selectedUid, initialUidParam, currentUser]);

  const draft = useMemo(() => {
    if (!activeUserDoc) return null;
    if (draftState && draftState.uid === activeUserDoc.uid) {
      return draftState.data;
    }
    return deriveMemberIdCardData(activeUserDoc);
  }, [activeUserDoc, draftState]);

  const hasUnsaved = Boolean(activeUserDoc && draftState && draftState.uid === activeUserDoc.uid);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return fsUsers;
    return fsUsers.filter((m) =>
      [
        m.name,
        m.email,
        m.memberCode,
        m.phone,
        m.classLevel,
        m.institution,
        m.idCard?.memberId,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [fsUsers, search]);

  const handleSelectMember = (uid: string) => {
    setSelectedUid(uid);
    setError("");
  };

  const updateField = <K extends keyof MemberIdCardData>(key: K, value: MemberIdCardData[K]) => {
    if (!activeUserDoc || !draft) return;
    const next: MemberIdCardData = { ...draft, [key]: value };
    if (key === "validFrom" || key === "memberId") {
      const expectedPrevCred = buildCredentialCode(draft.validFrom, draft.memberId);
      if (!draft.credentialCode || draft.credentialCode === expectedPrevCred) {
        next.credentialCode = buildCredentialCode(
          String(next.validFrom),
          String(next.memberId)
        );
      }
    }
    setDraftState({ uid: activeUserDoc.uid, data: next });
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file || !activeUserDoc || !draft) return;
    setError("");
    try {
      const dataUrl = await compressPortraitPhoto(file);
      setDraftState({
        uid: activeUserDoc.uid,
        data: { ...draft, photoDataUrl: dataUrl, photoZoom: 1, photoOffsetY: 20 },
      });
      flashToast("Portrait loaded cleanly into ID card preview.");
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Failed to process portrait photo."));
    }
  };

  const handleSaveToMember = async () => {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      const savedRes = await treasuryFetch<{ ok: boolean; card: MemberIdCardData }>(
        `/api/members/${encodeURIComponent(draft.uid)}/id-card`,
        {
          method: "POST",
          body: JSON.stringify({
            memberId: draft.memberId,
            name: draft.name,
            role: draft.role,
            discipline: draft.discipline,
            validFrom: draft.validFrom,
            credentialCode: draft.credentialCode,
            bloodGroup: draft.bloodGroup,
            division: draft.division,
            authorization: draft.authorization,
            phone: draft.phone,
            email: draft.email,
            address: draft.address,
            badgeTag: draft.badgeTag,
            photoDataUrl: draft.photoDataUrl,
            clearPhoto: !draft.photoDataUrl,
            photoZoom: draft.photoZoom,
            photoOffsetY: draft.photoOffsetY,
          }),
        }
      );
      const savedCard = savedRes.card || draft;
      setFsUsers((prev) =>
        prev.map((u) =>
          u.uid === draft.uid
            ? {
                ...u,
                bloodGroup: savedCard.bloodGroup,
                idCard: {
                  ...(u.idCard || {}),
                  memberId: savedCard.memberId,
                  name: savedCard.name,
                  role: savedCard.role,
                  discipline: savedCard.discipline,
                  validFrom: savedCard.validFrom,
                  credentialCode: savedCard.credentialCode,
                  bloodGroup: savedCard.bloodGroup,
                  division: savedCard.division,
                  authorization: savedCard.authorization,
                  phone: savedCard.phone,
                  email: savedCard.email,
                  address: savedCard.address,
                  badgeTag: savedCard.badgeTag,
                  photoDataUrl: savedCard.photoDataUrl,
                  photoZoom: savedCard.photoZoom,
                  photoOffsetY: savedCard.photoOffsetY,
                },
              }
            : u
        )
      );
      setDraftState(null);
      flashToast(`Saved ID card customizations for ${savedCard.name} (${savedCard.memberId})!`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Could not save member ID card settings."));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    if (!activeUserDoc) return;
    const stripped: FsMemberDoc = { ...activeUserDoc, idCard: undefined };
    setDraftState({
      uid: activeUserDoc.uid,
      data: deriveMemberIdCardData(stripped),
    });
  };

  const handleDownloadSinglePdf = async (fmt: IdCardPdfFormat) => {
    if (!draft) return;
    setExporting(fmt);
    setError("");
    try {
      await exportMemberIdCardsPDF([draft], fmt);
      flashToast(`Downloaded high-res PDF for ${draft.memberId}!`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "PDF export failed."));
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPng = async (side: "front" | "back", bleed = false) => {
    if (!draft) return;
    setExporting(`png_${side}`);
    setError("");
    try {
      await downloadMemberIdCardPng(draft, side, bleed);
      flashToast(`Downloaded 800 DPI ${side} PNG for ${draft.memberId}!`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "PNG export failed."));
    } finally {
      setExporting(null);
    }
  };

  const handleBatchExport = async (fmt: IdCardPdfFormat) => {
    const selectedDocs = fsUsers.filter((u) => selectedForBatch.has(u.uid));
    if (selectedDocs.length === 0) return;
    setExporting(`batch_${fmt}`);
    setError("");
    try {
      const cards = selectedDocs.map((u) =>
        draft && u.uid === draft.uid ? draft : deriveMemberIdCardData(u)
      );
      await exportMemberIdCardsPDF(cards, fmt);
      flashToast(`Downloaded batch print PDF for ${cards.length} members!`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, "Batch PDF export failed."));
    } finally {
      setExporting(null);
    }
  };

  const toggleBatchItem = (uid: string) => {
    setSelectedForBatch((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllBatch = () => {
    if (selectedForBatch.size === filteredMembers.length) {
      setSelectedForBatch(new Set());
    } else {
      setSelectedForBatch(new Set(filteredMembers.map((m) => m.uid)));
    }
  };

  if (!canAccess) {
    return (
      <div className={styles.page}>
        <div className={`${styles.noticeBanner} ${styles.noticeError}`}>
          Access restricted. Administrator or Member Management permissions required.
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <div style={{ marginBottom: "0.4rem" }}>
            <Link
              href={canManageAllMembers ? "/dashboard/members" : "/dashboard"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: "0.8rem",
                fontWeight: 700,
                color: "#6f665e",
              }}
            >
              <ArrowLeft size={14} /> {canManageAllMembers ? "Back to Members & Access" : "Back to Central Hub"}
            </Link>
          </div>
          <h1 className={styles.title}>Member ID Card Studio</h1>
          <p className={styles.subtitle}>
            Auto-fills member profiles, customizes photos, Blood Group &amp; Start Year (Valid From), updates Smart vCard QR + Code-128 barcodes, and exports print-ready CR80 PDFs.
          </p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={loadingMembers}
            onClick={loadMembers}
          >
            <RefreshCw size={14} /> {loadingMembers ? "Refreshing…" : "Refresh"}
          </button>
          {selectedForBatch.size > 0 && (
            <button
              type="button"
              className={styles.goldBtn}
              disabled={Boolean(exporting)}
              onClick={() => handleBatchExport(pdfFormat)}
            >
              <Layers size={15} />
              {exporting === `batch_${pdfFormat}`
                ? "Generating Batch…"
                : `Batch PDF (${selectedForBatch.size} Selected)`}
            </button>
          )}
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={!draft || Boolean(exporting)}
            onClick={() => handleDownloadSinglePdf(pdfFormat)}
          >
            <Printer size={15} />
            {exporting === pdfFormat ? "Exporting PDF…" : "Download Ready-to-Print PDF"}
          </button>
        </div>
      </div>

      {toast && <div className={`${styles.noticeBanner} ${styles.noticeSuccess}`}>{toast}</div>}
      {error && <div className={`${styles.noticeBanner} ${styles.noticeError}`}>{error}</div>}

      <div className={studioStyles.studioGrid}>
        {/* COLUMN 1: MEMBER ROSTER + BATCH SELECT */}
        <div className={styles.card} style={{ padding: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.7rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, fontSize: "0.9rem" }}>
              <Users size={15} color="#0D7383" /> Members ({filteredMembers.length})
            </div>
            <button
              type="button"
              onClick={toggleSelectAllBatch}
              style={{
                background: "none",
                border: "none",
                color: "#0D7383",
                fontSize: "0.74rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {selectedForBatch.size === filteredMembers.length && filteredMembers.length > 0
                ? "Clear batch"
                : "Select all"}
            </button>
          </div>

          <div style={{ position: "relative", marginBottom: "0.75rem" }}>
            <Search
              size={14}
              style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#8c8277" }}
            />
            <input
              type="text"
              className={styles.input}
              style={{ paddingLeft: "2rem", fontSize: "0.82rem" }}
              placeholder="Search name, ID, role..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.42rem",
              maxHeight: "620px",
              overflowY: "auto",
              paddingRight: 2,
            }}
          >
            {filteredMembers.map((m) => {
              const cardInfo = deriveMemberIdCardData(m);
              const isSelected = m.uid === activeUserDoc?.uid;
              const isBatched = selectedForBatch.has(m.uid);
              return (
                <div
                  key={m.uid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    padding: "0.52rem 0.6rem",
                    borderRadius: 10,
                    border: `1.5px solid ${isSelected ? "#0D7383" : "#e7e0d6"}`,
                    background: isSelected ? "#eef9fb" : "#ffffff",
                    transition: "all 0.14s ease",
                  }}
                >
                  <button
                    type="button"
                    aria-label={`Select ${cardInfo.name} for batch PDF`}
                    onClick={() => toggleBatchItem(m.uid)}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 2,
                      cursor: "pointer",
                      color: isBatched ? "#0D7383" : "#a3988c",
                      display: "flex",
                    }}
                  >
                    {isBatched ? <CheckSquare size={15} /> : <Square size={15} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectMember(m.uid)}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: "left",
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "0.84rem",
                        color: "#1e293b",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {cardInfo.name}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: "0.72rem",
                        color: "#64748b",
                        marginTop: 2,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontWeight: 700,
                          color: "#0D7383",
                        }}
                      >
                        {cardInfo.memberId}
                      </span>
                      <span>· From {cardInfo.validFrom}</span>
                      {cardInfo.bloodGroup && (
                        <span style={{ color: "#b91c1c", fontWeight: 700 }}>· {cardInfo.bloodGroup}</span>
                      )}
                      {cardInfo.photoDataUrl && (
                        <span style={{ color: "#15803d", fontWeight: 700 }}>· Photo ✓</span>
                      )}
                    </div>
                  </button>
                </div>
              );
            })}
            {filteredMembers.length === 0 && (
              <div className={styles.emptyState}>No active members found.</div>
            )}
          </div>
        </div>

        {/* COLUMN 2: LIVE CR80 PREVIEW & EXPORT STUDIO */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className={styles.card} style={{ padding: "1.15rem" }}>
            {draft ? (
              <IdCardCanvasStage card={draft} showPunchGuide={showPunchGuide} />
            ) : (
              <div className={styles.emptyState}>Loading member card preview…</div>
            )}

            <div
              style={{
                marginTop: "1rem",
                paddingTop: "0.95rem",
                borderTop: "1px solid #ece4d9",
                display: "flex",
                flexDirection: "column",
                gap: "0.8rem",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                }}
              >
                <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#27211d" }}>
                  Print Format &amp; Direct Downloads
                </div>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "0.75rem",
                    color: "#5a524b",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={showPunchGuide}
                    onChange={(e) => setShowPunchGuide(e.target.checked)}
                  />
                  Show lanyard punch guide on screen
                </label>
              </div>

              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                {(
                  [
                    ["bleed", 'Print-Press PDF (2.375" × 3.625" + Bleed & Crop Marks)'],
                    ["clean", 'Clean CR80 PDF (2.125" × 3.375")'],
                    ["a4_duplex", "A4 Cut Sheet PDF (Front + Back Side-by-Side)"],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setPdfFormat(fmt)}
                    style={{
                      padding: "0.42rem 0.72rem",
                      borderRadius: 8,
                      border: `1.5px solid ${pdfFormat === fmt ? "#0D7383" : "#dfd7cc"}`,
                      background: pdfFormat === fmt ? "#eef9fb" : "#ffffff",
                      color: pdfFormat === fmt ? "#0B4F5C" : "#4b5563",
                      fontSize: "0.76rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!draft || Boolean(exporting)}
                  onClick={() => handleDownloadSinglePdf(pdfFormat)}
                >
                  <FileText size={14} />
                  {exporting === pdfFormat ? "Building High-Res PDF…" : "Download PDF"}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={!draft || Boolean(exporting)}
                  onClick={() => handleDownloadPng("front", false)}
                >
                  <ImageIcon size={14} /> Front 800 DPI PNG
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={!draft || Boolean(exporting)}
                  onClick={() => handleDownloadPng("back", false)}
                >
                  <ImageIcon size={14} /> Back 800 DPI PNG
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* COLUMN 3: PER-MEMBER CUSTOMIZATION INSPECTOR */}
        <div className={styles.card} style={{ padding: "1.15rem" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.85rem",
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#27211d" }}>
                Customize Card Data
              </div>
              <div style={{ fontSize: "0.74rem", color: "#6f665e" }}>
                {hasUnsaved ? "Unsaved changes ready in preview" : "Synced with member profile"}
              </div>
            </div>
            <button
              type="button"
              className={styles.secondaryBtn}
              style={{ padding: "0.35rem 0.65rem", fontSize: "0.74rem" }}
              onClick={handleResetDefaults}
              disabled={!draft}
              title="Revert card overrides back to automatic profile defaults"
            >
              <RotateCcw size={13} /> Defaults
            </button>
          </div>

          {draft && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.78rem" }}>
              {/* Portrait Upload & Crop Box */}
              <div
                style={{
                  border: "1px dashed #cbd5e1",
                  borderRadius: 12,
                  padding: "0.75rem",
                  background: "#f8fafc",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                  <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "#1e293b" }}>
                    Portrait Photo (Front &amp; Back Circle)
                  </span>
                  {draft.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeUserDoc) return;
                        setDraftState({
                          uid: activeUserDoc.uid,
                          data: { ...draft, photoDataUrl: "" },
                        });
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        background: "none",
                        border: "none",
                        color: "#b91c1c",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "0.45rem 0.85rem",
                    borderRadius: 8,
                    background: "#0D7383",
                    color: "#ffffff",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <Upload size={14} /> {draft.photoDataUrl ? "Replace Photo" : "Upload Member Photo"}
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  />
                </label>

                {draft.photoDataUrl && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem", marginTop: "0.65rem" }}>
                    <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475569" }}>
                      Zoom ({draft.photoZoom.toFixed(2)}x)
                      <input
                        type="range"
                        min={1}
                        max={1.8}
                        step={0.05}
                        value={draft.photoZoom}
                        onChange={(e) => updateField("photoZoom", Number(e.target.value))}
                        style={{ width: "100%" }}
                      />
                    </label>
                    <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475569" }}>
                      Vertical Focus ({draft.photoOffsetY}%)
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={2}
                        value={draft.photoOffsetY}
                        onChange={(e) => updateField("photoOffsetY", Number(e.target.value))}
                        style={{ width: "100%" }}
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Member ID</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.memberId}
                    onChange={(e) => updateField("memberId", e.target.value.toUpperCase())}
                    placeholder="RB-001"
                  />
                </div>
                <div>
                  <label className={styles.label}>Valid From (Start Date)</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.validFrom}
                    onChange={(e) => updateField("validFrom", e.target.value)}
                    placeholder="2025"
                  />
                </div>
              </div>

              <div>
                <label className={styles.label}>Full Name (Front &amp; Back)</label>
                <input
                  type="text"
                  className={styles.input}
                  value={draft.name}
                  onChange={(e) => updateField("name", e.target.value)}
                />
              </div>

              <div>
                <label className={styles.label}>Role Title</label>
                <input
                  type="text"
                  className={styles.input}
                  value={draft.role}
                  onChange={(e) => updateField("role", e.target.value)}
                />
              </div>

              <div>
                <label className={styles.label}>Discipline / Specialization</label>
                <input
                  type="text"
                  className={styles.input}
                  value={draft.discipline}
                  onChange={(e) => updateField("discipline", e.target.value)}
                />
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Blood Group</label>
                  <select
                    className={styles.select}
                    value={draft.bloodGroup}
                    onChange={(e) => updateField("bloodGroup", e.target.value)}
                  >
                    <option value="">Not Set</option>
                    {BLOOD_GROUP_OPTIONS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                    {draft.bloodGroup &&
                      !(BLOOD_GROUP_OPTIONS as readonly string[]).includes(draft.bloodGroup) && (
                        <option value={draft.bloodGroup}>{draft.bloodGroup}</option>
                      )}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Credential Code</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.credentialCode}
                    onChange={(e) => updateField("credentialCode", e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className={styles.label}>Division</label>
                <input
                  type="text"
                  className={styles.input}
                  value={draft.division}
                  onChange={(e) => updateField("division", e.target.value)}
                />
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Authorization</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.authorization}
                    onChange={(e) => updateField("authorization", e.target.value)}
                  />
                </div>
                <div>
                  <label className={styles.label}>Pass Tag (Front)</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.badgeTag}
                    onChange={(e) => updateField("badgeTag", e.target.value)}
                  />
                </div>
              </div>

              <div className={styles.fieldGrid2}>
                <div>
                  <label className={styles.label}>Phone (QR + Card Back)</label>
                  <input
                    type="text"
                    className={styles.input}
                    value={draft.phone}
                    onChange={(e) => updateField("phone", e.target.value)}
                  />
                </div>
                <div>
                  <label className={styles.label}>Email (QR + Card Back)</label>
                  <input
                    type="email"
                    className={styles.input}
                    value={draft.email}
                    onChange={(e) => updateField("email", e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className={styles.label}>Address / Return Lab</label>
                <input
                  type="text"
                  className={styles.input}
                  value={draft.address}
                  onChange={(e) => updateField("address", e.target.value)}
                />
              </div>

              <div style={{ display: "flex", gap: "0.55rem", marginTop: "0.35rem" }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ flex: 1, background: "#0D7383", borderColor: "#0B5E6D" }}
                  disabled={saving}
                  onClick={handleSaveToMember}
                >
                  {saving ? (
                    "Saving…"
                  ) : hasUnsaved ? (
                    <>
                      <Save size={14} /> Save to Member Profile
                    </>
                  ) : (
                    <>
                      <Check size={14} /> Saved on Profile
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className={styles.goldBtn}
                  disabled={Boolean(exporting)}
                  onClick={() => handleDownloadSinglePdf(pdfFormat)}
                  title="Download Print-Ready PDF"
                >
                  <Download size={14} /> Print PDF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function MemberIdStudioPage() {
  return (
    <Suspense fallback={<div style={{ padding: "2rem" }}>Loading Member ID Studio…</div>}>
      <MemberIdStudioInner />
    </Suspense>
  );
}
