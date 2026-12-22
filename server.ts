import { existsSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import { analyticsSummary, trackPageView } from "./src/analytics";
import * as auth from "./src/auth";
import { renderJobDetail, renderJobsList, renderLanding, robotsTxt, sitemapXml } from "./src/seo";
import { buildColdEmail, buildIntroNote, NOTE_TEMPLATES, PROFILE, SOURCE_LABELS } from "./src/resume";
import { getJob, getSetting, listJobs, patchJob, setSetting } from "./src/db";
import { getTarget, listTargets, patchTarget, targetsMeta } from "./src/targets";
import {
  ALL_SOURCES,
  getEnabledSources,
  getPollMinutes,
  getScanState,
  reschedule,
  startScheduler,
  triggerScan,
} from "./src/scanner";

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";
const PUBLIC_DIR = normalize(join(import.meta.dir, "public"));

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const SEO_CSP =
  "default-src 'self'; style-src 'self'; img-src 'self' data:; script-src 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...extra,
    },
  });
}

function publicBaseUrl(req: Request, url: URL): string {
  const env = (process.env.PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (env) return env;
  const proto = (req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "") || "https").split(",")[0].trim();
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host).split(",")[0].trim();
  return `${proto}://${host}`;
}

function seoHtml(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
      "Content-Security-Policy": SEO_CSP,
      ...SECURITY_HEADERS,
    },
  });
}

/** Server-rendered public pages for search engines and anonymous visitors. */
function handlePublic(req: Request, url: URL): Response | null {
  const path = url.pathname;
  const base = publicBaseUrl(req, url);

  if (path === "/robots.txt") {
    return new Response(robotsTxt(base), {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600", ...SECURITY_HEADERS },
    });
  }
  if (path === "/sitemap.xml") {
    return new Response(sitemapXml(base), {
      status: 200,
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900", ...SECURITY_HEADERS },
    });
  }
  if (path === "/app" || path === "/app/") {
    const page = serveStatic("/index.html");
    if (!page) return null;
    trackPageView(req, "/app");
    const headers = new Headers(page.headers);
    headers.set("X-Robots-Tag", "noindex, follow");
    headers.set("Cache-Control", "no-cache");
    return new Response(page.body, { status: 200, headers });
  }
  if (path === "/") {
    // Signed-in people go straight to the app. Everyone else (and search bots) get the public landing page.
    if (auth.getSession(req)) {
      trackPageView(req, "/app");
      return serveStatic("/index.html");
    }
    trackPageView(req, "/");
    return seoHtml(renderLanding(base));
  }
  if (path === "/jobs" || path === "/jobs/" || path.startsWith("/jobs/")) {
    let parts: string[];
    try {
      parts = path.replace(/^\/jobs\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return null;
    }
    if (parts.length === 0) {
      const page = renderJobsList(base);
      if (!page) return null;
      trackPageView(req, "/jobs");
      return seoHtml(page);
    }
    if (parts.length === 1) {
      const seg = parts[0];
      const page = renderJobsList(base, seg, undefined) || renderJobsList(base, undefined, seg) || renderJobDetail(base, seg);
      if (!page) return null;
      trackPageView(req, `/jobs/${seg}`);
      return seoHtml(page);
    }
    if (parts.length === 2) {
      const page = renderJobsList(base, parts[0], parts[1]);
      if (!page) return null;
      trackPageView(req, `/jobs/${parts[0]}/${parts[1]}`);
      return seoHtml(page);
    }
    return null;
  }
  return null;
}

function serveStatic(pathname: string): Response | null {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel === "/") rel = "/index.html";
  if (rel.includes("..") || rel.includes("\\") || rel.includes("\0")) return null;
  const file = normalize(join(PUBLIC_DIR, rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + sep)) return null;
  if (!existsSync(file)) return null;
  const ext = rel.includes(".") ? rel.slice(rel.lastIndexOf(".")).toLowerCase() : "";
  const headers: Record<string, string> = {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
    ...SECURITY_HEADERS,
  };
  if (ext === ".html") headers["Content-Security-Policy"] = CSP;
  return new Response(Bun.file(file), { headers });
}

