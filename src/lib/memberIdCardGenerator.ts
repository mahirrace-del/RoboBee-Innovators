"use client";

import jsPDF from "jspdf";
import { encodeCode128, encodeQrMatrix } from "@/lib/memberIdCardCodes";
import {
  buildMemberVCardString,
  type MemberIdCardData,
} from "@/lib/memberIdCardTypes";

export const CR80_LOGICAL_W = 850;
export const CR80_LOGICAL_H = 1350;
export const BLEED_MARGIN = 50; // 0.125 in on 400dpi base
export const BLEED_LOGICAL_W = 950;
export const BLEED_LOGICAL_H = 1450;

export type IdCardPdfFormat = "bleed" | "clean" | "a4_duplex";

let fontLoadPromise: Promise<void> | null = null;

/**
 * Loads our bundled local .woff2 card fonts once per session so Canvas 2D renders
 * with exact TT Norms Pro & JetBrains Mono typography across preview and PDF exports.
 */
export function ensureIdCardFontsLoaded(): Promise<void> {
  if (typeof window === "undefined" || typeof FontFace === "undefined") {
    return Promise.resolve();
  }
  if (!fontLoadPromise) {
    const specs: Array<[string, string, string]> = [
      ["TT Norms Pro", "/fonts/TT_Norms_Pro_Normal.woff2", "400"],
      ["TT Norms Pro", "/fonts/TT_Norms_Pro_Medium.woff2", "500"],
      ["TT Norms Pro", "/fonts/TT_Norms_Pro_Bold.woff2", "700"],
      ["JetBrains Mono", "/fonts/JetBrainsMono-400.woff2", "400"],
      ["JetBrains Mono", "/fonts/JetBrainsMono-700.woff2", "700"],
    ];
    fontLoadPromise = Promise.all(
      specs.map(async ([family, url, weight]) => {
        try {
          const ff = new FontFace(family, `url(${url}) format("woff2")`, {
            weight,
            style: "normal",
          });
          const loaded = await ff.load();
          document.fonts.add(loaded);
        } catch {
          // Graceful fallback to system sans/mono if blocked
        }
      })
    ).then(async () => {
      try {
        await document.fonts.ready;
      } catch {
        // ignore
      }
    });
  }
  return fontLoadPromise;
}

/**
 * Resizes and compresses a selected portrait image client-side into a crisp square-friendly
 * 800px max JPEG data URL (~80-140 KB) safe for Firestore persistence & zero-CORS canvas export.
 */
export async function compressPortraitPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please upload a JPEG, PNG, or WebP portrait image.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image file."));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxSide = 760;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context unavailable."));
          return;
        }
        ctx.fillStyle = "#F4F7F9";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.88));
      };
      img.src = String(ev.target?.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// ---------------------------------------------------------------------------
// Canvas Vector Primitives
// ---------------------------------------------------------------------------
function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number]
): void {
  const [tl, tr, br, bl] = typeof r === "number" ? [r, r, r, r] : r;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacingPx = 0,
  align: CanvasTextAlign = "left"
): void {
  if (!letterSpacingPx || text.length <= 1) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW =
    widths.reduce((a, b) => a + b, 0) + letterSpacingPx * (chars.length - 1);

  let cursorX = x;
  if (align === "center") cursorX = x - totalW / 2;
  else if (align === "right" || align === "end") cursorX = x - totalW;

  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursorX, y);
    cursorX += widths[i] + letterSpacingPx;
  }
}

function measureTrackedWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacingPx = 0
): number {
  if (!text) return 0;
  if (!letterSpacingPx) return ctx.measureText(text).width;
  const chars = Array.from(text);
  let total = letterSpacingPx * Math.max(0, chars.length - 1);
  for (const ch of chars) total += ctx.measureText(ch).width;
  return total;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontWeight: number,
  fontFamily: string,
  maxSize: number,
  minSize: number,
  maxWidth: number,
  letterSpacingRatio = 0
): number {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px "${fontFamily}", system-ui, sans-serif`;
    if (measureTrackedWidth(ctx, text, size * letterSpacingRatio) <= maxWidth) {
      return size;
    }
    size -= 0.8;
  }
  return minSize;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  // Append remainder to last line if truncated early
  if (lines.length > maxLines) lines.length = maxLines;
  return lines;
}

function drawCoverPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  offsetY = 20
): void {
  const scale = Math.max(dw / img.width, dh / img.height) * Math.max(1, zoom);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = Math.max(0, (img.width - sw) * 0.5);
  const focusFrac = Math.min(0.85, Math.max(0, offsetY / 100));
  const sy = Math.max(0, Math.min(img.height - sh, (img.height - sh) * focusFrac));
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawDefaultSquareAvatar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 600, h / 600);

  const bg = ctx.createRadialGradient(300, 204, 10, 300, 204, 410);
  bg.addColorStop(0, "#FFFFFF");
  bg.addColorStop(0.68, "#EEF2F5");
  bg.addColorStop(1, "#DFE6EC");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 600, 600);

  // Suit shoulders
  const suit = ctx.createLinearGradient(36, 388, 564, 606);
  suit.addColorStop(0, "#222C36");
  suit.addColorStop(0.5, "#141B22");
  suit.addColorStop(1, "#0E1318");
  ctx.fillStyle = suit;
  ctx.fill(new Path2D("M36 606 C48 486 92 438 190 404 L240 388 L300 472 L360 388 L410 404 C508 438 552 486 564 606 Z"));

  ctx.fillStyle = "#1F2831";
  ctx.fill(new Path2D("M226 392 L292 536 L252 544 L178 416 Z"));
  ctx.fill(new Path2D("M374 392 L308 536 L348 544 L422 416 Z"));

  ctx.fillStyle = "#F4F7F9";
  ctx.fill(new Path2D("M244 378 L300 598 L356 378 Z"));
  ctx.fillStyle = "#FFFFFF";
  ctx.fill(new Path2D("M242 374 L296 426 L264 448 L228 394 Z"));
  ctx.fill(new Path2D("M358 374 L304 426 L336 448 L372 394 Z"));

  ctx.fillStyle = "#11161C";
  ctx.fill(new Path2D("M286 416 H314 L318 442 L300 456 L282 442 Z"));
  ctx.fillStyle = "#151C23";
  ctx.fill(new Path2D("M288 452 H312 L322 598 H278 Z"));
  ctx.fillStyle = "#1A222A";
  ctx.fill(new Path2D("M254 316 H346 V394 C324 416 276 416 254 394 Z"));

  // Ears & head
  ctx.fillStyle = "#161D24";
  ctx.beginPath();
  ctx.ellipse(204, 240, 11, 22, 0, 0, Math.PI * 2);
  ctx.ellipse(396, 240, 11, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  const head = ctx.createLinearGradient(204, 92, 396, 352);
  head.addColorStop(0, "#26313B");
  head.addColorStop(1, "#12181E");
  ctx.fillStyle = head;
  ctx.fill(new Path2D("M204 218 C204 134 244 92 300 92 C356 92 396 134 396 218 C396 298 354 352 300 352 C246 352 204 298 204 218 Z"));

  ctx.fillStyle = "#0E1318";
  ctx.fill(new Path2D("M196 226 C188 156 206 106 248 86 C276 72 332 70 364 90 C398 110 412 158 404 226 C394 176 378 148 340 138 C302 128 242 136 214 172 C204 186 200 206 196 226 Z"));
  ctx.restore();
}

function drawDefaultCircleAvatar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 200, h / 200);

  const bg = ctx.createRadialGradient(96, 76, 6, 96, 76, 124);
  bg.addColorStop(0, "#35C8D8");
  bg.addColorStop(0.56, "#1492A3");
  bg.addColorStop(1, "#0A4E5C");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 200, 200);

  ctx.fillStyle = "#141B22";
  ctx.fill(new Path2D("M22 204 C28 162 56 146 82 140 L100 164 L118 140 C144 146 172 162 178 204 Z"));
  ctx.fillStyle = "#F2F6F8";
  ctx.fill(new Path2D("M84 139 L100 198 L116 139 Z"));
  ctx.fillStyle = "#12171C";
  ctx.fill(new Path2D("M96 148 L104 148 L106 156 L100 162 L94 156 Z"));
  ctx.fill(new Path2D("M96 160 L104 160 L108 198 L92 198 Z"));
  ctx.fillStyle = "#1C252E";
  ctx.fill(new Path2D("M86 116 H114 V142 C108 148 92 148 86 142 Z"));
  ctx.fillStyle = "#161D24";
  ctx.fill(new Path2D("M68 78 C68 50 82 36 100 36 C118 36 132 50 132 78 C132 106 118 124 100 124 C82 124 68 106 68 78 Z"));
  ctx.fillStyle = "#0F1419";
  ctx.fill(new Path2D("M67 74 C64 46 81 30 103 31 C124 32 136 46 133 74 C128 58 119 52 102 52 C85 52 74 58 67 74 Z"));
  ctx.restore();
}

function drawRoboBeeEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  widthPx: number,
  frameColor: string,
  tabColor: string
): void {
  const s = widthPx / 360;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = tabColor;
  ctx.fillRect(230, 14, 64, 64);
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = 32;
  ctx.strokeRect(34, 80, 292, 292);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 1. FRONT FACE RENDERER (850 x 1350 logical CR80)
// ---------------------------------------------------------------------------
function renderFrontArtwork(
  ctx: CanvasRenderingContext2D,
  card: MemberIdCardData,
  photoImg: HTMLImageElement | null,
  isBleed: boolean
): void {
  if (isBleed) {
    // Full bleed canvas background (950 x 1450)
    const bleedBg = ctx.createLinearGradient(0, 0, 950, 1450);
    bleedBg.addColorStop(0, "#F4F7F9");
    bleedBg.addColorStop(0.55, "#EAEEF2");
    bleedBg.addColorStop(1, "#E1E7EC");
    ctx.fillStyle = bleedBg;
    ctx.fillRect(0, 0, BLEED_LOGICAL_W, BLEED_LOGICAL_H);

    // Bleed edge extensions matching exact geometry slopes
    ctx.fillStyle = "#E86343";
    ctx.fill(new Path2D("M838,0 L950,0 L950,298 L896,298 L788,50 Z"));
    ctx.fillStyle = "#094552";
    ctx.fillRect(896, 230, 54, 1220);
    ctx.fillStyle = "#062B35";
    ctx.fillRect(550, 1399, 400, 51);

    // Left capsule bleed extension
    const leftBleed = ctx.createLinearGradient(0, 1068, 0, 1324);
    leftBleed.addColorStop(0, "#27B6C7");
    leftBleed.addColorStop(0.38, "#1492A3");
    leftBleed.addColorStop(1, "#0E7685");
    ctx.fillStyle = leftBleed;
    ctx.fillRect(0, 1068, 58, 256);

    ctx.save();
    ctx.translate(BLEED_MARGIN, BLEED_MARGIN);
  } else {
    ctx.save();
  }

  // Trim card clip (0..850 x 0..1350)
  ctx.beginPath();
  ctx.rect(0, 0, CR80_LOGICAL_W, CR80_LOGICAL_H);
  ctx.clip();

  // Base silver-white gradient
  const bg = ctx.createLinearGradient(0, 0, 620, 1350);
  bg.addColorStop(0, "#F4F7F9");
  bg.addColorStop(0.55, "#EAEEF2");
  bg.addColorStop(1, "#E1E7EC");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CR80_LOGICAL_W, CR80_LOGICAL_H);

  // 1. Top-Right Diagonal Signal Coral Ribbon + Pinstripes
  const coralGrad = ctx.createLinearGradient(532, 0, 850, 262);
  coralGrad.addColorStop(0, "#F07352");
  coralGrad.addColorStop(1, "#DE5838");
  const topCoral = new Path2D("M738,0 L850,0 L850,248 L532,262 L668,70 Z");
  ctx.fillStyle = coralGrad;
  ctx.fill(topCoral);

  ctx.save();
  ctx.clip(topCoral);
  ctx.strokeStyle = "rgba(250, 220, 211, 0.72)";
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 9; i++) {
    const off = i * 16;
    ctx.beginPath();
    ctx.moveTo(520 + off, 310);
    ctx.lineTo(850 + off, -20);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Right-Side Deep Petrol Curved Arch
  const petrolArch = ctx.createLinearGradient(500, 180, 850, 1350);
  petrolArch.addColorStop(0, "#0E6576");
  petrolArch.addColorStop(0.52, "#094552");
  petrolArch.addColorStop(1, "#062B35");
  const archPath = new Path2D("M850,180 C664,174 510,270 500,456 L500,1350 L850,1350 Z");
  ctx.fillStyle = petrolArch;
  ctx.fill(archPath);

  ctx.save();
  ctx.clip(archPath);
  ctx.strokeStyle = "rgba(30, 164, 182, 0.65)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(660, 466, 244, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(30, 164, 182, 0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(660, 466, 264, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(12, 38, 46, 0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(660, 466, 284, 0, Math.PI * 2);
  ctx.stroke();

  // Recessed vertical silver window
  ctx.fillStyle = "#EFF3F6";
  roundedRectPath(ctx, 744, 388, 112, 304, 18);
  ctx.fill();

  ctx.strokeStyle = "#141A20";
  ctx.lineWidth = 3.8;
  for (let i = 0; i < 7; i++) {
    const vx = 758 + i * 15;
    ctx.beginPath();
    ctx.moveTo(vx, 392);
    ctx.lineTo(vx, 692);
    ctx.stroke();
  }

  // Lower-right diagonal cyan lines
  ctx.strokeStyle = "rgba(34, 181, 199, 0.78)";
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 10; i++) {
    const off = i * 17;
    ctx.beginPath();
    ctx.moveTo(530 + off, 1150);
    ctx.lineTo(890 + off, 790);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Left-to-Center 45-degree Obsidian PCB Bus
  ctx.strokeStyle = "#141A20";
  ctx.lineWidth = 3.4;
  ctx.lineCap = "round";
  for (let i = 0; i < 10; i++) {
    const yStart = 832 + i * 17;
    const yFlat = 744 + i * 17;
    const xBend = 112 + i * 14;
    ctx.beginPath();
    ctx.moveTo(-10, yStart);
    ctx.lineTo(xBend, yFlat);
    ctx.lineTo(640, yFlat);
    ctx.stroke();
  }

  // 4. Center-to-Bottom Signal Coral S-Ribbon
  const ribbonPath = new Path2D(
    "M-10,1112 L-10,1040 C190,992 372,944 502,836 C560,788 602,758 648,748 L708,828 C590,962 418,1012 222,1104 Z"
  );
  ctx.fillStyle = coralGrad;
  ctx.fill(ribbonPath);

  ctx.save();
  ctx.clip(ribbonPath);
  ctx.strokeStyle = "rgba(252, 226, 218, 0.68)";
  ctx.lineWidth = 2.6;
  for (let i = 0; i < 7; i++) {
    const dy = i * 15;
    ctx.stroke(new Path2D(`M620 ${792 + dy} C536 ${912 + dy} 396 ${934 + dy} 212 ${1066 + dy}`));
  }
  ctx.restore();

  // 5. Dot Matrix Grid
  const dots: Array<[number, number, string, number]> = [
    [46, 178, "#12171C", 4.5], [86, 178, "#1492A3", 4.5], [126, 178, "#12171C", 4.5],
    [166, 178, "#1492A3", 4.5], [206, 178, "#12171C", 4.5], [246, 178, "#1492A3", 4.5],
    [286, 178, "#12171C", 4.5], [326, 178, "#12171C", 4.5],
    [46, 214, "#1492A3", 4.2], [86, 214, "#12171C", 4.2], [166, 214, "#12171C", 4.2],
    [206, 214, "#1492A3", 4.2], [366, 178, "#1492A3", 4.2], [406, 178, "#12171C", 4.2],
    [596, 68, "#12171C", 4.2], [636, 68, "#12171C", 4.2], [676, 68, "#1492A3", 4.2],
    [596, 108, "#1492A3", 4.2], [636, 108, "#12171C", 4.2],
    [40, 266, "#1492A3", 4.2], [40, 310, "#12171C", 4.2], [40, 354, "#1492A3", 4.2],
    [40, 398, "#12171C", 4.2], [40, 442, "#12171C", 4.2], [40, 486, "#1492A3", 4.2],
    [40, 530, "#12171C", 4.2], [40, 574, "#1492A3", 4.2], [40, 618, "#12171C", 4.2],
    [166, 148, "#1492A3", 4.0], [206, 148, "#12171C", 4.0], [246, 148, "#1492A3", 4.0],
  ];
  for (const [gx, gy, col, r] of dots) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(gx, gy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Enlarged Top-Left RoboBee Logo + Wordmark Lockup
  ctx.fillStyle = "#E86343";
  ctx.fillRect(52 + 44, 48 + 2, 15, 15);
  ctx.strokeStyle = "#1391A1";
  ctx.lineWidth = 8.5;
  ctx.strokeRect(52 + 4, 48 + 18, 58, 58);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#0B4F5C";
  ctx.font = '700 27px "TT Norms Pro", system-ui, sans-serif';
  drawTrackedText(ctx, "ROBOBEE", 128, 96, 1.8);

  ctx.fillStyle = "#E86343";
  ctx.font = '700 13.5px "JetBrains Mono", monospace';
  drawTrackedText(ctx, "INNOVATORS", 130, 121, 3.2);

  // 7. Hero Portrait Frame with Matte Obsidian Bezel & Drop Shadow
  ctx.save();
  ctx.shadowColor = "rgba(6, 24, 32, 0.34)";
  ctx.shadowBlur = 46;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 20;
  ctx.fillStyle = "#F4F7F9";
  roundedRectPath(ctx, 74, 232, 632, 626, 30);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, 74, 232, 632, 626, 30);
  ctx.clip();
  if (photoImg) {
    drawCoverPhoto(ctx, photoImg, 74, 232, 632, 626, card.photoZoom, card.photoOffsetY);
  } else {
    drawDefaultSquareAvatar(ctx, 74, 232, 632, 626);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = "#14191F";
  ctx.lineWidth = 7;
  roundedRectPath(ctx, 74, 232, 632, 626, 30);
  ctx.stroke();
  ctx.restore();

  // 8. Enlarged Sculpted Bottom Teal Capsule
  ctx.save();
  ctx.shadowColor = "rgba(4, 24, 30, 0.42)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 16;
  const outerCapGrad = ctx.createLinearGradient(0, 1018, 0, 1274);
  outerCapGrad.addColorStop(0, "#27B6C7");
  outerCapGrad.addColorStop(0.38, "#1492A3");
  outerCapGrad.addColorStop(1, "#0E7685");
  ctx.fillStyle = outerCapGrad;
  roundedRectPath(ctx, 0, 1018, 794, 256, [0, 128, 128, 0]);
  ctx.fill();
  ctx.restore();

  // Inner capsule recess
  const innerCapGrad = ctx.createLinearGradient(0, 1049, 0, 1243);
  innerCapGrad.addColorStop(0, "#117E8E");
  innerCapGrad.addColorStop(1, "#0D6B7A");
  ctx.save();
  roundedRectPath(ctx, 0, 1049, 766, 194, [0, 97, 97, 0]);
  ctx.fillStyle = innerCapGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Text block inside capsule (x: 48..642 -> maxWidth 594)
  const nameUpper = card.name.toUpperCase();
  const roleUpper = card.role.toUpperCase();
  const maxCapsuleTextW = 594;

  const nameFontSize = fitFontSize(
    ctx,
    nameUpper,
    700,
    "TT Norms Pro",
    35,
    24,
    maxCapsuleTextW,
    0.03
  );
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 ${nameFontSize}px "TT Norms Pro", system-ui, sans-serif`;
  drawTrackedText(ctx, nameUpper, 48, 1117, nameFontSize * 0.03);

  const roleFontSize = fitFontSize(
    ctx,
    roleUpper,
    700,
    "TT Norms Pro",
    18.5,
    13.5,
    maxCapsuleTextW,
    0.055
  );
  ctx.fillStyle = "#D2F8FD";
  ctx.font = `700 ${roleFontSize}px "TT Norms Pro", system-ui, sans-serif`;
  drawTrackedText(ctx, roleUpper, 48, 1152, roleFontSize * 0.055);

  // Coral Member ID Pill + Official Member Pass tag
  const idStr = card.memberId.toUpperCase();
  ctx.font = '700 20px "JetBrains Mono", monospace';
  const idTextW = measureTrackedWidth(ctx, idStr, 2.0);
  const pillW = Math.max(106, idTextW + 28);
  const pillX = 48;
  const pillY = 1171;
  const pillH = 34;

  ctx.save();
  ctx.shadowColor = "rgba(6, 20, 26, 0.28)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = "#E86343";
  roundedRectPath(ctx, pillX, pillY, pillW, pillH, 17);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = '700 20px "JetBrains Mono", monospace';
  drawTrackedText(ctx, idStr, pillX + 14, pillY + 24, 2.0);

  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.font = '700 14.5px "JetBrains Mono", monospace';
  drawTrackedText(
    ctx,
    (card.badgeTag || "OFFICIAL MEMBER PASS").toUpperCase(),
    pillX + pillW + 14,
    pillY + 23,
    1.4
  );

  // Mechanical Eyelet Ring (right of capsule)
  const eyeX = 698;
  const eyeY = 1146;
  ctx.save();
  ctx.shadowColor = "rgba(4, 24, 30, 0.35)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 6;
  const eyeOuter = ctx.createLinearGradient(eyeX - 34, eyeY - 34, eyeX + 34, eyeY + 34);
  eyeOuter.addColorStop(0, "#F5F8FA");
  eyeOuter.addColorStop(1, "#C8D4DC");
  ctx.fillStyle = eyeOuter;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#141A20";
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, 9.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // End Trim clip (and bleed translate if active)

  if (isBleed) {
    drawFrontBleedCropMarks(ctx);
  }
}

