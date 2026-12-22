export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  eacute: "é",
  euro: "€",
  pound: "£",
  times: "×",
};

/** Decode HTML entities in plain text or HTML. */
export function decodeEntities(input: string): string {
  if (!input) return "";
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    try {
      if (code[0] === "#") {
        const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : m;
      }
      const named = NAMED[code.toLowerCase()];
      return named !== undefined ? named : m;
    } catch {
      return m;
    }
  });
}

/** Convert HTML to readable plain text. */
export function stripHtml(html: string): string {
  if (!html) return "";
  let s = html.replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<\s*br\s*\/?>/gi, "\n");
  s = s.replace(/<\s*li[^>]*>/gi, "\n• ");
  s = s.replace(/<\s*(\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\s*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .replace(/\r/g, "")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Single-line plain text. */
export function clean(s: string | null | undefined): string {
  if (!s) return "";
  return decodeEntities(String(s)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export interface FetchOpts extends RequestInit {
  timeoutMs?: number;
}

export async function fetchWithTimeout(url: string, opts: FetchOpts = {}): Promise<Response> {
  const { timeoutMs = 20000, ...init } = opts;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: "follow",
      ...init,
      signal: ctl.signal,
      headers: {
        "User-Agent": UA,
        "Accept-Language": "en-US,en;q=0.9",
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url: string, opts: FetchOpts = {}): Promise<{ status: number; ok: boolean; text: string }> {
  const res = await fetchWithTimeout(url, opts);
  const text = await res.text();
  return { status: res.status, ok: res.ok, text };
}

export async function fetchJson<T = any>(url: string, opts: FetchOpts = {}): Promise<T> {
  const res = await fetchWithTimeout(url, {
    ...opts,
    headers: { Accept: "application/json", ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  return (await res.json()) as T;
}

/** Parse labels like "25 minutes ago", "3 hours ago", "Reposted 2 days ago". */
export function parseRelativeToIso(label: string | null | undefined, now = Date.now()): string | null {
  if (!label) return null;
  const s = label.toLowerCase().trim();
  if (!s) return null;
  if (/\b(just now|moments? ago|seconds? ago)\b/.test(s)) return new Date(now - 30000).toISOString();
  if (/^(today|new)$/.test(s)) return new Date(now - 6 * 3600e3).toISOString();
  if (/^yesterday$/.test(s)) return new Date(now - 26 * 3600e3).toISOString();
  const m = s.match(/(\d+)\s*(minute|min|hour|hr|day|week|month)s?\s*ago/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const u = m[2];
  const ms = u.startsWith("min")
    ? 60e3
    : u.startsWith("h")
      ? 3600e3
      : u.startsWith("day")
        ? 86400e3
        : u.startsWith("week")
          ? 7 * 86400e3
          : 30 * 86400e3;
  return new Date(now - n * ms).toISOString();
}

/** Normalize any date-ish string to ISO, or null. */
export function safeIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const s = String(value).trim();
  if (!s) return null;
  let d = new Date(s);
  if (isNaN(d.getTime()) && !/[zZ]|[+-]\d\d:?\d\d$/.test(s)) d = new Date(s + "Z");
  if (isNaN(d.getTime())) d = new Date(s.replace(" ", "T") + "Z");
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function fmtSalary(min: unknown, max: unknown, currency?: string): string {
  const lo = Number(min) || 0;
  const hi = Number(max) || 0;
  if (!lo && !hi) return "";
  const cur = currency ? `${currency} ` : "";
  const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
  if (lo && hi && lo !== hi) return `${cur}${fmt(lo)} – ${fmt(hi)}`;
  return `${cur}${fmt(lo || hi)}`;
}
