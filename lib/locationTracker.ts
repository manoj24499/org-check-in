// Module-level (not React-state) tracking loop. It intentionally lives
// outside any component so it survives client-side route changes within the
// kiosk tab (e.g. navigating from /kiosk to /kiosk/status/[id] and back) —
// a component-scoped interval would otherwise die on unmount and silently
// stop tracking well before the employee's shift ends.
//
// `localStorage` persists the active session across hard refreshes AND full
// browser/laptop restarts. The session is cleared on Check-Out (stopTracking)
// or when the server returns `tracking: false` (e.g. employee already checked
// out from another device), so stale entries don't accumulate.

import { getRecentFix } from "@/lib/liveFix";

const STORAGE_KEY = "kiosk_tracking_attendance_id";
// The per-session secret the server returned at check-in; sent with every location upload.
const TOKEN_STORAGE_KEY = "kiosk_tracking_token";
const PING_INTERVAL_MS = 60 * 1000; // 1 minute
// Debounces the "immediate ping" triggers below — reopening the window and
// getting a focus + visibilitychange event in near-quick succession
// shouldn't fire two pings back to back.
const MIN_IMMEDIATE_PING_GAP_MS = 15 * 1000;

let intervalId: ReturnType<typeof setInterval> | null = null;
let currentAttendanceId: string | null = null;
let currentTrackingToken: string | null = null;
let lastPingAttemptAt = 0;

// What My Page shows the employee ("Tracking stopped"): whether the loop is running, when a location last reached the
// server, and why it is failing right now, if it is. Kept here, next to the loop, and read through a tiny store.
export type TrackingProblem = "permission" | "location" | "network";
export type TrackingHealth = { active: boolean; lastOkAt: number | null; problem: TrackingProblem | null; since: number | null };
const IDLE_HEALTH: TrackingHealth = { active: false, lastOkAt: null, problem: null, since: null };
let health: TrackingHealth = IDLE_HEALTH;
const healthListeners = new Set<() => void>();
function setHealth(next: TrackingHealth) {
  health = next;
  healthListeners.forEach((l) => l());
}
const noteOk = () => setHealth({ ...health, lastOkAt: Date.now(), problem: null, since: null });
const noteProblem = (problem: TrackingProblem) => setHealth({ ...health, problem, since: health.problem ? health.since : Date.now() });
export const subscribeTrackingHealth = (cb: () => void) => {
  healthListeners.add(cb);
  return () => {
    healthListeners.delete(cb);
  };
};
export const getTrackingHealth = () => health;
export const getServerTrackingHealth = () => IDLE_HEALTH;

type Fix = { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number };

function getPosition(highAccuracy: boolean, timeout: number, maximumAge: number): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: highAccuracy, timeout, maximumAge });
  });
}

// A laptop without GPS positions itself from Wi-Fi and often takes longer than a few seconds, so one strict attempt
// failed again and again and every failure flagged tracking as stopped. Order now: the live map's reading if it is
// seconds old (My Page watches the position continuously), a precise reading, then a rougher one that may be up to
// two minutes old and gets 15 seconds. A refused permission (code 1) fails at once: waiting won't change that.
async function getCurrentPositionWithFallback(): Promise<Fix> {
  const recent = getRecentFix(45_000);
  if (recent) return { coords: { latitude: recent.latitude, longitude: recent.longitude, accuracy: recent.accuracy }, timestamp: recent.at };
  try {
    return await getPosition(true, 8_000, 0);
  } catch (err) {
    if (typeof err === "object" && err !== null && "code" in err && (err as GeolocationPositionError).code === 1) throw err;
    return await getPosition(false, 15_000, 120_000);
  }
}

