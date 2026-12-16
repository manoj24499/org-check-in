import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { combineISTDateAndTime, istDateKey, istTimeOfDay, parseDateOnlyKey, startOfISTDay } from "@/lib/istTime";
import { computeLateness } from "@/lib/shiftTime";
import { loadShiftAssignments, shiftForDate } from "@/lib/shiftAssignment";
import { getSettings } from "@/lib/settings";
import { logAttendanceEvent } from "@/lib/attendanceEvents";
import { WORK_DAY_ROLLOVER_HOUR } from "@/lib/meetings";

/** How far back a manual entry (or request for one) may reach — today and the previous 7 days. */
export const MANUAL_ENTRY_MAX_DAYS_BACK = 7;

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type ManualEntryTimes = { dateKey: string; checkInAt: Date; checkOutAt: Date };

/**
 * Turns an IST day ("YYYY-MM-DD") plus two "HH:mm" IST wall-clock times into
 * real instants, and checks them. `enforceWindow` is the 7-day/no-future rule:
 * applied when an entry or request is created, but not when an admin approves
 * a request that was valid when submitted.
 */
export function resolveManualEntryTimes(
  input: { date: string; checkIn: string; checkOut: string },
  opts: { enforceWindow: boolean },
): ManualEntryTimes | { error: string } {
  const day = parseDateOnlyKey(input.date);
  if (!day) return { error: "Invalid date." };
  if (!HHMM.test(input.checkIn) || !HHMM.test(input.checkOut)) return { error: "Enter valid times." };

  const checkInAt = combineISTDateAndTime(day, input.checkIn)!;
  let checkOutAt = combineISTDateAndTime(day, input.checkOut)!;
  // A check-out earlier than the check-in, before 6 AM, is the next morning (night shift or overtime past
  // midnight). Under the 6 AM rule that work still belongs to the check-in's day, so dateKey stays as given.
  if (checkOutAt <= checkInAt && Number(input.checkOut.slice(0, 2)) < WORK_DAY_ROLLOVER_HOUR) {
    checkOutAt = new Date(checkOutAt.getTime() + 86_400_000);
  }
  if (checkOutAt <= checkInAt) {
    return { error: "Check-out must be after check-in. A check-out after midnight must be before 6:00 AM." };
  }

  if (opts.enforceWindow) {
    const now = new Date();
    const todayStart = startOfISTDay(now);
    const oldestAllowed = new Date(todayStart.getTime() - MANUAL_ENTRY_MAX_DAYS_BACK * 86_400_000);
    if (startOfISTDay(day) < oldestAllowed) {
      return { error: `Manual entries can only go back ${MANUAL_ENTRY_MAX_DAYS_BACK} days.` };
    }
    if (checkOutAt > now) return { error: "Times can't be in the future." };
  }

  return { dateKey: istDateKey(day), checkInAt, checkOutAt };
}

export class ManualEntryConflictError extends Error {}

