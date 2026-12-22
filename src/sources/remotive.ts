import { clean, fetchJson, safeIso, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

const MAX_AGE_DAYS = 30;

/** Remotive: remote-first startup jobs (no API key needed). */
export async function fetchRemotive(): Promise<RawJob[]> {
  const data = await fetchJson<any>("https://remotive.com/api/remote-jobs", { timeoutMs: 35000 });
  const jobs: any[] = data?.jobs || [];
  const out: RawJob[] = [];
  const cutoff = Date.now() - MAX_AGE_DAYS * 86400e3;

  for (const j of jobs) {
    if (!j || !j.id) continue;
    const title = clean(j.title);
    const company = clean(j.company_name || "");
    const location = clean(j.candidate_required_location || "") || "Remote";
    const postedAt = safeIso(j.publication_date);
    if (postedAt && Date.parse(postedAt) < cutoff) continue;
    const description = stripHtml(j.description || "");
    const ev = evaluateJob({
      title,
      company,
      location,
      description: description.slice(0, 2500),
      isRemote: true,
    });
    if (!ev.accepted) continue;
    out.push({
      source: "remotive",
      externalId: String(j.id),
      title,
      company,
      location,
      workType: "Remote",
      url: j.url || "",
      description: description.slice(0, 6000),
      salary: clean(j.salary || ""),
      postedAt,
      postedLabel: "",
      isRemote: true,
    });
  }
  return out;
}
