import { clean, fetchJson, fmtSalary, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

const MAX_AGE_DAYS = 30;

/** Remote OK: public JSON feed (no API key needed). */
export async function fetchRemoteOK(): Promise<RawJob[]> {
  const data = await fetchJson<any[]>("https://remoteok.com/api", { timeoutMs: 30000 });
  const out: RawJob[] = [];
  const cutoff = Date.now() - MAX_AGE_DAYS * 86400e3;

  for (const j of Array.isArray(data) ? data : []) {
    if (!j || !j.id || !j.position) continue;
    const postedAt = j.date ? new Date(j.date).toISOString() : null;
    if (postedAt && Date.parse(postedAt) < cutoff) continue;
    const title = clean(j.position);
    const company = clean(j.company || "");
    const location = clean(j.location || "") || "Remote";
    const description = stripHtml(j.description || "");
    const ev = evaluateJob({ title, company, location, description: description.slice(0, 2500), isRemote: true });
    if (!ev.accepted) continue;
    out.push({
      source: "remoteok",
      externalId: String(j.id),
      title,
      company,
      location,
      workType: "Remote",
      url: j.apply_url || j.url || `https://remoteok.com/remote-jobs/${j.slug || j.id}`,
      description: description.slice(0, 6000),
      salary: fmtSalary(j.salary_min, j.salary_max),
      postedAt,
      postedLabel: "",
      isRemote: true,
    });
  }
  return out;
}
