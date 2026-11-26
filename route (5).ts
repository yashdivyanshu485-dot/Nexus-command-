import { getRepo, summarize } from "@/lib/deploy";
import { HttpError, ValidationError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { deleteLogs } from "@/lib/logs";
import { getProvider } from "@/lib/providers";
import { addAudit, mutate } from "@/lib/store";
import { optStr, parseConfig } from "@/lib/validate";

type P = { id: string };

export const GET = route<P>("repo.read", ({ params }) => summarize(getRepo(params.id)));

export const PATCH = route<P>("repo.manage", async ({ req, user, params }) => {
  const body = await readBody(req);
  const name = optStr(body, "name", { min: 1, max: 60, pattern: /^[A-Za-z0-9._-]+$/ });
  const branch = optStr(body, "branch", { min: 1, max: 100 });
  const repo = getRepo(params.id);

  let providerConfig: Record<string, string> | undefined;
  if (body.providerConfig !== undefined) {
    try {
      providerConfig = getProvider(repo.provider).validateConfig(parseConfig(body.providerConfig));
    } catch (e) {
      throw new ValidationError(e instanceof Error ? e.message : "Invalid provider config");
    }
  }

  const updated = mutate((d) => {
    const r = d.repos.find((x) => x.id === params.id);
    if (!r) throw new HttpError(404, "Repository not found");
    if (name && d.repos.some((x) => x.id !== r.id && x.name.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, "A repository with that name already exists");
    }
    if (name) r.name = name;
    if (branch) r.branch = branch;
    if (providerConfig) r.providerConfig = providerConfig;
    addAudit(d, user.email, "repo.update", r.fullName);
    return { ...r };
  });
  return summarize(updated);
});

export const DELETE = route<P>("repo.manage", ({ user, params }) => {
  const removed: string[] = [];
  mutate((d) => {
    const r = d.repos.find((x) => x.id === params.id);
    if (!r) throw new HttpError(404, "Repository not found");
    if (d.deployments.some((x) => x.repoId === r.id && (x.status === "queued" || x.status === "building"))) {
      throw new HttpError(409, "Wait for the running deployment to finish before deleting");
    }
    for (const dep of d.deployments) if (dep.repoId === r.id) removed.push(dep.id);
    d.deployments = d.deployments.filter((x) => x.repoId !== r.id);
    d.envVars = d.envVars.filter((v) => v.scope !== r.id);
    for (const e of d.endpoints) e.repoIds = e.repoIds.filter((id) => id !== r.id);
    d.repos = d.repos.filter((x) => x.id !== r.id);
    addAudit(d, user.email, "repo.delete", r.fullName);
  });
  removed.forEach(deleteLogs);
  return { ok: true };
});
