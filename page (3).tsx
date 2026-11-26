import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { db } from "@/lib/store";

// Deterministic formatting so server and client render the same text.
const stamp = (t: number) => new Date(t).toISOString().replace("T", " ").slice(0, 19) + " UTC";

export default async function AuditPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!can(user.role, "audit.read")) redirect("/");
  const entries = db().audit.slice(-300).reverse();
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Sign-ins, deployments, secret reveals, and admin changes. Variable values are never recorded." />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead className="border-b border-slate-800">
            <tr>
              <th className="th">When</th>
              <th className="th">Who</th>
              <th className="th">Action</th>
              <th className="th">Target</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {entries.map((a) => (
              <tr key={a.id}>
                <td className="td whitespace-nowrap font-mono text-xs text-slate-400">{stamp(a.at)}</td>
                <td className="td text-xs">{a.actor}</td>
                <td className="td font-mono text-xs text-sky-300">{a.action}</td>
                <td className="td break-all text-xs text-slate-300">{a.target}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
