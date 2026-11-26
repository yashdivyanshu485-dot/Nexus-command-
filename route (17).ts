import { HttpError } from "@/lib/errors";
import { route } from "@/lib/http";
import { sendToEndpoint } from "@/lib/notify";
import { addAudit, db, mutate } from "@/lib/store";
import type { Deployment, Repo } from "@/lib/types";

export const POST = route<{ id: string }>("notify.manage", async ({ user, params }) => {
  const ep = db().endpoints.find((e) => e.id === params.id);
  if (!ep) throw new HttpError(404, "Endpoint not found");

  const now = Date.now();
  const repo: Repo = db().repos[0] ?? {
    id: "repo_test",
    name: "example-app",
    fullName: "acme/example-app",
    branch: "main",
    provider: "mock",
    providerConfig: {},
    liveDeploymentId: null,
    createdAt: now,
  };
  const deployment: Deployment = {
    id: "dep_test",
    repoId: repo.id,
    kind: "deploy",
    status: "failed",
    branch: repo.branch,
    commit: "abc1234",
    message: "Test notification",
    triggeredBy: user.email,
    createdAt: now,
    finishedAt: now,
    error: "This is a test message; nothing actually failed.",
  };

  const result = await sendToEndpoint(ep, { event: "build.failed", repo, deployment, test: true });
  mutate((d) => {
    const row = d.endpoints.find((e) => e.id === ep.id);
    if (row) row.lastDelivery = { at: Date.now(), ok: result.ok, status: result.status, error: result.error };
    addAudit(d, user.email, "notify.test", ep.name, { ok: result.ok });
  });
  return result;
});
