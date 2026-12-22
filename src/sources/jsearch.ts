import { clean, fetchJson, fmtSalary, parseRelativeToIso, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

export interface JSearchCfg {
  apiKey: string;
  backfill: boolean;
}

const QUERIES = [
  "founder's office jobs in Bengaluru",
  "chief of staff jobs in Bengaluru",
  "finance and operations jobs in Bengaluru",
  "strategic finance jobs in Bengaluru",
  "finance analyst jobs in Bengaluru",
  "investor relations jobs in Bengaluru",
  "fundraising jobs in Bengaluru",
  "founder's office remote jobs in India",
  "finance and operations remote jobs in India",
  "investor relations remote jobs in India",
  "founder's office remote jobs worldwide",
];

/** JSearch on RapidAPI = Google for Jobs: LinkedIn, Indeed, Naukri, Wellfound and more. Optional key. */
export async function fetchJSearch(cfg: JSearchCfg): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const seen = new Set<string>();
  const datePosted = cfg.backfill ? "week" : "day";
  let ok = 0;
  let lastError: unknown = null;

  for (const q of QUERIES) {
    const params = new URLSearchParams({
      query: q,
      page: "1",
      num_pages: "1",
      date_posted: datePosted,
      employment_types: "FULLTIME",
    });
    try {
      const data = await fetchJson<any>(`https://jsearch.p.rapidapi.com/search?${params.toString()}`, {
        timeoutMs: 25000,
        headers: {
          "X-RapidAPI-Key": cfg.apiKey,
          "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
        },
      });
      ok++;
      for (const r of data?.data || []) {
        const id = String(r.job_id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const title = clean(r.job_title);
        const company = clean(r.employer_name || "");
        const baseLoc =
          clean(r.job_location || "") ||
          [r.job_city, r.job_state, r.job_country].filter(Boolean).map(clean).join(", ");
        const location = `${baseLoc}${r.job_is_remote ? " · Remote" : ""}`.trim();
        const description = stripHtml(r.job_description || "");
        const postedAt =
          (r.job_posted_at_datetime_utc
            ? new Date(
                /[zZ]|[+-]\d\d:?\d\d$/.test(r.job_posted_at_datetime_utc)
                  ? r.job_posted_at_datetime_utc
                  : `${r.job_posted_at_datetime_utc}Z`,
              ).toISOString()
            : null) || parseRelativeToIso(r.job_posted_at);
        const ev = evaluateJob({
          title,
          company,
          location,
          description: description.slice(0, 2500),
          isRemote: !!r.job_is_remote,
        });
        if (!ev.accepted) continue;
        const currency = r.job_salary_currency || r.job_min_salary_currency || "";
        out.push({
          source: "jsearch",
          externalId: id,
          title,
          company,
          location,
          url: r.job_apply_link || r.job_google_link || "",
          description: description.slice(0, 6000),
          salary: fmtSalary(r.job_min_salary, r.job_max_salary, currency),
          postedAt,
          postedLabel: clean(r.job_posted_at || ""),
          isRemote: !!r.job_is_remote,
        });
      }
    } catch (e) {
      lastError = e;
    }
  }
  if (ok === 0 && lastError) throw new Error(`JSearch: ${(lastError as Error).message || "request failed"}`);
  return out;
}
