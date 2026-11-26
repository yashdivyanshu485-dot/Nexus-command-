import { encrypt, newId } from "@/lib/crypto";
import { ValidationError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { assertWebhookUrl, toPublicEndpoint } from "@/lib/notify";
import { addAudit, db, mutate } from "@/lib/store";
import { NOTIFY_EVENTS, NOTIFY_KINDS, type NotifyEndpoint } from "@/lib/types";
import { oneOf, optBool, optStr, reqStr, strList } from "@/lib/validate";

export const GET = route("notify.manage", () => db().endpoints.map(toPublicEndpoint));

export const POST = route("notify.manage", async ({ req, user }) => {
  const body = await readBody(req);
  const name = reqStr(body, "name", { max: 80 });
  const kind = oneOf(body, "kind", NOTIFY_KINDS);
  const url = reqStr(body, "url", { max: 2000 });
  assertWebhookUrl(url);
  const secret = optStr(body, "secret", { max: 200 });
  const events = strList(body, "events", NOTIFY_EVENTS) ?? ["build.failed"];
  if (events.length === 0) throw new ValidationError("Pick at least one event");
  const repoIds = strList(body, "repoIds") ?? [];
  if (repoIds.some((id) => !db().repos.some((r) => r.id === id))) throw new ValidationError("Unknown repository in repoIds");

  const ep: NotifyEndpoint = {
    id: newId("ntf"),
    name,
    kind,
    urlEnc: encrypt(url), // Slack/Discord webhook URLs are credentials
    secretEnc: kind === "generic" && secret ? encrypt(secret) : null,
    events,
    repoIds,
    enabled: optBool(body, "enabled") ?? true,
  };
  mutate((d) => {
    d.endpoints.push(ep);
    addAudit(d, user.email, "notify.create", name, { kind });
  });
  return toPublicEndpoint(ep);
});
