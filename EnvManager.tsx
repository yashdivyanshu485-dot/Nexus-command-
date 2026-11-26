"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { can } from "@/lib/rbac";
import { looksSecret } from "@/lib/secret-name";
import type { PublicEnvVar, Role } from "@/lib/types";
import { ErrorNote, Pill, Time } from "./ui";

const MASK = "••••••••••";
const REVEAL_MS = 15_000;

export function EnvManager({ scope, role }: { scope: string; role: Role }) {
  const isGlobal = scope === "global";
  const canWrite = can(role, "env.write") && (!isGlobal || role === "admin");
  const canReveal = can(role, "env.reveal");

  const [vars, setVars] = useState<PublicEnvVar[]>([]);
  const [inherited, setInherited] = useState<PublicEnvVar[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ key: "", value: "", isSecret: false });
  const [secretTouched, setSecretTouched] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const keyInput = useRef<HTMLInputElement>(null);
  const valueInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setVars(await api<PublicEnvVar[]>(`/api/env/${scope}`));
      if (!isGlobal) setInherited(await api<PublicEnvVar[]>("/api/env/global"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load variables");
    }
  }, [scope, isGlobal]);

  useEffect(() => {
    void load();
    const t = timers.current;
    return () => Object.values(t).forEach(clearTimeout);
  }, [load]);

  function hide(key: string) {
    clearTimeout(timers.current[key]);
    setRevealed((r) => {
      const { [key]: _gone, ...rest } = r;
      return rest;
    });
  }

  async function reveal(key: string) {
    setError(null);
    try {
      const { value } = await api<{ value: string }>(`/api/env/${scope}/${encodeURIComponent(key)}/reveal`, { method: "POST" });
      setRevealed((r) => ({ ...r, [key]: value }));
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(() => hide(key), REVEAL_MS);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reveal value");
    }
  }

  function resetForm() {
    setForm({ key: "", value: "", isSecret: false });
    setSecretTouched(false);
    setEditing(false);
  }

  function startEdit(v: PublicEnvVar) {
    setForm({ key: v.key, value: v.value ?? "", isSecret: v.isSecret });
    setSecretTouched(true);
    setEditing(true);
    setTimeout(() => valueInput.current?.focus(), 0);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/env/${scope}`, { method: "POST", body: { key: form.key, value: form.value, isSecret: form.isSecret } });
      hide(form.key);
      resetForm();
      await load();
      keyInput.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function remove(key: string) {
    if (!confirm(`Delete ${key}? Builds that rely on it will stop receiving it.`)) return;
    setError(null);
    try {
      await api(`/api/env/${scope}/${encodeURIComponent(key)}`, { method: "DELETE" });
      hide(key);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete");
    }
  }

  const overridden = new Set(vars.map((v) => v.key));

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-400">
        {isGlobal
          ? "Shared by every repository. Only admins can change these."
          : "Specific to this repository. A variable here overrides a global one with the same name."}{" "}
        Values are encrypted at rest. Secret values are never sent to the browser
        {canReveal ? "; admins can reveal one for 15 seconds (each reveal is audited)." : "."}
      </p>

      <ErrorNote message={error} />

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead className="border-b border-slate-800">
            <tr>
              <th className="th">Name</th>
              <th className="th">Value</th>
              <th className="th">Updated</th>
              {canWrite && <th className="th text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {vars.length === 0 && (
              <tr>
                <td className="td text-slate-400" colSpan={4}>
                  No variables yet.
                </td>
              </tr>
            )}
            {vars.map((v) => (
              <tr key={v.id}>
                <td className="td font-mono text-xs">
                  {v.key} {v.isSecret && <Pill tone="amber">secret</Pill>}
                </td>
                <td className="td font-mono text-xs">
                  {v.isSecret ? (
                    revealed[v.key] !== undefined ? (
                      <span className="break-all text-amber-200">{revealed[v.key]}</span>
                    ) : (
                      <span className="text-slate-500" aria-label="hidden secret value">
                        {MASK}
                      </span>
                    )
                  ) : (
                    <span className="break-all">{v.value}</span>
                  )}
                </td>
                <td className="td text-xs text-slate-400">
                  <Time ts={v.updatedAt} /> by {v.updatedBy}
                </td>
                {canWrite && (
                  <td className="td text-right">
                    <div className="flex justify-end gap-1.5">
                      {v.isSecret && canReveal && (
                        <button className="btn btn-sm" onClick={() => (revealed[v.key] !== undefined ? hide(v.key) : reveal(v.key))}>
                          {revealed[v.key] !== undefined ? "Hide" : "Reveal"}
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={() => startEdit(v)}>
                        Edit
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => remove(v.key)}>
                        Delete
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canWrite && (
        <form onSubmit={save} className="card space-y-3 p-4">
          <h3 className="text-sm font-semibold text-slate-200">{editing ? `Update ${form.key}` : "Add or overwrite a variable"}</h3>
          <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
            <div>
              <label className="label" htmlFor="env-key">
                Name
              </label>
              <input
                id="env-key"
                ref={keyInput}
                className="input font-mono"
                required
                readOnly={editing}
                value={form.key}
                placeholder="DATABASE_URL"
                autoComplete="off"
                onChange={(e) => {
                  const key = e.target.value;
                  setForm((f) => ({ ...f, key, isSecret: secretTouched ? f.isSecret : looksSecret(key) }));
                }}
              />
            </div>
            <div>
              <label className="label" htmlFor="env-value">
                Value
              </label>
              <input
                id="env-value"
                ref={valueInput}
                className="input font-mono"
                type={form.isSecret ? "password" : "text"}
                required
                autoComplete="new-password"
                value={form.value}
                placeholder={editing && form.isSecret ? "Enter the new value" : ""}
                onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={form.isSecret}
                onChange={(e) => {
                  setSecretTouched(true);
                  setForm((f) => ({ ...f, isSecret: e.target.checked }));
                }}
              />
              Treat as secret (mask in the UI and scrub from build logs)
            </label>
            <div className="flex gap-2">
              {editing && (
                <button type="button" className="btn" onClick={resetForm}>
                  Cancel
                </button>
              )}
              <button className="btn btn-primary" disabled={busy}>
                {busy ? "Saving..." : "Save variable"}
              </button>
            </div>
          </div>
        </form>
      )}

      {!isGlobal && inherited.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-medium text-slate-300">Inherited from global ({inherited.length})</summary>
          <ul className="mt-3 space-y-1 font-mono text-xs">
            {inherited.map((v) => (
              <li key={v.id} className={overridden.has(v.key) ? "text-slate-600 line-through" : "text-slate-300"}>
                {v.key} = {v.isSecret ? MASK : v.value}
                {overridden.has(v.key) && <span className="ml-2 font-sans no-underline">(overridden here)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
