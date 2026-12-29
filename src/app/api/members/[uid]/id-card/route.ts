import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { requireAdminOrPerm, requireMemberAuth } from "@/lib/treasuryServer";
import {
  deriveMemberIdCardData,
  type MemberIdCardSavedOverrides,
} from "@/lib/memberIdCardTypes";

export const runtime = "nodejs";

const MAX_PHOTO_DATA_URL_LEN = 460_000;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const caller = await requireMemberAuth(req);
    const { uid } = await context.params;

    if (caller.uid !== uid) {
      await requireAdminOrPerm(req, ["manage_id_cards", "manage_members", "manage_finance"]);
    }

    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const snap = await getDoc(doc(db, "users", uid));
    if (!snap.exists()) {
      return NextResponse.json({ ok: false, error: "Member not found." }, { status: 404 });
    }

    const userDoc: Record<string, unknown> = { uid, ...(snap.data() as Record<string, unknown>) };
    return NextResponse.json({
      ok: true,
      card: deriveMemberIdCardData(userDoc),
      user: userDoc,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load ID card data.";
    const status = msg.includes("Authentication") ? 401 : msg.includes("restricted") || msg.includes("privilege") ? 403 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const caller = await requireAdminOrPerm(req, ["manage_id_cards", "manage_members"]);
    const { uid } = await context.params;
    const body = await req.json();

    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const userRef = doc(db, "users", uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      return NextResponse.json({ ok: false, error: "Member not found." }, { status: 404 });
    }

    const existing = snap.data() as Record<string, unknown>;
    const rawPhoto = typeof body.photoDataUrl === "string" ? body.photoDataUrl.trim() : "";

    if (rawPhoto) {
      if (!rawPhoto.startsWith("data:image/")) {
        return NextResponse.json(
          { ok: false, error: "Portrait photo must be a valid image data URL." },
          { status: 400 }
        );
      }
      if (rawPhoto.length > MAX_PHOTO_DATA_URL_LEN) {
        return NextResponse.json(
          { ok: false, error: "Portrait image exceeds size limit (~320 KB). Please pick a smaller image." },
          { status: 400 }
        );
      }
    }

    const prevSaved: MemberIdCardSavedOverrides =
      existing.idCard && typeof existing.idCard === "object"
        ? (existing.idCard as MemberIdCardSavedOverrides)
        : {};

    const cleanStr = (v: unknown, fallback = "") =>
      typeof v === "string" ? v.trim().slice(0, 140) : fallback;

    const overrides: MemberIdCardSavedOverrides = {
      ...prevSaved,
      memberId: cleanStr(
        body.memberId,
        prevSaved.memberId || String(existing.memberCode || "")
      ).toUpperCase(),
      name: cleanStr(body.name, prevSaved.name || String(existing.name || "")),
      role: cleanStr(body.role, prevSaved.role || ""),
      discipline: cleanStr(body.discipline, prevSaved.discipline || ""),
      validFrom: cleanStr(body.validFrom, prevSaved.validFrom || ""),
      credentialCode: cleanStr(body.credentialCode, prevSaved.credentialCode || ""),
      bloodGroup:
        typeof body.bloodGroup === "string"
          ? body.bloodGroup.trim().toUpperCase().slice(0, 10)
          : prevSaved.bloodGroup || "",
      division: cleanStr(body.division, prevSaved.division || ""),
      authorization: cleanStr(body.authorization, prevSaved.authorization || ""),
      phone: cleanStr(body.phone, prevSaved.phone || ""),
      email: cleanStr(
        body.email,
        prevSaved.email || String(existing.email || "")
      ).toLowerCase(),
      address: cleanStr(body.address, prevSaved.address || ""),
      badgeTag: cleanStr(body.badgeTag, prevSaved.badgeTag || "OFFICIAL MEMBER PASS"),
      photoDataUrl:
        body.clearPhoto === true
          ? ""
          : rawPhoto
          ? rawPhoto
          : prevSaved.photoDataUrl || "",
      photoZoom:
        typeof body.photoZoom === "number" && Number.isFinite(body.photoZoom)
          ? Math.min(2, Math.max(1, body.photoZoom))
          : prevSaved.photoZoom ?? 1,
      photoOffsetY:
        typeof body.photoOffsetY === "number" && Number.isFinite(body.photoOffsetY)
          ? Math.min(80, Math.max(0, body.photoOffsetY))
          : prevSaved.photoOffsetY ?? 20,
      updatedAt: new Date().toISOString(),
      updatedBy: caller.email,
    };

    const patch: Record<string, unknown> = {
      idCard: overrides,
      updatedAt: overrides.updatedAt,
    };
    if (typeof body.bloodGroup === "string") {
      patch.bloodGroup = overrides.bloodGroup || "";
    }

    await setDoc(userRef, patch, { merge: true });

    const updatedDoc: Record<string, unknown> = {
      uid,
      ...existing,
      ...(typeof body.bloodGroup === "string" ? { bloodGroup: overrides.bloodGroup || "" } : {}),
      idCard: overrides,
    };
    return NextResponse.json({
      ok: true,
      card: deriveMemberIdCardData(updatedDoc),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to save member ID card settings.";
    const status = msg.includes("Authentication") ? 401 : msg.includes("Administrator") ? 403 : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
