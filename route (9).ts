import { route } from "@/lib/http";
import { db } from "@/lib/store";

export const GET = route("audit.read", ({ req }) => {
  const raw = Number(new URL(req.url).searchParams.get("limit") ?? 200);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.trunc(raw), 1), 1000) : 200;
  return db().audit.slice(-limit).reverse();
});
