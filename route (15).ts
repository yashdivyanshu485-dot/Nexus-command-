import { encrypt } from "@/lib/crypto";
import { HttpError, ValidationError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { assertWebhookUrl, toPublicEndpoint } from "@/lib/notify";
import { addAudit, db, mutate } from "@/lib/store";
import { NOTIFY_EVENTS } from "@/lib/types";
import { optBool, optStr, strList } from "@/lib/validate";

type P = { id: string };

export const PATCH = route<P>("notify.manage", async ({ req, user, params }) => {
  const body = await readBody(req);
  const name = optStr(body, "name", { min: 1, max: 80 });
  const url = optStr(body, "url", { min: 1, max: 2000 });
  if (url) assertWebhookUrl(url);
  const secret = optStr(body, "secret", { max: 200 }); // "" clears it
  const enabled = optBool(body, "enabled");
  const events = strList(body, "events", NOTIFY_EVENTS);
  if (events && events.length === 0) throw new ValidationError("Pick at least one event");
  const repoIds = strList(body, "repoIds");
  if (repoIds?.some((id) => !db().repos.some((r) => r.id === id))) throw new ValidationError("Unknown repository in repoIds");

  return mutate((d) => {
    const ep = d.endpoints.find((e) => e.id === params.id);
    if (!ep) throw new HttpError(404, "Endpoint not found");
    if (name) ep.name = name;
    if (url) ep.urlEnc = encrypt(url);
    if (secret !== undefined) ep.secretEnc = secret && ep.kind === "generic" ? encrypt(secret) : null;
    if (enabled !== undefined) ep.enabled = enabled;
    if (events) ep.events = events;
    if (repoIds) ep.repoIds = repoIds;
    addAudit(d, user.email, "notify.update", ep.name);
    return toPublicEndpoint(ep);
  });
});

export const DELETE = route<P>("notify.manage", ({ user, params }) => {
  mutate((d) => {
    const i = d.endpoints.findIndex((e) => e.id === params.id);
    if (i === -1) throw new HttpError(404, "Endpoint not found");
    addAudit(d, user.email, "notify.delete", d.endpoints[i].name);
    d.endpoints.splice(i, 1);
  });
  return { ok: true };
});
