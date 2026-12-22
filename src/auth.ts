import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getSetting, setSetting } from "./db";

export const COOKIE_NAME = "fh_session";
const SESSION_DAYS = 30;

function secret(): string {
  let s = getSetting("session_secret");
  if (!s) {
    s = randomBytes(32).toString("hex");
    setSetting("session_secret", s);
  }
  return s;
}

export function hasEnvPassword(): boolean {
  return !!process.env.APP_PASSWORD && process.env.APP_PASSWORD.length > 0;
}

export function needsSetup(): boolean {
  return !hasEnvPassword() && !getSetting("password_hash");
}

export async function setPassword(pw: string): Promise<void> {
  const hash = await Bun.password.hash(pw, { algorithm: "argon2id" });
  setSetting("password_hash", hash);
}

function digest(s: string): Buffer {
  return createHash("sha256").update(s, "utf8").digest();
}

function safeEqual(a: string, b: string): boolean {
  const da = digest(a);
  const db = digest(b);
  return timingSafeEqual(da, db);
}

export async function verifyPassword(pw: string): Promise<boolean> {
  if (typeof pw !== "string" || pw.length === 0 || pw.length > 400) return false;
  if (hasEnvPassword()) return safeEqual(pw, process.env.APP_PASSWORD as string);
  const hash = getSetting("password_hash");
  if (!hash) return false;
  try {
    return await Bun.password.verify(pw, hash);
  } catch {
    return false;
  }
}

export function makeSessionToken(): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const sig = createHmac("sha256", secret()).update(`fh:${exp}`).digest("hex");
  return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = createHmac("sha256", secret()).update(`fh:${expStr}`).digest("hex");
  if (sig.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function sessionCookieHeader(req: Request, token: string): string {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 86400}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookieHeader(req: Request): string {
  const parts = [`${COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get("cookie") || "";
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function isAuthed(req: Request): boolean {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[COOKIE_NAME]);
}
