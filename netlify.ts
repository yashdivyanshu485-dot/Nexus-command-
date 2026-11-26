import type { Provider, ProviderContext } from "./types";

/**
 * Netlify provider. Needs NETLIFY_AUTH_TOKEN (a personal access token) and a
 * `siteId` in the repo's provider config.
 *
 * - deploy:   POST /sites/{site_id}/builds, then polls the resulting deploy.
 * - rollback: POST /sites/{site_id}/deploys/{deploy_id}/restore ("publish deploy").
 *
 * Netlify builds from the branch configured on the site, so `repo.branch` here
 * is informational. Netlify's own build environment is managed in Netlify;
 * variables stored in this panel are not pushed to it (see README).
 */

const API = "https://api.netlify.com/api/v1";
const POLL_MS = 5000;
const POLL_TIMEOUT_MS = 30 * 60 * 1000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function nf<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = process.env.NETLIFY_AUTH_TOKEN;
  if (!token) throw new Error("NETLIFY_AUTH_TOKEN is not set on the server");
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Netlify API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

interface NetlifyBuild {
  id: string;
  deploy_id: string;
  sha?: string | null;
}
interface NetlifyDeploy {
  id: string;
  state: string;
  error_message?: string | null;
  commit_ref?: string | null;
  title?: string | null;
}

async function poll(ctx: ProviderContext, deployId: string) {
  const started = Date.now();
  let lastState = "";
  while (Date.now() - started < POLL_TIMEOUT_MS) {
    await sleep(POLL_MS);
    let d: NetlifyDeploy;
    try {
      d = await nf<NetlifyDeploy>(`/deploys/${deployId}`);
    } catch (e) {
      ctx.log("warn", `Status check failed (will retry): ${e instanceof Error ? e.message : e}`);
      continue;
    }
    if (d.state !== lastState) {
      lastState = d.state;
      ctx.log("info", `Netlify state: ${d.state}`);
    }
    if (d.state === "ready") {
      ctx.log("success", "Deploy is live.");
      return ctx.finish("success");
    }
    if (d.state === "error" || d.state === "rejected") {
      const msg = d.error_message || `Netlify reported state "${d.state}"`;
      ctx.log("error", msg);
      return ctx.finish("failed", msg);
    }
  }
  ctx.log("error", "Timed out waiting for Netlify");
  ctx.finish("failed", "Timed out waiting for Netlify");
}

export const netlifyProvider: Provider = {
  id: "netlify",
  label: "Netlify",

  validateConfig(cfg) {
    const siteId = (cfg.siteId ?? "").trim();
    if (!/^[A-Za-z0-9-]{8,64}$/.test(siteId)) throw new Error("siteId is required (Netlify site ID or API ID)");
    return { siteId };
  },

  async deploy(ctx) {
    const { siteId } = ctx.repo.providerConfig;
    ctx.log("info", `Requesting build for Netlify site ${siteId}`);
    const build = await nf<NetlifyBuild>(`/sites/${siteId}/builds`, { method: "POST", body: "{}" });
    ctx.log("info", `Build ${build.id} queued (deploy ${build.deploy_id})`);
    void poll(ctx, build.deploy_id).catch((e) => ctx.finish("failed", e instanceof Error ? e.message : String(e)));
    return { providerRef: build.deploy_id, commit: build.sha ?? undefined };
  },

  async rollback(ctx, target) {
    const { siteId } = ctx.repo.providerConfig;
    if (!target.providerRef) throw new Error("Target deployment has no Netlify deploy ID");
    ctx.log("info", `Restoring Netlify deploy ${target.providerRef}`);
    await nf(`/sites/${siteId}/deploys/${target.providerRef}/restore`, { method: "POST", body: "{}" });
    ctx.log("success", "Netlify published the previous deploy.");
    ctx.finish("success");
    return { providerRef: target.providerRef, commit: target.commit, message: target.message };
  },
};
