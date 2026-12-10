"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signInEmployee } from "@/lib/employeeSession";
import AuthSplit, { EMPLOYEE_PANEL } from "@/components/AuthSplit";
import { ErrorNote, PasswordField, SubmitButton, TextField } from "@/components/AuthFields";
import { showSignInPreloader } from "@/lib/signInPreloader";

// Must match BROWSER_NOT_APPROVED_CODE in lib/browserBinding.ts (not imported: that module pulls in Prisma).
const BROWSER_NOT_APPROVED_CODE = "browser_not_approved";
const BROWSER_ID_KEY = "checkin_browser_id";

/** This browser's id for the registered-browser check, created on first use and kept in localStorage. */
function getBrowserId(): string | null {
  try {
    let id = localStorage.getItem(BROWSER_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(BROWSER_ID_KEY, id);
    }
    return id;
  } catch {
    // Storage blocked: sign in without an id (let through, see lib/browserBinding.ts).
    return null;
  }
}

export default function EmployeeLoginPage() {
  const [loading, setLoading] = useState(false);
  // True once the credentials were accepted and we're waiting for the portal to open.
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  // My Page sends people here (?expired=1) when its sign-in stopped working while the page was open: signed out in
  // another tab, the account deactivated, or an admin approved a different browser. (Signing in to the admin console
  // no longer does this: since the employee sign-in got its own cookie, the two live side by side.)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("expired") === "1") {
      setError("Your session ended. Please sign in again.");
    }
  }, []);

  async function handleEmployeeSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);

    const res = await signInEmployee({
      organizationCode: String(form.get("organizationCode") ?? ""),
      employeeCode: String(form.get("employeeCode") ?? ""),
      pin: String(form.get("pin") ?? ""),
      browserId: getBrowserId() ?? "",
    }).catch(() => ({ ok: false as const, error: "Configuration", code: undefined }));

    if (!res.ok) {
      setLoading(false);
      setError(
        res.code === BROWSER_NOT_APPROVED_CODE
          ? "This account is registered to a different browser. Your admin has been told you tried to sign in here. Once they approve this browser, sign in again."
          : res.error === "CredentialsSignin"
            ? "Invalid organization code, employee ID, or PIN."
            : // Anything else is the server failing, not the details being wrong — don't blame the PIN.
              "Something went wrong on our side. Please try again in a moment.",
      );
    } else {
      // Stay busy until the portal opens (see components/AdminSignInForm.tsx); the timeout is a safety net.
      setRedirecting(true);
      sessionStorage.setItem("tab_auth", "true");
      showSignInPreloader("employee");
      router.push("/my-page");
      router.refresh();
      setTimeout(() => {
        setLoading(false);
        setRedirecting(false);
      }, 20_000);
    }
  }

  return (
    <AuthSplit panel={EMPLOYEE_PANEL}>
      <span className="text-[11px] font-medium tracking-[0.16em] uppercase text-primary-dark">Employee portal</span>
      <h1 className="mt-2 text-[30px] font-medium leading-tight tracking-[-0.03em] text-foreground">Sign in</h1>
      <p className="mt-2 text-sm text-muted-2">Use your organization code, employee ID and PIN.</p>

      <form onSubmit={handleEmployeeSubmit} className="mt-8 flex flex-col gap-4">
        <TextField
          id="emp-org"
          name="organizationCode"
          label="Organization code"
          type="text"
          required
          autoFocus
          autoCapitalize="none"
          placeholder="acme-corp"
        />
        <TextField id="emp-id" name="employeeCode" label="Employee ID" type="text" required placeholder="EMP001" />
        <PasswordField
          id="emp-pin"
          name="pin"
          label="PIN"
          inputMode="numeric"
          required
          autoComplete="current-password"
          placeholder="••••"
        />

        {error && <ErrorNote>{error}</ErrorNote>}

        <SubmitButton loading={loading} idle="Access portal" busy={redirecting ? "Opening your portal…" : "Signing in…"} />
      </form>
    </AuthSplit>
  );
}
