import { NextRequest, NextResponse } from "next/server";
import { collection, getDocs } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { requireAdminOrPerm } from "@/lib/treasuryServer";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminOrPerm(req, ["manage_id_cards", "manage_members"]);

    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const snap = await getDocs(collection(db, "users"));

    const members = snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: d.id,
          name: data.name ?? "",
          displayName: data.displayName ?? "",
          email: data.email ?? "",
          phone: data.phone ?? "",
          memberCode: data.memberCode ?? "",
          role: data.role ?? "member",
          rolePreset: data.rolePreset ?? "",
          roleTitle: data.roleTitle ?? "",
          permissions: Array.isArray(data.permissions) ? data.permissions : [],
          classLevel: data.classLevel ?? "",
          institution: data.institution ?? "",
          department: data.department ?? "",
          skills: data.skills ?? "",
          bloodGroup: data.bloodGroup ?? "",
          approvedAt: data.approvedAt ?? null,
          joinedAt: data.joinedAt ?? null,
          createdAt: data.createdAt ?? null,
          idCard:
            data.idCard && typeof data.idCard === "object"
              ? (data.idCard as Record<string, unknown>)
              : undefined,
        };
      })
      .filter(
        (u) =>
          u.role !== "pending" &&
          u.role !== "declined" &&
          String(u.email || "").toLowerCase() !== "robobee.agent@robobeeinnovators.org"
      )
      .sort((a, b) => {
        if (a.role === "admin" && b.role !== "admin") return -1;
        if (a.role !== "admin" && b.role === "admin") return 1;
        return String(a.name || a.email || "").localeCompare(String(b.name || b.email || ""));
      });

    return NextResponse.json({ ok: true, members });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load members for ID cards.";
    const status = msg.includes("Authentication")
      ? 401
      : msg.includes("Administrator") || msg.includes("privilege") || msg.includes("restricted")
      ? 403
      : 500;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
