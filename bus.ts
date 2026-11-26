import { EventEmitter } from "node:events";
import type { BusEvent } from "./types";

// In-process pub/sub. Fine for one Node process; swap for Redis pub/sub to scale out.
const g = globalThis as unknown as { __mapBus?: EventEmitter };
const bus = (g.__mapBus ??= new EventEmitter().setMaxListeners(0));

export function publish(ev: BusEvent) {
  bus.emit("ev", ev);
}

export function subscribe(fn: (ev: BusEvent) => void): () => void {
  bus.on("ev", fn);
  return () => {
    bus.off("ev", fn);
  };
}
