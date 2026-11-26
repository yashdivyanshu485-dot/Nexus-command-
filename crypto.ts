import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { SESSION_TTL_MS } from "./constants";

const warned = new Set<string>();

function secret(name: "MASTER_KEY" | "SESSION_SECRET"): string {
  const v = process.env[name];
  if (v && v.length >= 16) return v;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${name} must be set (16+ characters) in production.`);
  }
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`[map] ${name} is not set - using an insecure development default.`);
  }
  return `insecure-development-${name}`;
}

const derive = (name: "MASTER_KEY" | "SESSION_SECRET") =>
  createHash("sha256").update(`map:${name}:${secret(name)}`).digest();

// --- Encryption at rest (AES-256-GCM) ---------------------------------------

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", derive("MASTER_KEY"), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decrypt(blob: string): string {
  const [v, iv, tag, ct] = blob.split(":");
  if (v !== "v1" || !iv || !tag || ct === undefined) throw new Error("Unsupported ciphertext");
  const d = createDecipheriv("aes-256-gcm", derive("MASTER_KEY"), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}

// --- Passwords (scrypt) -------------------------------------------------------

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64);
  return `scrypt:${salt.toString("base64")}:${hash.toString("base64")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, salt, hash] = stored.split(":");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = scryptSync(pw, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

// --- Sessions (HMAC-signed, stateless; user is re-loaded on every request) ---

export function signSession(uid: string, ttlMs = SESSION_TTL_MS): string {
  const payload = Buffer.from(JSON.stringify({ u: uid, e: Date.now() + ttlMs })).toString("base64url");
  const sig = createHmac("sha256", derive("SESSION_SECRET")).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySession(token: string | undefined | null): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", derive("SESSION_SECRET")).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u: string; e: number };
    return typeof u === "string" && typeof e === "number" && e > Date.now() ? u : null;
  } catch {
    return null;
  }
}

// --- Helpers ------------------------------------------------------------------

/** Constant-time string comparison that tolerates different lengths. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export const hmacHex = (key: string, body: string) => createHmac("sha256", key).update(body).digest("hex");
export const sha256Hex = (body: string) => createHash("sha256").update(body).digest("hex");
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("hex")}`;
export const randomHex = (bytes: number) => randomBytes(bytes).toString("hex");
