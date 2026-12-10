import { NextResponse, type NextFetchEvent, type NextMiddleware, type NextRequest } from "next/server";
import NextAuth from "next-auth";
import { authConfig, employeeAuthConfig } from "@/lib/auth.config";

// Runs in the Node.js runtime, not the (default) Edge runtime — next-auth
// v5's internals pull in a Node-only module (node:util/types) that Vercel's
// Edge Function bundler rejects outright ("referencing unsupported
// modules"), even though nothing in this file or auth.config.ts touches
// Node APIs directly. This was previously getting through undetected; a
// routine rebuild started failing on it. Node.js middleware runtime is
// supported by Next.js on Vercel, and this middleware only redirects based
// on role — nothing here needs edge-specific behavior.
export const runtime = "nodejs";

// One Auth.js instance per area, each reading its own cookie (lib/auth.config.ts), so an admin and an employee
// sign-in in the same browser no longer replace each other.
const { auth: adminAuth } = NextAuth(authConfig);
const { auth: employeeAuth } = NextAuth(employeeAuthConfig);

const adminGate = adminAuth((req) => {
  const role = req.auth?.user?.role;
  if (role !== "ADMIN") {
    // "none" = no valid admin sign-in cookie (never signed in, signed out, expired, or password changed since).
    console.warn(`[middleware] ${req.nextUrl.pathname} -> /login/admin (session role: ${role ?? "none"})`);
    return NextResponse.redirect(new URL("/login/admin", req.nextUrl));
  }
  return NextResponse.next();
});

const employeeGate = employeeAuth((req) => {
  const role = req.auth?.user?.role;
  if (role !== "EMPLOYEE") {
    console.warn(`[middleware] ${req.nextUrl.pathname} -> /login/employee (session role: ${role ?? "none"})`);
    return NextResponse.redirect(new URL("/login/employee", req.nextUrl));
  }
  return NextResponse.next();
});

// Auth.js types its wrapper for route handlers; at runtime it passes the second argument straight through, so it
// works as middleware the same way the single `export default auth(...)` did before.
const gates = { admin: adminGate as unknown as NextMiddleware, employee: employeeGate as unknown as NextMiddleware };

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  // The matcher below only lets /admin/* and /my-page/* through; API routes handle auth themselves.
  return req.nextUrl.pathname.startsWith("/admin") ? gates.admin(req, event) : gates.employee(req, event);
}

export const config = {
  matcher: ["/admin/:path*", "/my-page/:path*"],
};
