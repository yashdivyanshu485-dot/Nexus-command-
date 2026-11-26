import { subscribe } from "@/lib/bus";
import { HttpError } from "@/lib/errors";
import { route } from "@/lib/http";
import { readLogs } from "@/lib/logs";
import { can } from "@/lib/rbac";
import { sse } from "@/lib/sse";
import { db } from "@/lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_CONNECTION_MS = 10 * 60 * 1000;

/**
 * One SSE stream for everything the UI shows live.
 *   /api/stream                          -> deployment + repo status for all repos
 *   /api/stream?repo=ID                  -> status for one repo
 *   /api/stream?repo=ID&deployment=ID    -> plus that deployment's build log (replay, then live)
 * The connection is recycled every 10 minutes so permission changes take effect;
 * EventSource reconnects on its own.
 */
export const GET = route("repo.read", ({ req, user }) => {
  const q = new URL(req.url).searchParams;
  const repoId = q.get("repo");
  const depId = q.get("deployment");
  const logsAllowed = can(user.role, "logs.read");

  if (depId) {
    const dep = db().deployments.find((d) => d.id === depId);
    if (!dep || (repoId && dep.repoId !== repoId)) throw new HttpError(404, "Deployment not found");
  }

  return sse(req, (send, close) => {
    // Replay and subscribe happen in one synchronous turn, so no line can be missed or duplicated.
    if (depId && logsAllowed) send("logs-init", { deploymentId: depId, lines: readLogs(depId) });

    const unsubscribe = subscribe((ev) => {
      if (ev.type === "log") {
        if (logsAllowed && ev.deploymentId === depId) send("log", { deploymentId: ev.deploymentId, line: ev.line });
      } else if (ev.type === "deployment") {
        if (!repoId || ev.deployment.repoId === repoId) send("deployment", ev.deployment);
      } else if (!repoId || ev.repo.id === repoId) {
        send("repo", ev.repo);
      }
    });
    const timer = setTimeout(close, MAX_CONNECTION_MS);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  });
});
