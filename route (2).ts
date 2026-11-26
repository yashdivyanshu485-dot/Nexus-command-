import { NextResponse } from "next/server";
import { clearFailures, isLocked, recordFailure } from "@/lib/auth";
import { COOKIE, SESSION_TTL_MS } from "@/lib/constants";
import { hashPassword, signSession, verifyPassword } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { publicRoute, readBody } from "@/lib/http";
import { audit, db, publicUser } from "@/lib/store";
import { reqStr } from "@/lib/validate";

let dummyHash: string | undefined;

export const POST = publicRoute(async ({ req }) => {
  const body = await readBody(req);
  const email = reqStr(body, "email", { max: 200 }).toLowerCase();
  const password = reqStr(body, "password", { max: 200, trim: false });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const keys = [`e:${email}`, `i:${ip}`];
  if (isLocked(keys[0], 8) || isLocked(keys[1], 30)) {
    throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
  }

  const user = db().users.find((u) => u.email === email);
  // Always run one scrypt verification so response time doesn't reveal whether the email exists.
  dummyHash ??= hashPassword("not-a-real-password");
  const passwordOk = verifyPassword(password, user?.passwordHash ?? dummyHash);

  if (!user || user.disabled || !passwordOk) {
    keys.forEach(recordFailure);
    if (user) audit(user.email, "auth.login_failed", user.email);
    throw new HttpError(401, "Invalid email or password");
  }

  keys.forEach((k) => clearFailures(k));
  audit(user.email, "auth.login", user.email);

  const res = NextResponse.json({ user: publicUser(user) }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(COOKIE, signSession(user.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return res;
});
