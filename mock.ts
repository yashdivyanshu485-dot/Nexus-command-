import { randomHex } from "../crypto";
import type { LogLevel } from "../types";
import type { Provider, ProviderContext } from "./types";

/**
 * Simulated provider so the whole flow (live logs, failures, rollbacks,
 * notifications) works without any cloud account. Not for production use.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MESSAGES = [
  "Fix checkout rounding bug",
  "Bump dependencies",
  "Add pagination to orders list",
  "Refactor auth middleware",
  "Update copy on pricing page",
  "Speed up image pipeline",
];

interface Step {
  msg: (c: ProviderContext) => string;
  ms: number;
  fail?: string[];
}

const BUILD_STEPS: Step[] = [
  { msg: (c) => `Cloning ${c.repo.fullName} (branch ${c.repo.branch})`, ms: 700 },
  { msg: (c) => `Checked out ${c.deployment.commit}: ${c.deployment.message}`, ms: 400 },
  { msg: (c) => `Injected ${Object.keys(c.env).length} environment variable(s): ${Object.keys(c.env).join(", ") || "none"}`, ms: 300 },
  { msg: () => "Restoring dependency cache", ms: 600 },
  {
    msg: () => "Installing dependencies (npm ci)",
    ms: 1400,
    fail: ["npm ERR! code E404", "npm ERR! 404 Not Found - GET https://registry.npmjs.org/@acme%2finternal-ui"],
  },
  {
    msg: () => "Running linter and type checks",
    ms: 1000,
    fail: ["src/cart.ts(42,7): error TS2322: Type 'string' is not assignable to type 'number'."],
  },
  {
    msg: () => "Running test suite",
    ms: 1500,
    fail: ["FAIL  tests/checkout.test.ts", "  x applies discount code (14 ms)", "Tests: 1 failed, 86 passed"],
  },
  {
    msg: () => "Building production bundle",
    ms: 1800,
    fail: ["Error: Module not found: Can't resolve './legacy-theme'"],
  },
  { msg: () => "Uploading build artifacts", ms: 900 },
  { msg: () => "Switching traffic to the new deployment", ms: 500 },
];

async function simulateBuild(ctx: ProviderContext, failRate: number) {
  const failable = BUILD_STEPS.map((s, i) => (s.fail ? i : -1)).filter((i) => i >= 0);
  const failAt = Math.random() < failRate ? failable[Math.floor(Math.random() * failable.length)] : -1;
  for (let i = 0; i < BUILD_STEPS.length; i++) {
    const step = BUILD_STEPS[i];
    ctx.log("info", step.msg(ctx));
    await sleep(step.ms * (0.7 + Math.random() * 0.6));
    if (i === failAt) {
      for (const line of step.fail ?? []) ctx.log("error" as LogLevel, line);
      ctx.log("error", "Build failed.");
      ctx.finish("failed", (step.fail ?? [])[0] ?? "Build failed");
      return;
    }
  }
  ctx.log("success", "Deploy is live.");
  ctx.finish("success");
}

async function simulateRollback(ctx: ProviderContext, targetCommit: string | undefined) {
  ctx.log("info", `Looking up artifacts for ${targetCommit ?? "previous deployment"}`);
  await sleep(600);
  ctx.log("info", "Switching traffic to the previous deployment");
  await sleep(700);
  ctx.log("success", "Rollback complete.");
  ctx.finish("success");
}

export const mockProvider: Provider = {
  id: "mock",
  label: "Simulated (demo)",

  validateConfig(cfg): Record<string, string> {
    const raw = cfg.failRate;
    if (raw === undefined || raw === "") return {};
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error("failRate must be a number between 0 and 1");
    return { failRate: String(n) };
  },

  async deploy(ctx) {
    const commit = randomHex(4).slice(0, 7);
    const message = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
    // Mutate the in-flight copy so step messages can reference them immediately.
    ctx.deployment.commit = commit;
    ctx.deployment.message = message;
    const failRate = ctx.repo.providerConfig.failRate !== undefined ? Number(ctx.repo.providerConfig.failRate) : 0.3;
    void simulateBuild(ctx, failRate).catch((e) => ctx.finish("failed", e instanceof Error ? e.message : String(e)));
    return { providerRef: `mock_${ctx.deployment.id}`, commit, message };
  },

  async rollback(ctx, target) {
    void simulateRollback(ctx, target.commit).catch((e) =>
      ctx.finish("failed", e instanceof Error ? e.message : String(e)),
    );
    return { providerRef: `mock_${ctx.deployment.id}`, commit: target.commit, message: target.message };
  },
};
