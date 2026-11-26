import type { ProviderId } from "../types";
import { mockProvider } from "./mock";
import { netlifyProvider } from "./netlify";
import type { Provider } from "./types";

const registry: Record<ProviderId, Provider> = {
  mock: mockProvider,
  netlify: netlifyProvider,
};

// To add a provider (Vercel, GitHub Actions, ...): implement Provider, add its id to
// ProviderId/PROVIDERS in types.ts, and register it here.
export const getProvider = (id: ProviderId): Provider => registry[id];
