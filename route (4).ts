import { hashPassword } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { addAudit, mutate, publicUser } from "@/lib/store";
import { ROLES, type DB } from "@/lib/types";
import { optBool, optOneOf, optStr } from "@/lib/validate";

type P = { id: string };

/** The panel must always keep at least one active admin, or nobody can fix it. */
function wouldRemoveLastAdmin(d: DB, id: string) {
  const admins = d.users.filter((u) => u.role === "admin" && !u.disabled);
  return admins.length === 1 && admins[0].id === id;
}

export const PATCH = route<P>("users.manage", async ({ req, user, params }) => {
  const body = await readBody(req);
  const role = optOneOf(body, "role", ROLES);
  const disabled = optBool(body, "disabled");
  const name = optStr(body, "name", { min: 1, max: 100 });
  const password = optStr(body, "password", { min: 10, max: 200, trim: false });

  return mutate((d) => {
    const target = d.users.find((u) => u.id === params.id);
    if (!target) throw new HttpError(404, "User not found");
    const losesAdmin = (role !== undefined && role !== "admin") || disabled === true;
    if (target.role === "admin" && !target.disabled && losesAdmin && wouldRemoveLastAdmin(d, target.id)) {
      throw new HttpError(400, "You can't remove or disable the last active admin");
    }
    if (role) target.role = role;
    if (disabled !== undefined) target.disabled = disabled;
    if (name) target.name = name;
    if (password) target.passwordHash = hashPassword(password);
    addAudit(d, user.email, "user.update", target.email, {
      role,
      disabled,
      passwordChanged: !!password,
    });
    return publicUser(target);
  });
});

export const DELETE = route<P>("users.manage", ({ user, params }) => {
  mutate((d) => {
    const target = d.users.find((u) => u.id === params.id);
    if (!target) throw new HttpError(404, "User not found");
    if (target.id === user.id) throw new HttpError(400, "You can't delete your own account");
    if (target.role === "admin" && !target.disabled && wouldRemoveLastAdmin(d, target.id)) {
      throw new HttpError(400, "You can't remove the last active admin");
    }
    d.users = d.users.filter((u) => u.id !== target.id);
    addAudit(d, user.email, "user.delete", target.email);
  });
  return { ok: true };
});
