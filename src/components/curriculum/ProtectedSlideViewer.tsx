"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { CurriculumClass } from "@/lib/curriculumData";
import {
  SlideQuestion,
  deleteSlideQuestion,
  markSlideViewed,
  submitSlideQuestion,
  subscribeQuestionsForClass,
} from "@/lib/curriculumQuestions";
import { useAuth } from "@/context/AuthContext";
import styles from "./protectedSlideViewer.module.css";

const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;
const ZOOM_STEP = 0.25;

interface ProtectedSlideViewerProps {
  classData: CurriculumClass;
  initialSlide?: number;
  viewedSlides?: number[];
  onClose: () => void;
}

export function ProtectedSlideViewer({
  classData,
  initialSlide = 1,
  viewedSlides = [],
  onClose,
}: ProtectedSlideViewerProps) {
  const { user, userData, role } = useAuth();
  const isAdmin = role === "admin";

  const clampedInitial = Math.min(Math.max(1, initialSlide), Math.max(1, classData.slideCount));
  const [currentSlide, setCurrentSlide] = useState<number>(clampedInitial);
  const [loadingSlide, setLoadingSlide] = useState<boolean>(true);
  const [slideError, setSlideError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Per-slide Q&A panel state
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [filterScope, setFilterScope] = useState<"this_slide" | "all_slides">("this_slide");
  const [questionDraft, setQuestionDraft] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitNotice, setSubmitNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [classQuestions, setClassQuestions] = useState<SlideQuestion[]>([]);
  const [localViewed, setLocalViewed] = useState<Set<number>>(() => new Set(viewedSlides));

  // Zoom & Pan state for reading small slide diagrams/code clearly
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [animateTransform, setAnimateTransform] = useState<boolean>(false);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const canvasShellRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bitmapCacheRef = useRef<Map<number, ImageBitmap>>(new Map());
  const zoomRef = useRef<number>(1);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
  } | null>(null);
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);

  const clampPan = useCallback((x: number, y: number, targetZoom: number) => {
    if (targetZoom <= 1.001) return { x: 0, y: 0 };
    const shell = canvasShellRef.current;
    if (!shell) return { x: 0, y: 0 };
    const rect = shell.getBoundingClientRect();
    const maxX = Math.max(0, (rect.width * (targetZoom - 1)) / 2);
    const maxY = Math.max(0, (rect.height * (targetZoom - 1)) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number, smooth = false) => {
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(3))));
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;

      let nextPan = { x: 0, y: 0 };
      if (nextZoom > 1.001) {
        const shell = canvasShellRef.current;
        if (shell && clientX !== undefined && clientY !== undefined) {
          const rect = shell.getBoundingClientRect();
          const mx = clientX - (rect.left + rect.width / 2);
          const my = clientY - (rect.top + rect.height / 2);
          const ratio = nextZoom / prevZoom;
          const rawX = mx - (mx - prevPan.x) * ratio;
          const rawY = my - (my - prevPan.y) * ratio;
          nextPan = clampPan(rawX, rawY, nextZoom);
        } else {
          const ratio = nextZoom / prevZoom;
          nextPan = clampPan(prevPan.x * ratio, prevPan.y * ratio, nextZoom);
        }
      }

      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setAnimateTransform(smooth);
      setZoom(nextZoom);
      setPan(nextPan);
    },
    [clampPan]
  );

  const resetZoom = useCallback(() => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    dragRef.current = null;
    setIsPanning(false);
    setAnimateTransform(true);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const currentSlideTitle =
    classData.slideTitles[currentSlide - 1] || `${classData.code} — Slide ${String(currentSlide).padStart(2, "0")}`;

  // Fetch slide via protected endpoint and decode directly into memory ImageBitmap (no downloadable URL exposed)
  const fetchSlideBitmap = useCallback(
    async (slideNum: number): Promise<ImageBitmap> => {
      const cached = bitmapCacheRef.current.get(slideNum);
      if (cached) return cached;

      const url = `/api/curriculum/slide/${classData.courseId}/${classData.classSlug}/${slideNum}`;
      const res = await fetch(url, {
        method: "GET",
        headers: { "X-RoboBee-Viewer": "1" },
        cache: "force-cache",
      });
      if (!res.ok) {
        throw new Error(`Slide ${slideNum} could not be loaded (${res.status}).`);
      }
      const blob = await res.blob();
      const bitmap = await createImageBitmap(blob);
      bitmapCacheRef.current.set(slideNum, bitmap);
      return bitmap;
    },
    [classData.courseId, classData.classSlug]
  );

  // Paint active slide onto protected <canvas> + preload next slide
  useEffect(() => {
    let cancelled = false;
    setLoadingSlide(true);
    setSlideError(null);

    fetchSlideBitmap(currentSlide)
      .then((bitmap) => {
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = 1600;
          canvas.height = 900;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, 1600, 900);
            ctx.drawImage(bitmap, 0, 0, 1600, 900);

            // Subtle non-intrusive member view-only stamp along top-right margin
            const stamp = `ROBOBEE VIEW-ONLY • ${user?.email || "MEMBER"}`;
            ctx.save();
            ctx.font = "600 13px sans-serif";
            ctx.fillStyle = "rgba(24, 24, 27, 0.16)";
            ctx.textAlign = "right";
            ctx.fillText(stamp, 1574, 888);
            ctx.restore();
          }
        }
        setLoadingSlide(false);

        // Mark slide viewed in local state & Firestore
        setLocalViewed((prev) => {
          const next = new Set(prev);
          next.add(currentSlide);
          return next;
        });
        if (user?.uid) {
          markSlideViewed(user.uid, classData.id, currentSlide);
        }

        // Preload adjacent slide for instant arrow stepping
        if (currentSlide < classData.slideCount) {
          fetchSlideBitmap(currentSlide + 1).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSlideError(err?.message || "Unable to display this slide.");
          setLoadingSlide(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentSlide, classData.id, classData.slideCount, fetchSlideBitmap, user?.uid, user?.email]);

  // Reset zoom/pan cleanly when stepping to another slide
  useEffect(() => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    dragRef.current = null;
    pinchRef.current = null;
    setIsPanning(false);
    setAnimateTransform(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [currentSlide]);

  // Smooth scroll-wheel zoom centered under the cursor (bound strictly to the slide stage)
  useEffect(() => {
    const shell = canvasShellRef.current;
    if (!shell) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rawFactor = Math.exp(-e.deltaY * 0.0018);
      const factor = Math.min(1.35, Math.max(0.75, rawFactor));
      const targetZoom = zoomRef.current * factor;
      applyZoomAtPoint(targetZoom, e.clientX, e.clientY, false);
    };

    shell.addEventListener("wheel", handleWheel, { passive: false });
    return () => shell.removeEventListener("wheel", handleWheel);
  }, [applyZoomAtPoint]);

  // Keep pan clamped cleanly on viewport/fullscreen resize
  useEffect(() => {
    const handleResize = () => {
      if (zoomRef.current <= 1.001) return;
      const clamped = clampPan(panRef.current.x, panRef.current.y, zoomRef.current);
      panRef.current = clamped;
      setPan(clamped);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [clampPan]);

  // Clean up decoded bitmaps on unmount
  useEffect(() => {
    const cache = bitmapCacheRef.current;
    return () => {
      cache.forEach((bmp) => bmp.close?.());
      cache.clear();
    };
  }, []);

  // Subscribe to student's (or admin's) questions for this class
  useEffect(() => {
    if (!user?.uid) return;
    const unsub = subscribeQuestionsForClass(
      classData.id,
      user.uid,
      isAdmin,
      (items) => setClassQuestions(items)
    );
    return () => unsub();
  }, [classData.id, user?.uid, isAdmin]);

  // Keyboard navigation + block Ctrl+S / Ctrl+P save & print shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT");

      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "p")) {
        e.preventDefault();
        return;
      }
      if (isTyping) return;

      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        setCurrentSlide((s) => Math.min(classData.slideCount, s + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentSlide((s) => Math.max(1, s - 1));
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        applyZoomAtPoint(zoomRef.current + ZOOM_STEP, undefined, undefined, true);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        applyZoomAtPoint(zoomRef.current - ZOOM_STEP, undefined, undefined, true);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      } else if (e.key === "Escape") {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [classData.slideCount, onClose, applyZoomAtPoint, resetZoom]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!overlayRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      overlayRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  const slidesWithQuestions = useMemo(() => {
    const set = new Set<number>();
    classQuestions.forEach((q) => set.add(q.slideNumber));
    return set;
  }, [classQuestions]);

  const questionsOnCurrentSlide = useMemo(
    () => classQuestions.filter((q) => q.slideNumber === currentSlide),
    [classQuestions, currentSlide]
  );

  const visibleQuestions =
    filterScope === "this_slide" ? questionsOnCurrentSlide : classQuestions;

  const handleAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    setSubmitNotice(null);
    setSubmitting(true);
    try {
      await submitSlideQuestion({
        courseId: classData.courseId,
        monthNumber: classData.monthNumber,
        classId: classData.id,
        classNumber: classData.classNumber,
        classTitle: classData.title,
        slideNumber: currentSlide,
        slideTitle: currentSlideTitle,
        question: questionDraft,
        studentUid: user.uid,
        studentName: userData?.name || user.displayName || user.email?.split("@")[0] || "Student",
        studentEmail: user.email || "",
      });
      setQuestionDraft("");
      setSubmitNotice({
        type: "ok",
        text: `Noted for Slide ${String(currentSlide).padStart(2, "0")}! Your mentor will solve this in the next class.`,
      });
    } catch (err: any) {
      setSubmitNotice({
        type: "err",
        text: err?.message || "Could not submit your question right now.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={overlayRef}
      className={styles.overlay}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Top Study Bar */}
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          <button type="button" onClick={onClose} className={styles.backBtn}>
            <ArrowLeft size={16} />
            <span>Back to Pathway</span>
          </button>
          <div className={styles.deckMeta}>
            <div className={styles.deckKicker}>
              <span>Month {classData.monthNumber}</span>
              <span>•</span>
              <span>{classData.code}</span>
              <span>•</span>
              <span>
                Slide {String(currentSlide).padStart(2, "0")} of {String(classData.slideCount).padStart(2, "0")}
              </span>
            </div>
            <div className={styles.deckTitle}>{currentSlideTitle}</div>
          </div>
        </div>

        <div className={styles.topRight}>
          <span className={styles.viewOnlyBadge} title="View-only study mode (downloading & editing disabled)">
            <Lock size={12} />
            <span>View-Only Slides</span>
          </span>

          <div className={styles.zoomControls} role="group" aria-label="Slide zoom controls">
            <button
              type="button"
              onClick={() => applyZoomAtPoint(zoomRef.current - ZOOM_STEP, undefined, undefined, true)}
              className={styles.zoomBtn}
              disabled={zoom <= MIN_ZOOM}
              title="Zoom out (-)"
              aria-label="Zoom out"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              className={styles.zoomReadoutBtn}
              disabled={zoom <= MIN_ZOOM}
              title="Reset zoom to 100% (0)"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => applyZoomAtPoint(zoomRef.current + ZOOM_STEP, undefined, undefined, true)}
              className={styles.zoomBtn}
              disabled={zoom >= MAX_ZOOM}
              title="Zoom in (+)"
              aria-label="Zoom in"
            >
              <ZoomIn size={15} />
            </button>
            {zoom > 1.01 && (
              <button
                type="button"
                onClick={resetZoom}
                className={styles.zoomBtn}
                title="Reset view (0)"
                aria-label="Reset zoom"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen((prev) => !prev);
              setSubmitNotice(null);
            }}
            className={`${styles.actionBtn} ${drawerOpen ? styles.actionBtnActive : styles.actionBtnPrimary}`}
          >
            <HelpCircle size={16} />
            <span>Ask Question (Slide {String(currentSlide).padStart(2, "0")})</span>
            {questionsOnCurrentSlide.length > 0 && (
              <span className={styles.qCountBadge}>{questionsOnCurrentSlide.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className={styles.actionBtn}
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Presentation Mode"}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>

      {/* Main Stage + Per-Slide Question Drawer */}
      <div className={styles.workspace}>
        <div className={styles.stageArea}>
          <button
            type="button"
            className={`${styles.navArrow} ${styles.navPrev}`}
            onClick={() => setCurrentSlide((s) => Math.max(1, s - 1))}
            disabled={currentSlide <= 1}
            aria-label="Previous slide"
          >
            <ChevronLeft size={24} />
          </button>

          <div
            ref={canvasShellRef}
            className={styles.canvasShell}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                dragRef.current = null;
                setIsPanning(false);
                pinchRef.current = { startDist: Math.hypot(dx, dy) || 1, startZoom: zoomRef.current };
              }
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && pinchRef.current) {
                e.preventDefault();
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const dist = Math.hypot(dx, dy) || 1;
                const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
                const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
                const nextZoom = pinchRef.current.startZoom * (dist / pinchRef.current.startDist);
                applyZoomAtPoint(nextZoom, midX, midY, false);
              }
            }}
            onTouchEnd={(e) => {
              if (e.touches.length < 2) {
                pinchRef.current = null;
              }
            }}
          >
            <div
              className={`${styles.canvasViewport} ${animateTransform ? styles.canvasViewportSmooth : ""}`}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
            >
              <canvas ref={canvasRef} className={styles.slideCanvas} />
            </div>
            {/* Transparent interaction shield prevents right-click/save-as & handles zoom/pan */}
            <div
              className={`${styles.shieldLayer} ${
                zoom > 1.01
                  ? isPanning
                    ? styles.shieldGrabbing
                    : styles.shieldGrab
                  : styles.shieldZoomIn
              }`}
              onContextMenu={(e) => e.preventDefault()}
              onDoubleClick={(e) => {
                if (zoomRef.current > 1.05) {
                  resetZoom();
                } else {
                  applyZoomAtPoint(2.25, e.clientX, e.clientY, true);
                }
              }}
              onPointerDown={(e) => {
                if (pinchRef.current) return;
                if (zoomRef.current <= 1.01) return;
                if (e.button !== 0 && e.pointerType === "mouse") return;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                dragRef.current = {
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  originPanX: panRef.current.x,
                  originPanY: panRef.current.y,
                };
                setAnimateTransform(false);
                setIsPanning(true);
              }}
              onPointerMove={(e) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== e.pointerId || pinchRef.current) return;
                const dx = e.clientX - drag.startX;
                const dy = e.clientY - drag.startY;
                const clamped = clampPan(drag.originPanX + dx, drag.originPanY + dy, zoomRef.current);
                panRef.current = clamped;
                setPan(clamped);
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.pointerId === e.pointerId) {
                  dragRef.current = null;
                  setIsPanning(false);
                }
              }}
              onPointerCancel={(e) => {
                if (dragRef.current?.pointerId === e.pointerId) {
                  dragRef.current = null;
                  setIsPanning(false);
                }
              }}
            />
            {loadingSlide && (
              <div className={styles.loadingCover}>
                <Loader2 size={28} style={{ animation: "spin 1s linear infinite" }} />
                <span>Loading Slide {String(currentSlide).padStart(2, "0")}…</span>
              </div>
            )}
            {slideError && (
              <div className={styles.loadingCover}>
                <span>{slideError}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`${styles.navArrow} ${styles.navNext}`}
            onClick={() => setCurrentSlide((s) => Math.min(classData.slideCount, s + 1))}
            disabled={currentSlide >= classData.slideCount}
            aria-label="Next slide"
          >
            <ChevronRight size={24} />
          </button>
        </div>

        {/* Slide-Specific Student Question Drawer */}
        {drawerOpen && (
          <aside className={styles.questionDrawer} aria-label="Ask a Question on this Slide">
            <div className={styles.drawerHeader}>
              <div>
                <h3>
                  <HelpCircle size={17} />
                  <span>Ask Mentor About This Slide</span>
                </h3>
                <p>Confused by a wire, pin, or block here? Note your question — your mentor will solve it in the next class!</p>
              </div>
              <button
                type="button"
                className={styles.drawerCloseBtn}
                onClick={() => setDrawerOpen(false)}
                aria-label="Close question panel"
              >
                <X size={16} />
              </button>
            </div>

            <div className={styles.drawerSlideContext}>
              <strong>Tagged Automatically To:</strong>
              {classData.code} • Slide {String(currentSlide).padStart(2, "0")}: {currentSlideTitle}
            </div>

            <form className={styles.questionForm} onSubmit={handleAskSubmit}>
              <textarea
                className={styles.questionTextarea}
                value={questionDraft}
                onChange={(e) => setQuestionDraft(e.target.value)}
                placeholder={`Write your question about Slide ${String(currentSlide).padStart(2, "0")} here...`}
                maxLength={1500}
                required
              />
              {submitNotice && (
                <div
                  className={`${styles.feedbackBanner} ${
                    submitNotice.type === "ok" ? styles.feedbackSuccess : styles.feedbackError
                  }`}
                >
                  {submitNotice.type === "ok" && <CheckCircle2 size={15} />}
                  <span>{submitNotice.text}</span>
                </div>
              )}
              <button
                type="submit"
                className={styles.submitQuestionBtn}
                disabled={submitting || questionDraft.trim().length < 3}
              >
                <Send size={15} />
                <span>{submitting ? "Saving Question…" : "Save Question for Next Class"}</span>
              </button>
            </form>

            <div className={styles.drawerFilterTabs}>
              <button
                type="button"
                className={`${styles.filterTab} ${filterScope === "this_slide" ? styles.filterTabActive : ""}`}
                onClick={() => setFilterScope("this_slide")}
              >
                Slide {String(currentSlide).padStart(2, "0")} ({questionsOnCurrentSlide.length})
              </button>
              <button
                type="button"
                className={`${styles.filterTab} ${filterScope === "all_slides" ? styles.filterTabActive : ""}`}
                onClick={() => setFilterScope("all_slides")}
              >
                All {classData.code} ({classQuestions.length})
              </button>
            </div>

            <div className={styles.questionList}>
              {visibleQuestions.length === 0 ? (
                <div className={styles.emptyQuestions}>
                  No questions saved on{" "}
                  {filterScope === "this_slide" ? `Slide ${String(currentSlide).padStart(2, "0")}` : classData.code} yet.
                  <br />
                  Type any doubt above and it goes straight to your mentor’s next-class list!
                </div>
              ) : (
                visibleQuestions.map((q) => (
                  <div key={q.id} className={styles.questionCard}>
                    <div className={styles.questionCardTop}>
                      <button
                        type="button"
                        className={styles.slideJumpChip}
                        onClick={() => setCurrentSlide(q.slideNumber)}
                        title="Jump to this slide"
                      >
                        Slide {String(q.slideNumber).padStart(2, "0")}
                      </button>
                      <span className={q.status === "solved" ? styles.statusSolved : styles.statusOpen}>
                        {q.status === "solved" ? "Solved by Mentor ✓" : "Queued for Next Class"}
                      </span>
                    </div>
                    <p className={styles.questionText}>{q.question}</p>
                    {q.mentorReply && (
                      <div className={styles.mentorReplyBox}>
                        <strong>Mentor Answer ({q.solvedBy || "Mahir Rahman"}):</strong>
                        {q.mentorReply}
                      </div>
                    )}
                    <div className={styles.questionFoot}>
                      <span>{isAdmin ? q.studentName : "Your Note"}</span>
                      {(isAdmin || (q.studentUid === user?.uid && q.status === "open")) && (
                        <button
                          type="button"
                          className={styles.deleteBtn}
                          onClick={() => deleteSlideQuestion(q.id)}
                          title="Delete question"
                        >
                          <Trash2 size={13} style={{ display: "inline", verticalAlign: "middle" }} /> Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Page-by-Page Scrubber */}
      <footer className={styles.bottomBar}>
        <div className={styles.slideNumbers} role="tablist" aria-label="Slide Navigator">
          {Array.from({ length: classData.slideCount }, (_, idx) => idx + 1).map((num) => {
            const isActive = num === currentSlide;
            const isViewed = localViewed.has(num);
            const hasQ = slidesWithQuestions.has(num);
            return (
              <button
                key={num}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setCurrentSlide(num)}
                className={`${styles.slideDotBtn} ${isActive ? styles.slideDotActive : ""} ${
                  isViewed ? styles.slideDotViewed : ""
                }`}
                title={classData.slideTitles[num - 1] || `Slide ${num}`}
              >
                {String(num).padStart(2, "0")}
                {hasQ && <span className={styles.slideDotQuestionFlag} title="You have a question on this slide" />}
              </button>
            );
          })}
        </div>

        <div className={styles.bottomMeta}>
          <span>Scroll to zoom · Drag when zoomed · ← / → keys</span>
          <span className={styles.bottomCounter}>
            {String(currentSlide).padStart(2, "0")} / {String(classData.slideCount).padStart(2, "0")}
          </span>
        </div>
      </footer>
    </div>
  );
}
