import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { checkFaceVerifyHealth, happenedWithin } from "@/lib/faceVerify";
import { istDateKey, startOfISTDay } from "@/lib/istTime";
import { findSilentFieldWorkers, type SilentFieldWorker } from "@/lib/trackingWatch";
import { findStationaryFieldWorkers } from "@/lib/stationaryWatch";
import { PIN_ALERT_MIN, PIN_ALERT_WINDOW_MS } from "@/lib/pinFailures";

// The alerts an admin sees on the dashboard, gathered in one place for the Notifications page and the
// sidebar badge. They are worked out from live data each time; the only thing stored is which ones an
// admin deleted (DismissedNotification), so the dashboard cards and the face-service banner can hide
// the same ones.

export type NotificationKind =
  | "PERMISSION_REQUEST"
  | "LEAVE_REQUEST"
  | "MANUAL_ENTRY_REQUEST"
  | "OVERTIME_NOTICE"
  | "OUTSIDE_AREA"
  | "TRACKING_STOPPED"
  | "PHONE_STILL"
  | "NEW_PHONE"
  | "NEW_BROWSER"
  | "PIN_FAILURES"
  | "LEAVE_CANCELLED"
  | "MEETING"
  | "SUPPORT"
  | "FACE_SERVICE"
  | "FACE_MISSED";

export interface AdminNotification {
  /** Identifies this occurrence. Deleting it hides exactly this one. */
  key: string;
  kind: NotificationKind;
  title: string;
  message: string;
  /** When it happened (ISO), used to sort and to show the time. */
  occurredAt: string;
  employee?: { id: string; name: string; employeeCode: string };
  /** False for requests that need a decision: they go away when approved or declined, not when deleted. */
  dismissible: boolean;
  permission?: { id: string; startTime: string; endTime: string };
  /** Where the admin goes to act on it (the request pages). */
  href?: string;
}

const KEY_PATTERN = /^(tracking|face|facesvc|outside|still|phone|browser|pin|leavecancel|meeting|support|overtime):[A-Za-z0-9:_.\-]{1,100}$/;
/** Only these keys can be dismissed through the API. */
export function isDismissibleKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

const minute = (d: Date) => d.toISOString().slice(0, 16);

/** One field worker whose phone went quiet. A fresh silence (a later last ping) gets a new key. */
export function trackingKey(w: Pick<SilentFieldWorker, "attendanceId" | "lastPingAt" | "checkedInAt">): string {
  return `tracking:${w.attendanceId}:${minute(w.lastPingAt ?? w.checkedInAt)}`;
}

/** One departure from the working area: a new departure (a new pause) gets a new key and alerts again. */
export function outsideKey(pauseId: string): string {
  return `outside:${pauseId}`;
}

/** One check-in session whose phone has not moved. Once per session, however long it stays still. */
export function stillKey(attendanceId: string): string {
  return `still:${attendanceId}`;
}

/** One attempt to sign in from a phone that isn't the registered one. A new attempt gets a new key. */
export function newPhoneKey(userId: string, attemptedAt: Date): string {
  return `phone:${userId}:${minute(attemptedAt)}`;
}

/** One attempt to sign in to the web portal from a browser that isn't the registered one. */
export function newBrowserKey(userId: string, attemptedAt: Date): string {
  return `browser:${userId}:${minute(attemptedAt)}`;
}

/** One employee's run of wrong PINs. A new hour of guessing gets a new key and alerts again. */
export function pinFailuresKey(userId: string, latest: Date): string {
  return `pin:${userId}:${latest.toISOString().slice(0, 13)}`;
}

/** One approved leave an employee gave back. */
export function leaveCancelKey(requestId: string): string {
  return `leavecancel:${requestId}`;
}

/** One check-in that went through without a face check. */
export function faceMissedKey(attendanceId: string): string {
  return `face:${attendanceId}`;
}

/** The face-service banner for one day. */
export function faceServiceKey(now = new Date()): string {
  return `facesvc:${istDateKey(now)}`;
}

/** Remembered deletions are only useful while the alert they hid could still appear, so old ones are cleared. */
export async function pruneOldDismissals(organizationId: string): Promise<void> {
  await prisma.dismissedNotification
    .deleteMany({ where: { organizationId, createdAt: { lt: new Date(Date.now() - 30 * 24 * 3600 * 1000) } } })
    .catch(() => undefined);
}

export async function getDismissedKeys(organizationId: string): Promise<Set<string>> {
  const rows = await prisma.dismissedNotification.findMany({ where: { organizationId }, select: { key: true } });
  return new Set(rows.map((r) => r.key));
}

