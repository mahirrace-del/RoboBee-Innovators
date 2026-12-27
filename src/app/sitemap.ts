import type { MetadataRoute } from "next";
import { collection, getDocs } from "firebase/firestore";
import { ensureAgentAdminAuth, getAgentDb } from "@/lib/executiveFirebase";
import { SITE_URL } from "@/lib/siteConfig";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: SITE_URL,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/recruitment`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: `${SITE_URL}/explorers`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.85,
    },
    {
      url: `${SITE_URL}/resources`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/privacy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  const competitionRoutes: MetadataRoute.Sitemap = [];
  try {
    await ensureAgentAdminAuth();
    const db = getAgentDb();
    const snap = await getDocs(collection(db, "competitions"));
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.visibility === "members_only") continue;
      if (data.status === "archived") continue;
      let lastModified = now;
      const updated = data.updatedAt as { toDate?: () => Date } | string | undefined;
      if (updated && typeof updated === "object" && typeof updated.toDate === "function") {
        lastModified = updated.toDate();
      } else if (typeof updated === "string") {
        const parsed = new Date(updated);
        if (!Number.isNaN(parsed.getTime())) lastModified = parsed;
      }
      competitionRoutes.push({
        url: `${SITE_URL}/competitions/${encodeURIComponent(d.id)}`,
        lastModified,
        changeFrequency: "weekly",
        priority: 0.85,
      });
    }
  } catch {
    // Keep sitemap generation resilient if Firestore is unavailable during static build
  }

  return [...staticRoutes, ...competitionRoutes];
}
