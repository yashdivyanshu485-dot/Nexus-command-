import { redirect } from "next/navigation";
import { Dashboard } from "@/components/Dashboard";
import { getSessionUser } from "@/lib/auth";
import { repoSummaries } from "@/lib/deploy";

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <Dashboard initial={repoSummaries()} role={user.role} />;
}
