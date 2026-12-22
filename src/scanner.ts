import { evaluateJob, inferWorkType } from "./matcher";
import type { JobRow, NewJobInput, RunRecord } from "./db";
import { db, finishRun } from "./db";
import { getNumSetting, getSetting, jobExists, recentRuns, setSetting, startRun, upsertJobs } from "./db";
import { fetchLinkedIn } from "./sources/linkedin";
import { fetchHN } from "./sources/hn";
import { fetchLever } from "./sources/lever";
import { fetchRemotive } from "./sources/remotive";
import { fetchRemoteOK } from "./sources/remoteok";
import { fetchWWR } from "./sources/wwr";
import { fetchAshby } from "./sources/ashby";
import { fetchGreenhouse } from "./sources/greenhouse";
import { fetchSmartRecruiters } from "./sources/smartrecruiters";
import { fetchGitHub } from "./sources/github";
import { fetchWebSearch } from "./sources/websearch";
import { fetchAdzuna } from "./sources/adzuna";
import { fetchJSearch } from "./sources/jsearch";
import { syncYCTargets, targetsMeta } from "./targets";
import { clean } from "./util";
import type { RawJob, SourceId } from "./sources/types";

export const ALL_SOURCES: SourceId[] = [
  "linkedin",
  "hn",
  "lever",
  "ashby",
  "greenhouse",
  "smartrecruiters",
  "github",
  "websearch",
  "remotive",
  "remoteok",
  "wwr",
  "adzuna",
  "jsearch",
];
export const DEFAULT_SOURCES: SourceId[] = [
  "linkedin",
  "hn",
  "lever",
  "ashby",
  "greenhouse",
  "smartrecruiters",
  "github",
  "remotive",
  "remoteok",
  "wwr",
];

const ADZUNA_EVERY_MS = 60 * 60e3; // hourly to stay inside free quota
const JSEARCH_EVERY_MS = 4 * 60 * 60e3; // every 4 hours to limit API quota
const LINKEDIN_WEEKLY_EVERY_MS = 20 * 60 * 60e3; // daily 7-day sweep
const GITHUB_EVERY_MS = 6 * 60 * 60e3; // stays under the 10 searches/min free limit
const WEBSEARCH_EVERY_MS = 12 * 60 * 60e3; // 4 queries x 2 per day, saves free credits

interface SourceStatus {
  lastAt: string | null;
  found: number;
  inserted: number;
  error?: string;
}

const scanState = {
  scanning: false,
  startedAt: null as string | null,
  nextRunAt: null as string | null,
};

let timer: ReturnType<typeof setTimeout> | null = null;

export function getPollMinutes(): number {
  return Math.max(5, Math.min(120, Math.round(getNumSetting("poll_minutes", 15))));
}

export function getEnabledSources(): SourceId[] {
  const raw = getSetting("enabled_sources");
  if (!raw) return [...ALL_SOURCES];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [...ALL_SOURCES];
    const filtered = ALL_SOURCES.filter((s) => v.includes(s) || s === "websearch");
    return filtered.length ? filtered : [...DEFAULT_SOURCES];
  } catch {
    return [...ALL_SOURCES];
  }
}

