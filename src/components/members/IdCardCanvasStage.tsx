"use client";

import { useEffect, useRef, useState } from "react";
import {
  drawMemberIdCardToCanvas,
  CR80_LOGICAL_W,
  CR80_LOGICAL_H,
} from "@/lib/memberIdCardGenerator";
import type { MemberIdCardData } from "@/lib/memberIdCardTypes";
import { RotateCw } from "lucide-react";

interface IdCardCanvasStageProps {
  card: MemberIdCardData;
  showPunchGuide?: boolean;
  compact?: boolean;
}

export function IdCardCanvasStage({
  card,
  showPunchGuide = true,
  compact = false,
}: IdCardCanvasStageProps) {
  const frontCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flipFrontRef = useRef<HTMLCanvasElement | null>(null);
  const flipBackRef = useRef<HTMLCanvasElement | null>(null);

  const [viewMode, setViewMode] = useState<"both" | "flip">("both");
  const [isFlipped, setIsFlipped] = useState(false);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setRendering(true);
      try {
        const targets: Array<[HTMLCanvasElement | null, "front" | "back"]> = [
          [frontCanvasRef.current, "front"],
          [backCanvasRef.current, "back"],
          [flipFrontRef.current, "front"],
          [flipBackRef.current, "back"],
        ];
        await Promise.all(
          targets.map(([canvas, side]) =>
            canvas && !cancelled
              ? drawMemberIdCardToCanvas(canvas, card, side, {
                  bleed: false,
                  scale: compact ? 1.15 : 1.5,
                })
              : Promise.resolve()
          )
        );
      } finally {
        if (!cancelled) setRendering(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [card, compact]);

  const cardWidthClass = compact ? 210 : 272;

  const renderSlot = (side: "front" | "back", refObj: React.RefObject<HTMLCanvasElement | null>) => (
    <div style={{ width: cardWidthClass, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: `${CR80_LOGICAL_W} / ${CR80_LOGICAL_H}`,
          borderRadius: 16,
          overflow: "hidden",
          boxShadow: "0 20px 44px rgba(8, 28, 34, 0.24), 0 4px 12px rgba(8, 28, 34, 0.14)",
          background: "#EAEEF2",
          border: "1px solid rgba(15, 23, 42, 0.08)",
        }}
      >
        {showPunchGuide && (
          <div
            title="Die-cut lanyard slot guide (visual preview only — omitted in print export)"
            style={{
              position: "absolute",
              top: "2.2%",
              left: "50%",
              transform: "translateX(-50%)",
              width: "16.5%",
              height: "2.2%",
              borderRadius: 999,
              background: "linear-gradient(180deg, #4b5563 0%, #6b7280 100%)",
              boxShadow: "0 2px 5px rgba(0, 0, 0, 0.4) inset, 0 1px 0 rgba(255, 255, 255, 0.5)",
              zIndex: 5,
              pointerEvents: "none",
            }}
          />
        )}
        <canvas
          ref={refObj}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
          }}
        />
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: "0.74rem",
          fontWeight: 700,
          letterSpacing: "0.08em",
          color: "#6f665e",
          textTransform: "uppercase",
        }}
      >
        <span>{side === "front" ? "01 · Front Pass" : "02 · Back Specs & QR"}</span>
        <span style={{ fontFamily: "var(--font-mono)", color: "#0D7383" }}>{card.memberId}</span>
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.5rem",
        }}
      >
        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#5a524b" }}>
          CR80 Portrait Preview · 800 DPI Export Engine{" "}
          {rendering && <span style={{ color: "#0D7383", marginLeft: 6 }}>(Updating…)</span>}
        </div>
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <button
            type="button"
            onClick={() => setViewMode("both")}
            style={{
              padding: "0.34rem 0.72rem",
              borderRadius: 8,
              border: `1px solid ${viewMode === "both" ? "#0D7383" : "#dfd7cc"}`,
              background: viewMode === "both" ? "#0D7383" : "#ffffff",
              color: viewMode === "both" ? "#ffffff" : "#27211d",
              fontSize: "0.76rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Side-by-Side
          </button>
          <button
            type="button"
            onClick={() => setViewMode("flip")}
            style={{
              padding: "0.34rem 0.72rem",
              borderRadius: 8,
              border: `1px solid ${viewMode === "flip" ? "#0D7383" : "#dfd7cc"}`,
              background: viewMode === "flip" ? "#0D7383" : "#ffffff",
              color: viewMode === "flip" ? "#ffffff" : "#27211d",
              fontSize: "0.76rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            3D Flip
          </button>
          {viewMode === "flip" && (
            <button
              type="button"
              onClick={() => setIsFlipped((v) => !v)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "0.34rem 0.72rem",
                borderRadius: 8,
                border: "1px solid #dfd7cc",
                background: "#faf6f0",
                color: "#27211d",
                fontSize: "0.76rem",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <RotateCw size={12} /> Flip
            </button>
          )}
        </div>
      </div>

      {/* Side-by-side grid (always mounted so refs remain live) */}
      <div
        style={{
          display: viewMode === "both" ? "flex" : "none",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "1.4rem",
          padding: compact ? "0.85rem" : "1.25rem",
          borderRadius: 16,
          background: "linear-gradient(145deg, #4b555d 0%, #374048 100%)",
          border: "1px solid #303840",
        }}
      >
        {renderSlot("front", frontCanvasRef)}
        {renderSlot("back", backCanvasRef)}
      </div>

      {/* Interactive 3D flip stage */}
      <div
        style={{
          display: viewMode === "flip" ? "flex" : "none",
          flexDirection: "column",
          alignItems: "center",
          gap: "0.7rem",
          padding: "1.35rem",
          borderRadius: 16,
          background: "linear-gradient(145deg, #4b555d 0%, #374048 100%)",
          border: "1px solid #303840",
        }}
      >
        <div
          style={{
            width: compact ? 235 : 292,
            maxWidth: "100%",
            perspective: "1400px",
          }}
        >
          <div
            onClick={() => setIsFlipped((v) => !v)}
            title="Click to flip between Front and Back"
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: `${CR80_LOGICAL_W} / ${CR80_LOGICAL_H}`,
              transformStyle: "preserve-3d",
              transition: "transform 0.7s cubic-bezier(0.22, 1, 0.36, 1)",
              transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
              cursor: "pointer",
            }}
          >
            <div
              style={{
                position: "absolute",
                inset: 0,
                backfaceVisibility: "hidden",
                borderRadius: 16,
                overflow: "hidden",
                boxShadow: "0 22px 46px rgba(0, 0, 0, 0.36)",
              }}
            >
              {showPunchGuide && (
                <div
                  style={{
                    position: "absolute",
                    top: "2.2%",
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "16.5%",
                    height: "2.2%",
                    borderRadius: 999,
                    background: "linear-gradient(180deg, #4b5563 0%, #6b7280 100%)",
                    zIndex: 5,
                  }}
                />
              )}
              <canvas ref={flipFrontRef} style={{ width: "100%", height: "100%", display: "block" }} />
            </div>
            <div
              style={{
                position: "absolute",
                inset: 0,
                backfaceVisibility: "hidden",
                transform: "rotateY(180deg)",
                borderRadius: 16,
                overflow: "hidden",
                boxShadow: "0 22px 46px rgba(0, 0, 0, 0.36)",
              }}
            >
              {showPunchGuide && (
                <div
                  style={{
                    position: "absolute",
                    top: "2.2%",
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: "16.5%",
                    height: "2.2%",
                    borderRadius: 999,
                    background: "linear-gradient(180deg, #4b5563 0%, #6b7280 100%)",
                    zIndex: 5,
                  }}
                />
              )}
              <canvas ref={flipBackRef} style={{ width: "100%", height: "100%", display: "block" }} />
            </div>
          </div>
        </div>
        <div style={{ fontSize: "0.75rem", color: "#d5dfe6" }}>
          Showing <strong>{isFlipped ? "Back (Specs, vCard QR & Barcode)" : "Front Pass"}</strong> — click card to flip
        </div>
      </div>
    </div>
  );
}
