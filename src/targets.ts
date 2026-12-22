import { db, getNumSetting, getSetting, setSetting } from "./db";
import { clean, decodeEntities, fetchJson, fetchText } from "./util";
import type { Founder } from "./types-target";

export type { Founder } from "./types-target";

/**
 * Cold-email targets: early-stage YC startups in India, Bangalore and remote-first
 * worldwide, with founder names and LinkedIn URLs read from public YC pages.
 * Target data is separate from jobs so the inbox stays focused on open roles.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  batch TEXT NOT NULL DEFAULT '',
  team_size INTEGER NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  directory_url TEXT NOT NULL DEFAULT '',
  one_liner TEXT NOT NULL DEFAULT '',
  bucket TEXT NOT NULL DEFAULT 'india',
  founders TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT NOT NULL DEFAULT '',
  emailed_at TEXT,
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_targets_bucket ON targets(bucket);
CREATE INDEX IF NOT EXISTS idx_targets_status ON targets(status);
CREATE TABLE IF NOT EXISTS user_targets (
  user_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT NOT NULL DEFAULT '',
  emailed_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, target_id)
);
`);

export const TARGETS_EVERY_MS = 20 * 3600e3;

export interface Target {
  id: string;
  name: string;
  batch: string;
  team_size: number;
  location: string;
  website: string;
  directory_url: string;
  one_liner: string;
  bucket: string;
  founders: Founder[];
  status: string;
  notes: string;
  emailed_at: string | null;
  first_seen_at: string;
  updated_at: string;
}

interface TargetRow extends Omit<Target, "founders"> {
  founders: string;
}

function toTarget(r: TargetRow): Target {
  let founders: Founder[] = [];
  try {
    const v = JSON.parse(r.founders || "[]");
    if (Array.isArray(v)) founders = v.filter((f: any) => f && f.name);
  } catch {}
  return { ...r, founders };
}

/** Shared target joined with one account's own tracking fields. */
const USER_TARGET_COLUMNS = `
  t.id, t.name, t.batch, t.team_size, t.location, t.website, t.directory_url, t.one_liner, t.bucket, t.founders,
  COALESCE(u.status, 'new') AS status,
  COALESCE(u.notes, '') AS notes,
  u.emailed_at AS emailed_at,
  t.first_seen_at,
  COALESCE(u.updated_at, t.updated_at) AS updated_at`;

export function listTargets(userId?: string): Target[] {
  const rows = (
    userId
      ? db
          .query(
            `SELECT ${USER_TARGET_COLUMNS} FROM targets t LEFT JOIN user_targets u ON u.target_id = t.id AND u.user_id = ? ORDER BY t.first_seen_at DESC, t.name ASC`,
          )
          .all(userId)
      : db.query("SELECT * FROM targets ORDER BY first_seen_at DESC, name ASC").all()
  ) as TargetRow[];
  return rows.map(toTarget);
}

export function getTarget(id: string, userId?: string): Target | null {
  const row = (
    userId
      ? db.query(`SELECT ${USER_TARGET_COLUMNS} FROM targets t LEFT JOIN user_targets u ON u.target_id = t.id AND u.user_id = ? WHERE t.id = ?`).get(userId, id)
      : db.query("SELECT * FROM targets WHERE id = ?").get(id)
  ) as TargetRow | null;
  return row ? toTarget(row) : null;
}

export function targetsMeta(): { count: number; refreshedAt: string | null; error: string | null } {
  const count = (db.query("SELECT COUNT(*) AS n FROM targets").get() as { n: number }).n;
  const at = getSetting("targets_refreshed_at");
  const refreshedAt = at && Number(at) > 0 ? new Date(Number(at)).toISOString() : null;
  return { count, refreshedAt, error: getSetting("targets_error") || null };
}

