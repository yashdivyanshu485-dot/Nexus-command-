"use client";

import { useEffect, useRef } from "react";

export async function api<T = unknown>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined") window.location.href = "/login";
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

/**
 * Subscribe to a Server-Sent Events stream. Reconnects automatically (EventSource does this)
 * and calls `onOpen` after every (re)connect so callers can resync anything missed.
 * Handler names are read once on mount of each URL; the handlers themselves can change freely.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useEventSource(url: string | null, handlers: Record<string, (data: any) => void>, onOpen?: () => void) {
  const handlersRef = useRef(handlers);
  const openRef = useRef(onOpen);
  handlersRef.current = handlers;
  openRef.current = onOpen;

  useEffect(() => {
    if (!url) return;
    const es = new EventSource(url);
    es.onopen = () => openRef.current?.();
    for (const name of Object.keys(handlersRef.current)) {
      es.addEventListener(name, (e) => {
        try {
          handlersRef.current[name]?.(JSON.parse((e as MessageEvent<string>).data));
        } catch {
          /* ignore malformed frame */
        }
      });
    }
    return () => es.close();
  }, [url]);
}

export function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function formatDuration(start?: number, end?: number): string {
  if (!start) return "-";
  const s = Math.max(0, Math.round(((end ?? Date.now()) - start) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