export function getSourceStatus(): Record<string, SourceStatus> {
  try {
    const v = JSON.parse(getSetting("source_status") || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function getIntegrations(): { adzuna: boolean; jsearch: boolean; serper: boolean } {
  const id = (getSetting("adzuna_app_id") || "").trim();
  const key = (getSetting("adzuna_app_key") || "").trim();
  const js = (getSetting("rapidapi_key") || "").trim();
  const serper = (getSetting("serper_key") || "").trim();
  return { adzuna: !!(id && key), jsearch: !!js, serper: !!serper };
}

export function getScanState() {
  return {
    scanning: scanState.scanning,
    startedAt: scanState.startedAt,
    nextRunAt: scanState.nextRunAt,
    pollMinutes: getPollMinutes(),
    enabledSources: getEnabledSources(),
    integrations: getIntegrations(),
    sourceStatus: getSourceStatus(),
    lastRun: recentRuns(1)[0] ?? null,
    targets: targetsMeta(),
  };
}

function armNext(): void {
  if (timer) clearTimeout(timer);
  const ms = getPollMinutes() * 60e3;
  scanState.nextRunAt = new Date(Date.now() + ms).toISOString();
  timer = setTimeout(() => {
    void runScan("auto");
  }, ms);
}

export function reschedule(): void {
  if (!scanState.scanning) armNext();
}

export function startScheduler(): void {
  setTimeout(() => {
    void runScan("startup");
  }, 1200);
}

export function triggerScan(trigger = "manual"): boolean {
  if (scanState.scanning) return false;
  void runScan(trigger);
  return true;
}

function mergeSourceStatus(source: string, patch: SourceStatus): string {
  const all = getSourceStatus();
  all[source] = patch;
  return JSON.stringify(all);
}

function dedupeById(items: NewJobInput[]): NewJobInput[] {
  const m = new Map<string, NewJobInput>();
  for (const it of items) {
    const prev = m.get(it.id);
    if (!prev || it.description.length > prev.description.length || it.score > prev.score) m.set(it.id, it);
  }
  return [...m.values()];
}

/**
 * One-time cleanup when the role scope narrows to Founder's Office / Finance / Finance & Ops.
 * Untouched jobs are re-scored; roles outside the new scope are removed. Tracked jobs are kept.
 */
function retightenStoredJobs(): void {
  if (getSetting("role_scope_v5") === "1") return;
  const rows = db.query("SELECT * FROM jobs WHERE status = 'new'").all() as JobRow[];
  const del = db.query("DELETE FROM jobs WHERE id = ?");
  const upd = db.query("UPDATE jobs SET score = ?, tags = ?, reasons = ?, loc_type = ? WHERE id = ?");
  const tx = db.transaction(() => {
    for (const r of rows) {
      const ev = evaluateJob({
        title: r.title,
        company: r.company,
        location: r.location,
        description: r.description,
        workType: r.work_type,
        isRemote: r.work_type === "Remote",
      });
      if (!ev.accepted) {
        // Keep jobs that any account has tracked, so cleanup never removes someone's pipeline.
        const tracked = db.query("SELECT 1 AS x FROM user_jobs WHERE job_id = ? AND status != 'new' LIMIT 1").get(r.id);
        if (!tracked) {
          db.query("DELETE FROM user_jobs WHERE job_id = ?").run(r.id);
          del.run(r.id);
        }
      } else upd.run(ev.score, JSON.stringify(ev.tags), JSON.stringify(ev.reasons), ev.locType, r.id);
    }
  });
  tx();
  setSetting("role_scope_v5", "1");
}

export async function runScan(trigger: string): Promise<void> {
  if (scanState.scanning) return;
  scanState.scanning = true;
  scanState.startedAt = new Date().toISOString();
  scanState.nextRunAt = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }

  const t0 = Date.now();
  const runId = startRun(trigger);
  const results: RunRecord["results"] = [];
  let scanned = 0;
  let insertedTotal = 0;

  try {
    retightenStoredJobs();

    const enabled = getEnabledSources();
    const everScanned = getSetting("ever_scanned") === "1";
    const now = Date.now();

    const adzunaId = (getSetting("adzuna_app_id") || "").trim();
    const adzunaKey = (getSetting("adzuna_app_key") || "").trim();
    const jsearchKey = (getSetting("rapidapi_key") || "").trim();
    const serperKey = (getSetting("serper_key") || "").trim();

    type Task = { source: SourceId; run: () => Promise<RawJob[]> };
    const tasks: Task[] = [];

    if (enabled.includes("linkedin")) {
      const weeklyAge = now - getNumSetting("linkedin_weekly_at", 0);
      // One 14-day catch-up pass after the role families change (Founder's Office / finance / finance & ops).
      const upgradeBackfill = getSetting("li_backfill_v3") !== "1";
      tasks.push({
        source: "linkedin",
        run: () =>
          fetchLinkedIn({
            known: jobExists,
            backfill: !everScanned || upgradeBackfill,
            weekly: !everScanned || weeklyAge > LINKEDIN_WEEKLY_EVERY_MS,
          }),
      });
    }
    if (enabled.includes("hn")) tasks.push({ source: "hn", run: () => fetchHN() });
    if (enabled.includes("lever")) tasks.push({ source: "lever", run: () => fetchLever() });
    if (enabled.includes("ashby")) tasks.push({ source: "ashby", run: () => fetchAshby() });
    if (enabled.includes("greenhouse")) tasks.push({ source: "greenhouse", run: () => fetchGreenhouse() });
    if (enabled.includes("smartrecruiters")) {
      tasks.push({ source: "smartrecruiters", run: () => fetchSmartRecruiters() });
    }
    if (enabled.includes("github")) {
      const last = getNumSetting("github_last_at", 0);
      if (!everScanned || now - last > GITHUB_EVERY_MS) {
        tasks.push({ source: "github", run: () => fetchGitHub() });
      }
    }
    if (serperKey && enabled.includes("websearch")) {
      const last = getNumSetting("websearch_last_at", 0);
      if (now - last > WEBSEARCH_EVERY_MS) {
        tasks.push({
          source: "websearch",
          run: () =>
            fetchWebSearch({
              apiKey: serperKey,
              rotation: getNumSetting("websearch_rotation", 0),
              count: 4,
            }),
        });
      }
    }
    if (enabled.includes("remotive")) tasks.push({ source: "remotive", run: () => fetchRemotive() });
    if (enabled.includes("remoteok")) tasks.push({ source: "remoteok", run: () => fetchRemoteOK() });
    if (enabled.includes("wwr")) tasks.push({ source: "wwr", run: () => fetchWWR() });

    if (adzunaId && adzunaKey && enabled.includes("adzuna")) {
      const last = getNumSetting("adzuna_last_at", 0);
      if (!everScanned || now - last > ADZUNA_EVERY_MS) {
        tasks.push({
          source: "adzuna",
          run: () => fetchAdzuna({ appId: adzunaId, appKey: adzunaKey, backfill: !everScanned }),
        });
      }
    }
    if (jsearchKey && enabled.includes("jsearch")) {
      const last = getNumSetting("jsearch_last_at", 0);
      if (!everScanned || now - last > JSEARCH_EVERY_MS) {
        tasks.push({ source: "jsearch", run: () => fetchJSearch({ apiKey: jsearchKey, backfill: !everScanned }) });
      }
    }

    for (const task of tasks) {
      const s0 = Date.now();
      let found = 0;
      let inserted = 0;
      let accepted = 0;
      let error: string | undefined;
      try {
        const raws = await task.run();
        found = raws.length;
        const fetchNow = new Date().toISOString();
        const evaluated: NewJobInput[] = [];

        for (const raw of raws) {
          if (!raw.externalId || !raw.title || !/^https?:\/\//i.test(raw.url || "")) continue;
          const ev = evaluateJob(raw);
          if (!ev.accepted) continue;
          accepted++;
          const postedAt = raw.postedAt || null;
          const freshAt = !postedAt && raw.freshHint ? fetchNow : null;
          const listedDate = raw.listedDate || (postedAt ? postedAt.slice(0, 10) : null);
          const sortAt = postedAt || freshAt || (listedDate ? `${listedDate}T00:00:00.000Z` : fetchNow);
          evaluated.push({
            id: `${raw.source}:${raw.externalId}`,
            source: raw.source,
            external_id: String(raw.externalId),
            title: clean(raw.title),
            company: clean(raw.company) || "—",
            location: clean(raw.location || ""),
            work_type: raw.workType || inferWorkType(raw.location || "", ev.locType),
            url: raw.url,
            description: (raw.description || "").trim().slice(0, 8000),
            salary: raw.salary || "",
            applicants: raw.applicants || "",
            posted_at: postedAt,
            posted_label: raw.postedLabel || "",
            listed_date: listedDate,
            fresh_at: freshAt,
            sort_at: sortAt,
            score: ev.score,
            tags: ev.tags,
            reasons: ev.reasons,
            loc_type: ev.locType,
          });
        }

        const res = upsertJobs(dedupeById(evaluated), fetchNow);
        inserted = res.inserted;

        if (task.source === "adzuna") setSetting("adzuna_last_at", String(Date.now()));
        if (task.source === "jsearch") setSetting("jsearch_last_at", String(Date.now()));
        if (task.source === "github") setSetting("github_last_at", String(Date.now()));
        if (task.source === "websearch") {
          const rot = getNumSetting("websearch_rotation", 0);
          setSetting("websearch_rotation", String((rot + 4) % 8));
          setSetting("websearch_last_at", String(Date.now()));
        }
      } catch (e: any) {
        error = String(e?.message || e).slice(0, 220);
      }

      scanned += accepted;
      insertedTotal += inserted;
      results.push({
        source: task.source,
        found,
        inserted,
        scanned: accepted,
        ms: Date.now() - s0,
        ...(error ? { error } : {}),
      });
      setSetting(
        "source_status",
        mergeSourceStatus(task.source, { lastAt: new Date().toISOString(), found, inserted, error }),
      );
    }

    // Cold-email targets: YC directory refresh (daily) + founder names (resumable).
    try {
      await syncYCTargets(80);
    } catch (e: any) {
      setSetting("targets_error", String(e?.message || e).slice(0, 200));
    }

    setSetting("ever_scanned", "1");
    setSetting("last_scan_at", new Date().toISOString());
  } catch (e) {
    console.error("[scan] failed:", e);
  } finally {
    finishRun(runId, scanned, insertedTotal, results, Date.now() - t0);
    scanState.scanning = false;
    scanState.startedAt = null;
    armNext();
  }
}
