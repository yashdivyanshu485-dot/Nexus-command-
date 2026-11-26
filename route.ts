import { hashPassword, newId } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { readBody, route } from "@/lib/http";
import { addAudit, db, mutate, publicUser } from "@/lib/store";
import { ROLES, type User } from "@/lib/types";
import { EMAIL_RE, oneOf, reqStr } from "@/lib/validate";

export const GET = route("users.manage", () =>
  db()
    .users.map(publicUser)
    .sort((a, b) => a.email.localeCompare(b.email)),
);

export const POST = route("users.manage", async ({ req, user }) => {
  const body = await readBody(req);
  const email = reqStr(body, "email", { max: 200, pattern: EMAIL_RE, msg: "email is invalid" }).toLowerCase();
  const name = reqStr(body, "name", { max: 100 });
  const role = oneOf(body, "role", ROLES);
  const password = reqStr(body, "password", { min: 10, max: 200, trim: false });

  const created = mutate((d) => {
    if (d.users.some((u) => u.email === email)) throw new HttpError(409, "A user with that email already exists");
    const u: User = {
      id: newId("usr"),
      email,
      name,
      role,
      passwordHash: hashPassword(password),
      disabled: false,
      createdAt: Date.now(),
    };
    d.users.push(u);
    addAudit(d, user.email, "user.create", email, { role });
    return u;
  });
  return publicUser(created);
});
