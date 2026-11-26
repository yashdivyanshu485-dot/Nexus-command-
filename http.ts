import type { NextRequest } from "next/server";
import { userFromToken } from "./auth";
import { COOKIE } from "./constants";
import { HttpError, ValidationError } from "./errors";
import { can, type Permission } from "./rbac";
import type { User } from "./types";
import { asObj } from "./validate";

type Params = Record<string, string>;
type Context<P> = { params: Promise<P> };

/** Browsers always send Origin on cross-site writes; reject if it isn't us. */
function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser client (curl, provider webhook)
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Bad origin");
  }
  const own = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host !== own) throw new HttpError(403, "Cross-origin request blocked");
}

function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof ValidationError) return Response.json({ error: e.message }, { status: 400 });
  console.error("[map] unhandled error", e);
  return Response.json({ error: "Internal error" }, { status: 500 });
}

function toResponse(out: unknown): Response {
  if (out instanceof Response) return out;
  return Response.json(out ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
}

interface AuthCtx<P> {
  req: NextRequest;
  user: User;
  params: P;
}

/** Authenticated route. `access` is a permission name, or "authenticated" for any signed-in user. */
export function route<P extends Params = Params>(
  access: Permission | "authenticated",
  fn: (c: AuthCtx<P>) => unknown | Promise<unknown>,
) {
  return async (req: NextRequest, context: Context<P>): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const user = userFromToken(req.cookies.get(COOKIE)?.value);
      if (!user) throw new HttpError(401, "Not signed in");
      if (access !== "authenticated" && !can(user.role, access)) throw new HttpError(403, "Forbidden");
      return toResponse(await fn({ req, user, params: await context.params }));
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Unauthenticated route (login, provider webhooks). Must do its own verification. */
export function publicRoute<P extends Params = Params>(
  fn: (c: { req: NextRequest; params: P }) => unknown | Promise<unknown>,
) {
  return async (req: NextRequest, context: Context<P>): Promise<Response> => {
    try {
      assertSameOrigin(req);
      return toResponse(await fn({ req, params: await context.params }));
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readBody(req: Request) {
  let v: unknown;
  try {
    v = await req.json();
  } catch {
    throw new ValidationError("Invalid JSON body");
  }
  return asObj(v);
}