export function patchTarget(id: string, patch: Record<string, unknown>, userId?: string): Target | null {
  const existing = getTarget(id, userId);
  if (!existing) return null;
  const now = new Date().toISOString();
  const sets: string[] = [];
  const params: Record<string, unknown> = userId
    ? { $user_id: userId, $target_id: id, $now: now }
    : { $id: id, $now: now };
  if (typeof patch.status === "string" && ["new", "emailed", "replied", "closed"].includes(patch.status)) {
    sets.push("status = $status");
    params.$status = patch.status;
    if (patch.status === "emailed" && !existing.emailed_at) {
      sets.push("emailed_at = $emailed_at");
      params.$emailed_at = now;
    }
    if (patch.status === "new") sets.push("emailed_at = NULL");
  }
  if (typeof patch.notes === "string") {
    sets.push("notes = $notes");
    params.$notes = patch.notes.slice(0, 4000);
  }
  if (!sets.length) return existing;
  if (userId) {
    db.query("INSERT INTO user_targets (user_id, target_id, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id, target_id) DO NOTHING").run(
      userId,
      id,
      now,
    );
    db.query(`UPDATE user_targets SET ${sets.join(", ")}, updated_at = $now WHERE user_id = $user_id AND target_id = $target_id`).run(
      params as any,
    );
    return getTarget(id, userId);
  }
  db.query(`UPDATE targets SET ${sets.join(", ")}, updated_at = $now WHERE id = $id`).run(params as any);
  return getTarget(id);
}

/* ---------------- YC directory ---------------- */

function batchYear(batch: string): number {
  const m = String(batch || "").match(/([WSws])(\d{2})/);
  if (!m) return 0;
  const yy = parseInt(m[2], 10);
  const year = yy >= 50 ? 1900 + yy : 2000 + yy;
  return m[1].toUpperCase() === "W" ? year + 1 : year; // W27 = Winter 2027
}

function inIndia(c: any): boolean {
  const regions: string[] = Array.isArray(c?.regions) ? c.regions : [];
  const locs: string[] = Array.isArray(c?.locations) ? c.locations : [];
  return regions.includes("India") || locs.some((l) => /india|bengaluru|bangalore|mumbai|delhi|gurugram|gurgaon|hyderabad|chennai|pune|noida|kolkata/i.test(String(l)));
}

function isBangalore(c: any): boolean {
  const locs: string[] = Array.isArray(c?.locations) ? c.locations : [];
  return locs.some((l) => /bengaluru|bangalore|karnataka/i.test(String(l)));
}

function isRemote(c: any): boolean {
  const regions: string[] = Array.isArray(c?.regions) ? c.regions : [];
  return regions.some((r) => /remote/i.test(String(r)));
}

async function fetchYcDirectory(): Promise<{ list: any[]; partialError?: string }> {
  const found = new Map<string, any>();
  let partialError: string | undefined;

  async function crawl(region: string, maxPages: number) {
    const firstUrl = `https://api.ycombinator.com/v0.1/companies?regions=${encodeURIComponent(region)}&limit=100&page=1`;
    let totalPages = maxPages;
    try {
      const first = await fetchJson<any>(firstUrl, { timeoutMs: 20000 });
      totalPages = Math.min(maxPages, Number(first?.totalPages) || 1);
      for (const c of first?.companies || []) if (c?.slug) found.set(c.slug, c);
    } catch (e: any) {
      partialError = String(e?.message || e).slice(0, 160);
      return;
    }
    const pages = Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) => i + 2);
    const queue = [...pages];
    async function worker() {
      while (queue.length) {
        const p = queue.shift()!;
        try {
          const d = await fetchJson<any>(
            `https://api.ycombinator.com/v0.1/companies?regions=${encodeURIComponent(region)}&limit=100&page=${p}`,
            { timeoutMs: 20000 },
          );
          for (const c of d?.companies || []) if (c?.slug) found.set(c.slug, c);
        } catch {}
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
  }

  await crawl("India", 16);
  await crawl("Remote", 50);

  const list: any[] = [];
  for (const c of found.values()) {
    if (c.status && String(c.status).toLowerCase() !== "active") continue;
    const size = Number(c.teamSize) || 0;
    const year = batchYear(c.batch);
    const india = inIndia(c);
    const remote = isRemote(c);
    if (india && size <= 250) list.push({ c, bucket: isBangalore(c) ? "bangalore" : "india" });
    else if (!india && remote && size > 0 && size <= 80 && year >= 2023) list.push({ c, bucket: "remote" });
  }
  return { list, partialError };
}

