import type { Deployment, LogLevel, ProviderId, Repo } from "../types";

export interface ProviderContext {
  repo: Repo;
  deployment: Deployment;
  /** Effective environment (global overlaid with repo-specific). Never log values from here. */
  env: Record<string, string>;
  log: (level: LogLevel, msg: string) => void;
  /** Report the terminal state. Safe to call more than once; only the first call counts. */
  finish: (status: "success" | "failed", error?: string) => void;
}

export interface ProviderResult {
  providerRef?: string;
  commit?: string;
  message?: string;
}

/**
 * A provider starts work and returns quickly. Completion is reported through
 * ctx.finish (from a simulator, a poller, or later via the incoming webhook).
 */
export interface Provider {
  id: ProviderId;
  label: string;
  /** Throws a message suitable for showing to the user. */
  validateConfig(cfg: Record<string, string>): Record<string, string>;
  deploy(ctx: ProviderContext): Promise<ProviderResult | void>;
  rollback(ctx: ProviderContext, target: Deployment): Promise<ProviderResult | void>;
}