function drawFrontBleedCropMarks(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineWidth = 1.8;
  // Left marks dark on silver-white
  ctx.strokeStyle = "#1F1F1F";
  for (const [x1, y1, x2, y2] of [
    [50, 8, 50, 36], [8, 50, 36, 50],
    [50, 1414, 50, 1442], [8, 1400, 36, 1400],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  // Right marks crisp white on dark coral / petrol bleed
  ctx.strokeStyle = "#FFFFFF";
  for (const [x1, y1, x2, y2] of [
    [900, 8, 900, 36], [914, 50, 942, 50],
    [900, 1414, 900, 1442], [914, 1400, 942, 1400],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. BACK FACE RENDERER (850 x 1350 logical CR80)
// ---------------------------------------------------------------------------
function drawPhoneIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx - 12, cy - 12);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(
    new Path2D(
      "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"
    )
  );
  ctx.restore();
}

function drawPinIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx - 12, cy - 12);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D("M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 0 1 16 0Z"));
  ctx.beginPath();
  ctx.arc(12, 10, 2.8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function renderBackArtwork(
  ctx: CanvasRenderingContext2D,
  card: MemberIdCardData,
  photoImg: HTMLImageElement | null,
  isBleed: boolean
): void {
  if (isBleed) {
    const bleedBg = ctx.createLinearGradient(0, 0, 950, 1450);
    bleedBg.addColorStop(0, "#F4F7F9");
    bleedBg.addColorStop(0.58, "#EAEEF2");
    bleedBg.addColorStop(1, "#E1E7EC");
    ctx.fillStyle = bleedBg;
    ctx.fillRect(0, 0, BLEED_LOGICAL_W, BLEED_LOGICAL_H);

    // Extend right-edge teal and coral notched strips cleanly into right bleed
    const btb = ctx.createLinearGradient(896, 342, 896, 722);
    btb.addColorStop(0, "#1492A3");
    btb.addColorStop(1, "#073D49");
    ctx.fillStyle = btb;
    ctx.fill(new Path2D("M896,386 L950,342 L950,722 L896,682 Z"));

    ctx.fillStyle = "#E86343";
    ctx.fill(new Path2D("M896,710 L950,668 L950,1410 L896,1372 Z"));

    ctx.save();
    ctx.translate(BLEED_MARGIN, BLEED_MARGIN);
  } else {
    ctx.save();
  }

  ctx.beginPath();
  ctx.rect(0, 0, CR80_LOGICAL_W, CR80_LOGICAL_H);
  ctx.clip();

  // Base background
  const bg = ctx.createLinearGradient(0, 0, 520, 1350);
  bg.addColorStop(0, "#F4F7F9");
  bg.addColorStop(0.58, "#EAEEF2");
  bg.addColorStop(1, "#E1E7EC");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CR80_LOGICAL_W, CR80_LOGICAL_H);

  // Right-Edge Notched Teal + Coral Tech Strips
  const backTealStrip = ctx.createLinearGradient(814, 332, 814, 636);
  backTealStrip.addColorStop(0, "#1492A3");
  backTealStrip.addColorStop(1, "#073D49");
  ctx.fillStyle = backTealStrip;
  ctx.fill(new Path2D("M850,332 L814,362 L814,606 L850,636 Z"));

  ctx.strokeStyle = "#78E8F7";
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  ctx.stroke(new Path2D("M850,396 L826,416 V482"));
  ctx.strokeStyle = "rgba(120, 232, 247, 0.75)";
  ctx.lineWidth = 1.8;
  ctx.stroke(new Path2D("M850,432 L836,444 V536"));

  const coralStrip = new Path2D("M850,656 L814,686 L814,1296 L850,1326 Z");
  ctx.fillStyle = "#E86343";
  ctx.fill(coralStrip);
  ctx.save();
  ctx.clip(coralStrip);
  ctx.strokeStyle = "rgba(252, 225, 217, 0.72)";
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 28; i++) {
    const y = 668 + i * 24;
    ctx.beginPath();
    ctx.moveTo(796, y);
    ctx.lineTo(862, y - 54);
    ctx.stroke();
  }
  ctx.restore();

  // Header Row (y = 54)
  drawRoboBeeEmblem(ctx, 62, 54, 48, "#12171C", "#E86343");
  const dotGrid = [
    [126, 72, "#12171C"], [140, 72, "#1492A3"], [154, 72, "#12171C"],
    [126, 86, "#1492A3"], [140, 86, "#12171C"], [154, 86, "#12171C"],
  ] as const;
  for (const [dx, dy, col] of dotGrid) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(dx, dy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Right-side Member ID Box
  const idCode = card.memberId.toUpperCase();
  ctx.font = '700 24px "JetBrains Mono", monospace';
  const boxTextW = measureTrackedWidth(ctx, idCode, 1.9);
  const boxW = Math.max(122, boxTextW + 40);
  const boxX = 774 - boxW;
  const boxY = 56;
  const boxH = 48;
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  roundedRectPath(ctx, boxX, boxY, boxW, boxH, 5);
  ctx.fill();
  ctx.strokeStyle = "#12171C";
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.fillStyle = "#12171C";
  drawTrackedText(ctx, idCode, boxX + boxW / 2, boxY + 32, 1.9, "center");

  // Profile Row (y = 152..324)
  const avCx = 148;
  const avCy = 238;
  const avR = 86;
  ctx.save();
  ctx.shadowColor = "rgba(8, 34, 42, 0.2)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#1492A3";
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.clip();
  if (photoImg) {
    drawCoverPhoto(ctx, photoImg, avCx - avR, avCy - avR, avR * 2, avR * 2, card.photoZoom, card.photoOffsetY);
  } else {
    drawDefaultCircleAvatar(ctx, avCx - avR, avCy - avR, avR * 2, avR * 2);
  }
  ctx.restore();

  ctx.strokeStyle = "#12171C";
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.arc(avCx, avCy, avR, 0, Math.PI * 2);
  ctx.stroke();

  // Profile Text (x: 260..730)
  const pMaxW = 468;
  const backNameSize = fitFontSize(ctx, card.name, 700, "TT Norms Pro", 33, 23, pMaxW, -0.015);
  ctx.fillStyle = "#12171C";
  ctx.font = `700 ${backNameSize}px "TT Norms Pro", system-ui, sans-serif`;
  ctx.fillText(card.name, 260, 224);

  const roleUpper = card.role.toUpperCase();
  const backRoleSize = fitFontSize(ctx, roleUpper, 700, "TT Norms Pro", 17.5, 13.5, pMaxW, 0.08);
  ctx.fillStyle = "#0D7383";
  ctx.font = `700 ${backRoleSize}px "TT Norms Pro", system-ui, sans-serif`;
  drawTrackedText(ctx, roleUpper, 260, 255, backRoleSize * 0.08);

  const discLines = (() => {
    ctx.font = '500 16.5px "TT Norms Pro", system-ui, sans-serif';
    return wrapLines(ctx, card.discipline, pMaxW, 2);
  })();
  ctx.fillStyle = "#4D5862";
  ctx.font = '500 16.5px "TT Norms Pro", system-ui, sans-serif';
  discLines.forEach((line, idx) => {
    ctx.fillText(line, 260, 284 + idx * 21);
  });

  // Reg Circle on right
  ctx.strokeStyle = "#12171C";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(760, 238, 14, 0, Math.PI * 2);
  ctx.stroke();

  // Org & Credential Block (y = 368..620)
  ctx.fillStyle = "#12171C";
  ctx.font = '700 35px "TT Norms Pro", system-ui, sans-serif';
  ctx.fillText("RoboBee Innovators", 62, 398);

  ctx.font = '500 18px "TT Norms Pro", system-ui, sans-serif';
  const orgPrefix = "An Initiative of ";
  const prefixW = ctx.measureText(orgPrefix).width;
  ctx.fillStyle = "#4D5862";
  ctx.fillText(orgPrefix, 62, 427);
  ctx.fillStyle = "#0B5E6D";
  ctx.font = '700 18px "TT Norms Pro", system-ui, sans-serif';
  ctx.fillText("Penny Bee Solutions", 62 + prefixW, 427);

  ctx.fillStyle = "#CAD2D9";
  ctx.fillRect(62, 448, 712, 1.5);

  // 2x2 Credential Grid
  const col1X = 62;
  const col2X = 456;
  const row1Y = 480;
  const row2Y = 562;

  ctx.fillStyle = "#5E6A75";
  ctx.font = '700 14px "JetBrains Mono", monospace';
  drawTrackedText(ctx, "DIVISION", col1X, row1Y, 1.6);
  drawTrackedText(ctx, "CREDENTIAL CODE", col2X, row1Y, 1.6);

  ctx.fillStyle = "#12171C";
  const divSize = fitFontSize(ctx, card.division, 700, "TT Norms Pro", 21, 16, 372, 0);
  ctx.font = `700 ${divSize}px "TT Norms Pro", system-ui, sans-serif`;
  ctx.fillText(card.division, col1X, row1Y + 29);

  ctx.font = '700 31px "JetBrains Mono", monospace';
  drawTrackedText(ctx, card.credentialCode, col2X, row1Y + 34, 0.9);

  const col2SubX = 620;

  ctx.fillStyle = "#5E6A75";
  ctx.font = '700 14px "JetBrains Mono", monospace';
  drawTrackedText(ctx, "AUTHORIZATION", col1X, row2Y, 1.6);
  drawTrackedText(ctx, "VALID FROM", col2X, row2Y, 1.4);
  drawTrackedText(ctx, "BLOOD GROUP", col2SubX, row2Y, 1.2);

  ctx.fillStyle = "#12171C";
  const authSize = fitFontSize(ctx, card.authorization, 700, "TT Norms Pro", 21, 16, 372, 0);
  ctx.font = `700 ${authSize}px "TT Norms Pro", system-ui, sans-serif`;
  ctx.fillText(card.authorization, col1X, row2Y + 29);

  ctx.fillStyle = "#0D7383";
  const validSize = fitFontSize(ctx, card.validFrom, 700, "JetBrains Mono", 23, 16, 148, 0.025);
  ctx.font = `700 ${validSize}px "JetBrains Mono", monospace`;
  drawTrackedText(ctx, card.validFrom, col2X, row2Y + 31, validSize * 0.025);

  const bgValue = (card.bloodGroup || "").trim().toUpperCase();
  if (bgValue) {
    const bgFontSize = fitFontSize(ctx, bgValue, 700, "JetBrains Mono", 23, 16, 148, 0.03);
    ctx.fillStyle = "#12171C";
    ctx.font = `700 ${bgFontSize}px "JetBrains Mono", monospace`;
    drawTrackedText(ctx, bgValue, col2SubX, row2Y + 31, bgFontSize * 0.03);
  } else {
    ctx.fillStyle = "#8A96A2";
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText("—", col2SubX, row2Y + 31);
  }

  // Contact Badges & Smart vCard QR (y = 668..892)
  // Row 1: Phone
  ctx.fillStyle = "#141A20";
  ctx.beginPath();
  ctx.arc(89, 712, 27, 0, Math.PI * 2);
  ctx.fill();
  drawPhoneIcon(ctx, 89, 712);

  ctx.fillStyle = "#59656F";
  ctx.font = '600 14.5px "TT Norms Pro", system-ui, sans-serif';
  ctx.fillText("Direct / Lab Emergency", 131, 704);
  ctx.fillStyle = "#12171C";
  const phoneSize = fitFontSize(ctx, card.phone, 700, "TT Norms Pro", 22, 16.5, 405, 0);
  ctx.font = `700 ${phoneSize}px "TT Norms Pro", system-ui, sans-serif`;
  ctx.fillText(card.phone, 131, 731);

  // Row 2: Address + Email
  ctx.fillStyle = "#141A20";
  ctx.beginPath();
  ctx.arc(89, 804, 27, 0, Math.PI * 2);
  ctx.fill();
  drawPinIcon(ctx, 89, 804);

  ctx.fillStyle = "#59656F";
  ctx.font = '600 14.5px "TT Norms Pro", system-ui, sans-serif';
  ctx.fillText("Return If Found · Maker Lab", 131, 790);

  ctx.font = '700 18px "TT Norms Pro", system-ui, sans-serif';
  const addrLines = wrapLines(ctx, card.address, 408, 2);
  ctx.fillStyle = "#12171C";
  addrLines.forEach((line, i) => {
    ctx.fillText(line, 131, 814 + i * 21);
  });

  const emailY = 814 + addrLines.length * 21;
  ctx.fillStyle = "#3F4A54";
  const emailSize = fitFontSize(ctx, card.email, 500, "TT Norms Pro", 16.5, 13, 408, 0);
  ctx.font = `500 ${emailSize}px "TT Norms Pro", system-ui, sans-serif`;
  ctx.fillText(card.email, 131, emailY);

  // QR Container (x=562, y=674, 212x212)
  const qrX = 562;
  const qrY = 674;
  const qrBox = 212;
  ctx.save();
  ctx.shadowColor = "rgba(10, 30, 38, 0.08)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = "#FFFFFF";
  roundedRectPath(ctx, qrX, qrY, qrBox, qrBox, 10);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "#C8D1D8";
  ctx.lineWidth = 1.5;
  roundedRectPath(ctx, qrX, qrY, qrBox, qrBox, 10);
  ctx.stroke();

  const vcard = buildMemberVCardString(card);
  const qr = encodeQrMatrix(vcard);
  const quiet = 2;
  const totalMods = qr.size + quiet * 2;
  const innerQr = 192;
  const cell = innerQr / totalMods;
  const qOriginX = qrX + (qrBox - innerQr) / 2;
  const qOriginY = qrY + (qrBox - innerQr) / 2;

  ctx.fillStyle = "#12171C";
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r * qr.size + c] === 1) {
        ctx.fillRect(
          qOriginX + (c + quiet) * cell,
          qOriginY + (r + quiet) * cell,
          cell + 0.08,
          cell + 0.08
        );
      }
    }
  }

  // Bottom Code-128 Barcode Block (x: 62..774, y: 1110..1248)
  const barcode = encodeCode128(`ROBOBEE-${card.memberId}`);
  const barAreaX = 62;
  const barAreaY = 1108;
  const barAreaW = 712;
  const barAreaH = 138;
  const modW = barAreaW / barcode.totalModules;

  ctx.fillStyle = "#12171C";
  for (const bar of barcode.bars) {
    ctx.fillRect(
      barAreaX + bar.x * modW,
      barAreaY,
      bar.width * modW + 0.06,
      barAreaH
    );
  }

  // Caption under barcode
  const leftPart = `${card.memberId.toUpperCase()}`;
  const dotPart = "·";
  const rightPart = "ROBOBEEINNOVATORS.COM";
  ctx.font = '700 18.5px "JetBrains Mono", monospace';
  const track = 2.9;
  const spaceGap = 14;
  const wL = measureTrackedWidth(ctx, leftPart, track);
  const wDot = ctx.measureText(dotPart).width;
  const wR = measureTrackedWidth(ctx, rightPart, track);
  const fullCaptionW = wL + spaceGap + wDot + spaceGap + wR;
  const capStartX = 418 - fullCaptionW / 2;
  const capY = 1286;

  ctx.fillStyle = "#12171C";
  drawTrackedText(ctx, leftPart, capStartX, capY, track);
  ctx.fillStyle = "#E86343";
  ctx.fillText(dotPart, capStartX + wL + spaceGap, capY);
  ctx.fillStyle = "#12171C";
  drawTrackedText(ctx, rightPart, capStartX + wL + spaceGap + wDot + spaceGap, capY, track);

  ctx.restore();

  if (isBleed) {
    ctx.save();
    ctx.strokeStyle = "#1F1F1F";
    ctx.lineWidth = 1.8;
    for (const [x1, y1, x2, y2] of [
      [50, 8, 50, 36], [8, 50, 36, 50],
      [900, 8, 900, 36], [914, 50, 942, 50],
      [50, 1414, 50, 1442], [8, 1400, 36, 1400],
      [900, 1414, 900, 1442], [914, 1400, 942, 1400],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// 3. Public Canvas & Print-Ready PDF Exporters
// ---------------------------------------------------------------------------
export async function drawMemberIdCardToCanvas(
  canvas: HTMLCanvasElement,
  card: MemberIdCardData,
  side: "front" | "back",
  options: { bleed?: boolean; scale?: number } = {}
): Promise<void> {
  await ensureIdCardFontsLoaded();
  const isBleed = Boolean(options.bleed);
  const scale = options.scale ?? 2; // 2x -> 1700x2700 (800 DPI trim) or 1900x2900 (800 DPI bleed)
  const lw = isBleed ? BLEED_LOGICAL_W : CR80_LOGICAL_W;
  const lh = isBleed ? BLEED_LOGICAL_H : CR80_LOGICAL_H;

  canvas.width = Math.round(lw * scale);
  canvas.height = Math.round(lh * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(scale, scale);
  const photoImg = await loadImageElement(card.photoDataUrl);
  if (side === "front") {
    renderFrontArtwork(ctx, card, photoImg, isBleed);
  } else {
    renderBackArtwork(ctx, card, photoImg, isBleed);
  }
  ctx.restore();
}

export async function renderIdCardPngDataUrl(
  card: MemberIdCardData,
  side: "front" | "back",
  bleed = false
): Promise<string> {
  const canvas = document.createElement("canvas");
  await drawMemberIdCardToCanvas(canvas, card, side, { bleed, scale: 2 });
  return canvas.toDataURL("image/png", 1.0);
}

export async function downloadMemberIdCardPng(
  card: MemberIdCardData,
  side: "front" | "back",
  bleed = false
): Promise<void> {
  const url = await renderIdCardPngDataUrl(card, side, bleed);
  const a = document.createElement("a");
  const safeId = card.memberId.replace(/[^A-Z0-9_-]/gi, "_");
  a.href = url;
  a.download = `RoboBee_ID_${safeId}_${side === "front" ? "Front" : "Back"}_800DPI.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Exports a single member's ID card or an entire batch of selected members into a
 * ready-to-print high-resolution PDF:
 *  - "bleed": 2.375" x 3.625" CR80 + 0.125" full bleed & crop marks (Front + Back pages)
 *  - "clean": 2.125" x 3.375" clean trimmed CR80 (Front + Back pages)
 *  - "a4_duplex": A4 landscape sheet (210 x 297 mm) placing Front & Back side-by-side with cut marks
 */
export async function exportMemberIdCardsPDF(
  cards: MemberIdCardData[],
  format: IdCardPdfFormat = "bleed",
  fileNameOverride?: string
): Promise<void> {
  if (!cards.length) return;
  await ensureIdCardFontsLoaded();

  const isBleed = format === "bleed";

  if (format === "a4_duplex") {
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    // Two cards (Front + Back) per row, 2 rows per A4 sheet cleanly spaced
    const cardW = 54;
    const cardH = 85.6;
    const bleedMm = 3.175;
    const fullW = cardW + bleedMm * 2; // 60.35mm
    const fullH = cardH + bleedMm * 2; // 91.95mm
    const colFrontX = 36;
    const colBackX = 114;
    const rowYs = [36, 152];

    for (let i = 0; i < cards.length; i++) {
      if (i > 0 && i % 2 === 0) doc.addPage();
      const slot = i % 2;
      const y = rowYs[slot];
      const card = cards[i];

      const frontUrl = await renderIdCardPngDataUrl(card, "front", true);
      const backUrl = await renderIdCardPngDataUrl(card, "back", true);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(75, 85, 95);
      doc.text(`${card.memberId}  —  ${card.name} (${card.role})  ·  Valid From ${card.validFrom}`, colFrontX, y - 4);

      doc.addImage(frontUrl, "PNG", colFrontX, y, fullW, fullH, undefined, "FAST");
      doc.addImage(backUrl, "PNG", colBackX, y, fullW, fullH, undefined, "FAST");
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 128, 136);
    doc.text(
      "RoboBee Innovators · An Initiative of Penny Bee Solutions · Cut along inner corner crop marks (54 x 85.6 mm CR80).",
      105,
      284,
      { align: "center" }
    );

    const fileName =
      fileNameOverride ||
      (cards.length === 1
        ? `RoboBee_ID_${cards[0].memberId}_A4_Print_Sheet.pdf`
        : `RoboBee_Member_IDs_Batch_${cards.length}_A4_Print_Sheet.pdf`);
    doc.save(fileName);
    return;
  }

  const pageWIn = isBleed ? 2.375 : 2.125;
  const pageHIn = isBleed ? 3.625 : 3.375;

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "in",
    format: [pageWIn, pageHIn],
  });

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    if (i > 0) doc.addPage([pageWIn, pageHIn], "portrait");

    const frontPng = await renderIdCardPngDataUrl(card, "front", isBleed);
    doc.addImage(frontPng, "PNG", 0, 0, pageWIn, pageHIn, undefined, "FAST");

    doc.addPage([pageWIn, pageHIn], "portrait");
    const backPng = await renderIdCardPngDataUrl(card, "back", isBleed);
    doc.addImage(backPng, "PNG", 0, 0, pageWIn, pageHIn, undefined, "FAST");
  }

  const suffix = isBleed ? "Print_Press_Bleed" : "Clean_CR80";
  const fileName =
    fileNameOverride ||
    (cards.length === 1
      ? `RoboBee_ID_${cards[0].memberId}_${suffix}.pdf`
      : `RoboBee_Member_IDs_Batch_${cards.length}_${suffix}.pdf`);
  doc.save(fileName);
}