/**
 * Everything currently worth an admin's attention, minus what they have deleted, newest first within
 * each group (requests that need a decision come first). Pass `faceStatus` if the caller already
 * checked the face service, to avoid asking twice.
 */
export async function getAdminNotifications(
  organizationId: string,
  options: { faceStatus?: "ok" | "unreachable" | "not_configured"; includeDismissed?: boolean } = {},
): Promise<AdminNotification[]> {
  const now = new Date();
  const since7d = new Date(startOfISTDay(now).getTime() - 6 * 24 * 3600 * 1000);

  const settings = await getSettings(organizationId);
  const outsideMs = settings.outsideAlertMinutes * 60_000;

  const pinSince = new Date(now.getTime() - PIN_ALERT_WINDOW_MS);
  const [dismissed, permissions, silent, missed, faceStatus, unavailableToday, outside, still, newPhones, meetings, supportTickets, webPinFails, cancelledLeaves, newBrowsers, leaveRequests, manualRequests, overtimeNotices] = await Promise.all([
    options.includeDismissed ? Promise.resolve(new Set<string>()) : getDismissedKeys(organizationId),
    prisma.timedPermission.findMany({
      where: { approvalStatus: "PENDING", attendance: { user: { organizationId } } },
      orderBy: { createdAt: "asc" },
      include: { attendance: { select: { user: { select: { id: true, employeeCode: true, name: true } } } } },
    }),
    findSilentFieldWorkers(organizationId, now),
    prisma.attendance.findMany({
      where: { type: "CHECK_IN", faceVerifyStatus: "UNAVAILABLE", timestamp: { gte: since7d }, user: { organizationId } },
      orderBy: { timestamp: "desc" },
      take: 100,
      select: { id: true, timestamp: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    options.faceStatus ? Promise.resolve(options.faceStatus) : checkFaceVerifyHealth(),
    prisma.attendance.aggregate({
      _count: true,
      _max: { timestamp: true },
      where: { faceVerifyStatus: "UNAVAILABLE", timestamp: { gte: startOfISTDay(now) }, user: { organizationId } },
    }),
    // Still outside the area (an open pause from leaving the geofence, not an approved permission window) for
    // at least the configured time. Pauses older than 16 hours are leftovers of a session that was never
    // closed, not someone actually out.
    outsideMs > 0
      ? prisma.attendancePause.findMany({
          where: {
            resumedAt: null,
            timedPermissionId: null,
            pausedAt: { lte: new Date(now.getTime() - outsideMs), gte: new Date(now.getTime() - 16 * 3600 * 1000) },
            attendance: { user: { organizationId, active: true } },
          },
          orderBy: { pausedAt: "asc" },
          select: { id: true, pausedAt: true, attendance: { select: { user: { select: { id: true, name: true, employeeCode: true } } } } },
        })
      : Promise.resolve([]),
    findStationaryFieldWorkers(organizationId, now),
    // A phone that tried to sign in and was refused, still waiting for the admin to approve it.
    prisma.user.findMany({
      where: { organizationId, active: true, pendingDeviceId: { not: null }, pendingDeviceAt: { gte: new Date(now.getTime() - 14 * 24 * 3600 * 1000) } },
      select: { id: true, name: true, employeeCode: true, pendingDeviceLabel: true, pendingDeviceAt: true },
    }),
    // Meetings employees added outside their shift, still waiting for approval on /admin/meetings.
    prisma.meeting.findMany({
      where: { status: "PENDING", createdAt: { gte: new Date(now.getTime() - 14 * 24 * 3600 * 1000) }, user: { organizationId, active: true } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, title: true, startAt: true, endAt: true, createdAt: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    // Issues employees sent from the app's Support screen that are still open (resolving one removes it here).
    prisma.supportTicket.findMany({
      where: { status: "OPEN", user: { organizationId, active: true } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, message: true, hasPhoto: true, createdAt: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    // Wrong PINs typed at the web, phone and kiosk sign-in in the last half hour.
    prisma.pinFailure.findMany({
      where: { organizationId, createdAt: { gte: pinSince } },
      select: { userId: true, source: true, outcome: true, ipAddress: true, createdAt: true },
      take: 2000,
    }),
    // Approved leave the employee withdrew in the last week (cancelled after a review, so it had been approved).
    prisma.timeOffRequest.findMany({
      where: {
        status: "CANCELLED",
        reviewedAt: { not: null },
        markedByAdmin: false,
        cancelledAt: { gte: new Date(now.getTime() - 7 * 24 * 3600 * 1000) },
        user: { organizationId, active: true },
      },
      orderBy: { cancelledAt: "desc" },
      take: 100,
      select: { id: true, type: true, startDate: true, endDate: true, days: true, cancelledAt: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    // A third browser that signed in to the web portal (both registered slots were taken); a reminder, not a block.
    prisma.user.findMany({
      where: { organizationId, active: true, pendingBrowserId: { not: null }, pendingBrowserAt: { gte: new Date(now.getTime() - 14 * 24 * 3600 * 1000) } },
      select: { id: true, name: true, employeeCode: true, pendingBrowserLabel: true, pendingBrowserAt: true },
    }),
    // Requests an employee sent from My Page or the app that wait for a decision.
    prisma.timeOffRequest.findMany({
      where: { status: "PENDING", markedByAdmin: false, user: { organizationId, active: true } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, type: true, startDate: true, endDate: true, days: true, reason: true, createdAt: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    prisma.manualEntryRequest.findMany({
      where: { status: "PENDING", user: { organizationId, active: true } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, date: true, reason: true, createdAt: true, user: { select: { id: true, name: true, employeeCode: true } } },
    }),
    // Overtime is self-declared (nothing to approve): a heads-up that someone is working late.
    prisma.overtimeRequest.findMany({
      where: { createdAt: { gte: new Date(now.getTime() - 3 * 24 * 3600 * 1000) }, attendance: { user: { organizationId, active: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, estimatedEndAt: true, reason: true, createdAt: true, attendance: { select: { user: { select: { id: true, name: true, employeeCode: true } } } } },
    }),
  ]);

  const out: AdminNotification[] = [];

  for (const p of permissions) {
    out.push({
      key: `permission:${p.id}`,
      kind: "PERMISSION_REQUEST",
      title: "Permission request",
      message: "Asked for a timed pause. Their work time pauses during it whatever you decide; your decision is the record (fix mistakes with a manual entry).",
      occurredAt: p.createdAt.toISOString(),
      employee: p.attendance.user,
      dismissible: false,
      permission: { id: p.id, startTime: p.startTime.toISOString(), endTime: p.endTime.toISOString() },
    });
  }

  const timeIST = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
  const shortDate = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
  const clip = (t: string) => (t.length > 160 ? `${t.slice(0, 160)}…` : t);

  for (const r of leaveRequests) {
    const range = r.days > 1 ? `${shortDate.format(r.startDate)} – ${shortDate.format(r.endDate)}` : shortDate.format(r.startDate);
    out.push({
      key: `leave:${r.id}`,
      kind: "LEAVE_REQUEST",
      title: "Leave request",
      message: `${String(r.type).toLowerCase()} leave, ${range} (${r.days} ${r.days === 1 ? "day" : "days"}).${r.reason ? ` "${clip(r.reason)}"` : ""} Waiting for your decision.`,
      occurredAt: r.createdAt.toISOString(),
      employee: r.user,
      dismissible: false,
      href: "/admin/leave",
    });
  }

  for (const r of manualRequests) {
    out.push({
      key: `manual:${r.id}`,
      kind: "MANUAL_ENTRY_REQUEST",
      title: "Manual entry request",
      message: `Asked you to record or correct their attendance for ${r.date}. "${clip(r.reason)}" Nothing changes until you approve.`,
      occurredAt: r.createdAt.toISOString(),
      employee: r.user,
      dismissible: false,
      href: "/admin/manual-entries",
    });
  }

  for (const o of overtimeNotices) {
    const key = `overtime:${o.id}`;
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "OVERTIME_NOTICE",
      title: "Working overtime",
      message: `Expects to work until ${timeIST.format(o.estimatedEndAt)}. "${clip(o.reason)}" Nothing to approve.`,
      occurredAt: o.createdAt.toISOString(),
      employee: o.attendance.user,
      dismissible: true,
      href: "/admin/overtime",
    });
  }

  for (const p of outside) {
    const key = outsideKey(p.id);
    if (dismissed.has(key)) continue;
    const mins = Math.round((now.getTime() - p.pausedAt.getTime()) / 60000);
    out.push({
      key,
      kind: "OUTSIDE_AREA",
      title: "Outside the working area",
      message: `${p.attendance.user.name} has been outside their working area for ${mins} min (since ${timeIST.format(p.pausedAt)}). Their time isn't counting while they are out.`,
      occurredAt: p.pausedAt.toISOString(),
      employee: p.attendance.user,
      dismissible: true,
    });
  }

  for (const w of silent) {
    const key = trackingKey(w);
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "TRACKING_STOPPED",
      title: "Tracking stopped",
      message: w.lastPingAt
        ? `Checked in on a field day, but the phone stopped sending location ${Math.round(w.silentMs / 60000)} min ago. Their route and distance are not being recorded.`
        : `Checked in on a field day, but no location has arrived since check-in (${Math.round(w.silentMs / 60000)} min).`,
      occurredAt: (w.lastPingAt ?? w.checkedInAt).toISOString(),
      employee: { id: w.userId, name: w.name, employeeCode: w.employeeCode },
      dismissible: true,
    });
  }

  for (const s of still) {
    const key = stillKey(s.attendanceId);
    if (dismissed.has(key)) continue;
    const mins = Math.round((now.getTime() - s.since.getTime()) / 60000);
    out.push({
      key,
      kind: "PHONE_STILL",
      title: "Phone hasn't moved",
      message: `Checked in on a field day, but the phone has stayed within ${Math.max(s.spreadMeters, 1)} m of one spot for ${mins} min (${s.points} location points${
        s.identicalCoordinates ? ", all with identical coordinates, which real GPS rarely gives" : ""
      }). They may just be at one site, or the phone may have been left behind.`,
      occurredAt: s.since.toISOString(),
      employee: { id: s.userId, name: s.name, employeeCode: s.employeeCode },
      dismissible: true,
    });
  }

  for (const u of newPhones) {
    if (!u.pendingDeviceAt) continue;
    const key = newPhoneKey(u.id, u.pendingDeviceAt);
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "NEW_PHONE",
      title: "Sign-in from a different phone",
      message: `${u.name} tried to sign in on ${u.pendingDeviceLabel ?? "an unknown phone"}, which isn't their registered phone, and was refused. Open their profile to approve it if they really changed phones.`,
      occurredAt: u.pendingDeviceAt.toISOString(),
      employee: { id: u.id, name: u.name, employeeCode: u.employeeCode },
      dismissible: true,
    });
  }

  for (const u of newBrowsers) {
    if (!u.pendingBrowserAt) continue;
    const key = newBrowserKey(u.id, u.pendingBrowserAt);
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "NEW_BROWSER",
      title: "Web sign-in from a third browser",
      message: `${u.name} signed in to the web portal on ${u.pendingBrowserLabel ?? "an unknown browser"}, a third browser (two are already registered). They were not blocked. Open their profile if you want to swap it in for one of the registered browsers.`,
      occurredAt: u.pendingBrowserAt.toISOString(),
      employee: { id: u.id, name: u.name, employeeCode: u.employeeCode },
      dismissible: true,
    });
  }

  const dayTime =new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  for (const m of meetings) {
    const key = `meeting:${m.id}`;
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "MEETING",
      title: "Meeting waiting for approval",
      message: `“${m.title}”, ${dayTime.format(m.startAt)} to ${timeIST.format(m.endAt)}. Approve it on the Meetings page to add its time to their worked hours.`,
      occurredAt: m.createdAt.toISOString(),
      employee: m.user,
      dismissible: true,
    });
  }

  for (const t of supportTickets) {
    const key = `support:${t.id}`;
    if (dismissed.has(key)) continue;
    const text = t.message.replace(/\s+/g, " ").trim();
    out.push({
      key,
      kind: "SUPPORT",
      title: "Support message",
      message: `${text.length > 280 ? `${text.slice(0, 280)}…` : text}${t.hasPhoto ? " (photo attached)" : ""}`,
      occurredAt: t.createdAt.toISOString(),
      employee: t.user,
      dismissible: true,
    });
  }

  const dayMonth = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
  const leaveLabel: Record<string, string> = { CASUAL: "casual", SICK: "sick", EARNED: "earned" };
  for (const r of cancelledLeaves) {
    const key = leaveCancelKey(r.id);
    if (dismissed.has(key) || !r.cancelledAt) continue;
    const range = r.days > 1 ? `${dayMonth.format(r.startDate)} – ${dayMonth.format(r.endDate)}` : dayMonth.format(r.startDate);
    out.push({
      key,
      kind: "LEAVE_CANCELLED",
      title: "Approved leave cancelled",
      message: `${r.user.name} cancelled their approved ${leaveLabel[r.type] ?? String(r.type).toLowerCase()} leave (${range}, ${r.days} ${r.days === 1 ? "day" : "days"}). The days are back in their balance, and they are expected to work.`,
      occurredAt: r.cancelledAt.toISOString(),
      employee: r.user,
      dismissible: true,
    });
  }

  // Repeated wrong PINs: one alert per employee once they pass the threshold, across web, phone and kiosk.
  const pinByUser = new Map<string, { web: number; phone: number; kiosk: number; ips: Set<string>; locked: boolean; latest: Date }>();
  const bump = (userId: string, kind: "web" | "phone" | "kiosk", ip: string | null, at: Date, locked: boolean) => {
    const a = pinByUser.get(userId) ?? { web: 0, phone: 0, kiosk: 0, ips: new Set<string>(), locked: false, latest: at };
    a[kind] += 1;
    if (ip) a.ips.add(ip);
    if (locked) a.locked = true;
    if (at > a.latest) a.latest = at;
    pinByUser.set(userId, a);
  };
  for (const f of webPinFails) {
    bump(f.userId, f.source === "MOBILE" ? "phone" : f.source === "KIOSK" ? "kiosk" : "web", f.ipAddress, f.createdAt, f.outcome === "LOCKED");
  }
  const flagged = [...pinByUser.entries()].filter(([, a]) => a.web + a.phone + a.kiosk >= PIN_ALERT_MIN);
  if (flagged.length > 0) {
    const people = await prisma.user.findMany({
      where: { id: { in: flagged.map(([id]) => id) }, organizationId },
      select: { id: true, name: true, employeeCode: true },
    });
    const byId = new Map(people.map((p) => [p.id, p]));
    for (const [userId, a] of flagged) {
      const person = byId.get(userId);
      if (!person) continue;
      const key = pinFailuresKey(userId, a.latest);
      if (dismissed.has(key)) continue;
      const total = a.web + a.phone + a.kiosk;
      const where = [a.web ? `${a.web} on the website` : "", a.phone ? `${a.phone} on the phone app` : "", a.kiosk ? `${a.kiosk} at a kiosk` : ""]
        .filter(Boolean)
        .join(", ");
      out.push({
        key,
        kind: "PIN_FAILURES",
        title: "Repeated wrong PIN attempts",
        message: `${total} wrong PIN attempts in the last ${Math.round(PIN_ALERT_WINDOW_MS / 60000)} minutes (${where}${a.ips.size > 1 ? `, from ${a.ips.size} different networks` : ""}). ${
          a.locked ? "Their sign-in is temporarily locked. " : ""
        }If this wasn't ${person.name}, regenerate their PIN from their profile.`,
        occurredAt: a.latest.toISOString(),
        employee: person,
        dismissible: true,
      });
    }
  }

  const recentlyMissed = happenedWithin(unavailableToday._max.timestamp?.toISOString() ?? null, 30 * 60 * 1000);
  const serviceKey = faceServiceKey(now);
  if ((faceStatus !== "ok" || (unavailableToday._count > 0 && recentlyMissed)) && !dismissed.has(serviceKey)) {
    out.push({
      key: serviceKey,
      kind: "FACE_SERVICE",
      title: faceStatus !== "ok" ? "Face verification is unreachable" : "Check-ins skipped face verification",
      message:
        faceStatus !== "ok"
          ? "Check-ins are still being accepted, but without face verification, until the service is reachable again."
          : `${unavailableToday._count} check-in${unavailableToday._count === 1 ? "" : "s"} today went through without face verification because the service was briefly unreachable.`,
      occurredAt: (unavailableToday._max.timestamp ?? now).toISOString(),
      dismissible: true,
    });
  }

  for (const m of missed) {
    const key = faceMissedKey(m.id);
    if (dismissed.has(key)) continue;
    out.push({
      key,
      kind: "FACE_MISSED",
      title: "Missed face check",
      message: "This check-in went through without a face check because the face service could not be reached at that moment.",
      occurredAt: m.timestamp.toISOString(),
      employee: m.user,
      dismissible: true,
    });
  }

  const rank: Record<NotificationKind, number> = { PERMISSION_REQUEST: 0, LEAVE_REQUEST: 0.1, MANUAL_ENTRY_REQUEST: 0.2, OVERTIME_NOTICE: 6.5, PIN_FAILURES: 0.5, LEAVE_CANCELLED: 0.7, SUPPORT: 1, OUTSIDE_AREA: 2, TRACKING_STOPPED: 3, NEW_PHONE: 4, NEW_BROWSER: 4, PHONE_STILL: 5, MEETING: 6, FACE_SERVICE: 7, FACE_MISSED: 8 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.occurredAt.localeCompare(a.occurredAt));
}
