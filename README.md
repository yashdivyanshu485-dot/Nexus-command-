# Master Admin Panel

A Next.js (App Router, TypeScript, Tailwind) control hub for deployments.

- **Multi-repo status**: live dashboard of every repo's latest/live deployment.
- **One-click deploy and rollback**: per-repo; rollback to any earlier successful deploy.
- **Environment variables**: global + per-repo (repo overrides global), AES-256-GCM at rest, secrets masked
  (values never sent to the browser; admins can reveal for 15 s, audited), secret values scrubbed from build logs.
- **RBAC**: `viewer` / `developer` / `admin`, enforced server-side per request (`src/lib/rbac.ts`).
- **Real-time logs**: Server-Sent Events with replay-then-live (`/api/stream`).
- **Failure alerts**: Slack, Discord or signed generic-JSON webhooks, with retry; per-repo/event filters; test button.
- **Incoming webhooks**: `POST /api/webhooks/incoming` lets Netlify/CI report builds that didn't start here.
- **Audit log**: sign-ins, deploys, reveals, admin changes (never variable values).

## Run

```bash
npm install
cp .env.example .env.local   # set MASTER_KEY, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm run dev
```

In development, with nothing set, it creates `admin@example.com` / `change-me-now-1` and three demo repos on the
simulated provider (30% random build failures, so you can see logs, alerts and rollback immediately).
In production `MASTER_KEY`, `SESSION_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` are required.

## Providers

| Provider | Notes |
|---|---|
| `mock` | Simulated builds. Repo config `failRate` (0-1). Demo only. |
| `netlify` | Needs `NETLIFY_AUTH_TOKEN` and the repo's `siteId`. Deploy = trigger build + poll; rollback = restore deploy. |

Add another (Vercel, GitHub Actions...) by implementing `Provider` in `src/lib/providers/` and registering it.
Note: variables stored here are injected into the simulated builds only; they are **not** pushed to Netlify.

## Known limits (read before production)

- **Single node.** Data is a JSON file under `DATA_DIR` (needs a persistent disk); the event bus and login throttling are
  in-process. For multiple instances/serverless, replace `store.ts` with a database and `bus.ts` with Redis pub/sub.
- Notification URLs are blocked from private hostnames in production, but this is a hostname check, not DNS-rebinding proof.
- No MFA/SSO. Put it behind your VPN/SSO proxy if exposed.
- Not yet run under `next build`; see below.
