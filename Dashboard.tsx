"use client";

import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { api, useEventSource } from "@/lib/client";
import { can } from "@/lib/rbac";
import { PROVIDERS, type Deployment, type ProviderId, type RepoSummary, type Role } from "@/lib/types";
import { ErrorNote, Modal, PageHeader, Pill, StatusBadge, Time } from "./ui";

export function Dashboard({ initial, role }: { initial: RepoSummary[]; role: Role }) {
  const [repos, setRepos] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setRepos(await api<RepoSummary[]>("/api/repos"));
    } catch {
      /* the stream will retry; keep showing what we have */
    }
  }, []);

  useEventSource(
    "/api/stream",
    {
      deployment: (dep: Deployment) =>
        setRepos((rs) =>
          rs.map((r) =>
            r.id !== dep.repoId
              ? r
              : {
                  ...r,
                  latest: !r.latest || dep.createdAt >= r.latest.createdAt ? dep : r.latest,
                  live: r.live?.id === dep.id ? dep : r.live,
                },
          ),
        ),
      repo: () => void refresh(), // live pointer changed; refetch to get the live deployment object
    },
    () => void refresh(),
  );

  async function deploy(r: RepoSummary) {
    setBusy(r.id);
    setError(null);
    try {
      await api(`/api/repos/${r.id}/deploy`, { method: "POST" });
    } catch (e) {
      setError(`${r.name}: ${e instanceof Error ? e.message : "could not start deployment"}`);
    } finally {
      setBusy(null);
    }
  }

  const building = repos.filter((r) => r.latest && (r.latest.status === "building" || r.latest.status === "queued")).length;
  const failing = repos.filter((r) => r.latest?.status === "failed").length;
  const healthy = repos.filter((r) => r.latest?.status === "success").length;

  return (
    <div>
      <PageHeader title="Deployments" subtitle="Status of every connected repository, updated live.">
        {can(role, "repo.manage") && (
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            Add repository
          </button>
        )}
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Repositories" value={repos.length} />
        <Stat label="Healthy" value={healthy} tone="text-emerald-300" />
        <Stat label="Building" value={building} tone="text-sky-300" />
        <Stat label="Failing" value={failing} tone={failing ? "text-red-300" : undefined} />
      </div>

      <ErrorNote message={error} />

      <div className="card mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead className="border-b border-slate-800">
            <tr>
              <th className="th">Repository</th>
              <th className="th">Latest deploy</th>
              <th className="th">Live commit</th>
              <th className="th">Updated</th>
              <th className="th text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {repos.length === 0 && (
              <tr>
                <td className="td text-slate-400" colSpan={5}>
                  No repositories yet.{can(role, "repo.manage") ? " Add one to get started." : ""}
                </td>
              </tr>
            )}
            {repos.map((r) => {
              const active = r.latest?.status === "building" || r.latest?.status === "queued";
              return (
                <tr key={r.id}>
                  <td className="td">
                    <Link href={`/repos/${r.id}`} className="font-medium text-sky-300 hover:underline">
                      {r.name}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                      <span>{r.fullName}</span>
                      <Pill>{r.branch}</Pill>
                      <Pill tone={r.provider === "mock" ? "amber" : "slate"}>{r.provider}</Pill>
                    </div>
                  </td>
                  <td className="td">
                    <StatusBadge status={r.latest?.status} />
                    {r.latest?.status === "failed" && r.latest.error && (
                      <div className="mt-1 max-w-xs truncate text-xs text-red-300/80" title={r.latest.error}>
                        {r.latest.error}
                      </div>
                    )}
                  </td>
                  <td className="td font-mono text-xs">
                    {r.live?.commit ? r.live.commit.slice(0, 7) : <span className="text-slate-500">-</span>}
                    {r.live?.message && <div className="max-w-[16rem] truncate font-sans text-slate-400">{r.live.message}</div>}
                  </td>
                  <td className="td text-slate-400">
                    <Time ts={r.latest?.finishedAt ?? r.latest?.createdAt} />
                  </td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <Link href={`/repos/${r.id}`} className="btn btn-sm">
                        Open
                      </Link>
                      {can(role, "deploy.trigger") && (
                        <button className="btn btn-sm btn-primary" disabled={active || busy === r.id} onClick={() => deploy(r)}>
                          {active ? "Running..." : "Deploy"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {adding && (
        <AddRepoModal
          onClose={() => setAdding(false)}
          onCreated={(r) => {
            setRepos((rs) => [...rs, r].sort((a, b) => a.name.localeCompare(b.name)));
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${tone ?? "text-slate-100"}`}>{value}</div>
    </div>
  );
}

function AddRepoModal({ onClose, onCreated }: { onClose: () => void; onCreated: (r: RepoSummary) => void }) {
  const [form, setForm] = useState({ name: "", fullName: "", branch: "main", provider: "mock" as ProviderId, siteId: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api<RepoSummary>("/api/repos", {
        method: "POST",
        body: {
          name: form.name,
          fullName: form.fullName,
          branch: form.branch,
          provider: form.provider,
          providerConfig: form.provider === "netlify" ? { siteId: form.siteId } : {},
        },
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add repository");
      setBusy(false);
    }
  }

  return (
    <Modal title="Add repository" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorNote message={error} />
        <div>
          <label className="label" htmlFor="r-name">
            Display name
          </label>
          <input id="r-name" className="input" required value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="storefront-web" />
        </div>
        <div>
          <label className="label" htmlFor="r-full">
            Repository (owner/repo)
          </label>
          <input id="r-full" className="input" required value={form.fullName} onChange={(e) => set("fullName", e.target.value)} placeholder="acme/storefront-web" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="r-branch">
              Branch
            </label>
            <input id="r-branch" className="input" required value={form.branch} onChange={(e) => set("branch", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="r-provider">
              Provider
            </label>
            <select id="r-provider" className="input" value={form.provider} onChange={(e) => set("provider", e.target.value)}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {p === "mock" ? "mock (simulated)" : p}
                </option>
              ))}
            </select>
          </div>
        </div>
        {form.provider === "netlify" && (
          <div>
            <label className="label" htmlFor="r-site">
              Netlify site ID
            </label>
            <input id="r-site" className="input" required value={form.siteId} onChange={(e) => set("siteId", e.target.value)} />
            <p className="mt-1 text-xs text-slate-400">The server needs NETLIFY_AUTH_TOKEN set.</p>
          </div>
        )}
        <button className="btn btn-primary w-full" disabled={busy}>
          {busy ? "Adding..." : "Add repository"}
        </button>
      </form>
    </Modal>
  );
}
