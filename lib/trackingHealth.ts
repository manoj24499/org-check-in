import type { TrackingHealth, TrackingProblem } from "@/lib/locationTracker";

/** No location has reached the server for this long while the loop is running: tracking is effectively stopped. */
export const TRACKING_STALE_MS = 4 * 60_000;

export type TrackingStop = { since: number; kind: TrackingProblem | "stale" };

/** Whether tracking has stopped right now (and since when), or null while it is working or not expected. */
export function trackingStop(h: TrackingHealth, now: number): TrackingStop | null {
  if (!h.active) return null;
  if (h.problem) return { since: h.since ?? now, kind: h.problem };
  if (h.lastOkAt && now - h.lastOkAt > TRACKING_STALE_MS) return { since: h.lastOkAt, kind: "stale" };
  return null;
}

export const TRACKING_STOP_TEXT: Record<TrackingStop["kind"], string> = {
  permission: "Location permission is turned off for this site. Allow it in the browser settings, then restart tracking.",
  location: "This device can't find your location. Turn on location services, then restart tracking.",
  network: "The server can't be reached. Check your connection, then restart tracking.",
  stale: "No location has been sent for a few minutes. Keep this tab open, the screen awake and location on.",
};
