import { clean, fetchJson, safeIso, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * SmartRecruiters public postings API (no API key needed).
 * Indian product companies that post on SmartRecruiters.
 */
const BOARDS: { id: string; name: string }[] = [
  { id: "Freshworks", name: "Freshworks" },
  { id: "Swiggy", name: "Swiggy" },
  { id: "Unacademy", name: "Unacademy" },
  { id: "Upstox", name: "Upstox" },
];

async function fetchDetail(companyId: string, postingId: string): Promise<{ url: string; description: string }> {
  try {
    const d = await fetchJson<any>(
      `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companyId)}/postings/${encodeURIComponent(postingId)}`,
      { timeoutMs: 12000 },
    );
    const sec = d?.jobAd?.sections || {};
    const description = [sec.companyDescription?.text, sec.jobDescription?.text, sec.qualifications?.text, sec.additionalInformation?.text]
      .filter(Boolean)
      .map((t: string) => stripHtml(t))
      .join("\n\n")
      .trim();
    const url = d?.postingUrl || d?.applyUrl || "";
    return { url, description };
  } catch {
    return { url: "", description: "" };
  }
}

export async function fetchSmartRecruiters(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const results = await Promise.allSettled(
    BOARDS.map(async (b) => {
      const postings: any[] = [];
      for (let offset = 0; offset < 300; offset += 100) {
        const data = await fetchJson<any>(
          `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(b.id)}/postings?limit=100&offset=${offset}`,
          { timeoutMs: 15000 },
        );
        const page = Array.isArray(data?.content) ? data.content : [];
        postings.push(...page);
        if (page.length < 100) break;
      }
      return { b, postings };
    }),
  );

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const { b, postings } = r.value;
    const candidates: { raw: RawJob; postingId: string }[] = [];
    for (const p of postings) {
      if (!p || !p.id || !p.name) continue;
      const loc = p.location || {};
      const parts = [loc.fullLocation, [loc.city, loc.region, loc.country].filter(Boolean).join(", ")].filter(Boolean);
      const location = clean(parts[0] || parts[1] || "").slice(0, 160);
      const isRemote = !!loc.remote || /\bremote\b/i.test(location);
      const raw: RawJob = {
        source: "smartrecruiters",
        externalId: String(p.id),
        title: clean(p.name),
        company: b.name,
        location,
        workType: loc.remote ? "Remote" : loc.hybrid ? "Hybrid" : "",
        url: "",
        description: "",
        postedAt: safeIso(p.releasedDate),
        postedLabel: "",
        isRemote,
      };
      const ev = evaluateJob({ ...raw, location: isRemote && !/remote/i.test(location) ? `${location} · Remote` : location });
      if (!ev.accepted) continue;
      raw.url = `https://jobs.smartrecruiters.com/${encodeURIComponent(b.id)}/${encodeURIComponent(String(p.id))}`;
      candidates.push({ raw, postingId: String(p.id) });
    }
    // Fetch the full description only for roles that passed the matcher.
    for (const c of candidates.slice(0, 30)) {
      const d = await fetchDetail(b.id, c.postingId);
      if (/^https?:\/\//i.test(d.url)) c.raw.url = d.url;
      if (d.description) c.raw.description = d.description.slice(0, 7000);
      out.push(c.raw);
    }
  }
  return out;
}
