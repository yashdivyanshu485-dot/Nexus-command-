import { createHmac } from "node:crypto";
import { safeEqual, sha256Hex } from "@/lib/crypto";
import { applyExternalStatus } from "@/lib/deploy";
import { HttpError, ValidationError } from "@/lib/errors";
import { publicRoute } from "@/lib/http";
import { db } from "@/lib/store";
import { asObj, optStr } from "@/lib/validate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Netlify signs outgoing webhooks as an HS256 JWT whose payload carries the body's SHA-256. */
function verifyJws(token: string, secret: string, rawBody: string): boolean {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return false;
  try {
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { alg?: string };
    if (header.alg !== "HS256") return false;
    const expected = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
    if (!safeEqual(s, expected)) return false;
    const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as { sha256?: string };
    return typeof payload.sha256 === "string" && safeEqual(payload.sha256, sha256Hex(rawBody));
  } catch {
    return false;
  }
}

const NETLIFY_BUILDING = new Set(["new", "enqueued", "building", "uploading", "uploaded", "preparing", "prepared", "processing", "processed"]);

/**
 * Providers (or your CI) report build status here, so failures that did not start
 * from this panel still raise alerts.
 *
 * Auth: `Authorization: Bearer <WEBHOOK_SECRET>` / `X-Webhook-Secret`, or a Netlify
 * JWS in `X-Webhook-Signature` signed with WEBHOOK_SECRET.
 *
 * Generic body:  { "repo": "<id | name | owner/repo>", "status": "building|success|failed",
 *                  "deploymentId"?: "<provider ref>", "commit"?, "message"?, "error"? }
 * Netlify body:  the deploy object ({ id, site_id, state, error_message, commit_ref, title }).
 */
export const POST = publicRoute(async ({ req }) => {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.length < 16) throw new HttpError(503, "WEBHOOK_SECRET is not configured");

  const raw = await req.text();
  if (raw.length > 200_000) throw new HttpError(413, "Payload too large");

  const presented = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-webhook-secret");
  const jws = req.headers.get("x-webhook-signature");
  const authorized = (presented && safeEqual(presented, secret)) || (jws && verifyJws(jws, secret, raw));
  if (!authorized) throw new HttpError(401, "Invalid webhook credentials");

  let body: Record<string, unknown>;
  try {
    body = asObj(JSON.parse(raw));
  } catch {
    throw new ValidationError("Body must be a JSON object");
  }

  const repos = db().repos;
  let repoId: string | undefined;
  let status: "building" | "success" | "failed";
  let providerRef: string | undefined;

  if (typeof body.site_id === "string" && typeof body.state === "string") {
    repoId = repos.find((r) => r.provider === "netlify" && r.providerConfig.siteId === body.site_id)?.id;
    const state = body.state;
    if (state === "ready") status = "success";
    else if (state === "error" || state === "rejected") status = "failed";
    else if (NETLIFY_BUILDING.has(state)) status = "building";
    else return { ok: true, ignored: `state ${state}` };
    providerRef = typeof body.id === "string" ? body.id : undefined;
    if (!repoId) throw new HttpError(404, "No repository is linked to that Netlify site");
    return applyExternalStatus({
      repoId,
      providerRef,
      status,
      commit: optStr(body, "commit_ref", { max: 80 }) || undefined,
      message: optStr(body, "title", { max: 200 }) || undefined,
      error: optStr(body, "error_message", { max: 500 }) || undefined,
    });
  }

  const ref = optStr(body, "repo", { max: 120 });
  repoId = repos.find((r) => r.id === ref || r.name === ref || r.fullName === ref)?.id;
  if (!repoId) throw new HttpError(404, "Unknown repo");
  const s = body.status;
  if (s !== "building" && s !== "success" && s !== "failed") {
    throw new ValidationError("status must be building, success or failed");
  }
  return applyExternalStatus({
    repoId,
    providerRef: optStr(body, "deploymentId", { max: 120 }) || undefined,
    status: s,
    commit: optStr(body, "commit", { max: 80 }) || undefined,
    message: optStr(body, "message", { max: 200 }) || undefined,
    error: optStr(body, "error", { max: 500 }) || undefined,
  });
});
