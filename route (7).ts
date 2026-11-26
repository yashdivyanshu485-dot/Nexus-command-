import { getRepo, listDeployments } from "@/lib/deploy";
import { route } from "@/lib/http";

export const GET = route<{ id: string }>("repo.read", ({ params }) => {
  getRepo(params.id);
  return listDeployments(params.id);
});
