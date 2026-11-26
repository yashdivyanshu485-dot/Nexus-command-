import { assertCanWriteScope, assertScope, deleteEnv } from "@/lib/env";
import { route } from "@/lib/http";

export const DELETE = route<{ scope: string; key: string }>("env.write", ({ user, params }) => {
  assertScope(params.scope);
  assertCanWriteScope(user, params.scope);
  deleteEnv(params.scope, params.key, user.email);
  return { ok: true };
});
