"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeftRight, Building2, Car, Home, Hourglass, Info, Loader2, LogIn, LogOut, MapPin, RefreshCw, ShieldCheck } from "lucide-react";
import CameraCapture, { type CameraCaptureHandle } from "./CameraCapture";
import {
  getServerTrackingHealth,
  getTrackingHealth,
  isTrackingActive,
  restartTrackingNow,
  resumeTrackingIfActive,
  startTracking,
  stopTracking,
  subscribeTrackingHealth,
} from "@/lib/locationTracker";
import { TRACKING_STOP_TEXT, trackingStop } from "@/lib/trackingHealth";
import { pausedMsWithin } from "@/lib/attendanceHours";
import { haversineDistanceMeters } from "@/lib/geofence";
import { getRecentFix } from "@/lib/liveFix";

// Leaflet needs the browser, so the map loads on the client only.
const LiveMap = dynamic(() => import("./mypage/LiveMap"), {
  ssr: false,
  loading: () => <div style={{ position: "absolute", inset: 0, background: "var(--mp-muted)" }} />,
});

const FACE: React.CSSProperties = {
  position: "absolute", inset: 0, overflow: "hidden", borderRadius: 20, border: "1px solid var(--mp-border)", background: "var(--mp-muted)",
  backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
};

type WorkMode = "OFFICE" | "WFH" | "FIELD" | "HYBRID";

type Status = {
  exists: boolean;
  workMode?: WorkMode;
  checkedIn: boolean;
  checkedOut: boolean;
  checkInAt?: string | null;
  checkOutPhotoRequired?: boolean;
  pauses?: { pausedAt: string; resumedAt: string | null }[];
  // An approved timed permission pausing work right now; "I'm back" ends it early.
  // After its end (ended) it stays until work has started again; a tap before graceUntil counts from the end time.
  permissionPause?: { id: string; startTime: string; endTime: string; ended?: boolean; graceUntil?: string } | null;
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  canResume?: boolean;
  resumeUsed?: boolean;
  // WFH / HYBRID: the employee's own home circle(s), drawn on the map.
  homes?: { latitude: number; longitude: number; radiusMeters: number }[];
  // The open work segment (FIELD and HYBRID only). For FIELD the server switches it between FIELD and OFFICE
  // from the location pings this tab sends while checked in (3 readings in a row inside / outside the office).
  segment?: {
    mode: string | null;
    startedAt: string | null;
    // HYBRID, while travelling: where to, minutes so far, and whether the 45-minute window has run out.
    heading?: "OFFICE" | "HOME" | null;
    transitMinutes?: number | null;
    transitExpired?: boolean;
  } | null;
};

type Office = { name: string; latitude: number; longitude: number; radiusMeters: number } | null;
type Action = "CHECK_IN" | "CHECK_OUT" | "RESUME";
type Notice = { tone: "error" | "done"; message: string; retry?: Action };

const IST_MS = 5.5 * 3600_000;
const DAY_MS = 24 * 3600_000;
/** Minutes since midnight in IST (the page shows IST times everywhere). */
const istMinutes = (ms: number) => Math.floor((((ms + IST_MS) % DAY_MS) + DAY_MS) % DAY_MS / 60_000);

function readPosition(highAccuracy: boolean, timeout: number, maximumAge: number): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("unsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: highAccuracy, timeout, maximumAge });
  });
}

const geoCode = (err: unknown) => (typeof err === "object" && err !== null && "code" in err ? (err as GeolocationPositionError).code : 0);
type Coords = { latitude: number; longitude: number; accuracy: number };

/**
 * A location for a check-in or check-out. In order: the live map's reading if it is only seconds old (instant, and
 * what the employee is looking at); a fresh precise reading; a rougher one, which a laptop without GPS needs and may
 * take a while to give; and one last try. Only a refused permission stops it straight away. Before, a single slow
 * reading on a laptop failed the whole check-out, and pressing the button again worked because the device had by then
 * found its position.
 */
async function getPosition(): Promise<Coords> {
  const recent = getRecentFix(30_000);
  if (recent) return { latitude: recent.latitude, longitude: recent.longitude, accuracy: recent.accuracy };
  const attempts: [boolean, number, number][] = [
    [true, 8_000, 0],
    [false, 15_000, 60_000],
    [false, 15_000, 120_000],
  ];
  let last: unknown;
  for (const [high, timeout, maxAge] of attempts) {
    try {
      const p = await readPosition(high, timeout, maxAge);
      return { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy };
    } catch (err) {
      if (geoCode(err) === 1) throw err;
      last = err;
    }
  }
  throw last;
}

const pad = (n: number) => String(n).padStart(2, "0");
const hms = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
const hhmmToMinutes = (v?: string | null) => {
  const m = v?.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fmtClock = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const clockLabel = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
};

