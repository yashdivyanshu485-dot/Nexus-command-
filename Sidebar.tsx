"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { can } from "@/lib/rbac";
import type { PublicUser } from "@/lib/types";

export function Sidebar({ user }: { user: PublicUser }) {
  const pathname = usePathname();
  const router = useRouter();

  const links = [
    { href: "/", label: "Dashboard", show: true },
    { href: "/env", label: "Global environment", show: can(user.role, "env.read") },
    { href: "/notifications", label: "Notifications", show: can(user.role, "notify.manage") },
    { href: "/users", label: "Users", show: can(user.role, "users.manage") },
    { href: "/audit", label: "Audit log", show: can(user.role, "audit.read") },
  ].filter((l) => l.show);

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <aside className="flex flex-col gap-4 border-b border-slate-800 bg-slate-900/40 p-4 md:min-h-screen md:w-60 md:border-b-0 md:border-r">
      <div className="text-sm font-semibold uppercase tracking-wider text-sky-400">Master Admin</div>
      <nav className="flex flex-wrap gap-1 md:flex-col" aria-label="Main">
        {links.map((l) => {
          const active = l.href === "/" ? pathname === "/" || pathname.startsWith("/repos") : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm ${active ? "bg-sky-900/50 text-sky-200" : "text-slate-300 hover:bg-slate-800"}`}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto border-t border-slate-800 pt-4 text-sm">
        <div className="truncate font-medium text-slate-200">{user.name}</div>
        <div className="truncate text-xs text-slate-400">{user.email}</div>
        <div className="mt-1 text-xs capitalize text-slate-500">Role: {user.role}</div>
        <button className="btn btn-sm mt-3 w-full" onClick={logout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}
