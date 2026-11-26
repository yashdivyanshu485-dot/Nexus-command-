import { repoSummaries, summarize } from "@/lib/deploy";
import { newId } from "@/lib/crypto";
import { HttpError, ValidationError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { getProvider } from "@/lib/providers";
import { addAudit, mutate } from "@/lib/store";
import { PROVIDERS, type Repo } from "@/lib/types";
import { oneOf, parseConfig, reqStr } from "@/lib/validate";

export const GET = route("repo.read", () => repoSummaries());

export const POST = route("repo.manage", async ({ req, user }) => {
  const body = await readBody(req);
  const name = reqStr(body, "name", { max: 60, pattern: /^[A-Za-z0-9._-]+$/, msg: "name may contain letters, digits, . _ -" });
  const fullName = reqStr(body, "fullName", { max: 120, pattern: /^[\w.-]+\/[\w.-]+$/, msg: "fullName must look like owner/repo" });
  const branch = reqStr(body, "branch", { max: 100 });
  const provider = oneOf(body, "provider", PROVIDERS);

  let providerConfig: Record<string, string>;
  try {
    providerConfig = getProvider(provider).validateConfig(parseConfig(body.providerConfig));
  } catch (e) {
    throw new ValidationError(e instanceof Error ? e.message : "Invalid provider config");
  }

  const repo = mutate((d) => {
    if (d.repos.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, "A repository with that name already exists");
    }
    const r: Repo = {
      id: newId("repo"),
      name,
      fullName,
      branch,
      provider,
      providerConfig,
      liveDeploymentId: null,
      createdAt: Date.now(),
    };
    d.repos.push(r);
    addAudit(d, user.email, "repo.create", fullName, { provider });
    return r;
  });
  return summarize(repo);
});
