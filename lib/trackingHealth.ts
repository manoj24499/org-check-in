import type { TrackingHealth, TrackingProblem } from "@/lib/locationTracker";

/** No location has reached the server for this long while the loop is running and the tab is on screen: stopped. */
export const TRACKING_STALE_MS = 6 * 60_000;
/** A failing reading (no fix, no connection) must last this long before it counts: one slow reading on a laptop is normal. */
export const TRACKING_PROBLEM_GRACE_MS = 3 * 60_000;

export type TrackingStop = { since: number; kind: TrackingProblem | "stale" };

/** Whether tracking has stopped right now (and since when), or null while it is working or not expected. */
export function trackingStop(h: TrackingHealth, now: number, tabVisible = true): TrackingStop | null {
  if (!h.active) return null;
  // Location turned off for the site will not fix itself: say so at once.
  if (h.problem === "permission") return { since: h.since ?? now, kind: "permission" };
  // A tab in the background (or a locked screen) is throttled by the browser, so quiet readings there are expected:
  // the loop sends one the moment the tab is back (see lib/locationTracker.ts). Nothing is flagged while hidden.
  if (!tabVisible) return null;
  if (h.problem && h.since !== null && now - h.since >= TRACKING_PROBLEM_GRACE_MS) return { since: h.since, kind: h.problem };
  if (!h.problem && h.lastOkAt && now - h.lastOkAt > TRACKING_STALE_MS) return { since: h.lastOkAt, kind: "stale" };
  return null;
}

export const TRACKING_STOP_TEXT: Record<TrackingStop["kind"], string> = {
  permission: "Location permission is turned off for this site. Allow it in the browser settings, then restart tracking.",
  location: "This device can't find your location. Turn on location services, then restart tracking.",
  network: "The server can't be reached. Check your connection, then restart tracking.",
  stale: "No location has been sent for a few minutes. Keep this tab open, the screen awake and location on.",
};
