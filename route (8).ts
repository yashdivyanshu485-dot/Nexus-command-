import { startRollback } from "@/lib/deploy";
import { readBody, route } from "@/lib/http";
import { reqStr } from "@/lib/validate";

export const POST = route<{ id: string }>("deploy.rollback", async ({ req, user, params }) => {
  const body = await readBody(req);
  const targetId = reqStr(body, "deploymentId", { max: 64 });
  return startRollback(params.id, targetId, user.email);
});
