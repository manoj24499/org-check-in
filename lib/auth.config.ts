import type { NextAuthConfig } from "next-auth";

/**
 * Admins and employees each have their OWN sign-in cookie. They used to share one (Auth.js keeps one session per
 * cookie), so signing in to My Page in a browser replaced the admin sign-in there and the other way round: the admin
 * console bounced to /login/admin and My Page's status poll got a 401 and sent the employee to
 * /login/employee?expired=1, again and again. Now the admin console uses the default Auth.js cookie and My Page uses
 * EMPLOYEE_SESSION_COOKIE, and each instance only accepts sessions of its own role.
 *
 * No `__Secure-` prefix on the employee cookie: the browser rejects such a cookie unless it is set over HTTPS, so a
 * proxy that reports http would break every sign-in. The cookie still gets `Secure` whenever the request is HTTPS
 * (the Auth.js default).
 */
export const EMPLOYEE_SESSION_COOKIE = "authjs.employee-session-token";

type Role = "ADMIN" | "EMPLOYEE";

function callbacksFor(role: Role): NextAuthConfig["callbacks"] {
  return {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.employeeCode = user.employeeCode;
        token.id = user.id;
        token.organizationId = user.organizationId;
        // Only set on a real credential sign-in (`user` is present only then),
        // never on later token refreshes — app/auth/continue uses it to tell a
        // brand-new sign-in apart from an old, merely still-valid cookie.
        token.signedInAt = Date.now();
        token.browserId = user.browserId;
        return token;
      }
      // A session of the other role in this cookie (left over from when both roles shared the admin cookie) is not a
      // sign-in for this area: drop it, so admin code never sees an employee session and vice versa.
      if (token.role !== role) return null;
      // An employee's web sign-in stops working once an admin approves a different browser or resets the
      // registered one (lib/browserBinding.ts). A lookup failure keeps the session, as for admins below.
      if (token.role === "EMPLOYEE" && typeof token.id === "string" && typeof token.browserId === "string") {
        try {
          const { isEmployeeBrowserSessionStale } = await import("@/lib/browserBinding");
          if (await isEmployeeBrowserSessionStale(token.id, token.browserId as string)) return null;
        } catch (err) {
          console.error("[auth] browser binding check failed:", err);
        }
      }
      // An admin's sign-in stops being valid once their password has been changed or reset after it. Returning
      // null makes Auth.js drop the session. A lookup failure keeps the session rather than signing everyone out.
      if (token.role === "ADMIN" && typeof token.id === "string") {
        try {
          const { isAdminSessionStale } = await import("@/lib/sessionVersion");
          if (await isAdminSessionStale(token.id, token.signedInAt as number | undefined)) return null;
        } catch (err) {
          console.error("[auth] session version check failed:", err);
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
        session.user.employeeCode = token.employeeCode as string;
        session.user.organizationId = token.organizationId as string;
      }
      session.signedInAt = token.signedInAt as number | undefined;
      return session;
    },
  };
}

/** Admin console (/admin, /api/auth, the marketing site's /signin). Default Auth.js session cookie. */
export const authConfig = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  trustHost: true,
  providers: [],
  // SameSite=None (rather than the default Lax) on the CSRF cookie only —
  // the marketing site's own /signin form (a different origin) fetches
  // /api/auth/csrf and must be able to send that same cookie back on its
  // follow-up cross-origin POST to /api/auth/callback/admin-login; Lax
  // cookies are excluded from cross-site requests entirely, which would
  // otherwise make that double-submit CSRF check fail unconditionally.
  // None requires Secure, which is fine here — http://localhost is treated
  // as a secure context by browsers for exactly this reason. The session
  // cookie itself is untouched (stays at the default Lax): it's only ever
  // read back once the browser has actually navigated to this app's own
  // origin, which is a same-origin request regardless of where sign-in
  // started, so it never needs to survive a cross-site request itself.
  cookies: {
    csrfToken: {
      name: "authjs.csrf-token",
      options: { httpOnly: true, sameSite: "none", path: "/", secure: true },
    },
  },
  callbacks: callbacksFor("ADMIN"),
} satisfies NextAuthConfig;

/**
 * Employee web portal (My Page). Signed in and out only through server actions (lib/employeeSession.ts), so it has
 * no route handler under its basePath; the distinct basePath just keeps it from ever answering /api/auth.
 */
export const employeeAuthConfig = {
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login/employee",
  },
  trustHost: true,
  basePath: "/api/employee-auth",
  providers: [],
  cookies: {
    sessionToken: { name: EMPLOYEE_SESSION_COOKIE },
  },
  callbacks: callbacksFor("EMPLOYEE"),
} satisfies NextAuthConfig;
