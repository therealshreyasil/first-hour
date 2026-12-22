import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db, getSetting, setSetting } from "./db";

export const COOKIE_NAME = "fh_session";
const SESSION_DAYS = 30;

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);

export class AuthError extends Error {}

export interface Account {
  id: string;
  email: string;
}

export type Session = { kind: "owner" } | { kind: "account"; id: string; email: string };

/* ---------------- owner passcode (single-user legacy mode) ---------------- */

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

export function hasOwnerPasscode(): boolean {
  return hasEnvPassword() || !!getSetting("password_hash");
}

export function needsSetup(): boolean {
  return !hasOwnerPasscode();
}

/** Creating a passcode on a fresh database is opt-in, so a public site cannot be claimed by a stranger. */
export function passcodeSetupAllowed(): boolean {
  return process.env.ALLOW_PASSCODE_SETUP === "1" && needsSetup();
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

/* ---------------- email accounts ---------------- */

export function normalizeEmail(raw: unknown): string {
  return String(raw || "").trim().toLowerCase();
}

export function validEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function validPassword(pw: string): boolean {
  return pw.length >= 8 && pw.length <= 200;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function findUserByEmail(email: string): { id: string; email: string; password_hash: string } | null {
  return (db.query("SELECT id, email, password_hash FROM users WHERE email = ?").get(email) as any) || null;
}

export async function signUp(emailRaw: unknown, passwordRaw: unknown): Promise<Account> {
  const email = normalizeEmail(emailRaw);
  const password = String(passwordRaw || "");
  if (!validEmail(email)) throw new AuthError("Enter a valid email address.");
  if (password.length < 8) throw new AuthError("Use at least 8 characters for your password.");
  if (password.length > 200) throw new AuthError("That password is too long.");
  if (findUserByEmail(email)) throw new AuthError("An account with this email already exists. Sign in instead.");
  const id = randomBytes(12).toString("hex");
  const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
  try {
    db.query("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)").run(
      id,
      email,
      hash,
      new Date().toISOString(),
    );
  } catch {
    throw new AuthError("An account with this email already exists. Sign in instead.");
  }
  return { id, email };
}

export async function signIn(emailRaw: unknown, passwordRaw: unknown): Promise<Account | null> {
  const email = normalizeEmail(emailRaw);
  const password = String(passwordRaw || "");
  if (!validEmail(email) || !password || password.length > 200) return null;
  const row = findUserByEmail(email);
  if (!row) {
    // Spend similar time as a real check, so unknown emails are harder to tell apart.
    try {
      await Bun.password.hash(password, { algorithm: "argon2id" });
    } catch {}
    return null;
  }
  try {
    const ok = await Bun.password.verify(password, row.password_hash);
    return ok ? { id: row.id, email: row.email } : null;
  } catch {
    return null;
  }
}

export function createAccountSession(userId: string): string {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  db.query("DELETE FROM sessions WHERE expires_at < ?").run(now);
  db.query("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    hashToken(token),
    userId,
    new Date(now).toISOString(),
    now + SESSION_DAYS * 86400e3,
  );
  return token;
}

export function destroyAccountSession(req: Request): void {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token || token.includes(".")) return;
  db.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export async function changeAccountPassword(userId: string, currentRaw: unknown, nextRaw: unknown): Promise<void> {
  const current = String(currentRaw || "");
  const next = String(nextRaw || "");
  if (next.length < 8) throw new AuthError("New password must be at least 8 characters.");
  if (next.length > 200) throw new AuthError("That password is too long.");
  const row = db.query("SELECT password_hash FROM users WHERE id = ?").get(userId) as { password_hash: string } | null;
  if (!row) throw new AuthError("Account not found.");
  let ok = false;
  try {
    ok = await Bun.password.verify(current, row.password_hash);
  } catch {}
  if (!ok) throw new AuthError("Current password is wrong.");
  const hash = await Bun.password.hash(next, { algorithm: "argon2id" });
  db.query("UPDATE users SET password_hash = ? WHERE id = ?").run(hash, userId);
  db.query("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function accountCount(): number {
  return (db.query("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n || 0;
}

/* ---------------- request session helpers ---------------- */

export function getSession(req: Request): Session | null {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  if (token.includes(".")) return verifySessionToken(token) ? { kind: "owner" } : null;
  const row = db
    .query(
      "SELECT u.id AS id, u.email AS email, s.expires_at AS expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
    )
    .get(hashToken(token)) as { id: string; email: string; expires_at: number } | null;
  if (!row || Number(row.expires_at) < Date.now()) return null;
  return { kind: "account", id: row.id, email: row.email };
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
  return getSession(req) !== null;
}