/**
 * The "today" card of My Page: live worked time, the day as a timeline, and check in / check out. The employee
 * proved who they are with their ID and PIN when they signed in, so only the face photo and the location are
 * checked here, by the same server rules as the kiosk and the phone app. Location tracking runs from this tab
 * after a check-in.
 */
export default function EmployeeCheckIn({ employeeCode, firstName, requests, footer }: { employeeCode: string; firstName: string; requests?: React.ReactNode; footer?: React.ReactNode }) {
  const router = useRouter();
  const cameraRef = useRef<CameraCaptureHandle>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [office, setOffice] = useState<Office>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [today, setToday] = useState<"HOME" | "OFFICE">("HOME");
  const [tracking, setTracking] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [distance, setDistance] = useState<{ meters: number; within: boolean } | null>(null);
  // The card flips from the live map to the camera when a photo is needed.
  const [flipped, setFlipped] = useState(false);
  const trackingHealth = useSyncExternalStore(subscribeTrackingHealth, getTrackingHealth, getServerTrackingHealth);
  // The photo the person took with the shutter button (a data URL); sent when they confirm.
  const [shot, setShot] = useState<string | null>(null);
  // Field workers, before check-in: Office / Field is picked from where they are, until they tap the toggle.
  const [autoPlace, setAutoPlace] = useState(true);
  const [atOffice, setAtOffice] = useState<boolean | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/kiosk/status?employeeCode=${encodeURIComponent(employeeCode)}`, { cache: "no-store", headers: { "x-my-page": "1" } });
      if (res.status === 401) {
        // Signed out behind the page's back: don't keep showing a zero timer, go and sign in again.
        window.location.assign("/login/employee?expired=1");
        return;
      }
      if (res.ok) setStatus(await res.json());
    } catch {
      // The buttons still work; the server decides on every press.
    }
  }, [employeeCode]);

  useEffect(() => {
    const t = setTimeout(() => void loadStatus(), 0);
    return () => clearTimeout(t);
  }, [loadStatus]);

  // The server ended this session (e.g. checked the employee out for leaving the office area): refresh and say why.
  useEffect(() => {
    const onEnded = (e: Event) => {
      const reason = (e as CustomEvent<{ reason: string | null }>).detail?.reason;
      setTracking(false);
      void loadStatus();
      router.refresh();
      if (reason === "LEFT_AREA") {
        setNotice({
          tone: "error",
          message: "You were checked out automatically because you left the office area without a permission. Check in again when you are back at the office.",
        });
      }
    };
    window.addEventListener("tracking-ended", onEnded);
    return () => window.removeEventListener("tracking-ended", onEnded);
  }, [loadStatus, router]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/kiosk/office-location")
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setOffice(d.officeLocation ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const kick = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(kick);
      clearInterval(id);
    };
  }, []);

  const isWorking = Boolean(status?.checkedIn && !status.checkedOut);
  const isDone = Boolean(status?.checkedIn && status.checkedOut);
  const workMode = status?.workMode;
  const canPickPlace = (workMode === "WFH" || workMode === "FIELD") && !status?.checkedIn;
  const needPhotoToCheckOut = Boolean(status?.checkOutPhotoRequired);
  // Checked out earlier today and allowed to reopen the day once ("Resume work").
  const canResume = Boolean(isDone && status?.canResume);
  const showDone = isDone && !canResume;
  // The office is drawn on the map for people who are checked against it, and always for field workers (so they
  // can see when they reach it).
  const mapOffice = office && (workMode === "OFFICE" || workMode === "HYBRID" || workMode === "FIELD" || (canPickPlace && today === "OFFICE")) ? office : null;
  // Field worker, checked in: where the server has them right now.
  const fieldNow = workMode === "FIELD" && isWorking ? (status?.segment?.mode === "OFFICE" ? "OFFICE" : "FIELD") : null;

  // Hybrid, checked in: where the server has them (Office, Home, or travelling between the two).
  const hybridNow = workMode === "HYBRID" && isWorking ? (status?.segment ?? null) : null;
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  // Same calls as the phone app's switch (POST /api/mobile/me/work-segment, which accepts this page's sign-in):
  // { mode: "TRANSIT", heading } = "Switch to Home / Office" (leaving now), { mode } = "I've arrived",
  // { extend: true } = "Still travelling".
  const switchSegment = async (body: { mode: "OFFICE" | "HOME" } | { mode: "TRANSIT"; heading: "OFFICE" | "HOME" } | { extend: true }) => {
    setSwitching(true);
    setSwitchError(null);
    try {
      const res = await fetch("/api/mobile/me/work-segment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setSwitchError(data.error ?? `Couldn't switch (error ${res.status}). Please try again.`);
      }
      await loadStatus();
      router.refresh();
    } catch {
      setSwitchError("Network error. Please try again.");
    } finally {
      setSwitching(false);
    }
  };

  // On an approved permission right now: "I'm back" ends it early (POST me/timed-permission/[id]/end). The server
  // checks the location against the same area as the automatic resume at the permission's end.
  const permissionNow = isWorking ? (status?.permissionPause ?? null) : null;
  const [endingPermission, setEndingPermission] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const endPermission = async () => {
    if (!permissionNow) return;
    setEndingPermission(true);
    setPermissionError(null);
    try {
      // FIELD (and HYBRID while travelling) need no location; the server ignores it then. Others need it.
      let coords: Coords | null = null;
      try {
        coords = await getPosition();
      } catch (err) {
        if (workMode !== "FIELD") {
          setPermissionError(
            geoCode(err) === 1
              ? "Location permission is required. Allow location for this site in the browser, then try again."
              : "Couldn't find your location. Please try again.",
          );
          return;
        }
      }
      const res = await fetch(`/api/mobile/me/timed-permission/${permissionNow.id}/end`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(coords ?? {}),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setPermissionError(data.error ?? `Couldn't end the permission (error ${res.status}). Please try again.`);
      }
      await loadStatus();
      router.refresh();
    } catch {
      setPermissionError("Network error. Please try again.");
    } finally {
      setEndingPermission(false);
    }
  };
  const fmtIst = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

  // Field worker, not checked in yet: watch the location and pick Office inside the office area, Field outside it.
  // Stops once they choose by hand.
  const autoPick = workMode === "FIELD" && canPickPlace && Boolean(office);
  useEffect(() => {
    if (!autoPick || !office || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const meters = haversineDistanceMeters(p.coords.latitude, p.coords.longitude, office.latitude, office.longitude);
        setAtOffice(meters <= office.radiusMeters);
      },
      () => setAtOffice(null),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [autoPick, office]);
  useEffect(() => {
    if (!autoPick || !autoPlace || atOffice === null) return;
    const t = setTimeout(() => setToday(atOffice ? "OFFICE" : "HOME"), 0);
    return () => clearTimeout(t);
  }, [autoPick, autoPlace, atOffice]);

  // When the server switches Office / Field, refresh the page so its header label follows too.
  const lastFieldNow = useRef(fieldNow);
  useEffect(() => {
    if (lastFieldNow.current && fieldNow && lastFieldNow.current !== fieldNow) router.refresh();
    lastFieldNow.current = fieldNow;
  }, [fieldNow, router]);

  // Checked in: re-read the status every 30 s, and whenever the tab comes back into view. The server can end the
  // session without this page knowing (auto check-out at shift end, a check-out from the kiosk or the phone app), and
  // without this the timer kept running and Check out answered "already checked out" until a manual refresh. For
  // Field workers it also makes the Office / Field label follow the server's switch.
  useEffect(() => {
    if (!isWorking) return;
    const id = setInterval(() => void loadStatus(), 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadStatus();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isWorking, loadStatus]);

  // The first press turns the card to the camera; the next press takes the photo and sends it.
  function press(action: Action) {
    const photoNeeded = action !== "CHECK_OUT" || needPhotoToCheckOut;
    if (photoNeeded && !flipped) {
      setNotice(null);
      setDistance(null);
      setFlipped(true);
      return;
    }
    void run(action);
  }
  function backToMap() {
    setFlipped(false);
    setCameraReady(false);
    setShot(null);
  }
  function takeShot() {
    const url = cameraRef.current?.capture();
    if (url) {
      setNotice(null);
      setShot(url);
    } else {
      fail("The camera isn't ready. Allow camera access in the browser, then try again.");
    }
  }

  // While checked in, keep the screen awake: a phone that locks suspends the browser tab and location stops, so
  // this is the one thing the page can do to cut the gaps (supported on current iPhone Safari and Chrome). The
  // lock is released by the browser whenever the tab is hidden, so it is asked for again when the tab returns.
  useEffect(() => {
    if (!isWorking) return;
    // A tab reopened after a refresh picks its saved session up again.
    resumeTrackingIfActive();
    const t = setTimeout(() => setTracking(isTrackingActive()), 0);
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const ask = async () => {
      try {
        if (stopped || document.visibilityState !== "visible" || !navigator.wakeLock) return;
        lock = await navigator.wakeLock.request("screen");
      } catch {
        // Refused (battery saver, unsupported): tracking still runs while the screen is on.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      clearTimeout(t);
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, [isWorking]);

  function fail(message: string, retry?: Action) {
    setNotice({ tone: "error", message, retry });
  }

  async function run(action: Action) {
    if (busy) return;
    setNotice(null);
    setDistance(null);
    // The photo already taken with the shutter button, else (a check-out that needs none) nothing to send.
    const photo = shot ?? cameraRef.current?.capture() ?? undefined;
    if ((action === "CHECK_IN" || action === "RESUME" || needPhotoToCheckOut) && !photo) {
      fail("The camera isn't ready. Allow camera access in the browser, then try again.", action);
      return;
    }
    setBusy(true);
    let coords: { latitude: number; longitude: number; accuracy: number } | undefined;
    try {
      coords = await getPosition();
    } catch (err) {
      const code = geoCode(err);
      setBusy(false);
      fail(
        code === 1
          ? "Location permission is required. Allow location for this site in the browser, then try again."
          : code === 3
            ? "Your device is taking too long to find your location. Wait a few seconds, then try again."
            : "Unable to get your location. Turn on location services, then try again.",
        action,
      );
      return;
    }
    const againstOffice = workMode === "OFFICE" || workMode === "HYBRID" || (canPickPlace && today === "OFFICE");
    if (office && againstOffice) {
      const meters = haversineDistanceMeters(coords.latitude, coords.longitude, office.latitude, office.longitude);
      setDistance({ meters, within: meters <= office.radiusMeters });
    }
    try {
      const res = await fetch("/api/kiosk/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "session",
          employeeCode,
          action,
          photo,
          ...coords,
          checkInMode: action === "CHECK_IN" && canPickPlace && today === "OFFICE" ? "OFFICE" : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; trackingToken?: string };
      if (!res.ok || !data.id) {
        // The page was out of date (the server already ended or started the session): bring it up to date so the
        // timer and buttons match, instead of leaving the employee to refresh by hand.
        if (res.status === 409 && /already checked|before you can check out/i.test(data.error ?? "")) {
          if (action === "CHECK_OUT") {
            stopTracking();
            setTracking(false);
          }
          backToMap();
          await loadStatus();
          router.refresh();
          setNotice({
            tone: "error",
            message:
              action === "CHECK_OUT"
                ? "You were already checked out (the session ended earlier), so this page has been updated."
                : (data.error ?? "Your status has been updated."),
          });
          return;
        }
        fail(data.error ?? `Something went wrong (error ${res.status}). Please try again.`, action);
        return;
      }
      if (action === "RESUME") {
        startTracking(data.id, data.trackingToken);
        setTracking(true);
        setNotice({
          tone: "done",
          message:
            "Welcome back. The time since you checked out is recorded as a break. Location tracking has started again: keep this tab open, the screen awake and location on.",
        });
      } else if (action === "CHECK_IN") {
        startTracking(data.id, data.trackingToken);
        setTracking(true);
        setNotice({
          tone: "done",
          message:
            "You're checked in. Live location tracking has started: keep this tab open, keep the screen awake and keep location on during your working hours. Closing the tab, or your phone locking it, stops tracking.",
        });
      } else {
        stopTracking();
        setTracking(false);
        setNotice({ tone: "done", message: "You're checked out. See you tomorrow!" });
      }
      backToMap();
      await loadStatus();
      router.refresh();
    } catch {
      fail("Network error. Please try again.", action);
    } finally {
      setBusy(false);
    }
  }

  // ---- today's numbers ----
  const checkInMs = status?.checkInAt ? new Date(status.checkInAt).getTime() : null;
  const pauseMs =
    now && checkInMs
      ? pausedMsWithin(
          new Date(checkInMs),
          new Date(now),
          (status?.pauses ?? []).map((p) => ({ pausedAt: new Date(p.pausedAt), resumedAt: p.resumedAt ? new Date(p.resumedAt) : null })),
        )
      : 0;
  const workedMs = isWorking && now && checkInMs ? Math.max(0, now - checkInMs - pauseMs) : 0;
  const shiftStart = hhmmToMinutes(status?.shiftStartTime);
  const shiftEnd = hhmmToMinutes(status?.shiftEndTime);
  const targetHours = shiftStart !== null && shiftEnd !== null && shiftEnd > shiftStart ? (shiftEnd - shiftStart) / 60 : 8;
  const pct = Math.min(100, Math.round((workedMs / (targetHours * 3600_000)) * 100));

  // timeline window in IST minutes
  const checkInMin = checkInMs ? istMinutes(checkInMs) : null;
  const winStart = Math.floor(Math.min(540, checkInMin ?? 540, shiftStart ?? 540) / 60) * 60;
  const winEnd = Math.max(1140, Math.ceil(((shiftEnd ?? 1080) + 30) / 60) * 60);
  const span = Math.max(60, winEnd - winStart);
  const toPct = (min: number) => Math.min(100, Math.max(0, ((min - winStart) / span) * 100));
  const nowMin = now ? istMinutes(now) : null;
  const ticks: number[] = [];
  for (let m = winStart; m <= winEnd; m += Math.ceil(span / 4 / 60) * 60) ticks.push(m);

  const statusLine = isWorking
    ? `Live · checked in ${new Date(status!.checkInAt!).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true })}`
    : isDone
      ? "Done for today"
      : "Not checked in yet";

  return (
    <section
      id="today"
      className="rise"
      aria-label="Today"
      style={{ animationDelay: ".1s", display: "flex", flexWrap: "wrap", background: "var(--mp-surface)", border: "1px solid var(--mp-border)", borderRadius: 28, overflow: "hidden", boxShadow: "0 12px 32px rgba(26,21,18,0.06)" }}
    >
      <div style={{ flex: "1 1 460px", minWidth: 0, padding: 36, display: "flex", flexDirection: "column", gap: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", alignSelf: "flex-start", padding: "6px 14px 6px 12px", borderRadius: 999, background: isWorking ? "var(--mp-primary-muted)" : "var(--mp-muted)" }}>
          <span
            className={isWorking ? "live" : undefined}
            style={{ width: 10, height: 10, borderRadius: 999, background: isWorking ? "var(--mp-primary)" : "var(--mp-text3)" }}
          />
          <span className="label" style={{ color: isWorking ? "var(--mp-primary-dark)" : "var(--mp-text2)" }}>
            {statusLine}
          </span>
          {tracking && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 10px", borderRadius: 999, background: "var(--mp-success-muted)", color: "var(--mp-success)", fontSize: 12, fontWeight: 600 }}>
              <MapPin size={12} /> Tracking On
            </span>
          )}
        </div>

        <div>
          <div style={{ fontSize: "clamp(52px, 8vw, 80px)", lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.045em", fontVariantNumeric: "tabular-nums" }}>
            {isWorking ? hms(workedMs) : "00:00:00"}
          </div>
          <div className="sub" style={{ marginTop: 8, fontSize: 15 }}>
            Worked Today · <strong style={{ color: "var(--mp-text)", fontWeight: 600 }}>{isWorking ? `${pct}%` : "–"}</strong> of a {Math.round(targetHours * 10) / 10}h Shift
            {" · "}time outside your area is excluded
          </div>
          {requests && <div style={{ marginTop: 20 }}>{requests}</div>}
        </div>

        <div>
          <div style={{ position: "relative", height: 92 }} aria-hidden="true">
            {/* the shift window, shaded behind the track */}
            {shiftStart !== null && shiftEnd !== null && (
              <div style={{ position: "absolute", top: 34, height: 28, left: `${toPct(shiftStart)}%`, width: `${Math.max(0, toPct(shiftEnd) - toPct(shiftStart))}%`, borderRadius: 14, background: "var(--mp-primary-muted)" }} />
            )}
            {ticks.map((m) => (
              <div key={m} style={{ position: "absolute", top: 30, left: `${toPct(m)}%`, height: 36, borderLeft: "1px solid var(--mp-border)" }} />
            ))}
            <div style={{ position: "absolute", top: 38, left: 0, right: 0, height: 20, borderRadius: 999, background: "var(--mp-muted)", boxShadow: "inset 0 1px 3px rgba(26,21,18,0.1)" }} />
            {isWorking && checkInMin !== null && nowMin !== null && (
              <>
                <div className="seg" style={{ position: "absolute", top: 38, left: `${toPct(checkInMin)}%`, width: `${Math.max(0, toPct(nowMin) - toPct(checkInMin))}%`, height: 20, borderRadius: 999, background: "linear-gradient(90deg, #ef6c00, #ffb347)", boxShadow: "0 6px 14px rgba(239,108,0,0.32)" }} />
                {(status?.pauses ?? []).map((p, i) => {
                  const a = istMinutes(new Date(p.pausedAt).getTime());
                  const b = p.resumedAt ? istMinutes(new Date(p.resumedAt).getTime()) : nowMin;
                  return (
                    <div key={i} style={{ position: "absolute", top: 38, left: `${toPct(a)}%`, width: `${Math.max(0.8, toPct(b) - toPct(a))}%`, height: 20, borderRadius: 999, background: "repeating-linear-gradient(135deg, var(--mp-seg) 0 4px, var(--mp-track) 4px 8px)" }} />
                  );
                })}
                <div className="now-tag" style={{ position: "absolute", top: 0, left: `${toPct(nowMin)}%`, transform: "translateX(-50%)", padding: "3px 10px", borderRadius: 999, background: "#1a1512", color: "#fff", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                  Now {fmtClock(nowMin)}
                  <span style={{ position: "absolute", left: "50%", bottom: -4, width: 8, height: 8, marginLeft: -4, background: "#1a1512", transform: "rotate(45deg)" }} />
                </div>
                <div style={{ position: "absolute", top: 34, left: `${toPct(nowMin)}%`, width: 28, height: 28, marginLeft: -14, borderRadius: 999, background: "#fff", border: "5px solid #ef6c00", boxSizing: "border-box", boxShadow: "0 0 0 7px rgba(239,108,0,0.2), 0 4px 10px rgba(0,0,0,0.2)" }} />
              </>
            )}
            {shiftEnd !== null && (
              <div style={{ position: "absolute", top: 30, left: `${toPct(shiftEnd)}%`, height: 36, borderLeft: "2px dashed var(--mp-text3)" }}>
                <span className="ends-lbl" hidden={nowMin !== null && isWorking && Math.abs(toPct(nowMin) - toPct(shiftEnd)) < 32} style={{ position: "absolute", top: -6, right: 4, transform: "translateY(-100%)", fontSize: 11, fontWeight: 600, color: "var(--mp-text2)", whiteSpace: "nowrap" }}>Ends {fmtClock(shiftEnd)}</span>
              </div>
            )}
            {ticks.map((m, i) => (
              <span key={m} style={{ position: "absolute", top: 72, left: `${toPct(m)}%`, transform: i === 0 ? "none" : i === ticks.length - 1 ? "translateX(-100%)" : "translateX(-50%)", whiteSpace: "nowrap", fontSize: 12, color: "var(--mp-text2)", fontVariantNumeric: "tabular-nums" }}>
                {clockLabel(m)}
              </span>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, fontSize: 12, fontWeight: 600 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)" }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: "var(--mp-primary)" }} />
              Working
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-muted)", color: "var(--mp-text2)" }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: "var(--mp-seg)" }} />
              Auto-Paused
            </span>
            {shiftEnd !== null && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-muted)", color: "var(--mp-text2)" }}>
                <span style={{ width: 0, height: 10, borderLeft: "2px dashed var(--mp-text3)" }} />
                Shift Ends
              </span>
            )}
          </div>
        </div>
        {footer}
      </div>

      <div className="ci-panel" style={{ flex: "1 1 340px", minWidth: 0, padding: 24, margin: 16, borderRadius: 22, background: "var(--mp-surface)", border: "1px solid var(--mp-border)", boxShadow: "0 8px 24px rgba(26,21,18,0.08)", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span className="label" style={{ padding: "5px 12px", borderRadius: 999, background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)" }}>{flipped ? (shot ? "Review your photo" : "Take your photo") : canResume ? "Check in again" : isDone ? "Day summary" : isWorking ? (needPhotoToCheckOut ? "Check out" : "Live") : "Check in"}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, padding: "5px 12px", borderRadius: 999, background: "var(--mp-success-muted)", color: "var(--mp-success)" }}>
            <ShieldCheck size={14} /> Face and Location Verified
          </span>
        </div>

        {isWorking && now !== null && (() => {
          const stop = trackingStop(trackingHealth, now, document.visibilityState === "visible");
          if (!stop) return null;
          return (
            <div role="alert" style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 14px", borderRadius: 8, fontSize: 14, background: "var(--mp-warning-muted)", color: "var(--mp-warn-text)" }}>
              <MapPin size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span style={{ flex: 1 }}>
                <strong>Tracking stopped.</strong> {TRACKING_STOP_TEXT[stop.kind]}
              </span>
              <button type="button" onClick={() => restartTrackingNow()} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid currentColor", borderRadius: 8, padding: "2px 10px", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                <RefreshCw size={13} /> Restart
              </button>
            </div>
          );
        })()}

        {notice && (
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            style={{
              display: "flex", alignItems: "flex-start", gap: 10, padding: "10px 14px", borderRadius: 8, fontSize: 14,
              background: notice.tone === "error" ? "var(--mp-danger-muted)" : "var(--mp-success-muted)",
              color: notice.tone === "error" ? "var(--mp-danger)" : "var(--mp-success)",
            }}
          >
            <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ flex: 1 }}>{notice.message}</span>
            {notice.retry && (
              <button type="button" onClick={() => void run(notice.retry!)} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid currentColor", borderRadius: 8, padding: "2px 10px", background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                <RefreshCw size={13} /> Try Again
              </button>
            )}
          </div>
        )}

        <div style={{ perspective: 1200 }}>
          <div
            style={{
              position: "relative", aspectRatio: "4 / 3", transformStyle: "preserve-3d",
              transition: "transform .7s cubic-bezier(.4,.2,.2,1)", transform: flipped ? "rotateY(180deg)" : "none",
            }}
          >
            <div style={{ ...FACE, visibility: flipped ? "hidden" : "visible", transition: "visibility 0s linear .35s" }}>
              {showDone ? (
                <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 16, textAlign: "center" }}>
                  <svg width="64" height="64" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32" fill="none" stroke="#2e6f52" strokeWidth="3" /><path d="M22 37 L32 47 L51 26" fill="none" stroke="#2e6f52" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  <span style={{ fontWeight: 600 }}>Good work today, {firstName}</span>
                  <span className="sub">You&apos;ve completed today&apos;s attendance.</span>
                </div>
              ) : (
                <LiveMap office={mapOffice} homes={status?.homes ?? []} focus={office} active={!flipped} />
              )}
            </div>
            <div style={{ ...FACE, transform: "rotateY(180deg)", visibility: flipped ? "visible" : "hidden", transition: "visibility 0s linear .35s" }}>
              {flipped && <CameraCapture ref={cameraRef} onReadyChange={setCameraReady} />}
              {shot && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shot} alt="Your photo" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }} />
              )}
              {!shot && (
                <div style={{ position: "absolute", left: 10, top: 10, display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: 999, background: "var(--mp-side)", color: "var(--mp-text)", border: "1px solid var(--mp-border)", fontSize: 12 }}>
                  <span className={cameraReady ? undefined : "live"} style={{ width: 6, height: 6, borderRadius: 999, background: cameraReady ? "var(--mp-success)" : "var(--mp-text3)" }} />
                  {cameraReady ? "Camera Ready" : "Preparing Camera…"}
                </div>
              )}
              {flipped && !shot && (
                <button
                  type="button"
                  aria-label="Take photo"
                  onClick={takeShot}
                  disabled={!cameraReady || busy}
                  style={{
                    position: "absolute", left: "50%", bottom: 14, transform: "translateX(-50%)", width: 64, height: 64, borderRadius: 999,
                    background: "rgba(255,255,255,0.25)", border: "4px solid #fff", padding: 0, cursor: cameraReady ? "pointer" : "not-allowed",
                    display: "grid", placeItems: "center", opacity: cameraReady ? 1 : 0.5, boxShadow: "0 2px 10px rgba(0,0,0,0.35)",
                  }}
                >
                  <span style={{ width: 44, height: 44, borderRadius: 999, background: "#fff" }} />
                </button>
              )}
              {shot && (
                <button
                  type="button"
                  onClick={() => setShot(null)}
                  disabled={busy}
                  style={{
                    position: "absolute", left: "50%", bottom: 14, transform: "translateX(-50%)", display: "inline-flex", alignItems: "center", gap: 6,
                    padding: "8px 16px", borderRadius: 999, background: "var(--mp-solid)", border: "1px solid var(--mp-border)",
                    fontSize: 14, fontWeight: 600, cursor: "pointer", color: "var(--mp-text)",
                  }}
                >
                  <RefreshCw size={14} /> Retake
                </button>
              )}
            </div>
          </div>
        </div>

        {canPickPlace && (
          <div role="group" aria-label="Working from" className="toggle">
            {(["HOME", "OFFICE"] as const).map((v) => (
              <button key={v} type="button" disabled={busy} className={today === v ? "on" : ""} onClick={() => { setAutoPlace(false); setToday(v); }}>
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                  {v === "OFFICE" ? <Building2 size={16} /> : workMode === "FIELD" ? <MapPin size={16} /> : <Home size={16} />}
                  {v === "OFFICE" ? "Office" : workMode === "FIELD" ? "Field" : "Home"}
                </span>
              </button>
            ))}
          </div>
        )}
        {autoPick && (
          <p className="sub" style={{ margin: 0, fontSize: 13 }}>
            {!autoPlace
              ? "You picked this yourself."
              : atOffice === null
                ? "Finding your location to pick Office or Field…"
                : atOffice
                  ? "You're at the office, so Office is picked."
                  : "You're away from the office, so Field is picked."}
          </p>
        )}

        {fieldNow && (
          <div
            role="status"
            style={{
              display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 8, fontSize: 14, fontWeight: 600,
              background: fieldNow === "OFFICE" ? "var(--mp-success-muted)" : "var(--mp-muted)",
              color: fieldNow === "OFFICE" ? "var(--mp-success)" : "var(--mp-text)",
            }}
          >
            {fieldNow === "OFFICE" ? <Building2 size={16} /> : <MapPin size={16} />}
            {fieldNow === "OFFICE" ? "Office Mode" : "Field Mode"}
            <span className="sub" style={{ fontWeight: 400, fontSize: 12, marginLeft: "auto" }}>switches when you reach or leave the office</span>
          </div>
        )}

        {permissionNow && (
          <div role="group" aria-label="On permission" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 12, background: "var(--mp-muted)" }}>
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}>
              <Hourglass size={16} />
              {permissionNow.ended ? `Permission ended at ${fmtIst(permissionNow.endTime)}` : `On permission until ${fmtIst(permissionNow.endTime)}`}
            </div>
            <button type="button" className="btn btn-primary" disabled={endingPermission || busy} onClick={() => void endPermission()}>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                {endingPermission ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
                I&apos;m back
              </span>
            </button>
            <p className="sub" style={{ margin: 0, fontSize: 12 }}>
              {permissionNow.ended
                ? `Your work time hasn't started again yet. Tap this once you're in your work area. Until ${permissionNow.graceUntil ? fmtIst(permissionNow.graceUntil) : "15 minutes after"} it counts from ${fmtIst(permissionNow.endTime)}; after that, from when you tap.`
                : `Back before ${fmtIst(permissionNow.endTime)}? Tap this once you're in your work area, and work time starts again now instead of at the end of the permission.`}
            </p>
            {permissionError && <p style={{ margin: 0, fontSize: 13, color: "var(--mp-danger)" }}>{permissionError}</p>}
          </div>
        )}

        {hybridNow && (
          <div role="group" aria-label="Where you are working" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 12, background: "var(--mp-muted)" }}>
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}>
              {hybridNow.mode === "OFFICE" ? <Building2 size={16} /> : hybridNow.mode === "HOME" ? <Home size={16} /> : <Car size={16} />}
              {hybridNow.mode === "OFFICE"
                ? "Working at the Office"
                : hybridNow.mode === "HOME"
                  ? "Working from Home"
                  : hybridNow.mode === "TRANSIT"
                    ? `Travelling to ${hybridNow.heading === "OFFICE" ? "the Office" : "Home"}${hybridNow.transitMinutes != null ? ` · ${hybridNow.transitMinutes} min` : ""}`
                    : "Working"}
            </div>
            {hybridNow.mode === "OFFICE" || hybridNow.mode === "HOME" ? (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={switching || busy}
                  onClick={() => switchSegment({ mode: "TRANSIT", heading: hybridNow.mode === "OFFICE" ? "HOME" : "OFFICE" })}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                    {switching ? <Loader2 size={16} className="animate-spin" /> : <ArrowLeftRight size={16} />}
                    {hybridNow.mode === "OFFICE" ? "Switch to Home" : "Switch to Office"}
                  </span>
                </button>
                <p className="sub" style={{ margin: 0, fontSize: 12 }}>
                  Tap this just before you leave. Travel time isn&apos;t counted as work, and it switches to{" "}
                  {hybridNow.mode === "OFFICE" ? "Home" : "Office"} by itself when you arrive (while this page is open), or tap &quot;I&apos;ve arrived&quot;.
                </p>
              </>
            ) : hybridNow.mode === "TRANSIT" ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={switching || busy}
                  onClick={() => switchSegment({ mode: hybridNow.heading === "OFFICE" ? "OFFICE" : "HOME" })}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                    {switching ? <Loader2 size={16} className="animate-spin" /> : hybridNow.heading === "OFFICE" ? <Building2 size={16} /> : <Home size={16} />}
                    {hybridNow.heading === "OFFICE" ? "I've arrived at the Office" : "I've arrived Home"}
                  </span>
                </button>
                {hybridNow.transitExpired && (
                  <button type="button" className="btn btn-outline" disabled={switching || busy} onClick={() => switchSegment({ extend: true })}>
                    Still travelling
                  </button>
                )}
                <p className="sub" style={{ margin: 0, fontSize: 12 }}>
                  {hybridNow.transitExpired
                    ? "You've been travelling a while. Tap \"I've arrived\" once you're there, or \"Still travelling\" for more time."
                    : "Work time starts again once you arrive."}
                </p>
              </>
            ) : null}
            {switchError && <p style={{ margin: 0, fontSize: 13, color: "var(--mp-danger)" }}>{switchError}</p>}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {canResume && !flipped && (
            <p className="sub" style={{ margin: 0 }}>
              You checked out earlier today. You can check in again: the time away is recorded as a break, and today&apos;s first
              check-in time stays as it was.
            </p>
          )}
          {canResume ? (
            <button type="button" className="btn btn-primary" onClick={() => press("RESUME")} disabled={busy || (flipped && !shot)}>
              <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={18} />}
                {busy ? "Processing…" : "Check In Again"}
              </span>
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-primary" onClick={() => press("CHECK_IN")} disabled={busy || isWorking || isDone || (flipped && !shot)}>
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  {busy ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={18} />}
                  {busy ? "Processing…" : "Check In"}
                </span>
              </button>
              <button type="button" className="btn btn-outline" onClick={() => press("CHECK_OUT")} disabled={busy || !isWorking || (flipped && !shot)}>
                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  <LogOut size={18} /> Check Out
                </span>
              </button>
            </>
          )}
          {flipped && !busy && (
            <button type="button" className="btn" style={{ border: "none", background: "transparent", color: "var(--mp-text2)" }} onClick={backToMap}>
              Back to Map
            </button>
          )}
        </div>

        {distance && (
          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, padding: "8px 14px", borderRadius: 14, textAlign: "center", background: distance.within ? "var(--mp-success-muted)" : "var(--mp-danger-muted)", color: distance.within ? "var(--mp-success)" : "var(--mp-danger)" }}>
            {Math.round(distance.meters)} m from the office{distance.within ? " — within range" : " — outside allowed range"}
          </p>
        )}
      </div>
    </section>
  );
}
