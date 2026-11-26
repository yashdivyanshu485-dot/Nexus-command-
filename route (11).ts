import { assertScope, revealEnv } from "@/lib/env";
import { route } from "@/lib/http";

// POST (not GET) so the plaintext is never cached, prefetched, or logged as a URL visit.
export const POST = route<{ scope: string; key: string }>("env.reveal", ({ user, params }) => {
  assertScope(params.scope);
  return { value: revealEnv(params.scope, params.key, user.email) };
});
