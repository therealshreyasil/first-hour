import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { LocType, JobStatus } from "./matcher";

const DATA_DIR = process.env.DATA_DIR || join(process.cwd(), "data");
mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = join(DATA_DIR, "firsthour.db");
export const db = new Database(DB_PATH, { create: true });
db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 12000;");

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  work_type TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  salary TEXT NOT NULL DEFAULT '',
  applicants TEXT NOT NULL DEFAULT '',
  posted_at TEXT,
  posted_label TEXT NOT NULL DEFAULT '',
  listed_date TEXT,
  fresh_at TEXT,
  sort_at TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  viewed_at TEXT,
  score INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]',
  reasons TEXT NOT NULL DEFAULT '[]',
  loc_type TEXT NOT NULL DEFAULT 'india',
  status TEXT NOT NULL DEFAULT 'new',
  applied_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  next_step_at TEXT,
  contact TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_sort ON jobs(sort_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  trigger TEXT NOT NULL DEFAULT 'auto',
  scanned INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  results TEXT NOT NULL DEFAULT '[]',
  duration_ms INTEGER
);
CREATE TABLE IF NOT EXISTS user_jobs (
  user_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  viewed_at TEXT,
  applied_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  next_step_at TEXT,
  contact TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_user_jobs_job ON user_jobs(job_id);
`);

export interface JobRow {
  id: string;
  source: string;
  external_id: string;
  title: string;
  company: string;
  location: string;
  work_type: string;
  url: string;
  description: string;
  salary: string;
  applicants: string;
  posted_at: string | null;
  posted_label: string;
  listed_date: string | null;
  fresh_at: string | null;
  sort_at: string;
  first_seen_at: string;
  last_seen_at: string;
  viewed_at: string | null;
  score: number;
  tags: string;
  reasons: string;
  loc_type: string;
  status: string;
  applied_at: string | null;
  notes: string;
  next_step: string;
  next_step_at: string | null;
  contact: string;
  updated_at: string;
}

export interface Job {
  id: string;
  source: string;
  external_id: string;
  title: string;
  company: string;
  location: string;
  work_type: string;
  url: string;
  description: string;
  salary: string;
  applicants: string;
  posted_at: string | null;
  posted_label: string;
  listed_date: string | null;
  fresh_at: string | null;
  sort_at: string;
  first_seen_at: string;
  last_seen_at: string;
  viewed_at: string | null;
  score: number;
  tags: string[];
  reasons: string[];
  loc_type: LocType;
  status: JobStatus;
  applied_at: string | null;
  notes: string;
  next_step: string;
  next_step_at: string | null;
  contact: string;
  updated_at: string;
}

export interface NewJobInput {
  id: string;
  source: string;
  external_id: string;
  title: string;
  company: string;
  location: string;
  work_type: string;
  url: string;
  description: string;
  salary: string;
  applicants: string;
  posted_at: string | null;
  posted_label: string;
  listed_date: string | null;
  fresh_at: string | null;
  sort_at: string;
  score: number;
  tags: string[];
  reasons: string[];
  loc_type: LocType;
}

export interface RunRecord {
  id: number;
  started_at: string;
  finished_at: string | null;
  trigger: string;
  scanned: number;
  inserted: number;
  results: { source: string; found: number; inserted: number; scanned: number; ms: number; error?: string }[];
  duration_ms: number | null;
}

function parseJsonArray(s: string): string[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function toJob(row: JobRow): Job {
  return {
    ...row,
    tags: parseJsonArray(row.tags),
    reasons: parseJsonArray(row.reasons),
    loc_type: (row.loc_type || "india") as LocType,
    status: (row.status || "new") as JobStatus,
  };
}

/* ---------------- settings ---------------- */

export function getSetting(key: string): string | null {
  const row = db.query("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | null;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function getNumSetting(key: string, fallback: number): number {
  const v = getSetting(key);
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/* ---------------- jobs ---------------- */

export function jobExists(id: string): boolean {
  return !!db.query("SELECT 1 AS x FROM jobs WHERE id = ?").get(id);
}

/** Shared job row joined with one account's own tracking fields. */
const USER_JOB_COLUMNS = `
  j.id, j.source, j.external_id, j.title, j.company, j.location, j.work_type, j.url, j.description, j.salary, j.applicants,
  j.posted_at, j.posted_label, j.listed_date, j.fresh_at, j.sort_at, j.first_seen_at, j.last_seen_at,
  u.viewed_at AS viewed_at,
  j.score, j.tags, j.reasons, j.loc_type,
  COALESCE(u.status, 'new') AS status,
  u.applied_at AS applied_at,
  COALESCE(u.notes, '') AS notes,
  COALESCE(u.next_step, '') AS next_step,
  u.next_step_at AS next_step_at,
  COALESCE(u.contact, '') AS contact,
  COALESCE(u.updated_at, j.updated_at) AS updated_at`;

/** Without a userId this is the single-user (owner) view backed by the jobs table itself. */
export function getJob(id: string, userId?: string): Job | null {
  if (!userId) {
    const row = db.query("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | null;
    return row ? toJob(row) : null;
  }
  const row = db
    .query(`SELECT ${USER_JOB_COLUMNS} FROM jobs j LEFT JOIN user_jobs u ON u.job_id = j.id AND u.user_id = ? WHERE j.id = ?`)
    .get(userId, id) as JobRow | null;
  return row ? toJob(row) : null;
}

export function listJobs(userId?: string): Job[] {
  if (!userId) {
    const rows = db.query("SELECT * FROM jobs ORDER BY sort_at DESC, first_seen_at DESC LIMIT 3000").all() as JobRow[];
    return rows.map(toJob);
  }
  const rows = db
    .query(
      `SELECT ${USER_JOB_COLUMNS} FROM jobs j LEFT JOIN user_jobs u ON u.job_id = j.id AND u.user_id = ? ORDER BY j.sort_at DESC, j.first_seen_at DESC LIMIT 3000`,
    )
    .all(userId) as JobRow[];
  return rows.map(toJob);
}

const insertStmt = db.query(`
INSERT OR IGNORE INTO jobs (
  id, source, external_id, title, company, location, work_type, url, description, salary, applicants,
  posted_at, posted_label, listed_date, fresh_at, sort_at, first_seen_at, last_seen_at,
  score, tags, reasons, loc_type, status, updated_at
) VALUES (
  $id, $source, $external_id, $title, $company, $location, $work_type, $url, $description, $salary, $applicants,
  $posted_at, $posted_label, $listed_date, $fresh_at, $sort_at, $now, $now,
  $score, $tags, $reasons, $loc_type, 'new', $now
)`);

const updateStmt = db.query(`
UPDATE jobs SET
  company = $company,
  location = $location,
  work_type = $work_type,
  url = $url,
  description = $description,
  salary = $salary,
  applicants = $applicants,
  posted_at = $posted_at,
  posted_label = $posted_label,
  listed_date = $listed_date,
  fresh_at = $fresh_at,
  sort_at = $sort_at,
  last_seen_at = $now,
  score = $score,
  tags = $tags,
  reasons = $reasons,
  loc_type = $loc_type
WHERE id = $id`);

function sortKey(j: {
  posted_at?: string | null;
  fresh_at?: string | null;
  listed_date?: string | null;
  first_seen_at?: string;
}): string {
  return j.posted_at || j.fresh_at || (j.listed_date ? `${j.listed_date}T00:00:00.000Z` : j.first_seen_at || new Date().toISOString());
}

/** bun:sqlite binds named parameters only when keys carry the `$` prefix. */
function dollar(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) out[`$${k}`] = v;
  return out;
}

/** Insert new jobs and refresh metadata of known ones. Never touches user tracking fields. */
export function upsertJobs(incoming: NewJobInput[], now = new Date().toISOString()): { inserted: number; seen: number } {
  let inserted = 0;
  let seen = 0;
  const tx = db.transaction((items: NewJobInput[]) => {
    for (const j of items) {
      const existing = db.query("SELECT * FROM jobs WHERE id = ?").get(j.id) as JobRow | null;
      if (!existing) {
        insertStmt.run(
          dollar({
            ...j,
            tags: JSON.stringify(j.tags),
            reasons: JSON.stringify(j.reasons),
            now,
          }) as any,
        );
        inserted++;
        continue;
      }
      const desc = (j.description || "").length > (existing.description || "").length ? j.description : existing.description;
      const merged = {
        ...j,
        description: desc,
        salary: j.salary || existing.salary,
        applicants: j.applicants || existing.applicants,
        posted_at: j.posted_at || existing.posted_at,
        posted_label: j.posted_label || existing.posted_label,
        listed_date: j.listed_date || existing.listed_date,
        fresh_at: j.fresh_at || existing.fresh_at,
        score: Math.max(j.score, existing.score),
        tags: JSON.stringify(j.score >= existing.score ? j.tags : parseJsonArray(existing.tags)),
        reasons: JSON.stringify(j.score >= existing.score ? j.reasons : parseJsonArray(existing.reasons)),
      };
      merged.sort_at = sortKey({ ...existing, ...merged });
      updateStmt.run(dollar({ ...merged, now }) as any);
      seen++;
    }
  });
  tx(incoming);
  return { inserted, seen };
}

const ALLOWED_PATCH = new Set([
  "status",
  "notes",
  "next_step",
  "next_step_at",
  "contact",
  "applied_at",
  "viewed_at",
]);

export function patchJob(
  id: string,
  patch: Record<string, unknown>,
  now = new Date().toISOString(),
  userId?: string,
): Job | null {
  const existing = getJob(id, userId);
  if (!existing) return null;
  const keys = Object.keys(patch).filter((k) => ALLOWED_PATCH.has(k));
  if (keys.length === 0) return existing;
  const sets: string[] = [];
  const params: Record<string, unknown> = userId
    ? { $user_id: userId, $job_id: id, $now: now }
    : { $id: id, $now: now };
  for (const k of keys) {
    let v = patch[k];
    if (k === "status") {
      if (!["new", "saved", "applied", "interview", "offer", "rejected", "hidden"].includes(String(v))) continue;
      v = String(v);
      // Stamp applied_at the first time a job is marked applied.
      if (v === "applied" && !existing.applied_at && !("applied_at" in patch)) {
        sets.push("applied_at = $applied_at");
        params.$applied_at = now;
      }
      // Moving the job back to the inbox clears the applied stamp.
      if (v === "new") {
        sets.push("applied_at = NULL");
      }
    }
    sets.push(`${k} = $${k}`);
    params[`$${k}`] = v === null || v === undefined ? null : String(v);
  }
  if (sets.length === 0) return existing;
  if (userId) {
    db.query("INSERT INTO user_jobs (user_id, job_id, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id, job_id) DO NOTHING").run(
      userId,
      id,
      now,
    );
    db.query(`UPDATE user_jobs SET ${sets.join(", ")}, updated_at = $now WHERE user_id = $user_id AND job_id = $job_id`).run(
      params as any,
    );
    return getJob(id, userId);
  }
  db.query(`UPDATE jobs SET ${sets.join(", ")}, updated_at = $now WHERE id = $id`).run(params as any);
  return getJob(id);
}

/* ---------------- runs ---------------- */

export function startRun(trigger: string): number {
  const form = new Date().toISOString();
  const row = db.query("INSERT INTO runs (started_at, trigger) VALUES (?, ?) RETURNING id").get(form, trigger) as { id: number };
  return row.id;
}

export function finishRun(
  id: number,
  scanned: number,
  inserted: number,
  results: RunRecord["results"],
  durationMs: number,
): void {
  db.query("UPDATE runs SET finished_at = ?, scanned = ?, inserted = ?, results = ?, duration_ms = ? WHERE id = ?").run(
    new Date().toISOString(),
    scanned,
    inserted,
    JSON.stringify(results),
    durationMs,
    id,
  );
}

export function recentRuns(limit = 10): RunRecord[] {
  const rows = db.query("SELECT * FROM runs ORDER BY id DESC LIMIT ?").all(limit) as any[];
  return rows.map((r) => ({
    ...r,
    results: (() => {
      try {
        const v = JSON.parse(r.results || "[]");
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    })(),
  }));
}
