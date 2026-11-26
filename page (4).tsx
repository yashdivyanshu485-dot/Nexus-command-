import { redirect } from "next/navigation";
import { EnvManager } from "@/components/EnvManager";
import { PageHeader } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { can } from "@/lib/rbac";

export default async function GlobalEnvPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!can(user.role, "env.read")) redirect("/");
  return (
    <div>
      <PageHeader title="Global environment" subtitle="Variables injected into every repository's builds." />
      <EnvManager scope="global" role={user.role} />
    </div>
  );
}
