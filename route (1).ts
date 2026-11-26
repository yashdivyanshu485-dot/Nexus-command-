import { NextResponse } from "next/server";
import { COOKIE } from "@/lib/constants";
import { route } from "@/lib/http";
import { audit } from "@/lib/store";

export const POST = route("authenticated", ({ user }) => {
  audit(user.email, "auth.logout", user.email);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
});