/** "HH:mm" of an instant on the IST clock, the form the request times are given in. */
export function istHHmm(d: Date): string {
  const { hours, minutes } = istTimeOfDay(d);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * What an employee-day already holds. "none": nothing recorded, so a request adds the whole day. "open": a
 * check-in with no check-out (forgot to check out), so a request adds the check-out. "closed": both exist, so a
 * request corrects the check-out time (e.g. an automatic check-out that came too early). "orphan": a check-out
 * with no check-in, which a request cannot repair.
 */
export type DayState =
  | { kind: "none" }
  | { kind: "open"; checkIn: { id: string; timestamp: Date } }
  | { kind: "closed"; checkIn: { id: string; timestamp: Date }; checkOut: { id: string; timestamp: Date; method: string } }
  | { kind: "orphan" };

export async function loadDayState(userId: string, dateKey: string): Promise<DayState> {
  const rows = await prisma.attendance.findMany({
    where: { userId, dayKey: dateKey, type: { in: ["CHECK_IN", "CHECK_OUT"] } },
    select: { id: true, type: true, timestamp: true, method: true },
  });
  const checkIn = rows.find((r) => r.type === "CHECK_IN");
  const checkOut = rows.find((r) => r.type === "CHECK_OUT");
  if (!checkIn && !checkOut) return { kind: "none" };
  if (!checkIn) return { kind: "orphan" };
  if (!checkOut) return { kind: "open", checkIn: { id: checkIn.id, timestamp: checkIn.timestamp } };
  return {
    kind: "closed",
    checkIn: { id: checkIn.id, timestamp: checkIn.timestamp },
    checkOut: { id: checkOut.id, timestamp: checkOut.timestamp, method: checkOut.method },
  };
}

/**
 * Approves a request for a day that already has attendance: adds the missing check-out ("open") or moves the
 * existing one ("closed"), stamped MANUAL with the reason and the approver. Open pauses and work segments of the
 * session are closed at that time, as a real check-out would.
 */
export async function fixDayCheckOut(params: {
  userId: string;
  organizationId: string;
  state: Extract<DayState, { kind: "open" | "closed" }>;
  dateKey: string;
  checkOutAt: Date;
  reason: string;
  approvedByName: string;
}) {
  const { userId, organizationId, state, dateKey, checkOutAt, reason, approvedByName } = params;
  if (checkOutAt <= state.checkIn.timestamp) {
    throw new ManualEntryConflictError("The requested check-out is not after the check-in recorded for that day.");
  }
  const stamp = { method: "MANUAL" as const, manualReason: reason, manualApprovedByName: approvedByName };
  const previous = state.kind === "closed" ? state.checkOut : null;
  try {
    await prisma.$transaction(async (tx) => {
      if (state.kind === "closed") {
        await tx.attendance.update({ where: { id: state.checkOut.id }, data: { ...stamp, timestamp: checkOutAt } });
      } else {
        await tx.attendance.create({ data: { userId, type: "CHECK_OUT", dayKey: dateKey, timestamp: checkOutAt, ...stamp } });
      }
      await tx.attendancePause.updateMany({ where: { attendanceId: state.checkIn.id, resumedAt: null }, data: { resumedAt: checkOutAt } });
      await tx.workSegment.updateMany({ where: { attendanceId: state.checkIn.id, endedAt: null }, data: { endedAt: checkOutAt } });
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ManualEntryConflictError("That day was just updated. Refresh and try again.");
    }
    throw err;
  }
  void logAttendanceEvent({
    userId,
    organizationId,
    attendanceId: state.checkIn.id,
    kind: "MANUAL_ENTRY",
    actor: "ADMIN",
    summary: previous
      ? `Check-out corrected by ${approvedByName}: ${previous.timestamp.toISOString()} (${previous.method}) changed to ${checkOutAt.toISOString()}. Reason given: ${reason}`
      : `Missing check-out added by ${approvedByName}: ${checkOutAt.toISOString()}. Reason given: ${reason}`,
    detail: { approvedBy: approvedByName, reason, dateKey, checkOutAt: checkOutAt.toISOString(), previousCheckOutAt: previous?.timestamp.toISOString() ?? null },
  });
}

/**
 * Creates the CHECK_IN and CHECK_OUT rows (method MANUAL) for one employee-day,
 * atomically. Throws ManualEntryConflictError if that day already has either —
 * the (userId, type, dayKey) unique constraint is the real guard, so this is
 * race-safe. Lateness is computed against that day's shift, exactly as a real
 * punch would be. A FIELD or HYBRID employee also gets a closed OFFICE
 * WorkSegment so their segment timeline isn't left empty (for HYBRID the whole
 * manual day then counts as office time, none of it as transit).
 */
export async function createManualAttendance(params: {
  userId: string;
  organizationId: string;
  times: ManualEntryTimes;
  reason: string;
  approvedByName: string;
}) {
  const { userId, organizationId, times, reason, approvedByName } = params;
  const [user, settings, shiftMap] = await Promise.all([
    prisma.user.findFirst({ where: { id: userId, organizationId, role: "EMPLOYEE" } }),
    getSettings(organizationId),
    loadShiftAssignments(userId),
  ]);
  if (!user) throw new Error("Employee not found.");

  const lateness = computeLateness(
    { workMode: user.workMode, shift: shiftForDate(shiftMap, times.checkInAt) },
    times.checkInAt,
    settings.lateThresholdMinutes,
  );

  const base = { userId, method: "MANUAL" as const, dayKey: times.dateKey, manualReason: reason, manualApprovedByName: approvedByName };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const checkIn = await tx.attendance.create({
        data: {
          ...base,
          type: "CHECK_IN",
          timestamp: times.checkInAt,
          lateMinutes: lateness.lateMinutes,
          leaveType: lateness.leaveType,
          ...(user.workMode === "FIELD" || user.workMode === "HYBRID" ? { checkInMode: "OFFICE" as const } : {}),
        },
      });
      const checkOut = await tx.attendance.create({
        data: { ...base, type: "CHECK_OUT", timestamp: times.checkOutAt },
      });
      if (user.workMode === "FIELD" || user.workMode === "HYBRID") {
        await tx.workSegment.create({
          data: {
            attendanceId: checkIn.id,
            mode: "OFFICE",
            startedAt: times.checkInAt,
            endedAt: times.checkOutAt,
            startMethod: "MANUAL",
          },
        });
      }
      return { checkIn, checkOut };
    });
    void logAttendanceEvent({
      userId,
      organizationId,
      attendanceId: result.checkIn.id,
      kind: "MANUAL_ENTRY",
      actor: "ADMIN",
      summary: `Day entered by hand by ${approvedByName}: check-in ${times.checkInAt.toISOString()}, check-out ${times.checkOutAt.toISOString()}. Reason given: ${reason}`,
      detail: {
        approvedBy: approvedByName,
        reason,
        checkInAt: times.checkInAt.toISOString(),
        checkOutAt: times.checkOutAt.toISOString(),
        dateKey: times.dateKey,
      },
    });
    return result;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new ManualEntryConflictError(
        "That day already has a check-in or check-out recorded. Fix its times with the pencil on the calendar, or choose \"Permission only\" to add a permission to it.",
      );
    }
    throw err;
  }
}

