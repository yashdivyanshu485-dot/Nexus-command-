import fs from "node:fs";
import path from "node:path";
import { publish } from "./bus";
import { secretValues } from "./env";
import { LOG_DIR } from "./store";
import type { LogLevel, LogLine } from "./types";

const MAX_LINES_REPLAY = 2000;

const file = (deploymentId: string) => path.join(LOG_DIR, `${deploymentId.replace(/[^a-zA-Z0-9_-]/g, "")}.log`);

/** Replace any known secret value that leaked into a log line. */
export function redact(repoId: string, msg: string): string {
  let out = msg;
  for (const s of secretValues(repoId)) out = out.split(s).join("********");
  return out;
}

export function appendLog(dep: { id: string; repoId: string }, level: LogLevel, msg: string) {
  const line: LogLine = { t: Date.now(), level, msg: redact(dep.repoId, msg).slice(0, 4000) };
  fs.appendFileSync(file(dep.id), JSON.stringify(line) + "\n");
  publish({ type: "log", deploymentId: dep.id, repoId: dep.repoId, line });
}

export function readLogs(deploymentId: string): LogLine[] {
  const f = file(deploymentId);
  if (!fs.existsSync(f)) return [];
  const lines = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
  return lines.slice(-MAX_LINES_REPLAY).flatMap((l) => {
    try {
      return [JSON.parse(l) as LogLine];
    } catch {
      return [];
    }
  });
}

export function deleteLogs(deploymentId: string) {
  fs.rmSync(file(deploymentId), { force: true });
}
