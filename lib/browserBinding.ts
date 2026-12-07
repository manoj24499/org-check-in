import { prisma } from "@/lib/prisma";

/**
 * One registered browser per employee for the web portal (My Page), the web counterpart of the registered
 * phone in lib/deviceBinding.ts. The first browser to sign in becomes the registered one; a sign-in from any
 * other browser is refused and recorded as pending, which raises a NEW_BROWSER admin notification. Once the
 * admin approves it, the employee signs in there and the old browser's session stops working.
 *
 * The browser id is a random value the login page keeps in localStorage, so a private window, another browser
 * profile or cleared site data all count as a new browser. Like the phone id it is sent by the client: it
 * stops casual sharing, not someone deliberately copying the value.
 *
 * Sign-ins without an id (a login page cached from before this shipped) are let through, as with phones.
 */

export const BROWSER_NOT_APPROVED_CODE = "browser_not_approved";

export function cleanBrowserId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return /^[A-Za-z0-9-]{16,100}$/.test(s) ? s : null;
}

/** A short "Chrome on Windows" style name from the User-Agent header, for the admin to recognise. */
export function browserLabel(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad|iPod/.test(ua)
        ? "iOS"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  return os ? `${browser} on ${os}` : browser;
}

/** Decides whether this browser may sign in, claiming it when none is registered yet. */
export async function checkBrowser(
  user: { id: string; boundBrowserId: string | null },
  browserId: string | null,
  label: string | null,
): Promise<boolean> {
  if (!browserId) return true;

  if (!user.boundBrowserId) {
    // updateMany with the null guard so two browsers signing in at the same moment can't both win.
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, boundBrowserId: null },
      data: {
        boundBrowserId: browserId,
        boundBrowserLabel: label,
        boundBrowserAt: new Date(),
        pendingBrowserId: null,
        pendingBrowserLabel: null,
        pendingBrowserAt: null,
      },
    });
    forgetBoundBrowser(user.id);
    if (claimed.count === 1) return true;
    const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { boundBrowserId: true } });
    if (fresh?.boundBrowserId === browserId) return true;
  } else if (user.boundBrowserId === browserId) {
    return true;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { pendingBrowserId: browserId, pendingBrowserLabel: label, pendingBrowserAt: new Date() },
  });
  return false;
}

// A session is read on every request, so the registered browser is remembered briefly per employee rather than
// fetched each time (same approach as lib/sessionVersion.ts). An approved or reset browser takes effect on other
// servers within this long.
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; boundBrowserId: string | null }>();

/**
 * True when this web session belongs to a browser that is no longer the registered one (an admin approved a
 * different browser or reset it). Sessions from before this shipped carry no browser id and are left alone.
 */
export async function isEmployeeBrowserSessionStale(userId: string, browserId: string | undefined): Promise<boolean> {
  if (!browserId) return false;
  let entry = cache.get(userId);
  if (!entry || Date.now() - entry.at > CACHE_MS) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { boundBrowserId: true } });
    entry = { at: Date.now(), boundBrowserId: user?.boundBrowserId ?? null };
    cache.set(userId, entry);
  }
  const stale = entry.boundBrowserId !== browserId;
  // Dropping a session signs the employee out, so leave a trace of why (ids shortened; they are not secrets worth logging).
  if (stale) {
    console.warn(
      `[browserBinding] session dropped for ${userId}: its browser ${browserId.slice(0, 8)} is not the registered one (${entry.boundBrowserId ? entry.boundBrowserId.slice(0, 8) : "none registered"})`,
    );
  }
  return stale;
}

/** Drops the remembered answer so a change takes effect at once on this server. */
export function forgetBoundBrowser(userId: string): void {
  cache.delete(userId);
}
