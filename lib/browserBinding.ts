import { prisma } from "@/lib/prisma";

/**
 * Up to two registered browsers per employee for the web portal (My Page). The first two browsers to sign in
 * claim a slot by themselves. A third browser is NOT blocked: it signs in normally, and is recorded as pending,
 * which raises a NEW_BROWSER reminder for the admin, who can then decide what to do (remove a registered browser
 * and approve the new one, or leave it).
 *
 * The browser id is a random value the login page keeps in localStorage, so a private window, another browser
 * profile or cleared site data all count as a new browser. It is sent by the client, so this is a reminder for
 * the admin, not a lock.
 *
 * Sign-ins without an id (a login page cached from before this shipped) are ignored.
 */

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

/**
 * Records this sign-in's browser: a registered one is fine, a free slot is claimed, and with both slots taken the
 * browser is saved as pending so the admin is reminded. Never blocks the sign-in and never throws to the caller's
 * detriment (a failure here must not stop an employee signing in).
 */
export async function checkBrowser(
  user: { id: string; boundBrowserId: string | null; boundBrowser2Id: string | null; pendingBrowserId: string | null },
  browserId: string | null,
  label: string | null,
): Promise<void> {
  if (!browserId) return;
  if (user.boundBrowserId === browserId || user.boundBrowser2Id === browserId) return;
  try {
    const now = new Date();
    const noPending = { pendingBrowserId: null, pendingBrowserLabel: null, pendingBrowserAt: null };
    // updateMany with the null guard so two browsers signing in at the same moment can't both take one slot.
    const first = await prisma.user.updateMany({
      where: { id: user.id, boundBrowserId: null },
      data: { boundBrowserId: browserId, boundBrowserLabel: label, boundBrowserAt: now, ...noPending },
    });
    if (first.count === 1) return;
    const second = await prisma.user.updateMany({
      where: { id: user.id, boundBrowser2Id: null, NOT: { boundBrowserId: browserId } },
      data: { boundBrowser2Id: browserId, boundBrowser2Label: label, boundBrowser2At: now, ...noPending },
    });
    if (second.count === 1) return;
    const fresh = await prisma.user.findUnique({
      where: { id: user.id },
      select: { boundBrowserId: true, boundBrowser2Id: true, pendingBrowserId: true },
    });
    if (fresh?.boundBrowserId === browserId || fresh?.boundBrowser2Id === browserId) return;
    // Both slots are taken by other browsers. Remind the admin once per browser, not on every sign-in.
    if (fresh?.pendingBrowserId !== browserId) {
      await prisma.user.update({
        where: { id: user.id },
        data: { pendingBrowserId: browserId, pendingBrowserLabel: label, pendingBrowserAt: now },
      });
    }
  } catch (err) {
    console.error("[browserBinding] could not record browser:", err);
  }
}
