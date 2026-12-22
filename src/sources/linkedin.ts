import { getSetting, setSetting } from "../db";
import { evaluateJob } from "../matcher";
import { clean, fetchText, parseRelativeToIso, sleep, stripHtml } from "../util";
import type { RawJob } from "./types";

/**
 * LinkedIn public (guest) job search.
 *
 * The guest endpoint rate-limits bursts, so requests are paced (~6s apart),
 * retried once on HTTP 429, and the workload is rotated across scans:
 *  - Core queries run every scan over the last hour (the 1-hour apply window).
 *  - Two rotating queries run over the last 4 hours.
 *  - A once-a-day sweep covers active roles posted in the last 7 days.
 *  - The first run (or a role upgrade) backfills 14 days, resumable.
 */

const FRESH_CORE = ["founder's office", "finance and operations", "finance", "investor relations"];
const FRESH_ROTATE = [
  "chief of staff",
  "fundraising",
  "strategic finance",
  "finance analyst",
  "finance associate",
  "founder associate",
  "special projects",
  "office of the ceo",
];
const WEEKLY_QUERIES = [
  "founder's office",
  "finance and operations",
  "finance",
  "strategic finance",
  "investor relations",
  "fundraising",
  "chief of staff",
  "finance analyst",
];
const BACKFILL_QUERIES = WEEKLY_QUERIES;

const LOCATIONS = [
  { location: "Bengaluru, Karnataka, India", remoteOnly: false },
  { location: "India", remoteOnly: true },
  // Remote roles at global startups, open to any location.
  { location: "Worldwide", remoteOnly: true },
];

const BASE = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search";
const DETAIL_BASE = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/";

const SEARCH_GAP_MS = 6000;
const DETAIL_GAP_MS = 3200;
const RETRY_WAIT_MS = 9000;
const MAX_DETAILS = 16;

let lastRequestAt = 0;

async function pace(gap: number): Promise<void> {
  const wait = lastRequestAt + gap + Math.floor(Math.random() * 1200) - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

interface LiResponse {
  status: number;
  ok: boolean;
  text: string;
}

async function liGet(url: string, gap: number): Promise<LiResponse | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await pace(attempt === 0 ? gap : RETRY_WAIT_MS);
    let res: LiResponse;
    try {
      res = await fetchText(url, { timeoutMs: 20000, headers: { Accept: "text/html,application/xhtml+xml" } });
    } catch {
      return null;
    }
    if (res.status === 429 || res.status === 999) {
      if (attempt === 0) continue; // wait, then retry once
      return res;
    }
    return res;
  }
  return null;
}

export interface LinkedInOpts {
  known: (id: string) => boolean;
  /** First-ever run / upgrade: pull a 14-day backlog. */
  backfill: boolean;
  /** Daily catch-up pass over active roles from the last 7 days. */
  weekly: boolean;
}

function parseCards(html: string): RawJob[] {
  const out: RawJob[] = [];
  const chunks = html.split(/<li\b/i);
  for (const chunk of chunks) {
    const idm = chunk.match(/data-entity-urn="urn:li:jobPosting:(\d+)"/);
    if (!idm) continue;
    const id = idm[1];
    const title = clean(
      chunk.match(/base-search-card__title[^>]*>\s*([\s\S]*?)<\/h3>/)?.[1] ||
        chunk.match(/<span class="sr-only">\s*([\s\S]*?)<\/span>/)?.[1] ||
        "",
    );
    if (!title) continue;
    const company = clean(
      chunk.match(/base-search-card__subtitle[\s\S]*?<a[^>]*>\s*([\s\S]*?)<\/a>/)?.[1] ||
        chunk.match(/base-search-card__subtitle[^>]*>\s*([\s\S]*?)<\/h4>/)?.[1] ||
        "",
    );
    const location = clean(chunk.match(/job-search-card__location[^>]*>\s*([\s\S]*?)<\/span>/)?.[1] || "");
    const dateStr = chunk.match(/datetime="([^"]+)"/)?.[1] || "";
    const postedLabel = clean(chunk.match(/<time[^>]*>([\s\S]*?)<\/time>/)?.[1] || "");
    const listedDate = /^\d{4}-\d{2}-\d{2}/.test(dateStr) ? dateStr.slice(0, 10) : null;
    const postedAt = parseRelativeToIso(postedLabel);
    out.push({
      source: "linkedin",
      externalId: id,
      title,
      company,
      location,
      url: `https://www.linkedin.com/jobs/view/${id}/`,
      postedAt,
      postedLabel,
      listedDate,
      isRemote: /\bremote\b/i.test(location),
      freshHint: false,
    });
  }
  return out;
}

interface Ctx {
  found: Map<string, RawJob>;
  stop: boolean;
  okCount: number;
  attempted: number;
}

async function searchInto(
  ctx: Ctx,
  keyword: string,
  loc: { location: string; remoteOnly: boolean },
  tpr: string,
  start: number,
  freshHint: boolean,
): Promise<void> {
  if (ctx.stop) return;
  const params = new URLSearchParams({
    keywords: keyword,
    location: loc.location,
    f_TPR: tpr,
    sortBy: "DD",
    start: String(start),
  });
  if (loc.remoteOnly) params.set("f_WT", "2");
  ctx.attempted++;
  const res = await liGet(`${BASE}?${params.toString()}`, SEARCH_GAP_MS);
  if (!res) return;
  if (res.status === 429 || res.status === 999) {
    ctx.stop = true;
    return;
  }
  if (!res.ok) return;
  ctx.okCount++;
  for (const raw of parseCards(res.text)) {
    raw.freshHint = freshHint;
    const key = `linkedin:${raw.externalId}`;
    const prev = ctx.found.get(key);
    if (!prev) ctx.found.set(key, raw);
    else if (raw.freshHint && !prev.freshHint) {
      ctx.found.set(key, { ...prev, freshHint: true, postedAt: prev.postedAt || raw.postedAt });
    }
  }
}

