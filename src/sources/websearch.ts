import { clean, fetchJson, safeIso } from "../util";
import { evaluateJob } from "../matcher";
import type { RawJob } from "./types";

/**
 * Optional Google web search through Serper (serper.dev, free key needed).
 * Finds hiring posts that show up in Google results from X/Twitter, Instagram,
 * LinkedIn posts, Wellfound, Cutshort and similar sites that block direct scraping.
 * Four queries rotate per run to stay inside the free 2,500-query allowance.
 */
const QUERIES = [
  `site:x.com ("founder's office" OR "finance and operations") hiring (India OR remote OR Bangalore)`,
  `site:x.com ("strategic finance" OR "investor relations") hiring (India OR remote)`,
  `site:twitter.com ("founder's office" OR "finance and operations") hiring India OR remote`,
  `site:instagram.com ("founder's office" OR "finance and operations") hiring`,
  `site:linkedin.com/posts ("founder's office" OR "finance and operations") hiring India`,
  `site:linkedin.com/posts ("strategic finance" OR "investor relations") hiring India OR remote`,
  `site:wellfound.com ("founder's office" OR "finance and operations") India OR remote`,
  `site:cutshort.io OR site:internshala.com ("founder's office" OR "finance and operations")`,
];

const LOCATION_RE = /\b(bengaluru|bangalore|india|remote|worldwide|anywhere|global|mumbai|delhi|gurugram|hyderabad|chennai|pune)\b/gi;
const HOSTS = new Set(["x.com", "twitter.com", "linkedin.com", "instagram.com"]);

function companyFrom(title: string, link: string): string {
  const m = title.match(/^(.{2,60}?)\s+(?:on\s+(?:X|Twitter|LinkedIn|Instagram)|[|–-])\s*/i);
  if (m && !/^(home|jobs?|hiring|search)/i.test(m[1].trim())) return clean(m[1]);
  try {
    const host = new URL(link).hostname.replace(/^www\./i, "");
    if (HOSTS.has(host)) return host === "x.com" || host === "twitter.com" ? "X post" : host.split(".")[0].replace(/^\w/, (c) => c.toUpperCase()) + " post";
    return clean(host.split(".")[0].replace(/[-_]+/g, " "));
  } catch {
    return "Web result";
  }
}

export interface WebSearchCfg {
  apiKey: string;
  rotation: number;
  count?: number;
}

export async function fetchWebSearch(cfg: WebSearchCfg): Promise<RawJob[]> {
  const out: RawJob[] = [];
  const n = Math.max(1, cfg.count || 4);
  const start = ((cfg.rotation % QUERIES.length) + QUERIES.length) % QUERIES.length;
  const picked = Array.from({ length: n }, (_, i) => QUERIES[(start + i) % QUERIES.length]);
  let ok = 0;
  let lastError: unknown = null;

  for (const q of picked) {
    try {
      const data = await fetchJson<any>("https://google.serper.dev/search", {
        method: "POST",
        timeoutMs: 20000,
        headers: { "Content-Type": "application/json", "X-API-KEY": cfg.apiKey },
        body: JSON.stringify({ q, gl: "in", hl: "en", num: 10, tbs: "qdr:w" }),
      });
      ok++;
      for (const o of data?.organic || []) {
        const link = String(o?.link || "");
        if (!/^https?:\/\//i.test(link)) continue;
        const title = clean(o.title || "").slice(0, 160);
        if (!title) continue;
        const snippet = clean(o.snippet || "");
        const text = `${title} ${snippet}`;
        const locs = [...new Set((text.match(LOCATION_RE) || []).map((s: string) => s.toLowerCase()))];
        const location = locs.join(" · ");
        const workType = locs.some((l) => ["remote", "anywhere", "worldwide"].includes(l)) ? "Remote" : "";
        const raw: RawJob = {
          source: "websearch",
          externalId: link,
          title,
          company: companyFrom(title, link),
          location,
          workType,
          url: link,
          description: snippet,
          postedAt: safeIso(o.date),
          postedLabel: "",
          isRemote: workType === "Remote",
        };
        if (evaluateJob(raw).accepted) out.push(raw);
      }
    } catch (e) {
      lastError = e;
    }
  }
  if (ok === 0 && lastError) throw new Error(`Web search: ${(lastError as Error).message || "request failed"}`);
  return out;
}
