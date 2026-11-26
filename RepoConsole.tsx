"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { api, formatDuration, useEventSource } from "@/lib/client";
import { can } from "@/lib/rbac";
import type { Deployment, LogLine, Repo, Role } from "@/lib/types";
import { EnvManager } from "./EnvManager";
import { LogViewer } from "./LogViewer";
import { ErrorNote, PageHeader, Pill, StatusBadge, Time } from "./ui";

type Tab = "deployments" | "env" | "settings";

const upsert = (list: Deployment[], dep: Deployment) =>
  [dep, ...list.filter((d) => d.id !== dep.id)].sort((a, b) => b.createdAt - a.createdAt);

export function RepoConsole({
  initialRepo,
  initialDeployments,
  role,
}: {
  initialRepo: Repo;
  initialDeployments: Deployment[];
  role: Role;
}) {
  const router = useRouter();
  const [repo, setRepo] = useState(initialRepo);
  const [deps, setDeps] = useState(initialDeployments);
  const [selected, setSelected] = useState<string | null>(initialDeployments[0]?.id ?? null);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [tab, setTab] = useState<Tab>("deployments");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const known = useRef(new Set(initialDeployments.map((d) => d.id)));

  const url = `/api/stream?repo=${repo.id}${selected ? `&deployment=${selected}` : ""}`;

  const resync = useCallback(async () => {
    try {
      const [r, d] = await Promise.all([api<Repo>(`/api/repos/${repo.id}`), api<Deployment[]>(`/api/repos/${repo.id}/deployments`)]);
      setRepo(r);
      setDeps(d);
      d.forEach((x) => known.current.add(x.id));
    } catch {
      /* transient; the next reconnect will try again */
    }
  }, [repo.id]);

  useEventSource(
    url,
    {
      "logs-init": (d: { lines: LogLine[] }) => setLines(d.lines),
      log: (d: { line: LogLine }) => setLines((l) => [...l.slice(-4999), d.line]),
      deployment: (dep: Deployment) => {
        setDeps((ds) => upsert(ds, dep));
        if (!known.current.has(dep.id)) {
          known.current.add(dep.id);
          select(dep.id); // follow new deployments automatically
        }
      },
      repo: (r: Repo) => setRepo((prev) => ({ ...prev, ...r })),
    },
    () => void resync(),
  );

  function select(id: string) {
    setLines([]);
    setSelected(id);
  }

  const active = deps.some((d) => d.status === "queued" || d.status === "building");
  const latest = deps[0];
  const selectedDep = deps.find((d) => d.id === selected);
  const streaming = selectedDep?.status === "building" || selectedDep?.status === "queued";

  async function deploy() {
    setBusy(true);
    setError(null);
    try {
      const dep = await api<Deployment>(`/api/repos/${repo.id}/deploy`, { method: "POST" });
      known.current.add(dep.id);
      setDeps((ds) => upsert(ds, dep));
      select(dep.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start deployment");
    } finally {
      setBusy(false);
    }
  }

  async function rollback(target: Deployment) {
    const label = target.commit ? target.commit.slice(0, 7) : target.id;
    if (!confirm(`Roll ${repo.name} back to ${label}? Production will switch to that deployment.`)) return;
    setBusy(true);
    setError(null);
    try {
      const dep = await api<Deployment>(`/api/repos/${repo.id}/rollback`, { method: "POST", body: { deploymentId: target.id } });
      known.current.add(dep.id);
      setDeps((ds) => upsert(ds, dep));
      select(dep.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start rollback");
    } finally {
      setBusy(false);
    }
  }

  async function removeRepo() {
    if (!confirm(`Delete ${repo.fullName} from the panel? Its deployment history and variables are removed too.`)) return;
    try {
      await api(`/api/repos/${repo.id}`, { method: "DELETE" });
      router.replace("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete");
    }
  }

  const tabs: Array<{ id: Tab; label: string; show: boolean }> = [
    { id: "deployments", label: "Deployments & logs", show: true },
    { id: "env", label: "Environment", show: can(role, "env.read") },
    { id: "settings", label: "Settings", show: can(role, "repo.manage") },
  ];

  return (
    <div>
      <PageHeader title={repo.name} subtitle={repo.fullName}>
        <Pill>{repo.branch}</Pill>
        <Pill tone={repo.provider === "mock" ? "amber" : "slate"}>{repo.provider}</Pill>
        <StatusBadge status={latest?.status} />
        {can(role, "deploy.trigger") && (
          <button className="btn btn-primary" disabled={busy || active} onClick={deploy}>
            {active ? "Running..." : "Deploy now"}
          </button>
        )}
      </PageHeader>

      <ErrorNote message={error} />

      <div className="mb-4 mt-3 flex gap-1 border-b border-slate-800" role="tablist">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-sky-500 text-sky-300" : "border-transparent text-slate-400 hover:text-slate-200"}`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {tab === "deployments" && (
        <div className="grid gap-4 xl:grid-cols-5">
          <div className="card max-h-[32rem] overflow-y-auto xl:col-span-2">
            <ul className="divide-y divide-slate-800">
              {deps.length === 0 && <li className="p-4 text-sm text-slate-400">No deployments yet.</li>}
              {deps.map((d) => {
                const isLive = repo.liveDeploymentId === d.id;
                const canRollBack =
                  can(role, "deploy.rollback") && d.kind === "deploy" && d.status === "success" && !isLive && !active;
                return (
                  <li key={d.id} className={`p-3 ${selected === d.id ? "bg-sky-950/30" : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <button className="min-w-0 text-left" onClick={() => select(d.id)} aria-pressed={selected === d.id}>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={d.status} />
                          {d.kind === "rollback" && <Pill tone="amber">rollback</Pill>}
                          {isLive && <Pill tone="emerald">live</Pill>}
                          <span className="font-mono text-xs text-slate-300">{d.commit ? d.commit.slice(0, 7) : d.id}</span>
                        </div>
                        {d.message && <div className="mt-1 truncate text-sm text-slate-300">{d.message}</div>}
                        <div className="mt-1 text-xs text-slate-500">
                          <Time ts={d.createdAt} /> by {d.triggeredBy} &middot; {formatDuration(d.startedAt, d.finishedAt)}
                        </div>
                        {d.status === "failed" && d.error && <div className="mt-1 truncate text-xs text-red-300/80">{d.error}</div>}
                      </button>
                      {canRollBack && (
                        <button className="btn btn-sm shrink-0" disabled={busy} onClick={() => rollback(d)}>
                          Roll back
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="xl:col-span-3">
            {can(role, "logs.read") ? (
              <LogViewer lines={lines} live={!!streaming} />
            ) : (
              <div className="card p-4 text-sm text-slate-400">You do not have access to build logs.</div>
            )}
          </div>
        </div>
      )}

      {tab === "env" && can(role, "env.read") && <EnvManager scope={repo.id} role={role} />}

      {tab === "settings" && can(role, "repo.manage") && (
        <div className="card max-w-xl space-y-4 p-5">
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-slate-400">Repository</dt>
            <dd>{repo.fullName}</dd>
            <dt className="text-slate-400">Branch</dt>
            <dd>{repo.branch}</dd>
            <dt className="text-slate-400">Provider</dt>
            <dd>{repo.provider}</dd>
            {Object.entries(repo.providerConfig).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-400">{k}</dt>
                <dd className="break-all font-mono text-xs">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-slate-800 pt-4">
            <button className="btn btn-danger" onClick={removeRepo} disabled={active}>
              Delete repository
            </button>
            <p className="mt-2 text-xs text-slate-500">Removes it from this panel only. Nothing is deleted at the provider.</p>
          </div>
        </div>
      )}
    </div>
  );
}
