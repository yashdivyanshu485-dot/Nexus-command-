"use client";

import { useState, type FormEvent } from "react";
import { api } from "@/lib/client";
import { PERMISSIONS } from "@/lib/rbac";
import { ROLES, type PublicUser, type Role } from "@/lib/types";
import { ErrorNote, PageHeader, Pill } from "./ui";

export function UsersAdmin({ initial, currentUserId }: { initial: PublicUser[]; currentUserId: string }) {
  const [users, setUsers] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "viewer" as Role });

  const replace = (u: PublicUser) => setUsers((us) => us.map((x) => (x.id === u.id ? u : x)));

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await api<PublicUser>("/api/users", { method: "POST", body: form });
      setUsers((us) => [...us, u].sort((a, b) => a.email.localeCompare(b.email)));
      setForm({ name: "", email: "", password: "", role: "viewer" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create user");
    } finally {
      setBusy(false);
    }
  }

  async function patch(u: PublicUser, body: Record<string, unknown>) {
    setError(null);
    try {
      replace(await api<PublicUser>(`/api/users/${u.id}`, { method: "PATCH", body }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function resetPassword(u: PublicUser) {
    const password = prompt(`New password for ${u.email} (10+ characters):`);
    if (password) await patch(u, { password });
  }

  async function remove(u: PublicUser) {
    if (!confirm(`Delete ${u.email}? This cannot be undone.`)) return;
    setError(null);
    try {
      await api(`/api/users/${u.id}`, { method: "DELETE" });
      setUsers((us) => us.filter((x) => x.id !== u.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  const roleSummary: Record<Role, string> = {
    viewer: "See repositories, deployment status and logs.",
    developer: "Viewer, plus deploy, roll back, and manage environment variables (secrets stay masked).",
    admin: "Everything: reveal secrets, global variables, repositories, users, notifications, audit log.",
  };

  return (
    <div>
      <PageHeader title="Users" subtitle="Who can sign in, and what they can do." />
      <ErrorNote message={error} />

      <div className="card mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead className="border-b border-slate-800">
            <tr>
              <th className="th">User</th>
              <th className="th">Role</th>
              <th className="th">Status</th>
              <th className="th text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="td">
                  <div className="font-medium text-slate-100">{u.name}</div>
                  <div className="text-xs text-slate-400">{u.email}</div>
                </td>
                <td className="td">
                  <select
                    className="input w-auto"
                    aria-label={`Role for ${u.email}`}
                    value={u.role}
                    onChange={(e) => patch(u, { role: e.target.value })}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="td">{u.disabled ? <Pill tone="amber">disabled</Pill> : <Pill tone="emerald">active</Pill>}</td>
                <td className="td text-right">
                  <div className="flex justify-end gap-1.5">
                    <button className="btn btn-sm" onClick={() => resetPassword(u)}>
                      Set password
                    </button>
                    <button className="btn btn-sm" onClick={() => patch(u, { disabled: !u.disabled })}>
                      {u.disabled ? "Enable" : "Disable"}
                    </button>
                    {u.id !== currentUserId && (
                      <button className="btn btn-sm btn-danger" onClick={() => remove(u)}>
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <form onSubmit={create} className="card space-y-3 p-4">
          <h2 className="text-sm font-semibold text-slate-200">Add user</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="u-name">
                Name
              </label>
              <input id="u-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="u-email">
                Email
              </label>
              <input id="u-email" className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="u-pass">
                Initial password
              </label>
              <input
                id="u-pass"
                className="input"
                type="password"
                minLength={10}
                required
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="u-role">
                Role
              </label>
              <select id="u-role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Adding..." : "Add user"}
          </button>
        </form>

        <div className="card space-y-2 p-4 text-sm">
          <h2 className="font-semibold text-slate-200">What each role can do</h2>
          {ROLES.map((r) => (
            <p key={r}>
              <span className="font-medium capitalize text-sky-300">{r}:</span> <span className="text-slate-300">{roleSummary[r]}</span>
            </p>
          ))}
          <p className="pt-2 text-xs text-slate-500">
            Permissions are enforced on the server per request ({Object.keys(PERMISSIONS).length} permissions); changing a role or
            disabling a user takes effect immediately.
          </p>
        </div>
      </div>
    </div>
  );
}
