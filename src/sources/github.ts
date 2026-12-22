import { clean, fetchJson, stripHtml } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * GitHub public issues search (no API key needed, rate limited to 10 searches/min).
 * Some startups and job-board repos publish hiring posts as GitHub issues.
 */
const QUERIES = [
  `"founder's office" hiring`,
  `"founder's office" job`,
  `"finance and operations" hiring`,
  `"strategic finance" hiring`,
  `"finance associate" hiring India`,
  `"chief of staff" hiring India`,
];

const LOCATION_RE = /\b(bengaluru|bangalore|india|remote|worldwide|anywhere|global|mumbai|delhi|gurugram|hyderabad|chennai|pune)\b/gi;
const ROLE_HINT = /(founder'?s?\s+office|chief\s+of\s+staff|finance\s*(&|and)\s*operations|finance|investor\s+relations|fundraising|capital\s+raising|special\s+projects)/i;

export async function fetchGitHub(): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const since = new Date(Date.now() - 14 * 86400e3).toISOString().slice(0, 10);
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "FirstHourJobRadar" };
  let blocked = false;

  for (const q of QUERIES) {
    if (blocked) break;
    const url =
      "https://api.github.com/search/issues?q=" +
      encodeURIComponent(`${q} created:>=${since} in:title,body`) +
      "&sort=created&order=desc&per_page=20";
    let data: any;
    try {
      data = await fetchJson<any>(url, { timeoutMs: 15000, headers });
    } catch {
      blocked = true;
      break;
    }
    for (const it of data?.items || []) {
      if (!it || !it.id || !it.title || !/^https?:\/\//i.test(it.html_url || "")) continue;
      const body = stripHtml(it.pull_request ? "" : it.body || "");
      const text = `${it.title}\n${body}`;
      if (!ROLE_HINT.test(it.title) && !ROLE_HINT.test(body.slice(0, 400))) continue;
      const locs = [...new Set((text.match(LOCATION_RE) || []).map((s: string) => s.toLowerCase()))];
      const location = locs.join(" · ");
      const workType = locs.includes("remote") || locs.includes("anywhere") || locs.includes("worldwide") ? "Remote" : "";
      const companyLine = body.match(/Company:\s*([^\n]{1,60})/i)?.[1];
      const repoName = String(it.repository_url || "").split("/").pop() || "";
      const company = clean(companyLine || repoName.replace(/[-_]+/g, " ")) || "GitHub post";
      const raw: RawJob = {
        source: "github",
        externalId: String(it.id),
        title: clean(it.title).slice(0, 140),
        company,
        location,
        workType,
        url: it.html_url,
        description: `${it.title}\n\n${body}`.slice(0, 6000),
        postedAt: it.created_at || null,
        postedLabel: "",
        isRemote: workType === "Remote",
      };
      if (evaluateJob(raw).accepted) out.push(raw);
    }
  }
  return out;
}
