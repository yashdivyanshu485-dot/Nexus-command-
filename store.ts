import fs from "node:fs";
import path from "node:path";
import { encrypt, hashPassword, newId, randomHex } from "./crypto";
import { GLOBAL_SCOPE } from "./constants";
import type { DB, Deployment, PublicUser, Repo, User } from "./types";

/**
 * Tiny JSON-file store: one process, atomic writes, in-memory cache.
 * Good for a single-node control plane. For multiple instances or serverless
 * hosting, replace this module with a real database (the rest of the code only
 * uses db(), mutate() and addAudit()).
 */

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "db.json");
export const LOG_DIR = path.join(DATA_DIR, "logs");

const g = globalThis as unknown as { __mapDb?: DB };

const fresh = (): DB => ({ users: [], repos: [], deployments: [], envVars: [], endpoints: [], audit: [] });

function persist(d: DB) {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}

function load(): DB {
  if (g.__mapDb) return g.__mapDb;
  fs.mkdirSync(LOG_DIR, { recursive: true });
  let d = fresh();
  if (fs.existsSync(FILE)) d = { ...fresh(), ...(JSON.parse(fs.readFileSync(FILE, "utf8")) as Partial<DB>) };
  g.__mapDb = d;
  if (bootstrap(d)) persist(d);
  return d;
}

/** Read access. Treat the result as read-only; use mutate() to change data. */
export function db(): DB {
  return load();
}

/** Run a synchronous change and persist it. Synchronous = atomic within this process. */
export function mutate<T>(fn: (d: DB) => T): T {
  const d = load();
  const out = fn(d);
  persist(d);
  return out;
}

export function addAudit(d: DB, actor: string, action: string, target: string, meta?: Record<string, unknown>) {
  d.audit.push({ id: newId("aud"), at: Date.now(), actor, action, target, meta });
  if (d.audit.length > 1000) d.audit.splice(0, d.audit.length - 1000);
}

export function audit(actor: string, action: string, target: string, meta?: Record<string, unknown>) {
  mutate((d) => addAudit(d, actor, action, target, meta));
}

export const publicUser = (u: User): PublicUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  disabled: u.disabled,
  createdAt: u.createdAt,
});

// --- First-run setup ----------------------------------------------------------

function bootstrap(d: DB): boolean {
  let changed = false;
  const prod = process.env.NODE_ENV === "production";

  // Deployments cannot survive a restart of the process that was driving them.
  for (const dep of d.deployments) {
    if (dep.status === "queued" || dep.status === "building") {
      dep.status = "failed";
      dep.error = "Interrupted by server restart";
      dep.finishedAt = Date.now();
      changed = true;
    }
  }

  if (d.users.length === 0) {
    const email = process.env.ADMIN_EMAIL || (prod ? "" : "admin@example.com");
    const password = process.env.ADMIN_PASSWORD || (prod ? "" : "change-me-now-1");
    if (!email || !password) {
      throw new Error("No users exist: set ADMIN_EMAIL and ADMIN_PASSWORD for the first run.");
    }
    if (!process.env.ADMIN_PASSWORD) console.warn(`[map] Dev admin created: ${email} / ${password}`);
    d.users.push({
      id: newId("usr"),
      email: email.toLowerCase(),
      name: "Administrator",
      role: "admin",
      passwordHash: hashPassword(password),
      disabled: false,
      createdAt: Date.now(),
    } satisfies User);
    addAudit(d, "system", "user.bootstrap", email);
    changed = true;
  }

  const seedDemo = process.env.SEED_DEMO ? process.env.SEED_DEMO === "true" : !prod;
  if (seedDemo && d.repos.length === 0) {
    const now = Date.now();
    const demo: Array<[string, string]> = [
      ["storefront-web", "acme/storefront-web"],
      ["billing-api", "acme/billing-api"],
      ["docs-site", "acme/docs-site"],
    ];
    demo.forEach(([name, fullName], i) => {
      const dep: Deployment = {
        id: newId("dep"),
        repoId: "",
        kind: "deploy",
        status: "success",
        branch: "main",
        commit: randomHex(4).slice(0, 7),
        message: "Initial import",
        triggeredBy: "system",
        createdAt: now - (i + 1) * 3_600_000,
        startedAt: now - (i + 1) * 3_600_000,
        finishedAt: now - (i + 1) * 3_600_000 + 48_000,
      };
      const repo: Repo = {
        id: newId("repo"),
        name,
        fullName,
        branch: "main",
        provider: "mock",
        providerConfig: {},
        liveDeploymentId: dep.id,
        createdAt: now,
      };
      dep.repoId = repo.id;
      d.repos.push(repo);
      d.deployments.push(dep);
    });
    const envs: Array<[string, string, boolean]> = [
      ["API_BASE_URL", "https://api.example.com", false],
      ["LOG_LEVEL", "info", false],
      ["DATABASE_URL", "postgres://demo:demo-password@db.internal:5432/app", true],
      ["STRIPE_SECRET_KEY", "sk_test_demo_not_a_real_key", true],
    ];
    for (const [key, value, isSecret] of envs) {
      d.envVars.push({
        id: newId("env"),
        scope: GLOBAL_SCOPE,
        key,
        valueEnc: encrypt(value),
        isSecret,
        updatedAt: now,
        updatedBy: "system",
      });
    }
    changed = true;
  }
  return changed;
}
