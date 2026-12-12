import { prisma } from "@/lib/prisma";
import { combineDateAndShiftEndTime, combineDateAndShiftTime } from "@/lib/shiftTime";

/** A meeting that starts within this long after the shift/overtime end still counts as the same stretch of work. */
export const MEETING_JOIN_GAP_MS = 30 * 60 * 1000;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Weekday of an instant in IST (0 = Sunday), the convention ShiftAssignment.weekday uses. */
export function istWeekday(instant: Date): number {
  return new Date(instant.getTime() + IST_OFFSET_MS).getUTCDay();
}

type Span = { startAt: Date; endAt: Date };

/**
 * Pushes an end-of-work time out past any declared meeting that is running at it or starts shortly after it
 * (within MEETING_JOIN_GAP_MS), chaining through back-to-back meetings. Used so the "shift ending soon" push and
 * the automatic check-out wait for the meeting instead of cutting into it. Returns `target` itself when there is
 * no such meeting.
 */
export function extendForMeetings(target: Date, meetings: Span[]): Date {
  let t = target;
  for (let guard = 0; guard < meetings.length + 1; guard++) {
    const next = meetings.find((m) => m.endAt > t && m.startAt.getTime() <= t.getTime() + MEETING_JOIN_GAP_MS);
    if (!next) break;
    t = next.endAt;
  }
  return t;
}

/** Same, loading the one employee's meetings around `target` itself. */
export async function extendTargetForMeetings(userId: string, target: Date): Promise<Date> {
  const meetings = await prisma.meeting.findMany({
    where: { userId, status: { not: "REJECTED" }, endAt: { gt: target }, startAt: { lte: new Date(target.getTime() + 12 * 3600 * 1000) } },
    orderBy: { startAt: "asc" },
    select: { startAt: true, endAt: true },
  });
  return extendForMeetings(target, meetings);
}

/**
 * Whether a meeting sits entirely inside the employee's shift on its day. Those are refused: during shift hours
 * the employee is already on the clock, so there is nothing to declare. A meeting that only partly overlaps the
 * shift still counts as one outside it. No shift that day means nothing to be "inside" of.
 */
export function isInsideShift(
  start: Date,
  end: Date,
  shift: { startTime: string; endTime: string } | null,
): boolean {
  if (!shift) return false;
  const shiftStart = combineDateAndShiftTime(start, shift.startTime);
  const shiftEnd = combineDateAndShiftEndTime(start, shift);
  if (!shiftStart || !shiftEnd) return false;
  return start >= shiftStart && end <= shiftEnd;
}

/**
 * Work done between midnight and this hour (IST) belongs to the previous day: overtime or a meeting that runs
 * past midnight still counts on the day the work started (e.g. a 3 PM - 12 AM shift with a 1 - 2 AM meeting
 * counts that hour on the shift's own day).
 */
export const WORK_DAY_ROLLOVER_HOUR = 6;

/** IST "YYYY-MM-DD" a meeting's time counts on: its start date, or the day before if it starts before 6:00 AM. */
export function workDayKey(startAt: Date): string {
  const shifted = new Date(startAt.getTime() + IST_OFFSET_MS - WORK_DAY_ROLLOVER_HOUR * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** Hour of day (0-23) of an instant in IST. */
export function istHour(instant: Date): number {
  return new Date(instant.getTime() + IST_OFFSET_MS).getUTCHours();
}

/** The part of a meeting not already covered by a check-in session, so the same time is never counted twice. */
export function meetingCreditMs(meeting: Span, sessions: Span[]): number {
  const start = meeting.startAt.getTime();
  const end = meeting.endAt.getTime();
  // Clip each session to the meeting, then merge overlaps so no stretch is subtracted twice.
  const clipped = sessions
    .map((s) => [Math.max(start, s.startAt.getTime()), Math.min(end, s.endAt.getTime())] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let covered = 0;
  let curA = -1;
  let curB = -1;
  for (const [a, b] of clipped) {
    if (a > curB) {
      if (curB > curA) covered += curB - curA;
      curA = a;
      curB = b;
    } else if (b > curB) {
      curB = b;
    }
  }
  if (curB > curA) covered += curB - curA;
  return Math.max(0, end - start - covered);
}

export type MeetingCredit = {
  id: string;
  userId: string;
  title: string;
  startAt: Date;
  endAt: Date;
  /** IST "YYYY-MM-DD" the time counts on (see workDayKey). */
  dayKey: string;
  /** Milliseconds added to that day's worked hours. */
  creditMs: number;
};

/**
 * Approved meetings with the time each adds to its work day, for one employee or a whole organization. Each
 * meeting is checked against that employee's check-in sessions (check-in to the next check-out, or to now if
 * still open) so time they were already checked in for is not added again.
 */
export async function loadMeetingCredits(filter: {
  userId?: string;
  organizationId?: string;
  from?: Date;
  to?: Date;
}): Promise<MeetingCredit[]> {
  const meetings = await prisma.meeting.findMany({
    where: {
      status: "APPROVED",
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.organizationId ? { user: { organizationId: filter.organizationId } } : {}),
      ...(filter.from || filter.to
        ? { startAt: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) } }
        : {}),
    },
    orderBy: { startAt: "asc" },
    select: { id: true, userId: true, title: true, startAt: true, endAt: true },
  });
  if (meetings.length === 0) return [];

  const DAY = 24 * 3600 * 1000;
  const earliest = new Date(meetings[0].startAt.getTime() - DAY);
  const latest = new Date(Math.max(...meetings.map((m) => m.endAt.getTime())));
  const userIds = [...new Set(meetings.map((m) => m.userId))];
  const records = await prisma.attendance.findMany({
    where: { userId: { in: userIds }, timestamp: { gte: earliest, lte: latest } },
    orderBy: { timestamp: "asc" },
    select: { userId: true, type: true, timestamp: true },
  });

  const now = new Date();
  const sessionsByUser = new Map<string, Span[]>();
  const openByUser = new Map<string, Date>();
  for (const r of records) {
    const list = sessionsByUser.get(r.userId) ?? [];
    sessionsByUser.set(r.userId, list);
    const open = openByUser.get(r.userId);
    if (r.type === "CHECK_IN") {
      if (open) list.push({ startAt: open, endAt: r.timestamp });
      openByUser.set(r.userId, r.timestamp);
    } else if (open) {
      list.push({ startAt: open, endAt: r.timestamp });
      openByUser.delete(r.userId);
    }
  }
  for (const [userId, open] of openByUser) {
    const list = sessionsByUser.get(userId) ?? [];
    list.push({ startAt: open, endAt: now });
    sessionsByUser.set(userId, list);
  }

  return meetings.map((m) => ({
    ...m,
    dayKey: workDayKey(m.startAt),
    creditMs: meetingCreditMs(m, sessionsByUser.get(m.userId) ?? []),
  }));
}
