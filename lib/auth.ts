import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { backfillPinLookupHash } from "@/lib/credentials";
import { prisma } from "@/lib/prisma";
import { getClientIp, isRateLimited, isPinGuessLimited } from "@/lib/rateLimit";
import { recordPinFailure } from "@/lib/pinFailures";
import { resolveOrgBySlug } from "@/lib/organization";
import { authConfig, employeeAuthConfig } from "./auth.config";
import { normalizeEmail } from "@/lib/textFormat";
import { BROWSER_NOT_APPROVED_CODE, browserLabel, checkBrowser, cleanBrowserId } from "@/lib/browserBinding";

// Thrown (rather than returning null) so the login page can tell "wrong PIN" apart from "right PIN, but this
// isn't your registered browser" — signIn() hands this code back to the page.
class BrowserNotApproved extends CredentialsSignin {
  code = BROWSER_NOT_APPROVED_CODE;
}

// Every other PIN/password-checking endpoint in the app (kiosk scan, mobile
// login, PIN change) is throttled — this is the one actual web login form,
// reachable from anywhere on the internet, so it needs the same guard.
// Keyed on IP *and* on the submitted identifier (email/employeeCode), so a
// brute force targeting one account is still capped even if the caller
// varies its claimed IP across requests. For the employee-login provider
// specifically, isPinGuessLimited (below) is checked as well — this
// function alone would only cap guesses made through *this* form, and the
// same employeeCode/pinHash pair can also be attacked via the kiosk and the
// mobile app.
async function checkLoginRateLimit(prefix: string, request: Request, identifier: string) {
  const ip = getClientIp(request);
  // Not run via Promise.all — the id-based check only needs to happen (and
  // only matters) if the IP-based one didn't already trip, and skipping it
  // in that case is one fewer write for an already-rate-limited caller.
  if (await isRateLimited(`${prefix}:ip:${ip}`, 60_000, 10)) return true;
  return isRateLimited(`${prefix}:id:${identifier}`, 5 * 60_000, 10);
}

// Two Auth.js instances, one cookie each (see lib/auth.config.ts): `auth`/`signIn`/`signOut`/`handlers` are the admin
// console's; `employeeAuth`/`employeeSignIn`/`employeeSignOut` are My Page's. Signing in to one never touches the other.
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    // Admin: email + password
    Credentials({
      id: "admin-login",
      name: "Admin Login",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const rawEmail = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!rawEmail || !password) return null;
        // Emails are stored lowercase; matched case-insensitively so "Admin@Co.com" works, including for
        // accounts saved before emails were lowercased.
        const email = normalizeEmail(rawEmail);
        if (await checkLoginRateLimit("admin-login", request, email)) return null;

        const user = await prisma.user.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
          include: { organization: { select: { status: true } } },
        });
        if (
          !user ||
          user.role !== "ADMIN" ||
          !user.passwordHash ||
          !user.active ||
          !user.organizationId ||
          user.organization.status === "SUSPENDED"
        ) {
          return null;
        }

        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          employeeCode: user.employeeCode,
          organizationId: user.organizationId,
        };
      },
    }),
  ],
});

export const {
  auth: employeeAuth,
  signIn: employeeSignIn,
  signOut: employeeSignOut,
} = NextAuth({
  ...employeeAuthConfig,
  providers: [
    // Employee: organization code + employee code + PIN (used for "My Page"
    // login, not the kiosk)
    Credentials({
      id: "employee-login",
      name: "Employee Login",
      credentials: {
        organizationCode: { label: "Organization Code", type: "text" },
        employeeCode: { label: "Employee ID", type: "text" },
        pin: { label: "PIN", type: "password" },
        browserId: { label: "Browser", type: "text" },
      },
      async authorize(credentials, request) {
        const organizationCode = credentials?.organizationCode as string | undefined;
        const employeeCode = credentials?.employeeCode as string | undefined;
        const pin = credentials?.pin as string | undefined;
        if (!organizationCode || !employeeCode || !pin) return null;
        if (await checkLoginRateLimit("employee-login", request, employeeCode)) return null;

        const org = await resolveOrgBySlug(organizationCode);
        // Rejected the same way as any other failed login here (no
        // differentiated error message) — matching the existing precedent
        // for a deactivated account (!user.active below), which this app
        // has never distinguished from a wrong PIN either.
        if (!org || org.status === "SUSPENDED") return null;
        if (await isPinGuessLimited(org.id, employeeCode)) {
          // Locked out for too many guesses: still worth telling the admin, if this is a real employee.
          const target = await prisma.user.findFirst({ where: { organizationId: org.id, employeeCode, role: "EMPLOYEE" }, select: { id: true } });
          if (target) recordPinFailure({ organizationId: org.id, userId: target.id, employeeCode, source: "WEB", outcome: "LOCKED", ipAddress: getClientIp(request) });
          return null;
        }

        const user = await prisma.user.findFirst({ where: { organizationId: org.id, employeeCode } });
        if (!user || user.role !== "EMPLOYEE" || !user.pinHash || !user.active || !user.organizationId) {
          return null;
        }

        const valid = await bcrypt.compare(pin, user.pinHash);
        if (!valid) {
          recordPinFailure({ organizationId: user.organizationId, userId: user.id, employeeCode, source: "WEB", outcome: "WRONG_PIN", ipAddress: getClientIp(request) });
          return null;
        }
        if (!user.pinLookupHash) backfillPinLookupHash(user.id, user.organizationId, pin);

        // Only after the PIN is right, so a stranger guessing PINs can't raise "new browser" alerts.
        // Skipped on a development server (`next dev`, NODE_ENV is not "production"): localhost and the live site keep
        // separate browser ids, so testing on both against the same database would ask for approval on every switch.
        // Decided by NODE_ENV, not the Host header, so a live request can't switch it off. Such a sign-in carries no
        // browser id, so it also never claims the registration or signs the live browser out.
        const browserId = process.env.NODE_ENV === "production" ? cleanBrowserId(credentials?.browserId) : null;
        const allowed = await checkBrowser(user, browserId, browserLabel(request.headers.get("user-agent")));
        if (!allowed) throw new BrowserNotApproved();

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          employeeCode: user.employeeCode,
          organizationId: user.organizationId,
          browserId: browserId ?? undefined,
        };
      },
    }),
  ],
});
