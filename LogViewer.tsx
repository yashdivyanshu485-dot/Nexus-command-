"use client";

import { useEffect, useRef, useState } from "react";
import type { LogLevel, LogLine } from "@/lib/types";

const LEVEL_STYLE: Record<LogLevel, string> = {
  info: "text-slate-300",
  warn: "text-amber-300",
  error: "text-red-300",
  success: "text-emerald-300",
};

export function LogViewer({ lines, live }: { lines: LogLine[]; live: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    const el = box.current;
    if (follow && el) el.scrollTop = el.scrollHeight;
  }, [lines, follow]);

  function onScroll() {
    const el = box.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  }

  return (
    <div className="card flex h-[28rem] flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs text-slate-400">
        <span className="flex items-center gap-2">
          <span className={`inline-block h-2 w-2 rounded-full ${live ? "animate-pulse bg-emerald-400" : "bg-slate-600"}`} />
          {live ? "Streaming live" : "Build log"}
        </span>
        {!follow && (
          <button className="btn btn-sm" onClick={() => setFollow(true)}>
            Jump to latest
          </button>
        )}
      </div>
      <div
        ref={box}
        onScroll={onScroll}
        className="flex-1 overflow-auto bg-black/40 p-3 font-mono text-xs leading-relaxed"
        role="log"
        aria-live="off"
        aria-label="Build log"
      >
        {lines.length === 0 && <div className="text-slate-500">No log output for this deployment.</div>}
        {lines.map((l, i) => (
          <div key={i} className={`whitespace-pre-wrap break-words ${LEVEL_STYLE[l.level]}`}>
            <span className="mr-2 select-none text-slate-600" suppressHydrationWarning>
              {new Date(l.t).toLocaleTimeString([], { hour12: false })}
            </span>
            {l.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
