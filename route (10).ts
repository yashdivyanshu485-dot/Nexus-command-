import { assertCanWriteScope, assertScope, listEnv, upsertEnv } from "@/lib/env";
import { readBody, route } from "@/lib/http";
import { ENV_KEY_RE, optBool, reqStr } from "@/lib/validate";

type P = { scope: string };

export const GET = route<P>("env.read", ({ params }) => {
  assertScope(params.scope);
  return listEnv(params.scope);
});

export const POST = route<P>("env.write", async ({ req, user, params }) => {
  assertScope(params.scope);
  assertCanWriteScope(user, params.scope);
  const body = await readBody(req);
  const key = reqStr(body, "key", { max: 128, pattern: ENV_KEY_RE, msg: "key must be letters, digits and underscores, not starting with a digit" });
  const value = reqStr(body, "value", { min: 0, max: 8192, trim: false });
  return upsertEnv(params.scope, key, value, optBool(body, "isSecret"), user.email);
});
