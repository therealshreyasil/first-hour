import { clean, fetchJson, fmtSalary, safeIso, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

export interface AdzunaCfg {
  appId: string;
  appKey: string;
  backfill: boolean;
}

const QUERIES = [
  { what: "founder office", where: "Bengaluru, Karnataka" },
  { what: "chief of staff", where: "Bengaluru, Karnataka" },
  { what: "finance and operations", where: "Bengaluru, Karnataka" },
  { what: "strategic finance", where: "Bengaluru, Karnataka" },
  { what: "finance analyst", where: "Bengaluru, Karnataka" },
  { what: "finance associate", where: "Bengaluru, Karnataka" },
  { what: "investor relations", where: "Bengaluru, Karnataka" },
  { what: "fundraising", where: "Bengaluru, Karnataka" },
  { what: "founder office remote", where: "India" },
  { what: "finance remote", where: "India" },
  { what: "investor relations remote", where: "India" },
];

/** Adzuna India (optional, needs free app_id + app_key). Good for Indian startup / Naukri-style listings. */
export async function fetchAdzuna(cfg: AdzunaCfg): Promise<RawJob[]> {
  const maxDays = cfg.backfill ? 14 : 2;
  const out: RawJob[] = [];
  const seen = new Set<string>();
  let ok = 0;
  let lastError: unknown = null;

  for (const q of QUERIES) {
    const params = new URLSearchParams({
      app_id: cfg.appId,
      app_key: cfg.appKey,
      results_per_page: "30",
      what: q.what,
      where: q.where,
      max_days_old: String(maxDays),
      sort_by: "date",
      "content-type": "application/json",
    });
    try {
      const data = await fetchJson<any>(`https://api.adzuna.com/v1/api/jobs/in/search/1?${params.toString()}`, {
        timeoutMs: 20000,
      });
      ok++;
      for (const r of data?.results || []) {
        const id = String(r.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const title = clean(r.title);
        const company = clean(r.company?.display_name || "");
        const location = clean(r.location?.display_name || "");
        const description = stripHtml(r.description || "");
        const ev = evaluateJob({ title, company, location, description: description.slice(0, 2500) });
        if (!ev.accepted) continue;
        out.push({
          source: "adzuna",
          externalId: id,
          title,
          company,
          location,
          url: r.redirect_url || "",
          description: description.slice(0, 6000),
          salary: fmtSalary(r.salary_min, r.salary_max, r.salary_currency || "INR"),
          postedAt: safeIso(r.created),
          postedLabel: "",
          isRemote: /remote/i.test(`${title} ${location}`),
        });
      }
    } catch (e) {
      lastError = e;
    }
  }
  if (ok === 0 && lastError) throw new Error(`Adzuna: ${(lastError as Error).message || "request failed"}`);
  return out;
}
