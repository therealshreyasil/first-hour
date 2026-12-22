import { createHash, randomBytes } from "node:crypto";
import { db, getSetting, setSetting } from "./db";

/**
 * First-party footfall tracking. Every page view is counted on the server and
 * stored in the local SQLite file. No third-party script, no cookies.
 * Visitors are counted with a daily salted hash of IP + user agent, so no raw
 * IP address is stored.
 */

db.exec(`
CREATE TABLE IF NOT EXISTS page_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  visitor TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  is_bot INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path);
`);

const BOT_RE =
  /bot|crawler|spider|crawl|slurp|bingpreview|facebookexternalhit|embedly|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|headless|curl|wget|python-requests|axios|go-http-client|httpclient|postman|uptime|pingdom/i;

function salt(): string {
  let s = getSetting("analytics_salt");
  if (!s) {
    s = randomBytes(24).toString("hex");
    setSetting("analytics_salt", s);
  }
  return s;
}

function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "local";
}

let insertsSinceCleanup = 0;

/** Record one page view. Never throws; analytics must not break a page load. */
export function trackPageView(req: Request, path: string): void {
  try {
    if (req.method !== "GET" && req.method !== "HEAD") return;
    const ua = (req.headers.get("user-agent") || "").slice(0, 300);
    const referrer = (req.headers.get("referer") || "").slice(0, 400);
    const isBot = !ua || BOT_RE.test(ua);
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const visitor = createHash("sha256").update(`${salt()}|${day}|${clientIp(req)}|${ua}`).digest("hex").slice(0, 16);
    const country = (req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country") || "").slice(0, 2).toUpperCase();
    db.query(
      "INSERT INTO page_views (path, referrer, visitor, user_agent, country, is_bot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(path.slice(0, 300), referrer, visitor, ua, country, isBot ? 1 : 0, now.toISOString());
    insertsSinceCleanup++;
    if (insertsSinceCleanup >= 500) {
      insertsSinceCleanup = 0;
      // Keep a year of history so the table stays small.
      db.query("DELETE FROM page_views WHERE created_at < ?").run(new Date(Date.now() - 365 * 86400e3).toISOString());
    }
  } catch {
    // ignore analytics errors
  }
}

function n(sql: string, ...params: any[]): number {
  try {
    const row = db.query(sql).get(...params) as { n: number } | null;
    return row ? Number(row.n) || 0 : 0;
  } catch {
    return 0;
  }
}

function hostOf(ref: string): string {
  if (!ref) return "";
  try {
    return new URL(ref).hostname.replace(/^www\./i, "");
  } catch {
    return ref.slice(0, 80);
  }
}

export function analyticsSummary(days = 30) {
  const d = Math.max(1, Math.min(365, Math.round(Number(days) || 30)));
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const since = new Date(now.getTime() - d * 86400e3).toISOString();

  const totalViews = n("SELECT COUNT(*) AS n FROM page_views WHERE is_bot = 0");
  const botViews = n("SELECT COUNT(*) AS n FROM page_views WHERE is_bot = 1");
  const todayViews = n("SELECT COUNT(*) AS n FROM page_views WHERE is_bot = 0 AND created_at >= ?", today);
  const todayUniques = n("SELECT COUNT(DISTINCT visitor) AS n FROM page_views WHERE is_bot = 0 AND created_at >= ?", today);
  const rangeViews = n("SELECT COUNT(*) AS n FROM page_views WHERE is_bot = 0 AND created_at >= ?", since);
  const rangeUniques = n("SELECT COUNT(DISTINCT visitor) AS n FROM page_views WHERE is_bot = 0 AND created_at >= ?", since);

  const byDay = db
    .query(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS views, COUNT(DISTINCT visitor) AS uniques FROM page_views WHERE is_bot = 0 AND created_at >= ? GROUP BY day ORDER BY day DESC",
    )
    .all(new Date(now.getTime() - 30 * 86400e3).toISOString().slice(0, 10)) as {
    day: string;
    views: number;
    uniques: number;
  }[];

  const topPages = db
    .query(
      "SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor) AS uniques FROM page_views WHERE is_bot = 0 AND created_at >= ? GROUP BY path ORDER BY views DESC LIMIT 15",
    )
    .all(since) as { path: string; views: number; uniques: number }[];

  const refRows = db
    .query(
      "SELECT referrer, COUNT(*) AS views FROM page_views WHERE is_bot = 0 AND created_at >= ? AND referrer != '' GROUP BY referrer ORDER BY views DESC LIMIT 300",
    )
    .all(since) as { referrer: string; views: number }[];
  const refMap = new Map<string, number>();
  for (const r of refRows) {
    const h = hostOf(r.referrer);
    if (!h) continue;
    refMap.set(h, (refMap.get(h) || 0) + Number(r.views));
  }
  const topReferrers = [...refMap.entries()]
    .map(([host, views]) => ({ host, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 10);

  const countries = db
    .query(
      "SELECT country, COUNT(*) AS views FROM page_views WHERE is_bot = 0 AND created_at >= ? AND country != '' GROUP BY country ORDER BY views DESC LIMIT 8",
    )
    .all(since) as { country: string; views: number }[];

  const pagesIndexed = n("SELECT COUNT(*) AS n FROM jobs WHERE status != 'hidden'");

  return {
    days: d,
    today: { views: todayViews, uniques: todayUniques },
    range: { views: rangeViews, uniques: rangeUniques },
    total: { views: totalViews, bots: botViews },
    byDay,
    topPages,
    topReferrers,
    countries,
    jobsPublic: pagesIndexed,
    generatedAt: now.toISOString(),
  };
}