/**
 * A permission the admin enters by hand (Add manual entry → permission): for a permission the employee took but
 * didn't apply for in the app, or one that needs correcting. Saved as an APPROVED TimedPermission with a closed
 * pause, so it counts exactly like one taken in the app (not worked; overlapping away pauses count once).
 *
 * Times are "HH:mm" IST on the work day `dateKey`; a time before 06:00 that is earlier than the check-in is the next
 * morning (the 6 AM rule). The window must lie inside the session (check-in to check-out, or to now while still
 * checked in) and must not overlap another permission of that session.
 */
export function resolveManualPermissionWindow(
  dateKey: string,
  from: string,
  to: string,
  session: { checkInAt: Date; checkOutAt: Date | null },
): { startAt: Date; endAt: Date } | { error: string } {
  const day = parseDateOnlyKey(dateKey);
  if (!day || !HHMM.test(from) || !HHMM.test(to)) return { error: "Enter valid permission times." };
  const place = (hhmm: string) => {
    let at = combineISTDateAndTime(day, hhmm)!;
    if (at < session.checkInAt && Number(hhmm.slice(0, 2)) < WORK_DAY_ROLLOVER_HOUR) at = new Date(at.getTime() + 86_400_000);
    return at;
  };
  const startAt = place(from);
  let endAt = place(to);
  if (endAt <= startAt && Number(to.slice(0, 2)) < WORK_DAY_ROLLOVER_HOUR) endAt = new Date(endAt.getTime() + 86_400_000);
  if (endAt <= startAt) return { error: "Permission end must be after its start." };
  const sessionEnd = session.checkOutAt ?? new Date();
  if (startAt < session.checkInAt || endAt > sessionEnd) {
    return {
      error: session.checkOutAt
        ? `The permission must be between the check-in (${istHHmm(session.checkInAt)}) and the check-out (${istHHmm(session.checkOutAt)}).`
        : `The permission must be after the check-in (${istHHmm(session.checkInAt)}) and not in the future.`,
    };
  }
  return { startAt, endAt };
}

export async function addManualPermission(params: {
  userId: string;
  organizationId: string;
  dateKey: string;
  from: string;
  to: string;
  reason: string;
  approvedByName: string;
}) {
  const { userId, organizationId, dateKey, from, to, reason, approvedByName } = params;
  const rows = await prisma.attendance.findMany({
    where: { userId, dayKey: dateKey, type: { in: ["CHECK_IN", "CHECK_OUT"] } },
    select: { id: true, type: true, timestamp: true },
  });
  const checkIn = rows.find((r) => r.type === "CHECK_IN");
  const checkOut = rows.find((r) => r.type === "CHECK_OUT") ?? null;
  if (!checkIn) throw new ManualEntryConflictError("That day has no check-in, so there is no work time to add a permission to. Add the whole day instead.");

  const window = resolveManualPermissionWindow(dateKey, from, to, { checkInAt: checkIn.timestamp, checkOutAt: checkOut?.timestamp ?? null });
  if ("error" in window) throw new ManualEntryConflictError(window.error);

  const overlapping = await prisma.timedPermission.findFirst({
    where: { attendanceId: checkIn.id, startTime: { lt: window.endAt }, endTime: { gt: window.startAt } },
    select: { startTime: true, endTime: true },
  });
  if (overlapping) {
    throw new ManualEntryConflictError(
      `That overlaps a permission already recorded (${istHHmm(overlapping.startTime)}–${istHHmm(overlapping.endTime)}).`,
    );
  }

  const now = new Date();
  const permission = await prisma.$transaction(async (tx) => {
    const p = await tx.timedPermission.create({
      data: {
        attendanceId: checkIn.id,
        startTime: window.startAt,
        endTime: window.endAt,
        approvalStatus: "APPROVED",
        reviewedAt: now,
        reviewedByName: `${approvedByName} (manual entry)`,
      },
    });
    await tx.attendancePause.create({
      data: { attendanceId: checkIn.id, pausedAt: window.startAt, resumedAt: window.endAt, timedPermissionId: p.id },
    });
    return p;
  });
  void logAttendanceEvent({
    userId,
    organizationId,
    attendanceId: checkIn.id,
    kind: "MANUAL_ENTRY",
    actor: "ADMIN",
    summary: `Permission entered by hand by ${approvedByName}: ${window.startAt.toISOString()} to ${window.endAt.toISOString()}. Reason given: ${reason}`,
    detail: { approvedBy: approvedByName, reason, dateKey, permissionId: permission.id, startAt: window.startAt.toISOString(), endAt: window.endAt.toISOString() },
  });
  return permission;
}
