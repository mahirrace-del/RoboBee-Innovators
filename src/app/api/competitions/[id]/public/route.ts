import { NextRequest, NextResponse } from "next/server";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";

export const runtime = "nodejs";

function sanitizeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return val;
  }
  if (Array.isArray(val)) return val.map(sanitizeValue);
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === "function") {
      try {
        return (obj.toDate as () => Date)().toISOString();
      } catch {
        return null;
      }
    }
    if (typeof obj.seconds === "number") {
      return new Date(obj.seconds * 1000).toISOString();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = sanitizeValue(v);
    }
    return out;
  }
  return null;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const compId = String(id || "").trim();
    if (!compId) {
      return NextResponse.json({ ok: false, error: "Invalid competition ID." }, { status: 400 });
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();

    const compSnap = await getDoc(doc(db, "competitions", compId));
    if (!compSnap.exists()) {
      return NextResponse.json({ ok: false, error: "Competition not found." }, { status: 404 });
    }

    const raw = compSnap.data() as Record<string, unknown>;
    if (raw.visibility === "members_only") {
      return NextResponse.json(
        { ok: false, error: "This competition is restricted to RoboBee club members." },
        { status: 403 }
      );
    }

    if (raw.status === "Coming Soon") {
      return NextResponse.json({
        ok: true,
        competition: {
          id: compSnap.id,
          name: typeof raw.name === "string" ? raw.name : "Upcoming Competition",
          mode: raw.mode === "hosted" ? "hosted" : "delegation",
          visibility: raw.visibility || "public_and_members",
          status: "Coming Soon",
          teaserNote: typeof raw.teaserNote === "string" ? raw.teaserNote : "",
        },
        slotCounts: {},
      });
    }

    const [memSnap, pubSnap] = await Promise.all([
      getDocs(query(collection(db, "competition_participants"), where("competitionId", "==", compId))),
      getDocs(query(collection(db, "public_competition_registrations"), where("competitionId", "==", compId))),
    ]);

    // Aggregate strictly non-PII slot counts per segment
    const slotCounts: Record<string, number> = {};
    for (const d of memSnap.docs) {
      const p = d.data() as { segmentId?: string; status?: string };
      if (p.status === "rejected") continue;
      const segKey = p.segmentId || "default";
      slotCounts[segKey] = (slotCounts[segKey] || 0) + 1;
    }
    for (const d of pubSnap.docs) {
      const r = d.data() as { segmentId?: string; status?: string };
      if (r.status === "rejected") continue;
      const segKey = r.segmentId || "default";
      slotCounts[segKey] = (slotCounts[segKey] || 0) + 1;
    }

    const competition = {
      id: compSnap.id,
      ...(sanitizeValue(raw) as Record<string, unknown>),
    };

    return NextResponse.json({
      ok: true,
      competition,
      slotCounts,
    });
  } catch (err: any) {
    console.error("[public competition detail] error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load competition details." },
      { status: 500 }
    );
  }
}
