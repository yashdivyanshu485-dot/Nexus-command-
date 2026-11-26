import { notFound, redirect } from "next/navigation";
import { RepoConsole } from "@/components/RepoConsole";
import { getSessionUser } from "@/lib/auth";
import { listDeployments } from "@/lib/deploy";
import { db } from "@/lib/store";

export default async function RepoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const repo = db().repos.find((r) => r.id === id);
  if (!repo) notFound();
  return <RepoConsole initialRepo={repo} initialDeployments={listDeployments(id)} role={user.role} />;
}