function findFounders(html: string): Founder[] {
  const decoded = decodeEntities(html);
  const marker = '"founders":[';
  const start = decoded.indexOf(marker);
  if (start < 0) return [];
  const arrStart = start + marker.length - 1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = arrStart; i < decoded.length && i < arrStart + 60000; i++) {
    const ch = decoded[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) return [];
  try {
    const arr = JSON.parse(decoded.slice(arrStart, end));
    const out: Founder[] = [];
    for (const f of Array.isArray(arr) ? arr : []) {
      const name = clean(f?.full_name || "");
      if (!name) continue;
      out.push({
        name,
        title: clean(f?.title || ""),
        linkedin: /^https?:\/\//i.test(f?.linkedin_url || "") ? f.linkedin_url : "",
        twitter: /^https?:\/\//i.test(f?.twitter_url || "") ? f.twitter_url : "",
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchFoundersFor(url: string): Promise<Founder[]> {
  try {
    const res = await fetchText(url, { timeoutMs: 18000 });
    if (!res.ok) return [];
    return findFounders(res.text);
  } catch {
    return [];
  }
}

const upsertTarget = db.query(`
INSERT INTO targets (id, name, batch, team_size, location, website, directory_url, one_liner, bucket, founders, status, notes, emailed_at, first_seen_at, updated_at)
VALUES ($id, $name, $batch, $team_size, $location, $website, $directory_url, $one_liner, $bucket, $founders, 'new', '', NULL, $now, $now)
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  batch = excluded.batch,
  team_size = excluded.team_size,
  location = excluded.location,
  website = excluded.website,
  directory_url = excluded.directory_url,
  one_liner = excluded.one_liner,
  bucket = excluded.bucket,
  founders = CASE WHEN excluded.founders != '[]' THEN excluded.founders ELSE targets.founders END,
  updated_at = excluded.updated_at
`);

/** Refresh YC cold-email targets and fetch missing founder names. Resumable: founder pages are capped per run. */
export async function syncYCTargets(founderLimit = 80): Promise<{ targets: number; foundersFetched: number; error?: string }> {
  const now = new Date().toISOString();
  let list: any[] = [];
  let partialError: string | undefined;
  const dirFresh = Date.now() - getNumSetting("targets_dir_at", 0) < TARGETS_EVERY_MS;

  if (!dirFresh) {
    try {
      const r = await fetchYcDirectory();
      list = r.list;
      partialError = r.partialError;
      if (!r.partialError) {
        setSetting("targets_dir_at", String(Date.now()));
      }
    } catch (e: any) {
      setSetting("targets_error", String(e?.message || e).slice(0, 200));
      return { targets: 0, foundersFetched: 0, error: String(e?.message || e).slice(0, 200) };
    }

    const tx = db.transaction((items: any[]) => {
      for (const { c, bucket } of items) {
        const locs: string[] = Array.isArray(c.locations) ? c.locations : [];
        const location = [...new Set(locs.map((l) => clean(String(l))).filter(Boolean))].slice(0, 3).join(" · ");
        upsertTarget.run({
          $id: `yc:${c.slug}`,
          $name: clean(c.name || c.slug).slice(0, 120),
          $batch: clean(c.batch || ""),
          $team_size: Number(c.teamSize) || 0,
          $location: location || (bucket === "remote" ? "Remote" : "India"),
          $website: /^https?:\/\//i.test(c.website || "") ? c.website : c.website ? `https://${c.website}` : "",
          $directory_url: /^https?:\/\//i.test(c.url || "")
            ? c.url
            : `https://www.ycombinator.com/companies/${c.slug}`,
          $one_liner: clean(c.oneLiner || c.longDescription || "").slice(0, 300),
          $bucket: bucket,
          $founders: "[]",
          $now: now,
        });
      }
    });
    tx(list);
  }

  // Fill founder names for new targets (capped per run, resumes next scan).
  const pending = db
    .query("SELECT id, directory_url FROM targets WHERE founders = '[]' ORDER BY first_seen_at DESC LIMIT ?")
    .all(founderLimit) as { id: string; directory_url: string }[];
  let foundersFetched = 0;
  const queue = [...pending];
  async function worker() {
    while (queue.length) {
      const t = queue.shift()!;
      const founders = await fetchFoundersFor(t.directory_url);
      if (founders.length) {
        db.query("UPDATE targets SET founders = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(founders), new Date().toISOString(), t.id);
        foundersFetched++;
      } else {
        // Mark as attempted so we do not keep retrying the same page forever.
        db.query("UPDATE targets SET founders = ?, updated_at = ? WHERE id = ? AND founders = '[]'").run(
          JSON.stringify([{ name: "", title: "", linkedin: "", twitter: "", unresolved: true }]),
          new Date().toISOString(),
          t.id,
        );
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));

  const remaining =
    (db.query("SELECT COUNT(*) AS n FROM targets WHERE founders = '[]'").get() as { n: number }).n || 0;
  if (remaining === 0) {
    setSetting("targets_refreshed_at", String(Date.now()));
    setSetting("targets_error", partialError || "");
  }
  return { targets: list.length, foundersFetched };
}
