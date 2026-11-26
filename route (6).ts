import { getRepo, startDeployment } from "@/lib/deploy";
import { route } from "@/lib/http";

export const POST = route<{ id: string }>("deploy.trigger", async ({ user, params }) => {
  getRepo(params.id);
  return startDeployment(params.id, user.email);
});
