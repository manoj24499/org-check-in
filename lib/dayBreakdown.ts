import { prisma } from "@/lib/prisma";
import { pausedMsWithin } from "@/lib/attendanceHours";
import { loadShiftAssignments, shiftForDate } from "@/lib/shiftAssignment";
import { combineDateAndShiftEndTime } from "@/lib/shiftTime";

/**
 * Per-day extras shown next to the worked hours (admin employee calendar, My Page day details, the phone's History
 * day detail): each permission with its times, and each overtime request with the time worked past the shift end.
 * Keyed by the session's work day (the check-in row's dayKey, IST "YYYY-MM-DD"), the day its hours count on.
 */

export type DayPermission = {
  id: string;
  dayKey: string;
  /** Requested window. */
  startTime: string;
  endTime: string;
  /** Every permission pauses work whatever the decision (since 16 Dec); this is the admin's record. */
  status: "PENDING" | "APPROVED" | "REJECTED";
  /** The real pause: from the start to when work started again ("I'm back" or a location update). Null before it starts. */
  pausedFrom: string | null;
  pausedTo: string | null;
  /** Paused time so far (to now while it is still open). */
  pausedMs: number;
  /** Entered by an admin (manual entry), not asked for in the app. */
  manual: boolean;
  /** Why there is no pause yet (null when there is one): it hasn't started, it is running but no location update
   * has paused work yet, or it fell outside the work session (after check-out, before check-in). */
  notPaused: "upcoming" | "running" | "outside" | null;
};

/** Short text for a permission with no pause, shown where its paused time would be. */
export const NOT_PAUSED_LABEL = { upcoming: "Not started yet", running: "Not paused yet", outside: "Outside work time" } as const;

export type DayOvertime = {
  id: string;
  dayKey: string;
  /** When the employee said they'd finish. */
  estimatedEndAt: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  /** Summary written at check-out, if any. */
  workSummary: string | null;
  /** Worked after that day's shift end (pauses excluded); null when no shift is assigned. To now while still working. */
  overtimeMs: number | null;
};

export async function loadDayExtras(userId: string, opts: { from?: Date } = {}): Promise<{ permissions: DayPermission[]; overtime: DayOvertime[] }> {
  const sessionWhere = { userId, type: "CHECK_IN" as const, ...(opts.from ? { timestamp: { gte: opts.from } } : {}) };
  const [permissions, overtime, shiftMap] = await Promise.all([
    prisma.timedPermission.findMany({
      where: { attendance: sessionWhere },
      orderBy: { startTime: "asc" },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        approvalStatus: true,
        reviewedByName: true,
        pause: { select: { pausedAt: true, resumedAt: true } },
        attendance: { select: { dayKey: true } },
      },
    }),
    prisma.overtimeRequest.findMany({
      where: { attendance: sessionWhere },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        estimatedEndAt: true,
        reason: true,
        status: true,
        workSummary: true,
        attendance: { select: { id: true, userId: true, dayKey: true, timestamp: true, pauses: { select: { pausedAt: true, resumedAt: true } } } },
      },
    }),
    loadShiftAssignments(userId),
  ]);

  const now = new Date();
  // The check-out of each session with overtime (same user and dayKey as its check-in).
  const checkOuts = overtime.length
    ? await prisma.attendance.findMany({
        where: { userId, type: "CHECK_OUT", dayKey: { in: [...new Set(overtime.map((o) => o.attendance.dayKey))] } },
        select: { dayKey: true, timestamp: true },
      })
    : [];
  const outByDay = new Map(checkOuts.map((c) => [c.dayKey, c.timestamp]));

  return {
    permissions: permissions.map((p) => {
      const to = p.pause ? (p.pause.resumedAt ?? now) : null;
      return {
        id: p.id,
        dayKey: p.attendance.dayKey,
        startTime: p.startTime.toISOString(),
        endTime: p.endTime.toISOString(),
        status: p.approvalStatus,
        pausedFrom: p.pause?.pausedAt.toISOString() ?? null,
        pausedTo: p.pause?.resumedAt?.toISOString() ?? null,
        pausedMs: p.pause && to ? Math.max(0, to.getTime() - p.pause.pausedAt.getTime()) : 0,
        manual: Boolean(p.reviewedByName?.endsWith("(manual entry)")),
        notPaused: p.pause ? null : p.startTime > now ? "upcoming" : p.endTime > now ? "running" : "outside",
      };
    }),
    overtime: overtime.map((o) => {
      const checkIn = o.attendance.timestamp;
      const shift = shiftForDate(shiftMap, checkIn);
      const shiftEnd = shift ? combineDateAndShiftEndTime(checkIn, shift) : null;
      const end = outByDay.get(o.attendance.dayKey) ?? now;
      const overtimeMs =
        shiftEnd && end > shiftEnd ? Math.max(0, end.getTime() - shiftEnd.getTime() - pausedMsWithin(shiftEnd, end, o.attendance.pauses)) : shiftEnd ? 0 : null;
      return {
        id: o.id,
        dayKey: o.attendance.dayKey,
        estimatedEndAt: o.estimatedEndAt.toISOString(),
        reason: o.reason,
        status: o.status,
        workSummary: o.workSummary,
        overtimeMs,
      };
    }),
  };
}
