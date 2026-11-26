import type { Role } from "./types";

/**
 * Single source of truth for role-based access control.
 * Used by API routes (enforcement) and by the UI (hiding controls).
 * The UI check is cosmetic; the API check is the real one.
 */
export const PERMISSIONS = {
  "repo.read": ["viewer", "developer", "admin"],
  "logs.read": ["viewer", "developer", "admin"],
  "deploy.trigger": ["developer", "admin"],
  "deploy.rollback": ["developer", "admin"],
  "env.read": ["developer", "admin"], // sees keys + non-secret values; secrets stay masked
  "env.write": ["developer", "admin"],
  "env.reveal": ["admin"], // decrypts a secret value (audited)
  "repo.manage": ["admin"],
  "notify.manage": ["admin"],
  "users.manage": ["admin"],
  "audit.read": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined | null, perm: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[perm] as readonly Role[]).includes(role);
}
