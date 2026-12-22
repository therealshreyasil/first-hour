import { clean, fetchJson, safeIso, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * Lever public job boards (no API key needed).
 * Indian and global startups that post their roles on Lever.
 */
const BOARDS: { token: string; name: string }[] = [
  { token: "cred", name: "CRED" },
  { token: "meesho", name: "Meesho" },
  { token: "neon", name: "Neon" },
  { token: "outreach", name: "Outreach" },
  { token: "brilliant", name: "Brilliant" },
  { token: "palantir", name: "Palantir" },
];

export async function fetchLever(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const results = await Promise.allSettled(
    BOARDS.map(async (b) => {
      const data = await fetchJson<any>(
        `https://api.lever.co/v0/postings/${encodeURIComponent(b.token)}?mode=json`,
        { timeoutMs: 15000 },
      );
      return { b, jobs: Array.isArray(data) ? data : [] };
    }),
  );

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { b, jobs } = r.value;
    for (const j of jobs) {
      if (!j || !j.id || !j.text) continue;
      const url = j.hostedUrl || j.applyUrl || "";
      if (!/^https?:\/\//i.test(url)) continue;
      const cat = j.categories || {};
      const locParts = Array.isArray(cat.allLocations) && cat.allLocations.length ? cat.allLocations : [cat.location || ""];
      const location = clean([...new Set(locParts.map((s: any) => clean(s || "")).filter((s: string) => s && s !== "multiple"))]
        .join(" · "))
        .slice(0, 160);
      const wt = String(j.workplaceType || "").toLowerCase();
      const workType = wt === "remote" ? "Remote" : wt === "hybrid" ? "Hybrid" : wt === "onsite" ? "On-site" : "";
      const description = clean(j.descriptionPlain || "") || stripHtml(j.description || "");
      const createdAt = Number(j.createdAt);
      const raw: RawJob = {
        source: "lever",
        externalId: String(j.id),
        title: clean(j.text),
        company: b.name,
        location,
        workType,
        url,
        description: description.slice(0, 7000),
        postedAt: Number.isFinite(createdAt) ? safeIso(new Date(createdAt).toISOString()) : null,
        postedLabel: "",
        isRemote: wt === "remote" || /\bremote\b/i.test(location),
      };
      if (evaluateJob(raw).accepted) out.push(raw);
    }
  }
  return out;
}
