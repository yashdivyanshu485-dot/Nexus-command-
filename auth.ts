import { cookies } from "next/headers";
import { COOKIE } from "./constants";
import { verifySession } from "./crypto";
import { db } from "./store";
import type { User } from "./types";

/** Resolve a session token to a live user. Role changes and disabling apply immediately. */
export function userFromToken(token: string | undefined | null): User | null {
  const uid = verifySession(token);
  if (!uid) return null;
  const u = db().users.find((x) => x.id === uid);
  return u && !u.disabled ? u : null;
}

/** For server components / layouts. */
export async function getSessionUser(): Promise<User | null> {
  const jar = await cookies();
  return userFromToken(jar.get(COOKIE)?.value);
}

// --- Login throttling (in-memory, per process) --------------------------------

const g = globalThis as unknown as { __mapFails?: Map<string, number[]> };
const fails = (g.__mapFails ??= new Map<string, number[]>());
const WINDOW_MS = 15 * 60 * 1000;

function recent(key: string): number[] {
  const now = Date.now();
  const arr = (fails.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  fails.set(key, arr);
  return arr;
}

export const isLocked = (key: string, max: number) => recent(key).length >= max;
export const recordFailure = (key: string) => recent(key).push(Date.now());
export const clearFailures = (key: string) => void fails.delete(key);
