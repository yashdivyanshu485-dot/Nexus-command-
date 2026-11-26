// Pure types and constants. Safe to import from both server and client code.

export type Role = "viewer" | "developer" | "admin";
export const ROLES: readonly Role[] = ["viewer", "developer", "admin"];

export type ProviderId = "mock" | "netlify";
export const PROVIDERS: readonly ProviderId[] = ["mock", "netlify"];

export type DeploymentStatus = "queued" | "building" | "success" | "failed";
export type DeploymentKind = "deploy" | "rollback";
export type LogLevel = "info" | "warn" | "error" | "success";

export type NotifyEvent = "build.failed" | "deploy.succeeded" | "rollback.completed";
export const NOTIFY_EVENTS: readonly NotifyEvent[] = [
  "build.failed",
  "deploy.succeeded",
  "rollback.completed",
];
export type NotifyKind = "slack" | "discord" | "generic";
export const NOTIFY_KINDS: readonly NotifyKind[] = ["slack", "discord", "generic"];

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  disabled: boolean;
  createdAt: number;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  disabled: boolean;
  createdAt: number;
}

export interface Repo {
  id: string;
  name: string;
  fullName: string;
  branch: string;
  provider: ProviderId;
  providerConfig: Record<string, string>;
  liveDeploymentId: string | null;
  createdAt: number;
}

export interface Deployment {
  id: string;
  repoId: string;
  kind: DeploymentKind;
  status: DeploymentStatus;
  branch: string;
  commit?: string;
  message?: string;
  triggeredBy: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  providerRef?: string;
  rollbackOf?: string;
  error?: string;
}

export interface RepoSummary extends Repo {
  latest: Deployment | null;
  live: Deployment | null;
}

export interface EnvVar {
  id: string;
  scope: string; // "global" or a repo id
  key: string;
  valueEnc: string;
  isSecret: boolean;
  updatedAt: number;
  updatedBy: string;
}

export interface PublicEnvVar {
  id: string;
  scope: string;
  key: string;
  isSecret: boolean;
  /** null when the variable is a secret: values are never sent in list responses. */
  value: string | null;
  updatedAt: number;
  updatedBy: string;
}

export interface Delivery {
  at: number;
  ok: boolean;
  status: number;
  error?: string;
}

export interface NotifyEndpoint {
  id: string;
  name: string;
  kind: NotifyKind;
  urlEnc: string;
  secretEnc: string | null;
  events: NotifyEvent[];
  repoIds: string[]; // empty = all repos
  enabled: boolean;
  lastDelivery?: Delivery;
}

export interface PublicNotifyEndpoint {
  id: string;
  name: string;
  kind: NotifyKind;
  host: string;
  hasSecret: boolean;
  events: NotifyEvent[];
  repoIds: string[];
  enabled: boolean;
  lastDelivery?: Delivery;
}

export interface AuditEntry {
  id: string;
  at: number;
  actor: string;
  action: string;
  target: string;
  meta?: Record<string, unknown>;
}

export interface LogLine {
  t: number;
  level: LogLevel;
  msg: string;
}

export type BusEvent =
  | { type: "deployment"; deployment: Deployment }
  | { type: "repo"; repo: Repo }
  | { type: "log"; deploymentId: string; repoId: string; line: LogLine };

export interface DB {
  users: User[];
  repos: Repo[];
  deployments: Deployment[];
  envVars: EnvVar[];
  endpoints: NotifyEndpoint[];
  audit: AuditEntry[];
}
