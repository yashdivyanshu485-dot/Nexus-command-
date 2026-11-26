import { redirect } from "next/navigation";
import { NotificationsAdmin } from "@/components/NotificationsAdmin";
import { getSessionUser } from "@/lib/auth";
import { toPublicEndpoint } from "@/lib/notify";
import { can } from "@/lib/rbac";
import { db } from "@/lib/store";

export default async function NotificationsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!can(user.role, "notify.manage")) redirect("/");
  return (
    <NotificationsAdmin
      initial={db().endpoints.map(toPublicEndpoint)}
      repos={db().repos.map((r) => ({ id: r.id, name: r.name }))}
    />
  );
}
