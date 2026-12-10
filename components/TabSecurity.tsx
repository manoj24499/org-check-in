"use client";

import { useEffect } from "react";
import { signOut } from "next-auth/react";
import { signOutEmployee } from "@/lib/employeeSession";

/** A tab that lost its own marker (browser discarded it, new tab, restored session) is still trusted while this browser was signed in recently. */
const TRUST_KEY = "tab_auth_at";
const TRUST_WINDOW_MS = 12 * 60 * 60 * 1000;

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

export default function TabSecurity() {
  useEffect(() => {
    const now = Date.now();
    const tabFlag = read(() => sessionStorage, "tab_auth");
    const lastSeen = Number(read(() => localStorage, TRUST_KEY));
    const recentlySignedIn = Number.isFinite(lastSeen) && lastSeen > 0 && now - lastSeen < TRUST_WINDOW_MS;

    if (tabFlag || recentlySignedIn) {
      // Trusted: remember it for this tab and push the browser-wide window forward.
      try {
        sessionStorage.setItem("tab_auth", "true");
        localStorage.setItem(TRUST_KEY, String(now));
      } catch {
        // Storage blocked: nothing to remember.
      }
      return;
    }
    // Neither this tab nor this browser has signed in lately: clear this area's cookie (admin and My Page each have
    // their own, see lib/auth.config.ts) and go to its sign-in page.
    if (window.location.pathname.startsWith("/admin")) {
      void signOut({ callbackUrl: "/login/admin" });
    } else {
      void signOutEmployee().finally(() => window.location.assign("/login/employee"));
    }
  }, []);

  return null;
}
