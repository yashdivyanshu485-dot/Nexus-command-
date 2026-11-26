import { decrypt, hmacHex } from "./crypto";
import { HttpError } from "./errors";
import { db, mutate } from "./store";
import type { Deployment, NotifyEndpoint, NotifyEvent, PublicNotifyEndpoint, Repo } from "./types";

export interface NotifyPayload {
  event: NotifyEvent;
  repo: Repo;
  deployment: Deployment;
  test?: boolean;
}

const APP_URL = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

// --- URL safety -----------------------------------------------------------------

const PRIVATE_HOST =
  /^(localhost|.*\.local|.*\.internal|.*\.localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1?\]?|\[?f[cd][0-9a-f]{2}:.*)$/i;

/**
 * Rejects non-https and obviously internal targets in production.
 * This is a hostname check only: it does not defend against DNS rebinding.
 */
export function assertWebhookUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, "url is not a valid URL");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new HttpError(400, "url must be http(s)");
  if (process.env.NODE_ENV === "production") {
    if (u.protocol !== "https:") throw new HttpError(400, "url must use https in production");
    if (PRIVATE_HOST.test(u.hostname)) throw new HttpError(400, "url must not point to an internal host");
  }
  return u;
}

export function toPublicEndpoint(e: NotifyEndpoint): PublicNotifyEndpoint {
  let host = "unknown";
  try {
    host = new URL(decrypt(e.urlEnc)).host;
  } catch {
    /* keep placeholder */
  }
  return {
    id: e.id,
    name: e.name,
    kind: e.kind,
    host, // the full URL is a credential for Slack/Discord, so only the host is exposed
    hasSecret: !!e.secretEnc,
    events: e.events,
    repoIds: e.repoIds,
    enabled: e.enabled,
    lastDelivery: e.lastDelivery,
  };
}

// --- Message formatting ---------------------------------------------------------

const LABEL: Record<NotifyEvent, string> = {
  "build.failed": "FAILED",
  "deploy.succeeded": "SUCCEEDED",
  "rollback.completed": "ROLLED BACK",
};

function summary(p: NotifyPayload): { title: string; detail: string; link: string } {
  const { repo, deployment: d } = p;
  const link = `${APP_URL()}/repos/${repo.id}`;
  const what = d.kind === "rollback" ? "Rollback" : "Build";
  const title = `${p.test ? "[TEST] " : ""}${what} ${LABEL[p.event]}: ${repo.fullName}`;
  const parts = [
    `Branch: ${d.branch}`,
    d.commit ? `Commit: ${d.commit.slice(0, 7)}${d.message ? ` - ${d.message}` : ""}` : null,
    `Triggered by: ${d.triggeredBy}`,
    d.error ? `Error: ${d.error}` : null,
  ].filter(Boolean);
  return { title, detail: parts.join("\n"), link };
}

function buildBody(kind: NotifyEndpoint["kind"], p: NotifyPayload): string {
  const s = summary(p);
  if (kind === "slack") return JSON.stringify({ text: `*${s.title}*\n${s.detail}\n<${s.link}|Open in admin panel>` });
  if (kind === "discord") return JSON.stringify({ content: `**${s.title}**\n${s.detail}\n${s.link}`.slice(0, 1900) });
  return JSON.stringify({
    event: p.event,
    test: !!p.test,
    at: new Date().toISOString(),
    link: s.link,
    repo: { id: p.repo.id, name: p.repo.name, fullName: p.repo.fullName, branch: p.repo.branch },
    deployment: {
      id: p.deployment.id,
      kind: p.deployment.kind,
      status: p.deployment.status,
      commit: p.deployment.commit,
      message: p.deployment.message,
      error: p.deployment.error,
      triggeredBy: p.deployment.triggeredBy,
      createdAt: p.deployment.createdAt,
      finishedAt: p.deployment.finishedAt,
    },
  });
}

// --- Delivery -------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendToEndpoint(
  ep: NotifyEndpoint,
  p: NotifyPayload,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const body = buildBody(ep.kind, p);
  const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": "master-admin-panel" };
  if (ep.kind === "generic" && ep.secretEnc) {
    // Receivers should recompute HMAC-SHA256 over the raw body and compare in constant time.
    headers["X-MAP-Signature"] = `sha256=${hmacHex(decrypt(ep.secretEnc), body)}`;
  }
  let last = { ok: false, status: 0, error: "not attempted" } as { ok: boolean; status: number; error?: string };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = assertWebhookUrl(decrypt(ep.urlEnc));
      const res = await fetch(url, {
        method: "POST",
        headers,
        body,
        redirect: "manual", // never follow redirects into internal networks
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return { ok: true, status: res.status };
      last = { ok: false, status: res.status, error: `HTTP ${res.status}` };
      if (res.status < 500 && res.status !== 429) break; // client errors won't fix themselves
    } catch (e) {
      last = { ok: false, status: 0, error: e instanceof Error ? e.message : "request failed" };
    }
    if (attempt < 2) await sleep(1000 * 4 ** attempt); // 1s, 4s
  }
  return last;
}

/** Fan out an event to every matching endpoint. Never throws. */
export async function dispatch(p: NotifyPayload): Promise<void> {
  const targets = db().endpoints.filter(
    (e) => e.enabled && e.events.includes(p.event) && (e.repoIds.length === 0 || e.repoIds.includes(p.repo.id)),
  );
  await Promise.all(
    targets.map(async (ep) => {
      const r = await sendToEndpoint(ep, p);
      try {
        mutate((d) => {
          const row = d.endpoints.find((x) => x.id === ep.id);
          if (row) row.lastDelivery = { at: Date.now(), ok: r.ok, status: r.status, error: r.error };
        });
      } catch (e) {
        console.error("[map] could not record delivery", e);
      }
      if (!r.ok) console.warn(`[map] notification "${ep.name}" failed: ${r.error}`);
    }),
  );
}