async function enrich(raw: RawJob): Promise<void> {
  try {
    const res = await liGet(`${DETAIL_BASE}${raw.externalId}`, DETAIL_GAP_MS);
    if (!res || !res.ok) return;
    const html = res.text;

    const descHtml = html.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (descHtml) {
      const d = stripHtml(descHtml);
      if (d.length > (raw.description || "").length) raw.description = d.slice(0, 7000);
    }

    const postedLabel = clean(html.match(/posted-time-ago__text[^>]*>\s*([^<]+)/)?.[1] || "");
    if (postedLabel) {
      raw.postedLabel = postedLabel;
      const iso = parseRelativeToIso(postedLabel);
      if (iso) {
        raw.postedAt = iso;
        raw.freshHint = false;
      }
    }

    const applicants =
      clean(html.match(/num-applicants__caption[^>]*>\s*([^<]+)/)?.[1] || "") ||
      (/Be an early applicant/i.test(html) ? "Be an early applicant" : "");
    if (applicants) raw.applicants = applicants;

    const wt = clean(html.match(/workplace-type[^>]*>\s*([^<]+)/)?.[1] || "");
    if (/remote/i.test(wt)) raw.isRemote = true;
    if (/hybrid/i.test(wt) && raw.location && !/hybrid/i.test(raw.location)) raw.location = `${raw.location} (Hybrid)`;
    if (/on-site/i.test(wt) && raw.location && !/on-site/i.test(raw.location)) raw.location = `${raw.location} (On-site)`;
  } catch {
    // Keep card data when the detail request fails.
  }
}

async function runResumableSweep(
  ctx: Ctx,
  key: "li_backfill_idx" | "li_weekly_idx",
  queries: string[],
  tpr: string,
  perScan: number,
): Promise<boolean> {
  const total = queries.length;
  let idx = Math.max(0, Math.min(total, parseInt(getSetting(key) || "0", 10) || 0));
  let done = 0;
  while (!ctx.stop && done < perScan && idx < total) {
    const q = queries[idx];
    for (const loc of LOCATIONS) {
      if (ctx.stop) break;
      await searchInto(ctx, q, loc, tpr, 0, false);
    }
    if (ctx.stop) break;
    idx++;
    done++;
    setSetting(key, String(idx));
  }
  if (!ctx.stop && idx >= total) {
    setSetting(key, "0");
    return true;
  }
  return false;
}

export async function fetchLinkedIn(opts: LinkedInOpts): Promise<RawJob[]> {
  const ctx: Ctx = { found: new Map(), stop: false, okCount: 0, attempted: 0 };

  // Rotate two extra queries per scan.
  const rotations = Math.max(1, FRESH_ROTATE.length);
  const rot = Math.abs(parseInt(getSetting("li_rotation") || "0", 10)) || 0;
  const extra = [FRESH_ROTATE[rot % rotations], FRESH_ROTATE[(rot + 1) % rotations]];
  setSetting("li_rotation", String((rot + 2) % rotations));

  type Pass = { q: string; tpr: string; freshHint: boolean; pages: number };
  const freshPasses: Pass[] = [
    ...FRESH_CORE.map((q) => ({ q, tpr: "r3600", freshHint: true, pages: 1 })),
    ...extra.map((q) => ({ q, tpr: "r14400", freshHint: false, pages: 1 })),
  ];

  for (const loc of LOCATIONS) {
    for (const pass of freshPasses) {
      if (ctx.stop) break;
      await searchInto(ctx, pass.q, loc, pass.tpr, 0, pass.freshHint);
    }
    if (ctx.stop) break;
  }

  // Upgrade / first-run backfill (14 days), resumable: two queries per scan.
  let backfillDone = false;
  if (!ctx.stop && opts.backfill) {
    backfillDone = await runResumableSweep(ctx, "li_backfill_idx", BACKFILL_QUERIES, "r1209600", 2);
    if (!ctx.stop && backfillDone) setSetting("li_backfill_v2", "1");
  }

  // Daily sweep: active roles posted in the last 7 days, resumable across scans.
  let weeklyDone = false;
  if (!ctx.stop && !opts.backfill && opts.weekly) {
    weeklyDone = await runResumableSweep(ctx, "li_weekly_idx", WEEKLY_QUERIES, "r604800", 2);
  }

  if (ctx.attempted > 0 && ctx.okCount === 0) {
    throw new Error("LinkedIn is rate limiting this network right now. It will retry on the next scan.");
  }

  // Enrich new, relevant candidates with description, exact posted time and applicant count.
  const toEnrich = [...ctx.found.values()]
    .filter((j) => !opts.known(`linkedin:${j.externalId}`))
    .filter((j) => evaluateJob(j).accepted)
    .slice(0, MAX_DETAILS);
  for (const j of toEnrich) {
    await enrich(j);
  }

  // Only mark a sweep as done when it was not cut short by rate limiting.
  if (!ctx.stop) {
    if (opts.backfill && backfillDone) setSetting("linkedin_weekly_at", String(Date.now()));
    if (!opts.backfill && opts.weekly && weeklyDone) setSetting("linkedin_weekly_at", String(Date.now()));
  }

  return [...ctx.found.values()];
}
