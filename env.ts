import { decrypt, encrypt, newId } from "./crypto";
import { GLOBAL_SCOPE } from "./constants";
import { HttpError } from "./errors";
import { looksSecret } from "./secret-name";
import { addAudit, db, mutate } from "./store";
import type { EnvVar, PublicEnvVar, User } from "./types";

export function toPublic(v: EnvVar): PublicEnvVar {
  return {
    id: v.id,
    scope: v.scope,
    key: v.key,
    isSecret: v.isSecret,
    value: v.isSecret ? null : decrypt(v.valueEnc),
    updatedAt: v.updatedAt,
    updatedBy: v.updatedBy,
  };
}

export function assertScope(scope: string) {
  if (scope !== GLOBAL_SCOPE && !db().repos.some((r) => r.id === scope)) {
    throw new HttpError(404, "Unknown scope");
  }
}

/** Variables shared by every repo are admin-only to change. */
export function assertCanWriteScope(user: User, scope: string) {
  if (scope === GLOBAL_SCOPE && user.role !== "admin") {
    throw new HttpError(403, "Only admins can change global variables");
  }
}

export function listEnv(scope: string): PublicEnvVar[] {
  return db()
    .envVars.filter((v) => v.scope === scope)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(toPublic);
}

export function upsertEnv(scope: string, key: string, value: string, isSecret: boolean | undefined, actor: string) {
  const secret = isSecret ?? looksSecret(key);
  return mutate((d) => {
    const existing = d.envVars.find((v) => v.scope === scope && v.key === key);
    if (existing) {
      existing.valueEnc = encrypt(value);
      existing.isSecret = secret;
      existing.updatedAt = Date.now();
      existing.updatedBy = actor;
    } else {
      d.envVars.push({
        id: newId("env"),
        scope,
        key,
        valueEnc: encrypt(value),
        isSecret: secret,
        updatedAt: Date.now(),
        updatedBy: actor,
      });
    }
    // Never write the value to the audit trail.
    addAudit(d, actor, existing ? "env.update" : "env.create", `${scope}/${key}`, { secret });
    return toPublic(d.envVars.find((v) => v.scope === scope && v.key === key)!);
  });
}

export function deleteEnv(scope: string, key: string, actor: string) {
  mutate((d) => {
    const i = d.envVars.findIndex((v) => v.scope === scope && v.key === key);
    if (i === -1) throw new HttpError(404, "Variable not found");
    d.envVars.splice(i, 1);
    addAudit(d, actor, "env.delete", `${scope}/${key}`);
  });
}

export function revealEnv(scope: string, key: string, actor: string): string {
  const v = db().envVars.find((x) => x.scope === scope && x.key === key);
  if (!v) throw new HttpError(404, "Variable not found");
  const value = decrypt(v.valueEnc);
  mutate((d) => addAudit(d, actor, "env.reveal", `${scope}/${key}`));
  return value;
}

/** Global variables overlaid with the repo's own variables (repo wins). */
export function effectiveEnv(repoId: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const scope of [GLOBAL_SCOPE, repoId]) {
    for (const v of db().envVars) if (v.scope === scope) out[v.key] = decrypt(v.valueEnc);
  }
  return out;
}

/** Values of secret variables that apply to a repo; used to scrub build logs. */
export function secretValues(repoId: string): string[] {
  return db()
    .envVars.filter((v) => v.isSecret && (v.scope === GLOBAL_SCOPE || v.scope === repoId))
    .map((v) => decrypt(v.valueEnc))
    .filter((s) => s.length >= 4);
}