async function sendPing(attendanceId: string) {
  lastPingAttemptAt = Date.now();
  let position: Fix;
  try {
    position = await getCurrentPositionWithFallback();
  } catch (err) {
    // The browser could not give a location: permission turned off (code 1), or no fix at all.
    noteProblem(typeof err === "object" && err !== null && "code" in err && (err as GeolocationPositionError).code === 1 ? "permission" : "location");
    return;
  }
  try {
    const res = await fetch("/api/kiosk/location", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(currentTrackingToken ? { "X-Tracking-Token": currentTrackingToken } : {}),
      },
      body: JSON.stringify({
        attendanceId,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: new Date(position.timestamp).toISOString(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    // Only the server saying "this session is over" (checked out elsewhere, not found, not allowed) ends
    // tracking. Any other failure, such as a 502 while the server restarts, a 429, or a brief database error,
    // is temporary: ending the session on it would wipe the saved session and silently stop tracking for the
    // rest of the day, so it just tries again at the next tick.
    if (data.tracking === false) {
      stopTracking();
      // Lets My Page refresh and explain (e.g. "you were checked out for leaving the office area").
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("tracking-ended", { detail: { reason: typeof data.reason === "string" ? data.reason : null } }));
      }
    } else if (res.ok) {
      noteOk();
    } else {
      noteProblem("network");
    }
  } catch {
    // A single failed ping (GPS momentarily unavailable, offline, etc.)
    // shouldn't end the session — it simply retries on the next tick.
    noteProblem("network");
  }
}

function scheduleInterval(attendanceId: string) {
  if (intervalId) clearInterval(intervalId);
  intervalId = setInterval(() => sendPing(attendanceId), PING_INTERVAL_MS);
}

/** Call right after a successful Check-In. */
export function startTracking(attendanceId: string, trackingToken?: string | null) {
  stopTracking();
  currentAttendanceId = attendanceId;
  currentTrackingToken = trackingToken ?? null;
  localStorage.setItem(STORAGE_KEY, attendanceId);
  if (trackingToken) localStorage.setItem(TOKEN_STORAGE_KEY, trackingToken);
  setHealth({ active: true, lastOkAt: null, problem: null, since: null });
  sendPing(attendanceId);
  scheduleInterval(attendanceId);
}

/** Call right after a successful Check-Out from this same tab. */
export function stopTracking() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  currentAttendanceId = null;
  currentTrackingToken = null;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  setHealth(IDLE_HEALTH);
}

/** The employee pressed "Restart tracking": send a location right now and realign the schedule. */
export function restartTrackingNow() {
  if (!currentAttendanceId) return;
  const attendanceId = currentAttendanceId;
  sendPing(attendanceId);
  scheduleInterval(attendanceId);
}

export function isTrackingActive(): boolean {
  return intervalId !== null;
}

/** Call once on app mount to resume a session that survived a page reload or browser restart. */
export function resumeTrackingIfActive() {
  if (intervalId) return;
  const attendanceId = localStorage.getItem(STORAGE_KEY);
  if (!attendanceId) return;
  currentAttendanceId = attendanceId;
  currentTrackingToken = localStorage.getItem(TOKEN_STORAGE_KEY);
  setHealth({ active: true, lastOkAt: null, problem: null, since: null });
  sendPing(attendanceId);
  scheduleInterval(attendanceId);
}

// A `setInterval` doesn't fire while a laptop is asleep or the tab is deeply
// throttled in the background — after waking, the "next" tick could be
// minutes late. Ping immediately as soon as the tab is visible/focused or
// connectivity returns, then realign the schedule to start fresh from that
// moment (rather than leaving it on its old, now-stale phase).
function pingNowIfDue() {
  if (!currentAttendanceId) return;
  if (Date.now() - lastPingAttemptAt < MIN_IMMEDIATE_PING_GAP_MS) return;
  const attendanceId = currentAttendanceId;
  sendPing(attendanceId);
  scheduleInterval(attendanceId);
}

if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pingNowIfDue();
  });
  window.addEventListener("focus", pingNowIfDue);
  window.addEventListener("online", pingNowIfDue);
  window.addEventListener("pageshow", pingNowIfDue);
}
