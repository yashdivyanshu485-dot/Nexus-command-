"use client";

import type { ReactNode } from "react";
import { timeAgo } from "@/lib/client";
import type { DeploymentStatus } from "@/lib/types";

const STATUS_STYLE: Record<DeploymentStatus | "none", string> = {
  success: "border-emerald-700 bg-emerald-900/40 text-emerald-300",
  failed: "border-red-700 bg-red-900/40 text-red-300",
  building: "animate-pulse border-sky-700 bg-sky-900/40 text-sky-300",
  queued: "border-slate-600 bg-slate-800 text-slate-300",
  none: "border-slate-700 bg-slate-900 text-slate-500",
};

const STATUS_LABEL: Record<DeploymentStatus | "none", string> = {
  success: "Success",
  failed: "Failed",
  building: "Building",
  queued: "Queued",
  none: "No deploys",
};

export function StatusBadge({ status }: { status: DeploymentStatus | undefined | null }) {
  const s = status ?? "none";
  return <span className={`badge ${STATUS_STYLE[s]}`}>{STATUS_LABEL[s]}</span>;
}

export function Pill({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "sky" | "amber" | "emerald" }) {
  const tones = {
    slate: "border-slate-700 bg-slate-800 text-slate-300",
    sky: "border-sky-700 bg-sky-900/40 text-sky-300",
    amber: "border-amber-700 bg-amber-900/40 text-amber-300",
    emerald: "border-emerald-700 bg-emerald-900/40 text-emerald-300",
  };
  return <span className={`badge ${tones[tone]}`}>{children}</span>;
}

export function Time({ ts }: { ts?: number | null }) {
  if (!ts) return <span className="text-slate-500">-</span>;
  return (
    <time suppressHydrationWarning dateTime={new Date(ts).toISOString()} title={new Date(ts).toLocaleString()}>
      {timeAgo(ts)}
    </time>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-20"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="card w-full max-w-md bg-slate-900 p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300">
      {message}
    </p>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-slate-100">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