async function readBody(req: Request): Promise<Record<string, any>> {
  try {
    const text = await req.text();
    if (text.length > 200_000) return {};
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/* ------------ login rate limiting (in memory) ------------ */
const attempts = new Map<string, { n: number; until: number }>();

function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "local";
}

function settingsPayload(owner = true) {
  return {
    profile: PROFILE,
    noteTemplates: NOTE_TEMPLATES,
    sourceLabels: SOURCE_LABELS,
    allSources: ALL_SOURCES,
    enabledSources: getEnabledSources(),
    pollMinutes: getPollMinutes(),
    adzunaAppId: owner ? getSetting("adzuna_app_id") || "" : "",
    hasAdzunaKey: !!(getSetting("adzuna_app_key") || "").trim(),
    hasJsearchKey: !!(getSetting("rapidapi_key") || "").trim(),
    hasSerperKey: !!(getSetting("serper_key") || "").trim(),
    targets: targetsMeta(),
    envPassword: auth.hasEnvPassword(),
  };
}

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCsv(userId?: string): Response {
  const cols: [string, (j: ReturnType<typeof listJobs>[number]) => unknown][] = [
    ["Title", (j) => j.title],
    ["Company", (j) => j.company],
    ["Location", (j) => j.location],
    ["Source", (j) => SOURCE_LABELS[j.source] || j.source],
    ["Status", (j) => j.status],
    ["Score", (j) => j.score],
    ["Posted", (j) => j.posted_at || j.posted_label || j.listed_date || ""],
    ["Found", (j) => j.first_seen_at],
    ["Applied at", (j) => j.applied_at || ""],
    ["Next step", (j) => j.next_step],
    ["Next step date", (j) => j.next_step_at || ""],
    ["Contact", (j) => j.contact],
    ["URL", (j) => j.url],
    ["Notes", (j) => j.notes],
  ];
  const rows = listJobs(userId).filter((j) => j.status !== "hidden");
  const lines = [cols.map((c) => csvEscape(c[0])).join(",")];
  for (const j of rows) lines.push(cols.map((c) => csvEscape(c[1](j))).join(","));
  return new Response("\uFEFF" + lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="first-hour-jobs.csv"',
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
}

async function handleApi(req: Request, url: URL, method: string): Promise<Response> {
  const path = url.pathname;

  /* ---------------- public auth routes ---------------- */
  if (path === "/api/auth/me" && method === "GET") {
    const s = auth.getSession(req);
    return json({
      authed: !!s,
      needsSetup: auth.needsSetup(),
      envPassword: auth.hasEnvPassword(),
      passcodeAvailable: auth.hasOwnerPasscode(),
      passcodeSetupAllowed: auth.passcodeSetupAllowed(),
      account: s && s.kind === "account" ? { email: s.email } : null,
    });
  }

  if (path === "/api/auth/setup" && method === "POST") {
    if (!auth.passcodeSetupAllowed()) {
      return json({ error: "Passcode setup is turned off on this server. Use an email account." }, 400);
    }
    const body = await readBody(req);
    const pw = String(body.password || "");
    if (pw.length < 8) return json({ error: "Use at least 8 characters for your passcode." }, 400);
    await auth.setPassword(pw);
    return json({ ok: true }, 200, { "Set-Cookie": auth.sessionCookieHeader(req, auth.makeSessionToken()) });
  }

  if (path === "/api/auth/signup" && method === "POST") {
    const ip = clientIp(req);
    const now = Date.now();
    const key = "signup:" + ip;
    const rec = attempts.get(key);
    if (rec && rec.until > now && rec.n >= 10) {
      return json({ error: "Too many sign-ups from this network. Wait 10 minutes and try again." }, 429);
    }
    const body = await readBody(req);
    try {
      const account = await auth.signUp(body.email, body.password);
      const cur = rec && rec.until > now ? rec : { n: 0, until: now + 10 * 60e3 };
      cur.n += 1;
      attempts.set(key, cur);
      const token = auth.createAccountSession(account.id);
      return json(
        { ok: true, account: { email: account.email } },
        200,
        { "Set-Cookie": auth.sessionCookieHeader(req, token) },
      );
    } catch (e) {
      if (e instanceof auth.AuthError) return json({ error: e.message }, 400);
      throw e;
    }
  }

  if (path === "/api/auth/login" && method === "POST") {
    const ip = clientIp(req);
    const now = Date.now();
    const key = "login:" + ip;
    const rec = attempts.get(key);
    if (rec && rec.until > now && rec.n >= 8) {
      return json({ error: "Too many attempts. Wait 10 minutes and try again." }, 429);
    }
    const body = await readBody(req);
    const bumpFail = async () => {
      const cur = rec && rec.until > now ? rec : { n: 0, until: now + 10 * 60e3 };
      cur.n += 1;
      attempts.set(key, cur);
      await Bun.sleep(350);
    };

    // Email + password account sign-in.
    if (body.email !== undefined && body.email !== null && String(body.email).trim() !== "") {
      const account = await auth.signIn(body.email, body.password);
      if (!account) {
        await bumpFail();
        return json({ error: "Wrong email or password." }, 401);
      }
      attempts.delete(key);
      const token = auth.createAccountSession(account.id);
      return json(
        { ok: true, account: { email: account.email } },
        200,
        { "Set-Cookie": auth.sessionCookieHeader(req, token) },
      );
    }

    // Single-user owner passcode.
    const pw = String(body.password || "");
    const ok = await auth.verifyPassword(pw);
    if (!ok) {
      await bumpFail();
      return json({ error: "Wrong passcode." }, 401);
    }
    attempts.delete(key);
    return json({ ok: true }, 200, { "Set-Cookie": auth.sessionCookieHeader(req, auth.makeSessionToken()) });
  }

  if (path === "/api/auth/logout" && method === "POST") {
    auth.destroyAccountSession(req);
    return json({ ok: true }, 200, { "Set-Cookie": auth.clearCookieHeader(req) });
  }

  /* ---------------- authenticated routes ---------------- */
  const session = auth.getSession(req);
  if (!session) return json({ error: "Unauthorized" }, 401);
  const owner = session.kind === "owner";
  const userId = session.kind === "account" ? session.id : undefined;

  if (path === "/api/analytics" && method === "GET") {
    if (!owner) return json({ error: "Only the app owner can see traffic stats." }, 403);
    return json({ analytics: analyticsSummary(Number(url.searchParams.get("days") || 30)) });
  }

  if (path === "/api/jobs" && method === "GET") {
    return json({ jobs: listJobs(userId), now: Date.now() });
  }

  if (path === "/api/targets" && method === "GET") {
    return json({ targets: listTargets(userId), now: Date.now() });
  }

  const tm = path.match(/^\/api\/targets\/([^/]+)(?:\/(email))?$/);
  if (tm) {
    const id = decodeURIComponent(tm[1]);
    const target = getTarget(id, userId);
    if (!target) return json({ error: "Target not found." }, 404);
    if (tm[2] === "email" && method === "GET") {
      return json({ note: buildColdEmail(target) });
    }
    if (!tm[2] && method === "PATCH") {
      const b = await readBody(req);
      const patch: Record<string, unknown> = {};
      if (typeof b.status === "string") patch.status = b.status;
      if (typeof b.notes === "string") patch.notes = b.notes.slice(0, 4000);
      return json({ target: patchTarget(id, patch, userId) });
    }
  }

  if (path === "/api/status" && method === "GET") {
    return json({ ...getScanState(), now: Date.now() });
  }

  if (path === "/api/settings" && method === "GET") {
    return json({ settings: settingsPayload(owner) });
  }

  if (path === "/api/settings" && method === "POST") {
    if (!owner) return json({ error: "Only the app owner can change scanner settings." }, 403);
    const b = await readBody(req);
    if (Array.isArray(b.enabledSources)) {
      const arr = b.enabledSources.filter((s: unknown) => typeof s === "string" && (ALL_SOURCES as string[]).includes(s));
      setSetting("enabled_sources", JSON.stringify(arr));
    }
    if (b.pollMinutes !== undefined) {
      const m = Number(b.pollMinutes);
      if (Number.isFinite(m)) setSetting("poll_minutes", String(Math.max(5, Math.min(120, Math.round(m)))));
    }
    if (typeof b.adzunaAppId === "string") setSetting("adzuna_app_id", b.adzunaAppId.trim().slice(0, 120));
    if (typeof b.adzunaAppKey === "string") setSetting("adzuna_app_key", b.adzunaAppKey.trim().slice(0, 200));
    if (typeof b.jsearchKey === "string") setSetting("rapidapi_key", b.jsearchKey.trim().slice(0, 200));
    if (typeof b.serperKey === "string") setSetting("serper_key", b.serperKey.trim().slice(0, 200));
    reschedule();
    return json({ ok: true, settings: settingsPayload(true), status: getScanState() });
  }

  if (path === "/api/auth/account/password" && method === "POST") {
    if (session.kind !== "account") {
      return json({ error: "Only email accounts can change this password." }, 400);
    }
    const b = await readBody(req);
    try {
      await auth.changeAccountPassword(session.id, b.current, b.next);
    } catch (e) {
      if (e instanceof auth.AuthError) return json({ error: e.message }, 400);
      throw e;
    }
    const token = auth.createAccountSession(session.id);
    return json({ ok: true }, 200, { "Set-Cookie": auth.sessionCookieHeader(req, token) });
  }

  if (path === "/api/auth/password" && method === "POST") {
    if (!owner) return json({ error: "Only the app owner can change the passcode." }, 403);
    if (auth.hasEnvPassword()) {
      return json({ error: "The passcode is set by the APP_PASSWORD environment variable." }, 400);
    }
    const b = await readBody(req);
    const current = String(b.current || "");
    const next = String(b.next || "");
    if (next.length < 8) return json({ error: "New passcode must be at least 8 characters." }, 400);
    if (!(await auth.verifyPassword(current))) return json({ error: "Current passcode is wrong." }, 400);
    await auth.setPassword(next);
    return json({ ok: true }, 200, { "Set-Cookie": auth.sessionCookieHeader(req, auth.makeSessionToken()) });
  }

  if (path === "/api/refresh" && method === "POST") {
    if (!owner) return json({ error: "Only the app owner can start a scan. Scans still run on a timer." }, 403);
    const started = triggerScan("manual");
    return json({ started, status: getScanState(), now: Date.now() });
  }

  if (path === "/api/export.csv" && method === "GET") {
    return exportCsv(userId);
  }

  const m = path.match(/^\/api\/jobs\/([^/]+)(?:\/(viewed|note))?$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const sub = m[2];
    const job = getJob(id, userId);
    if (!job) return json({ error: "Job not found." }, 404);

    if (sub === "note" && method === "GET") {
      return json({ note: buildIntroNote(job) });
    }

    if (sub === "viewed" && method === "POST") {
      const updated = job.viewed_at ? job : patchJob(id, { viewed_at: new Date().toISOString() }, undefined, userId);
      return json({ job: updated });
    }

    if (!sub && method === "PATCH") {
      const b = await readBody(req);
      const patch: Record<string, unknown> = {};
      if (typeof b.status === "string") patch.status = b.status;
      if (typeof b.notes === "string") patch.notes = b.notes.slice(0, 8000);
      if (typeof b.next_step === "string") patch.next_step = b.next_step.slice(0, 300);
      if (b.next_step_at !== undefined) patch.next_step_at = b.next_step_at ? String(b.next_step_at).slice(0, 40) : null;
      if (typeof b.contact === "string") patch.contact = b.contact.slice(0, 300);
      const updated = patchJob(id, patch, undefined, userId);
      return json({ job: updated });
    }
  }

  return json({ error: "Not found." }, 404);
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, url, method);
      if (method !== "GET" && method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      const pub = handlePublic(req, url);
      if (pub) return pub;
      return serveStatic(url.pathname) || new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
    } catch (e) {
      console.error("[server] error:", e);
      return json({ error: "Server error." }, 500);
    }
  },
});

console.log(`First Hour is running at http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${server.port}`);
if (auth.needsSetup()) console.log("First visit: create your private passcode on the login screen.");
startScheduler();
