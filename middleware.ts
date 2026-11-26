import { NextResponse, type NextRequest } from "next/server";

// Cheap gate: send visitors without a session cookie to /login. This only checks the
// cookie exists; the signature and user are verified by the layout and by every API route.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/api/")) return NextResponse.next();
  if (!req.cookies.get("map_session")) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
