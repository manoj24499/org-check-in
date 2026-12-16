import { employeeAuth as auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import EmployeeCheckIn from "@/components/EmployeeCheckIn";
import RequestButtons from "@/components/mypage/RequestButtons";
import DobPrompt from "@/components/mypage/DobPrompt";
import NotificationsBell, { type NotifItem } from "@/components/mypage/NotificationsBell";
import UpcomingBirthdays, { type Birthday } from "@/components/mypage/UpcomingBirthdays";
import { InsightsRow, LeavePanel, type InsightsData, type Tone, type UpNext } from "@/components/mypage/MyPageCards";
import MyPageTabs, { type DaySummary, type RequestItem } from "@/components/mypage/MyPageTabs";
import { computeSegmentSplit, computeWorkedMs, pausedMsWithin } from "@/lib/attendanceHours";
import { loadDayExtras, NOT_PAUSED_LABEL } from "@/lib/dayBreakdown";
import { getCalendarSpecialDays, getLeaveBalances } from "@/lib/timeOff";
import { istDateKey, istTimeOfDay } from "@/lib/istTime";
import { loadMeetingCredits } from "@/lib/meetings";
import { istGreeting } from "@/lib/greeting";
import { formatPersonName } from "@/lib/textFormat";
import { backfillPermissionPauses } from "@/lib/permissionBackfill";

export const metadata = { title: "My Page" };

export const dynamic = "force-dynamic";

const WORK_MODE_LABEL: Record<string, string> = { OFFICE: "Office", WFH: "WFH", FIELD: "Field", HYBRID: "Hybrid" };
const LEAVE_LABEL: Record<string, string> = { CASUAL: "Casual", SICK: "Sick", EARNED: "Earned" };
const LEAVE_COLOR: Record<string, string> = { CASUAL: "#5b6bd6", SICK: "#ef6c00", EARNED: "#2e6f52" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 24 * 3600_000;

/**
 * Everything on this page except the attendance records is supporting detail (leave balances, request lists, the
 * calendar's holidays). If one of those queries fails (a database hiccup, a busy connection pool), the page should
 * still open with that part empty, not collapse into "Something went wrong". The failure is logged for diagnosis.
 */
async function safe<T>(label: string, work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (err) {
    console.error(`[my-page] ${label} failed:`, err instanceof Error ? err.message : err);
    return fallback;
  }
}

const IST = { timeZone: "Asia/Kolkata" } as const;
const fmtTime = (d: Date) => d.toLocaleTimeString("en-IN", { ...IST, hour: "2-digit", minute: "2-digit", hour12: false });
const fmtDay = (d: Date) => d.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short" });
const fmtDur = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};
/** A date-only column (stored as UTC midnight) as "27 Nov". */
const fmtDateOnly = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
const keyToDate = (k: string) => new Date(`${k}T00:00:00Z`);
const addDays = (k: string, n: number) => new Date(keyToDate(k).getTime() + n * DAY_MS).toISOString().slice(0, 10);
const statusTone = (s: string): { label: string; tone: Tone } =>
  s === "APPROVED" ? { label: "Approved", tone: "ok" } : s === "REJECTED" ? { label: "Rejected", tone: "bad" } : s === "CANCELLED" ? { label: "Cancelled", tone: "plain" } : { label: "Pending", tone: "wait" };

export default async function MyPage() {
  const session = await auth();
  // The organizationId check matters on its own, not just the session check: a session issued before
  // organizationId existed on the JWT would otherwise pass `undefined` into the queries below, and Prisma treats an
  // undefined filter as "no filter", which would silently return every organization's data.
  if (!session || !session.user.organizationId) return null;
  const userId = session.user.id;
  const orgId = session.user.organizationId;

  const now = new Date();
  const todayKey = istDateKey(now);
  const monthStartKey = `${todayKey.slice(0, 8)}01`;
  const monthStart = new Date(keyToDate(monthStartKey).getTime() - 5.5 * 3600_000);

  // A permission with no location update during it got no pause: add it now, so the hours below are right.
  await backfillPermissionPauses({ userId });
  const [records, me, specialDays, balances, leaveReqs, permissions, overtime, manual, meetingCredits, meetingReqs, dayExtras] = await Promise.all([
    // Explicit `select`: the page never needs photo bytes, only `hasPhoto`.
    prisma.attendance.findMany({
      where: { userId },
      orderBy: { timestamp: "desc" },
      take: 1000,
      select: {
        id: true, type: true, method: true, timestamp: true, lateMinutes: true, leaveType: true,
        pauses: { select: { pausedAt: true, resumedAt: true, timedPermissionId: true } },
        workSegments: { select: { mode: true, heading: true, startedAt: true, endedAt: true } },
      },
    }),
    safe("user", prisma.user.findUnique({ where: { id: userId }, select: { workMode: true, name: true, dateOfBirth: true, jobTitle: true } }), null),
    safe("calendar days", getCalendarSpecialDays(userId, orgId), {}),
    safe("leave balances", getLeaveBalances(userId, orgId), []),
    safe("leave requests", prisma.timeOffRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 8 }), []),
    safe(
      "permissions",
      prisma.timedPermission.findMany({
        where: { attendance: { userId } },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, startTime: true, endTime: true, approvalStatus: true, createdAt: true, pause: { select: { resumedAt: true } } },
      }),
      [],
    ),
    safe(
      "overtime",
      prisma.overtimeRequest.findMany({
        where: { attendance: { userId } },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, estimatedEndAt: true, reason: true, status: true, createdAt: true, submittedAt: true },
      }),
      [],
    ),
    safe("manual entries", prisma.manualEntryRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 5 }), []),
    // Approved meetings: their time is added to the worked hours of their work day (see lib/meetings.ts).
    safe("meeting hours", loadMeetingCredits({ userId }), []),
    safe(
      "meetings",
      prisma.meeting.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, title: true, startAt: true, endAt: true, status: true, createdAt: true },
      }),
      [],
    ),
    // Permissions and overtime per day for Day Details' breakdown (lib/dayBreakdown.ts).
    safe("day breakdown", loadDayExtras(userId), { permissions: [], overtime: [] }),
  ]);

  // Upcoming birthdays across the organization (day and month only; the year never leaves the database).
  const birthdayRows = await safe(
    "birthdays",
    prisma.user.findMany({
      where: { organizationId: orgId, active: true, role: "EMPLOYEE", dateOfBirth: { not: null } },
      select: { id: true, name: true, dateOfBirth: true },
    }),
    [],
  );
  const todayDate = keyToDate(todayKey);
  const birthdays: Birthday[] = birthdayRows
    .map((u) => {
      const dob = u.dateOfBirth!;
      const m = dob.getUTCMonth();
      const d = dob.getUTCDate();
      const next = (year: number) => {
        // 29 Feb falls on 28 Feb in years without one.
        const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
        return new Date(Date.UTC(year, m, m === 1 && d === 29 && !leap ? 28 : d));
      };
      let when = next(todayDate.getUTCFullYear());
      if (when.getTime() < todayDate.getTime()) when = next(todayDate.getUTCFullYear() + 1);
      const name = formatPersonName(u.name);
      const parts = name.split(/\s+/).filter(Boolean);
      return {
        id: u.id,
        name,
        initials: parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?",
        dateLabel: fmtDateOnly(when),
        inDays: Math.round((when.getTime() - todayDate.getTime()) / DAY_MS),
        isYou: u.id === userId,
      };
    })
    .sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name))
    .slice(0, 3);

  const chrono = [...records].reverse();
  const displayName = formatPersonName(session.user.name ?? "");
  const firstName = displayName.split(/\s+/)[0] || "there";
  // The role is set by the admin only; the employee just sees it under their name.
  const roleLine = me?.jobTitle || null;

  // ---- pair each check-in with the next check-out ----
  const hoursByDay = new Map<string, number>();
  const durationForCheckOut = new Map<string, number>();
  const firstInOfDay = new Map<string, (typeof records)[number]>();
  let weeklyMs = 0;
  let open: (typeof records)[number] | null = null;
  // Each check-in with the check-out that closed it (or none yet), for the calendar's Day Details.
  type Rec = (typeof records)[number];
  const sessions: { inRec: Rec | null; outRec: Rec | null }[] = [];
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  for (const r of chrono) {
    if (r.type === "CHECK_IN") {
      if (open) sessions.push({ inRec: open, outRec: null });
      open = r;
      const k = istDateKey(r.timestamp);
      if (!firstInOfDay.has(k)) firstInOfDay.set(k, r);
    } else if (open) {
      const ms = computeWorkedMs(open.timestamp, r.timestamp, open.pauses, open.workSegments);
      durationForCheckOut.set(r.id, ms);
      const k = istDateKey(open.timestamp);
      hoursByDay.set(k, (hoursByDay.get(k) ?? 0) + ms / 3600_000);
      if (r.timestamp >= weekAgo) weeklyMs += ms;
      sessions.push({ inRec: open, outRec: r });
      open = null;
    } else {
      sessions.push({ inRec: null, outRec: r });
    }
  }
  if (open) {
    sessions.push({ inRec: open, outRec: null });
    const ms = computeWorkedMs(open.timestamp, now, open.pauses, open.workSegments);
    const k = istDateKey(open.timestamp);
    hoursByDay.set(k, (hoursByDay.get(k) ?? 0) + ms / 3600_000);
    if (open.timestamp >= weekAgo) weeklyMs += ms;
  }

  // Approved meetings add their time to their work day (see lib/meetings.ts), check-in or not.
  for (const m of meetingCredits) {
    hoursByDay.set(m.dayKey, (hoursByDay.get(m.dayKey) ?? 0) + m.creditMs / 3600_000);
    if (m.startAt >= weekAgo) weeklyMs += m.creditMs;
  }

  // Header label: the profile's work mode, except a FIELD employee who is checked in shows where the server has them
  // right now (the open work segment, switched automatically when they reach or leave the office).
  const liveSegment = me?.workMode === "FIELD" && open ? open.workSegments.find((s) => !s.endedAt) : undefined;
  const modeLabel =
    liveSegment?.mode === "OFFICE"
      ? "Office"
      : liveSegment?.mode === "FIELD"
        ? "Field"
        : me?.workMode
          ? (WORK_MODE_LABEL[me.workMode] ?? me.workMode)
          : "";

  // ---- this week (Mon..Sun, IST) ----
  const dowToday = (keyToDate(todayKey).getUTCDay() + 6) % 7;
  const mondayKey = addDays(todayKey, -dowToday);
  const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => {
    const key = addDays(mondayKey, i);
    return { day, hours: Math.round((hoursByDay.get(key) ?? 0) * 10) / 10, today: key === todayKey };
  });

  // ---- this month ----
  const monthDays = [...firstInOfDay.entries()].filter(([k]) => k >= monthStartKey);
  const lateDays = monthDays.filter(([, r]) => (r.lateMinutes ?? 0) > 0).length;
  const onTimeDays = monthDays.length - lateDays;
  let avgStart = "—";
  if (monthDays.length > 0) {
    const avg = monthDays.reduce((sum, [, r]) => {
      const t = istTimeOfDay(r.timestamp);
      return sum + t.hours * 60 + t.minutes;
    }, 0) / monthDays.length;
    avgStart = `${String(Math.floor(avg / 60)).padStart(2, "0")}:${String(Math.round(avg % 60)).padStart(2, "0")}`;
  }

  const monthIdx = Number(todayKey.slice(5, 7)) - 1;

  // ---- calendar: one summary per worked day, every month (the calendar pages through them in the browser) ----
  const days: Record<string, DaySummary> = {};
  for (const s of sessions) {
    if (!s.inRec) continue;
    const key = istDateKey(s.inRec.timestamp);
    const end = s.outRec?.timestamp ?? now;
    const worked = s.outRec ? (durationForCheckOut.get(s.outRec.id) ?? 0) : computeWorkedMs(s.inRec.timestamp, now, s.inRec.pauses, s.inRec.workSegments);
    const split = s.inRec.workSegments.length ? computeSegmentSplit(s.inRec.timestamp, end, s.inRec.workSegments, s.inRec.pauses) : null;
    const day = (days[key] ??= {
      firstIn: fmtTime(s.inRec.timestamp),
      lastOut: null,
      late: s.inRec.lateMinutes ?? 0,
      halfDay: s.inRec.leaveType === "HALF_DAY",
      workedMs: 0, officeMs: 0, fieldMs: 0, homeMs: 0,
      open: false,
      sessions: [],
    });
    day.lastOut = s.outRec ? fmtTime(s.outRec.timestamp) : null;
    day.open = !s.outRec;
    day.workedMs += worked;
    // Breakdown: permission pauses and away (geofence) / break pauses, each with overlaps counted once.
    const b = (day.breakdown ??= { workMs: 0, permissionMs: 0, awayMs: 0, meetingMs: 0, overtimeMs: null });
    b.workMs += worked;
    b.permissionMs += pausedMsWithin(s.inRec.timestamp, end, s.inRec.pauses.filter((p) => p.timedPermissionId));
    b.awayMs += pausedMsWithin(s.inRec.timestamp, end, s.inRec.pauses.filter((p) => !p.timedPermissionId));
    if (split) {
      day.officeMs += split.officeMs;
      day.fieldMs += split.fieldMs;
      day.homeMs += split.homeMs;
    }
    day.sessions.push({ in: fmtTime(s.inRec.timestamp), out: s.outRec ? fmtTime(s.outRec.timestamp) : null, workedMs: worked });
  }

  // ---- approved meetings: their time counts on their work day, check-in or not ----
  for (const m of meetingCredits) {
    if (m.creditMs <= 0) continue;
    const day = (days[m.dayKey] ??= {
      firstIn: null,
      lastOut: null,
      late: 0,
      halfDay: false,
      workedMs: 0, officeMs: 0, fieldMs: 0, homeMs: 0,
      open: false,
      sessions: [],
    });
    day.workedMs += m.creditMs;
    (day.breakdown ??= { workMs: 0, permissionMs: 0, awayMs: 0, meetingMs: 0, overtimeMs: null }).meetingMs += m.creditMs;
    (day.meetings ??= []).push({ title: m.title, time: `${fmtTime(m.startAt)}–${fmtTime(m.endAt)}`, creditMs: m.creditMs });
  }
  // ---- permissions and overtime per day (Day Details) ----
  const DECISION = { PENDING: "Waiting for approval", APPROVED: "Approved", REJECTED: "Declined" } as const;
  for (const p of dayExtras.permissions) {
    const day = days[p.dayKey];
    if (!day) continue;
    const from = new Date(p.pausedFrom ?? p.startTime);
    const to = p.pausedTo ? new Date(p.pausedTo) : p.pausedFrom ? null : new Date(p.endTime);
    const asked = p.pausedTo && p.pausedTo !== p.endTime ? ` · asked ${fmtTime(new Date(p.startTime))}–${fmtTime(new Date(p.endTime))}` : "";
    (day.permissions ??= []).push({
      time: `${fmtTime(from)}–${to ? fmtTime(to) : "now"}`,
      note: `${p.manual ? "Added by admin" : DECISION[p.status]}${asked}`,
      ms: p.pausedFrom ? p.pausedMs : null,
      idle: NOT_PAUSED_LABEL[p.notPaused ?? "upcoming"],
    });
  }
  for (const o of dayExtras.overtime) {
    const day = days[o.dayKey];
    if (!day) continue;
    (day.overtime ??= []).push({
      until: fmtTime(new Date(o.estimatedEndAt)),
      status: DECISION[o.status],
      reason: o.reason,
      summary: o.workSummary,
      ms: o.overtimeMs,
    });
    if (day.breakdown && o.overtimeMs != null) day.breakdown.overtimeMs = (day.breakdown.overtimeMs ?? 0) + o.overtimeMs;
  }
  const firstDayKey = chrono.length ? istDateKey(chrono[0]!.timestamp) : todayKey;

  // ---- requests ----
  type Req = RequestItem & { at: number };
  const requests: Req[] = [
    ...leaveReqs.map<Req>((r) => ({
      letter: "L", at: r.createdAt.getTime(), id: r.id, kind: "leave", canCancel: r.status === "PENDING" || (r.status === "APPROVED" && !r.markedByAdmin && r.startDate.getTime() >= keyToDate(todayKey).getTime()),
      title: `${LEAVE_LABEL[r.type] ?? r.type} Leave · ${fmtDateOnly(r.startDate)}${r.days > 1 ? `–${fmtDateOnly(r.endDate)}` : ""}`,
      sub: `${r.days} Day${r.days === 1 ? "" : "s"} · Requested ${fmtDay(r.createdAt)}`,
      status: statusTone(r.status).label, tone: statusTone(r.status).tone,
    })),
    ...permissions.map<Req>((p) => ({
      letter: "P", at: p.createdAt.getTime(), id: p.id, kind: "permission", canCancel: p.startTime.getTime() > now.getTime(),
      title: `Timed Permission · ${fmtDay(p.startTime)} ${fmtTime(p.startTime)}–${fmtTime(p.endTime)}`,
      sub: `${fmtDur(p.endTime.getTime() - p.startTime.getTime())}${p.pause?.resumedAt && p.pause.resumedAt < p.endTime ? ` · Back early at ${fmtTime(p.pause.resumedAt)}` : ""} · Requested ${fmtDay(p.createdAt)}`,
      status: statusTone(p.approvalStatus).label, tone: statusTone(p.approvalStatus).tone,
    })),
    ...overtime.map<Req>((o) => ({
      letter: "O", at: o.createdAt.getTime(), id: o.id, kind: "overtime", canCancel: (o.status === "PENDING" || o.status === "APPROVED") && !o.submittedAt,
      title: `Overtime · Until ${fmtTime(o.estimatedEndAt)}`,
      sub: o.reason.length > 60 ? `${o.reason.slice(0, 60)}…` : o.reason,
      status: statusTone(o.status).label, tone: statusTone(o.status).tone,
    })),
    ...manual.map<Req>((m) => ({
      letter: "M", at: m.createdAt.getTime(), id: m.id, kind: "manual", canCancel: m.status === "PENDING",
      title: `Manual Entry · ${m.date}`,
      sub: m.reason.length > 60 ? `${m.reason.slice(0, 60)}…` : m.reason,
      status: statusTone(m.status).label, tone: statusTone(m.status).tone,
    })),
    ...meetingReqs.map<Req>((m) => ({
      letter: "MT", at: m.createdAt.getTime(), id: m.id, kind: "meeting", canCancel: m.status === "PENDING" || (m.status === "APPROVED" && m.endAt > now),
      title: `Meeting · ${fmtDay(m.startAt)} ${fmtTime(m.startAt)}–${fmtTime(m.endAt)}`,
      sub: m.title.length > 60 ? `${m.title.slice(0, 60)}…` : m.title,
      status: statusTone(m.status).label, tone: statusTone(m.status).tone,
    })),
  ].sort((a, b) => b.at - a.at).slice(0, 10);

  // ---- notifications: the same ones the phone app shows, worked out from the data above ----
  const notifications: NotifItem[] = [];
  const sameDayIST = (d: Date) => istDateKey(d) === todayKey;
  const decision = (s: string) =>
    s === "APPROVED"
      ? { word: "Approved", label: "Approved", tone: "good" as const, icon: "check" as const }
      : s === "REJECTED"
        ? { word: "Declined", label: "Declined", tone: "bad" as const, icon: "close" as const }
        : { word: "Pending", label: "Awaiting Approval", tone: "warn" as const, icon: "clock" as const };
  const monthAgo = now.getTime() - 30 * DAY_MS;
  for (const r of leaveReqs) {
    if (r.status === "CANCELLED") continue;
    if (r.status !== "PENDING" && r.endDate.getTime() < monthAgo) continue;
    const d = decision(r.status);
    const label = LEAVE_LABEL[r.type] ?? r.type;
    const range = r.days > 1 ? `${fmtDateOnly(r.startDate)} – ${fmtDateOnly(r.endDate)}` : fmtDateOnly(r.startDate);
    const bal = balances.find((b) => b.type === r.type);
    notifications.push({
      id: `leave:${r.id}:${r.status}`,
      group: r.status === "PENDING" ? "Today" : "Earlier",
      kind: "approvals",
      tone: d.tone,
      icon: d.icon,
      title: r.status === "PENDING" ? "Leave Request Pending" : `Leave ${d.word}`,
      time: fmtDateOnly(r.startDate),
      summary: `${label} · ${range} · ${r.days} ${r.days === 1 ? "Day" : "Days"}`,
      details: [
        { k: "Type", v: `${label} Leave` },
        { k: "Dates", v: range },
        { k: "Days", v: String(r.days) },
        ...(r.status === "APPROVED" && bal ? [{ k: "Balance Now", v: `${bal.remaining} / ${bal.quota} Days`, tone: "good" as const }] : []),
        ...(r.status === "REJECTED" && r.reviewNote ? [{ k: "Note from Admin", v: r.reviewNote }] : []),
        { k: "Status", v: d.label, tone: d.tone },
      ],
      cta: "View in Requests",
      target: "requests",
      sortAt: r.startDate.getTime() + (r.status === "PENDING" ? 1e13 : 0),
    });
  }
  for (const o of overtime) {
    const d = decision(o.status);
    notifications.push({
      id: `overtime:${o.id}:${o.status}`,
      group: o.status === "PENDING" || sameDayIST(o.estimatedEndAt) ? "Today" : "Earlier",
      kind: "approvals",
      tone: d.tone,
      icon: d.icon,
      title: o.status === "PENDING" ? "Overtime Request Pending" : o.status === "REJECTED" ? "Overtime Request Declined" : "Overtime Approved",
      time: fmtDay(o.estimatedEndAt),
      summary: `Until ${fmtTime(o.estimatedEndAt)}${o.reason ? ` · ${o.reason}` : ""}`,
      details: [
        { k: "Requested Until", v: `${fmtDay(o.estimatedEndAt)} · ${fmtTime(o.estimatedEndAt)}` },
        ...(o.reason ? [{ k: "Reason", v: o.reason }] : []),
        { k: "Decision", v: o.status === "PENDING" ? "Awaiting Review" : d.label, tone: d.tone },
      ],
      cta: "View in Requests",
      target: "requests",
      sortAt: o.estimatedEndAt.getTime(),
    });
  }
  for (const p of permissions) {
    const d = decision(p.approvalStatus);
    notifications.push({
      id: `permission:${p.id}:${p.approvalStatus}`,
      group: p.approvalStatus === "PENDING" || sameDayIST(p.startTime) ? "Today" : "Earlier",
      kind: "approvals",
      tone: d.tone,
      icon: d.icon,
      title: p.approvalStatus === "PENDING" ? "Permission Request Pending" : `Permission ${d.word}`,
      time: fmtDay(p.startTime),
      summary: `${fmtTime(p.startTime)} – ${fmtTime(p.endTime)} · ${fmtDur(p.endTime.getTime() - p.startTime.getTime())}`,
      details: [
        { k: "Date", v: fmtDay(p.startTime) },
        { k: "Time", v: `${fmtTime(p.startTime)} – ${fmtTime(p.endTime)}` },
        { k: "Status", v: d.label, tone: d.tone },
      ],
      cta: "View in Requests",
      target: "requests",
      sortAt: p.startTime.getTime(),
    });
  }
  for (const r of records) {
    if (r.type !== "CHECK_IN" || now.getTime() - r.timestamp.getTime() > 7 * DAY_MS) continue;
    const half = r.leaveType === "HALF_DAY";
    if (!half && !(r.lateMinutes && r.lateMinutes > 0)) continue;
    const tone = half ? ("bad" as const) : ("warn" as const);
    notifications.push({
      id: `late:${r.id}`,
      group: sameDayIST(r.timestamp) ? "Today" : "Earlier",
      kind: "alerts",
      tone,
      icon: "clock",
      title: half ? "Late Arrival: Half Day" : "Late Arrival Recorded",
      time: sameDayIST(r.timestamp) ? fmtTime(r.timestamp) : fmtDay(r.timestamp),
      summary: `Checked in at ${fmtTime(r.timestamp)}${r.lateMinutes ? ` · ${r.lateMinutes} min late` : ""}`,
      details: [
        { k: "Date", v: fmtDay(r.timestamp) },
        { k: "Checked In", v: fmtTime(r.timestamp) },
        ...(r.lateMinutes ? [{ k: "Late By", v: `${r.lateMinutes} min`, tone }] : []),
        { k: "Counted As", v: half ? "Half Day" : "Permission", tone },
      ],
      cta: "See This Day",
      target: "calendar",
      day: istDateKey(r.timestamp),
      sortAt: r.timestamp.getTime(),
    });
  }

  // ---- up next: upcoming holidays, approved leave, pending leave ----
  const upcoming: (UpNext & { key: string })[] = [];
  for (const [key, s] of Object.entries(specialDays)) {
    if (key < todayKey || key > addDays(todayKey, 60)) continue;
    // Consecutive leave days collapse into the first one so a week off isn't seven rows.
    if (s.kind === "leave" && specialDays[addDays(key, -1)]?.kind === "leave" && addDays(key, -1) >= todayKey) continue;
    const d = keyToDate(key);
    upcoming.push({ key, mon: MONTHS[d.getUTCMonth()], day: String(d.getUTCDate()).padStart(2, "0"), title: s.kind === "holiday" ? s.label : `${s.label} Leave`, sub: s.kind === "holiday" ? "Public Holiday" : "Approved", tone: s.kind === "holiday" ? "info" : "ok" });
  }
  for (const r of leaveReqs) {
    if (r.status !== "PENDING") continue;
    const key = r.startDate.toISOString().slice(0, 10);
    if (key < todayKey) continue;
    upcoming.push({ key, mon: MONTHS[r.startDate.getUTCMonth()], day: String(r.startDate.getUTCDate()).padStart(2, "0"), title: `${LEAVE_LABEL[r.type] ?? r.type} Leave`, sub: "Awaiting Approval", tone: "wait" });
  }
  upcoming.sort((a, b) => a.key.localeCompare(b.key));

  const totalQuota = balances.reduce((s, b) => s + b.quota, 0);
  const totalUsed = balances.reduce((s, b) => s + b.used, 0);
  const hours7 = Math.round((weeklyMs / 3600_000) * 10) / 10;
  const pendingLeave = leaveReqs.find((r) => r.status === "PENDING");

  const insights: InsightsData = {
    monthRange: `${MONTHS[monthIdx]} 1–${Number(todayKey.slice(8, 10))}`,
    onTimePct: monthDays.length ? Math.round((onTimeDays / monthDays.length) * 100) : 0,
    onTimeLine: monthDays.length ? `${onTimeDays} of ${monthDays.length} Days` : "No Check-Ins Yet",
    hours7,
    hoursTarget: 40,
    leaveLine: `${totalUsed} of ${totalQuota} Days`,
    leaveUsedPct: totalQuota > 0 ? Math.round((totalUsed / totalQuota) * 100) : 0,
    avgStart,
    week,
    upNext: upcoming.slice(0, 4),
  };

  const { greeting, dateLabel } = istGreeting(now);
  const initials = (displayName || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

  return (
    <>
      <div
        className="rise"
        style={{ position: "relative", overflow: "hidden", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 24, padding: "32px 36px", background: "var(--mp-surface)", border: "1px solid var(--mp-border)", borderRadius: 28 }}
      >
        <svg aria-hidden="true" width="260" height="260" viewBox="0 0 260 260" fill="none" style={{ position: "absolute", right: -40, top: -90, opacity: 0.9, pointerEvents: "none" }}>
          <circle cx="130" cy="130" r="120" fill="#ef6c00" fillOpacity=".04" />
          <circle className="dashed" cx="130" cy="130" r="100" stroke="#ef6c00" strokeOpacity=".4" strokeWidth="1.5" strokeDasharray="6 8" />
          <circle cx="130" cy="130" r="64" fill="#ef6c00" fillOpacity=".06" stroke="#ef6c00" strokeOpacity=".2" strokeWidth="1.5" />
        </svg>
        <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 24, minWidth: 0 }}>
          <div style={{ position: "relative", width: 76, height: 76, flexShrink: 0 }}>
            <span className="ping" aria-hidden="true" style={{ position: "absolute", inset: 0, borderRadius: 999, border: "2px solid var(--mp-primary)" }} />
            <span style={{ position: "absolute", inset: 0, borderRadius: 999, border: "2px solid var(--mp-primary)" }} />
            <span style={{ position: "absolute", inset: 6, borderRadius: 999, background: "linear-gradient(135deg, #ef6c00, #ffa04d)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, fontWeight: 700, boxShadow: "0 8px 18px rgba(239,108,0,0.35)" }}>{initials}</span>
          </div>
          <div style={{ minWidth: 0 }}>
            <span className="chip" style={{ background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {dateLabel} · {session.user.employeeCode}{me?.workMode ? ` · ${modeLabel}` : ""}
            </span>
            <h1 style={{ margin: "12px 0 0", fontSize: "clamp(30px, 4.5vw, 44px)", lineHeight: 1.12, fontWeight: 700, letterSpacing: "-0.035em" }}>
              {greeting}, <span style={{ background: "linear-gradient(90deg, #ef6c00, #ff9a3c)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>{firstName}.</span>
            </h1>
            {roleLine && <p style={{ margin: "6px 0 0", fontSize: 15, fontWeight: 600, color: "var(--mp-text2)" }}>{roleLine}</p>}
            <div style={{ height: 5, width: 120, marginTop: 10, borderRadius: 5, background: "linear-gradient(90deg, #ef6c00, #ffb347)", transformOrigin: "left", animation: "mp-growx 1s cubic-bezier(.2,.7,.2,1) .6s backwards" }} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
              <span className="chip">{lateDays === 0 && monthDays.length > 0 ? "No Late Arrivals This Month" : `${lateDays} Late This Month`}</span>
              <span className="chip">{hours7}h in the Last 7 Days</span>
              <span className="chip">Avg Start {avgStart}</span>
            </div>
          </div>
        </div>
        <div className="hdr-bell" style={{ position: "relative", alignSelf: "flex-start" }}>
          <NotificationsBell items={notifications} userId={userId} />
        </div>
      </div>

      <EmployeeCheckIn
        employeeCode={session.user.employeeCode}
        firstName={firstName}
        footer={<UpcomingBirthdays items={birthdays} />}
        requests={<RequestButtons leaveOptions={balances.map((b) => ({ type: b.type, label: LEAVE_LABEL[b.type] ?? b.type, remaining: b.remaining }))} />}
      />

      {me && !me.dateOfBirth && <DobPrompt />}

      <InsightsRow d={insights} />

      {/* Calendar / Requests, with the clicked day's details beside it. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <MyPageTabs
          data={{
            todayKey,
            firstDayKey,
            days,
            special: specialDays,
            // Office / field / WFH split only means something for employees who move between them.
            showSplit: me?.workMode === "HYBRID" || me?.workMode === "FIELD",
            requests: requests.map((r) => ({ id: r.id, kind: r.kind, canCancel: r.canCancel, letter: r.letter, title: r.title, sub: r.sub, status: r.status, tone: r.tone })),
          }}
        />
      </div>

      <LeavePanel
        rings={balances.map((b) => ({ name: LEAVE_LABEL[b.type] ?? b.type, used: b.used, quota: b.quota, color: LEAVE_COLOR[b.type] ?? "var(--mp-ink)" }))}
        pendingLeave={pendingLeave ? `${fmtDateOnly(pendingLeave.startDate)}${pendingLeave.days > 1 ? `–${fmtDateOnly(pendingLeave.endDate)}` : ""} · ${LEAVE_LABEL[pendingLeave.type] ?? pendingLeave.type}` : null}
        permissionsApproved={permissions.filter((p) => p.approvalStatus === "APPROVED" && p.startTime >= monthStart).length}
        overtimePending={overtime.filter((o) => o.status === "PENDING").length}
      />
    </>
  );
}
