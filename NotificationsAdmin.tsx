"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import {
  NOTIFY_EVENTS,
  NOTIFY_KINDS,
  type NotifyEvent,
  type NotifyKind,
  type PublicNotifyEndpoint,
} from "@/lib/types";
import { ErrorNote, PageHeader, Pill, Time } from "./ui";

const EVENT_LABEL: Record<NotifyEvent, string> = {
  "build.failed": "Build or rollback failed",
  "deploy.succeeded": "Deploy succeeded",
  "rollback.completed": "Rollback completed",
};

export function NotificationsAdmin({
  initial,
  repos,
}: {
  initial: PublicNotifyEndpoint[];
  repos: Array<{ id: string; name: string }>;
}) {
  const [endpoints, setEndpoints] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    kind: "slack" as NotifyKind,
    url: "",
    secret: "",
    events: ["build.failed"] as NotifyEvent[],
    repoIds: [] as string[],
  });

  const replace = (e: PublicNotifyEndpoint) => setEndpoints((es) => es.map((x) => (x.id === e.id ? e : x)));
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const created = await api<PublicNotifyEndpoint>("/api/notifications", {
        method: "POST",
        body: { ...form, secret: form.kind === "generic" ? form.secret : undefined },
      });
      setEndpoints((es) => [...es, created]);
      setForm({ ...form, name: "", url: "", secret: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add endpoint");
    } finally {
      setBusy(false);
    }
  }

  async function test(ep: PublicNotifyEndpoint) {
    setError(null);
    setInfo(`Sending a test to ${ep.name}...`);
    try {
      const r = await api<{ ok: boolean; status: number; error?: string }>(`/api/notifications/${ep.id}/test`, { method: "POST" });
      setInfo(r.ok ? `Test delivered to ${ep.name}.` : `Test to ${ep.name} failed: ${r.error ?? r.status}`);
      setEndpoints(await api<PublicNotifyEndpoint[]>("/api/notifications"));
    } catch (err) {
      setInfo(null);
      setError(err instanceof Error ? err.message : "Test failed");
    }
  }

  async function setEnabled(ep: PublicNotifyEndpoint, enabled: boolean) {
    setError(null);
    try {
      replace(await api<PublicNotifyEndpoint>(`/api/notifications/${ep.id}`, { method: "PATCH", body: { enabled } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function remove(ep: PublicNotifyEndpoint) {
    if (!confirm(`Delete notification endpoint "${ep.name}"?`)) return;
    setError(null);
    try {
      await api(`/api/notifications/${ep.id}`, { method: "DELETE" });
      setEndpoints((es) => es.filter((x) => x.id !== ep.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  const repoName = (id: string) => repos.find((r) => r.id === id)?.name ?? id;

  return (
    <div>
      <PageHeader title="Notifications" subtitle="Webhook alerts when builds fail (and optionally when they succeed or roll back)." />
      <ErrorNote message={error} />
      {info && <p className="mb-3 rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-300">{info}</p>}

      <div className="card mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead className="border-b border-slate-800">
            <tr>
              <th className="th">Endpoint</th>
              <th className="th">Events</th>
              <th className="th">Scope</th>
              <th className="th">Last delivery</th>
              <th className="th text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {endpoints.length === 0 && (
              <tr>
                <td className="td text-slate-400" colSpan={5}>
                  No endpoints yet. Add one below.
                </td>
              </tr>
            )}
            {endpoints.map((ep) => (
              <tr key={ep.id} className={ep.enabled ? "" : "opacity-60"}>
                <td className="td">
                  <div className="font-medium text-slate-100">{ep.name}</div>
                  <div className="text-xs text-slate-400">
                    {ep.kind} &middot; {ep.host}
                    {ep.hasSecret && " · signed"}
                  </div>
                </td>
                <td className="td text-xs text-slate-300">{ep.events.map((e) => EVENT_LABEL[e]).join(", ")}</td>
                <td className="td text-xs text-slate-300">{ep.repoIds.length === 0 ? "All repositories" : ep.repoIds.map(repoName).join(", ")}</td>
                <td className="td text-xs">
                  {ep.lastDelivery ? (
                    <span className={ep.lastDelivery.ok ? "text-emerald-300" : "text-red-300"}>
                      {ep.lastDelivery.ok ? "OK" : `Failed (${ep.lastDelivery.error ?? ep.lastDelivery.status})`} &middot; <Time ts={ep.lastDelivery.at} />
                    </span>
                  ) : (
                    <span className="text-slate-500">Never</span>
                  )}
                </td>
                <td className="td text-right">
                  <div className="flex justify-end gap-1.5">
                    <button className="btn btn-sm" onClick={() => test(ep)}>
                      Send test
                    </button>
                    <button className="btn btn-sm" onClick={() => setEnabled(ep, !ep.enabled)}>
                      {ep.enabled ? "Pause" : "Resume"}
                    </button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(ep)}>
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={create} className="card mt-6 max-w-2xl space-y-3 p-4">
        <h2 className="text-sm font-semibold text-slate-200">Add endpoint</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="n-name">
              Name
            </label>
            <input id="n-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="#deploy-alerts" />
          </div>
          <div>
            <label className="label" htmlFor="n-kind">
              Type
            </label>
            <select id="n-kind" className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as NotifyKind })}>
              {NOTIFY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k === "generic" ? "generic JSON (signed)" : k}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="n-url">
            Webhook URL
          </label>
          <input id="n-url" className="input" type="url" required autoComplete="off" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://hooks.slack.com/services/..." />
          <p className="mt-1 text-xs text-slate-500">Stored encrypted. After saving, only the host name is shown.</p>
        </div>
        {form.kind === "generic" && (
          <div>
            <label className="label" htmlFor="n-secret">
              Signing secret (optional)
            </label>
            <input id="n-secret" className="input" type="password" autoComplete="new-password" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} />
            <p className="mt-1 text-xs text-slate-500">Requests carry X-MAP-Signature: sha256=HMAC of the raw body.</p>
          </div>
        )}
        <fieldset>
          <legend className="label">Send when</legend>
          <div className="flex flex-wrap gap-4">
            {NOTIFY_EVENTS.map((ev) => (
              <label key={ev} className="flex items-center gap-2 text-sm text-slate-300">
                <input type="checkbox" checked={form.events.includes(ev)} onChange={() => setForm({ ...form, events: toggle(form.events, ev) })} />
                {EVENT_LABEL[ev]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Repositories</legend>
          <p className="mb-1 text-xs text-slate-500">Leave all unchecked to cover every repository, including ones added later.</p>
          <div className="flex flex-wrap gap-4">
            {repos.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm text-slate-300">
                <input type="checkbox" checked={form.repoIds.includes(r.id)} onChange={() => setForm({ ...form, repoIds: toggle(form.repoIds, r.id) })} />
                {r.name}
              </label>
            ))}
            {repos.length === 0 && <Pill>no repositories yet</Pill>}
          </div>
        </fieldset>
        <button className="btn btn-primary" disabled={busy || form.events.length === 0}>
          {busy ? "Adding..." : "Add endpoint"}
        </button>
      </form>
    </div>
  );
}
