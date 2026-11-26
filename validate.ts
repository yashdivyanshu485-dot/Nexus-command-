import { ValidationError } from "./errors";

type Obj = Record<string, unknown>;

interface StrOpts {
  min?: number;
  max?: number;
  pattern?: RegExp;
  msg?: string;
  trim?: boolean;
}

export function asObj(v: unknown): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new ValidationError("Request body must be a JSON object");
  }
  return v as Obj;
}

export function reqStr(o: Obj, k: string, opts: StrOpts = {}): string {
  const v = o[k];
  if (typeof v !== "string") throw new ValidationError(`${k} is required`);
  const s = opts.trim === false ? v : v.trim();
  const min = opts.min ?? 1;
  const max = opts.max ?? 200;
  if (s.length < min) throw new ValidationError(`${k} must be at least ${min} character(s)`);
  if (s.length > max) throw new ValidationError(`${k} must be at most ${max} characters`);
  if (opts.pattern && !opts.pattern.test(s)) throw new ValidationError(opts.msg ?? `${k} is invalid`);
  return s;
}

export function optStr(o: Obj, k: string, opts: StrOpts = {}): string | undefined {
  if (o[k] === undefined || o[k] === null) return undefined;
  return reqStr(o, k, { min: 0, ...opts });
}

export function optBool(o: Obj, k: string): boolean | undefined {
  const v = o[k];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new ValidationError(`${k} must be a boolean`);
  return v;
}

export function oneOf<T extends string>(o: Obj, k: string, allowed: readonly T[]): T {
  const v = o[k];
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) {
    throw new ValidationError(`${k} must be one of: ${allowed.join(", ")}`);
  }
  return v as T;
}

export function optOneOf<T extends string>(o: Obj, k: string, allowed: readonly T[]): T | undefined {
  if (o[k] === undefined) return undefined;
  return oneOf(o, k, allowed);
}

export function strList<T extends string = string>(
  o: Obj,
  k: string,
  allowed?: readonly T[],
  max = 100,
): T[] | undefined {
  const v = o[k];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== "string")) {
    throw new ValidationError(`${k} must be an array of strings`);
  }
  if (allowed && v.some((x) => !(allowed as readonly string[]).includes(x as string))) {
    throw new ValidationError(`${k} contains an unsupported value`);
  }
  return v as T[];
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Provider config: only string values survive. */
export function parseConfig(raw: unknown): Record<string, string> {
  const cfg: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string") cfg[k] = v;
  }
  return cfg;
}
