import { publish } from "./bus";
import { newId } from "./crypto";
import { effectiveEnv } from "./env";
import { HttpError } from "./errors";
import { appendLog } from "./logs";
import { dispatch } from "./notify";
import { getProvider } from "./providers";
import type { ProviderContext } from "./providers/types";
import { addAudit, db, mutate } from "./store";
import type { Deployment, DeploymentKind, NotifyEvent, Repo, RepoSummary } from "./types";

const isActive = (d: Deployment) => d.status === "queued" || d.status === "building";

export function getRepo(id: string): Repo {
  const r = db().repos.find((x) => x.id === id);
  if (!r) throw new HttpError(404, "Repository not found");
  return r;
}

export function listDeployments(repoId: string, limit = 50): Deployment[] {
  return db()
    .deployments.filter((d) => d.repoId === repoId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

export function summarize(repo: Repo): RepoSummary {
  const deps = db().deployments.filter((d) => d.repoId === repo.id);
  const latest = deps.reduce<Deployment | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
  const live = deps.find((d) => d.id === repo.liveDeploymentId) ?? null;
  return { ...repo, latest, live };
}

export const repoSummaries = (): RepoSummary[] =>
  db()
    .repos.map(summarize)
    .sort((a, b) => a.name.localeCompare(b.name));

function patchDeployment(id: string, patch: Partial<Deployment>): Deployment | null {
  const updated = mutate((d) => {
    const x = d.deployments.find((y) => y.id === id);
    if (!x) return null;
    Object.assign(x, patch);
    return { ...x };
  });
  if (updated) publish({ type: "deployment", deployment: updated });
  return updated;
}

// --- Completion -------------------------------------------------------------------

/**
 * Move a deployment to a terminal state exactly once. Called by providers, by the
 * incoming webhook, and by error handlers; duplicates are ignored so a poller and a
 * webhook reporting the same result produce a single notification.
 */
export function finishDeployment(id: string, status: "success" | "failed", error?: string) {
  const result = mutate((d) => {
    const dep = d.deployments.find((x) => x.id === id);
    if (!dep || !isActive(dep)) return null;
    dep.status = status;
    dep.finishedAt = Date.now();
    if (error) dep.error = error.slice(0, 500);
    const repo = d.repos.find((r) => r.id === dep.repoId);
    // A rollback makes the *target* deployment live again.
    if (status === "success" && repo) repo.liveDeploymentId = dep.rollbackOf ?? dep.id;
    return { dep: { ...dep }, repo: repo ? { ...repo } : null };
  });
  if (!result || !result.repo) return;

  publish({ type: "deployment", deployment: result.dep });
  publish({ type: "repo", repo: result.repo });

  const event: NotifyEvent =
    status === "failed" ? "build.failed" : result.dep.kind === "rollback" ? "rollback.completed" : "deploy.succeeded";
  void dispatch({ event, repo: result.repo, deployment: result.dep });
}

function contextFor(repo: Repo, dep: Deployment): ProviderContext {
  return {
    repo,
    deployment: dep,
    env: effectiveEnv(repo.id),
    log: (level, msg) => appendLog(dep, level, msg),
    finish: (status, error) => finishDeployment(dep.id, status, error),
  };
}

// --- Starting work ------------------------------------------------------------------

function begin(repoId: string, kind: DeploymentKind, actor: string, rollbackOf?: string, target?: Deployment) {
  return mutate((d) => {
    const repo = d.repos.find((r) => r.id === repoId);
    if (!repo) throw new HttpError(404, "Repository not found");
    if (d.deployments.some((x) => x.repoId === repoId && isActive(x))) {
      throw new HttpError(409, "A deployment is already in progress for this repository");
    }
    const dep: Deployment = {
      id: newId("dep"),
      repoId,
      kind,
      status: "queued",
      branch: repo.branch,
      commit: target?.commit,
      message: target?.message,
      triggeredBy: actor,
      createdAt: Date.now(),
      rollbackOf,
    };
    d.deployments.push(dep);
    addAudit(d, actor, kind === "rollback" ? "deploy.rollback" : "deploy.trigger", repo.fullName, {
      deployment: dep.id,
      rollbackOf,
    });
    return { dep: { ...dep }, repo: { ...repo } };
  });
}

async function run(
  repo: Repo,
  dep: Deployment,
  start: (ctx: ProviderContext) => Promise<{ providerRef?: string; commit?: string; message?: string } | void>,
) {
  publish({ type: "deployment", deployment: dep });
  appendLog(dep, "info", `${dep.kind === "rollback" ? "Rollback" : "Deployment"} ${dep.id} queued by ${dep.triggeredBy}`);
  try {
    const live = patchDeployment(dep.id, { status: "building", startedAt: Date.now() }) ?? dep;
    const ctx = contextFor(repo, live);
    const res = await start(ctx);
    if (res) {
      patchDeployment(dep.id, {
        providerRef: res.providerRef,
        commit: res.commit ?? ctx.deployment.commit,
        message: res.message ?? ctx.deployment.message,
      });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    appendLog(dep, "error", msg);
    finishDeployment(dep.id, "failed", msg);
  }
}

export async function startDeployment(repoId: string, actor: string): Promise<Deployment> {
  const { dep, repo } = begin(repoId, "deploy", actor);
  await run(repo, dep, (ctx) => getProvider(repo.provider).deploy(ctx));
  return db().deployments.find((d) => d.id === dep.id) ?? dep;
}

export async function startRollback(repoId: string, targetId: string, actor: string): Promise<Deployment> {
  const repo = getRepo(repoId);
  const target = db().deployments.find((d) => d.id === targetId && d.repoId === repoId);
  if (!target) throw new HttpError(404, "Target deployment not found");
  if (target.kind !== "deploy" || target.status !== "success") {
    throw new HttpError(400, "Can only roll back to a deployment that succeeded");
  }
  if (repo.liveDeploymentId === target.id) throw new HttpError(400, "That deployment is already live");

  const { dep, repo: r } = begin(repoId, "rollback", actor, target.id, target);
  await run(r, dep, (ctx) => getProvider(r.provider).rollback(ctx, target));
  return db().deployments.find((d) => d.id === dep.id) ?? dep;
}

// --- Provider -> panel status reports (webhooks) -------------------------------------

export function applyExternalStatus(opts: {
  repoId: string;
  providerRef?: string;
  status: "building" | "success" | "failed";
  commit?: string;
  message?: string;
  error?: string;
}) {
  const repo = getRepo(opts.repoId);
  let dep = opts.providerRef
    ? db().deployments.find((d) => d.repoId === repo.id && d.providerRef === opts.providerRef)
    : undefined;

  if (!dep) {
    // A build we didn't start (e.g. a git push triggered it). Record it so failures still alert.
    const created = mutate((d) => {
      const x: Deployment = {
        id: newId("dep"),
        repoId: repo.id,
        kind: "deploy",
        status: "building",
        branch: repo.branch,
        commit: opts.commit,
        message: opts.message,
        triggeredBy: "webhook",
        createdAt: Date.now(),
        startedAt: Date.now(),
        providerRef: opts.providerRef,
      };
      d.deployments.push(x);
      return { ...x };
    });
    publish({ type: "deployment", deployment: created });
    appendLog(created, "info", "Build reported by provider webhook");
    dep = created;
  }

  if (opts.status === "building") return dep;
  if (opts.error) appendLog(dep, opts.status === "failed" ? "error" : "info", opts.error);
  finishDeployment(dep.id, opts.status, opts.error);
  return db().deployments.find((d) => d.id === dep!.id) ?? dep;
}
