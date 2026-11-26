import { redirect } from "next/navigation";
import { UsersAdmin } from "@/components/UsersAdmin";
import { getSessionUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { db, publicUser } from "@/lib/store";

export default async function UsersPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!can(user.role, "users.manage")) redirect("/");
  const users = db()
    .users.map(publicUser)
    .sort((a, b) => a.email.localeCompare(b.email));
  return <UsersAdmin initial={users} currentUserId={user.id} />;
}
