"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { employeeSignIn, employeeSignOut } from "@/lib/auth";

/**
 * Sign-in and sign-out for My Page. They run on the server against the employee Auth.js instance (its own cookie,
 * see lib/auth.config.ts): `signIn`/`signOut` from next-auth/react would talk to /api/auth, the admin console's.
 */

export type EmployeeSignInResult = { ok: true } | { ok: false; error: string; code?: string };

export async function signInEmployee(input: {
  organizationCode: string;
  employeeCode: string;
  pin: string;
  browserId: string;
}): Promise<EmployeeSignInResult> {
  try {
    await employeeSignIn("employee-login", {
      organizationCode: String(input.organizationCode ?? ""),
      employeeCode: String(input.employeeCode ?? ""),
      pin: String(input.pin ?? ""),
      browserId: String(input.browserId ?? ""),
      redirect: false,
    });
    return { ok: true };
  } catch (err) {
    // Same shape the login page used to get from next-auth/react: "CredentialsSignin" (+ code) for a refused
    // sign-in, anything else is the server failing.
    if (err instanceof CredentialsSignin) return { ok: false, error: "CredentialsSignin", code: err.code };
    console.error("[employeeSession] sign-in failed:", err);
    return { ok: false, error: err instanceof AuthError ? err.type : "Configuration" };
  }
}

export async function signOutEmployee(): Promise<void> {
  await employeeSignOut({ redirect: false });
}
