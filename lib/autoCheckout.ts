import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAttendanceEvent } from "@/lib/attendanceEvents";
import { sendPushNotification } from "@/lib/pushNotifications";
import { istDateKey, istTimeOfDay } from "@/lib/istTime";
import { combineDateAndShiftEndTime } from "@/lib/shiftTime";
import { computeTotalDistanceMeters } from "@/lib/locationClustering";
import { extendForMeetings } from "@/lib/meetings";
import { backfillPermissionPauses } from "@/lib/permissionBackfill";

/** How long after the shift ends a still-checked-in employee gets the "please check out" push. */
export const AUTO_CHECKOUT_WARN_AFTER_MS = 10 * 60 * 1000;
/** How long after that push, with no response, they are checked out automatically. */
export const AUTO_CHECKOUT_GRACE_MS = 5 * 60 * 1000;

/** An OFFICE employee is checked out once they have been outside the office area this long without a break. */
export const LEFT_OFFICE_CHECKOUT_AFTER_MS = 20 * 60 * 1000;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * An OFFICE employee left the office area with no permission for it and stayed away LEFT_OFFICE_CHECKOUT_AFTER_MS: check them out, at
 * the time they left (the first reading outside), so the time away is not counted as work. They can check in again once they
 * are back, which records the gap as a break (see the "Check in again" flow in /api/kiosk/scan). Returns false when
 * the day's check-out slot was already taken. Never throws.
 */
export async function checkOutForLeavingOffice(c: { id: string; userId: string; timestamp: Date }, at: Date): Promise<boolean> {
  try {
    await prisma.$transaction([
      prisma.attendance.create({
        data: { userId: c.userId, type: "CHECK_OUT", method: "AUTO", timestamp: at, dayKey: istDateKey(c.timestamp) },
      }),
      prisma.attendancePause.updateMany({ where: { attendanceId: c.id, resumedAt: null }, data: { resumedAt: at } }),
      prisma.attendance.update({ where: { id: c.id }, data: { pauseWarningAt: null } }),
      prisma.workSegment.updateMany({ where: { attendanceId: c.id, endedAt: null }, data: { endedAt: at } }),
      prisma.overtimeRequest.updateMany({ where: { attendanceId: c.id, submittedAt: null }, data: { submittedAt: at } }),
    ]);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
    console.error("[checkOutForLeavingOffice] failed:", err instanceof Error ? err.message : err);
    return false;
  }
  void logAttendanceEvent({
    userId: c.userId,
    attendanceId: c.id,
    kind: "AUTO_CHECKOUT",
    actor: "SYSTEM",
    summary: `Checked out automatically at ${formatIstTime(at)}: the employee had been outside the office area for ${Math.round(LEFT_OFFICE_CHECKOUT_AFTER_MS / 60000)} minutes with no permission. The check-out is recorded at the moment they left. They can check in again when they are back.`,
    detail: { trigger: "LEFT_AREA", recordedAt: at.toISOString(), checkInAt: c.timestamp.toISOString() },
  });
  await sendPushNotification(
    c.userId,
    "You were checked out",
    "You were away from the office area for 20 minutes without a permission, so you were checked out. Check in again when you are back at the office.",
  );
  return true;
}

export type AutoCheckoutDecision = "wait" | "warn" | "checkout";

/**
 * What to do with one open session right now. `target` is when the employee was
 * expected to be done (shift end, or the end time of an active overtime request).
 * The warning always comes first, even if the scheduler was down and the deadline
 * has long passed, and a warning sent for an earlier target does not count.
 */
export function decideAutoCheckout(input: {
  now: Date;
  target: Date;
  checkInAt: Date;
  warnedAt: Date | null;
}): AutoCheckoutDecision {
  const { now, target, checkInAt, warnedAt } = input;
  // Checked in at or after the shift end (a late or out-of-hours start): there is
  // no shift end to count from, so leave it to the employee or the admin.
  if (checkInAt >= target) return "wait";
  const warnDue = target.getTime() + AUTO_CHECKOUT_WARN_AFTER_MS;
  if (now.getTime() < warnDue) return "wait";
  const warnedForThisTarget = warnedAt && warnedAt.getTime() >= warnDue;
  if (!warnedForThisTarget) return "warn";
  return now.getTime() - warnedAt.getTime() >= AUTO_CHECKOUT_GRACE_MS ? "checkout" : "wait";
}

function formatIstTime(instant: Date): string {
  const { hours, minutes } = istTimeOfDay(instant);
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/**
 * End odometer for a worker who never entered one: the start km plus the GPS distance
 * travelled between check-in and the check-out time, leaving out time spent in Office
 * mode (indoor GPS wobble is not travel). Null when there is no usable track, so no
 * reading is invented.
 */
async function estimateEndKm(attendanceId: string, userId: string, startKm: number, from: Date, to: Date): Promise<number | null> {
  const [pings, segments] = await Promise.all([
    prisma.locationPing.findMany({
      where: { userId, timestamp: { gte: from, lte: to } },
      orderBy: { timestamp: "asc" },
      select: { latitude: true, longitude: true, timestamp: true, accuracy: true },
    }),
    prisma.workSegment.findMany({
      where: { attendanceId, mode: "OFFICE" },
      select: { startedAt: true, endedAt: true },
    }),
  ]);
  const inOffice = (t: Date) => segments.some((s) => t >= s.startedAt && (!s.endedAt || t < s.endedAt));
  const fieldPings = pings.filter((p) => !inOffice(p.timestamp));
  if (fieldPings.length < 2) return null;
  const km = computeTotalDistanceMeters(fieldPings) / 1000;
  return Math.round((startKm + km) * 10) / 10;
}

/**
 * Run by the 5-minute scheduler. For every employee who is still checked in after their
 * shift ended: 10 minutes after the shift end send a push asking them to check out, and
 * if they still have not 5 minutes later, check them out automatically. Only employees
 * with a shift assigned for that day are considered (an active overtime request moves
 * the end to its own end time), and nobody is touched while on an approved permission.
 * The check-out is recorded at the shift end, so working hours stop where the shift did.
 * A field worker who entered a start km gets an end km worked out for them (start plus the
 * GPS distance travelled in Field mode), flagged as an estimate, so the reimbursement can
 * still be calculated.
 */
export async function runAutoCheckout(
  now = new Date(),
  organizationId?: string,
): Promise<{ checked: number; warned: number; checkedOut: number }> {
  const since = new Date(now.getTime() - 36 * 3600 * 1000);
  const open = await prisma.attendance.findMany({
    where: {
      type: "CHECK_IN",
      timestamp: { gte: since },
      user: { active: true, role: "EMPLOYEE", organization: { status: "ACTIVE" }, ...(organizationId ? { organizationId } : {}) },
    },
    select: {
      id: true,
      userId: true,
      timestamp: true,
      odometerKm: true,
      autoCheckoutWarnedAt: true,
      pauses: { where: { resumedAt: null, timedPermissionId: { not: null } }, select: { id: true } },
    },
  });
  if (open.length === 0) return { checked: 0, warned: 0, checkedOut: 0 };

  const userIds = [...new Set(open.map((c) => c.userId))];
  const [checkOuts, assignments, overtime, meetings] = await Promise.all([
    prisma.attendance.groupBy({
      by: ["userId"],
      _max: { timestamp: true },
      where: { type: "CHECK_OUT", userId: { in: userIds }, timestamp: { gte: since } },
    }),
    prisma.shiftAssignment.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, weekday: true, shift: { select: { name: true, startTime: true, endTime: true } } },
    }),
    prisma.overtimeRequest.findMany({
      where: { attendanceId: { in: open.map((c) => c.id) }, submittedAt: null },
      orderBy: { createdAt: "desc" },
      select: { attendanceId: true, estimatedEndAt: true },
    }),
    // Declared meetings: the employee is not checked out (or nagged to) while one is running at, or about to
    // start right after, the end of their shift.
    prisma.meeting.findMany({
      where: { userId: { in: userIds }, endAt: { gte: since }, status: { not: "REJECTED" } },
      orderBy: { startAt: "asc" },
      select: { userId: true, startAt: true, endAt: true },
    }),
  ]);
  const meetingsByUser = new Map<string, { startAt: Date; endAt: Date }[]>();
  for (const m of meetings) {
    const list = meetingsByUser.get(m.userId);
    if (list) list.push(m);
    else meetingsByUser.set(m.userId, [m]);
  }
  const outAt = new Map(checkOuts.map((o) => [o.userId, o._max.timestamp]));
  const shiftByUserDay = new Map(assignments.map((a) => [`${a.userId}:${a.weekday}`, a.shift]));
  const overtimeEnd = new Map<string, Date>();
  for (const o of overtime) if (!overtimeEnd.has(o.attendanceId)) overtimeEnd.set(o.attendanceId, o.estimatedEndAt);

  let warned = 0;
  let checkedOut = 0;
  for (const c of open) {
    const out = outAt.get(c.userId);
    if (out && out > c.timestamp) continue; // already checked out
    if (c.pauses.length > 0) continue; // on an approved permission

    // Weekday of the check-in in IST (ShiftAssignment.weekday: 0 = Sunday).
    const weekday = new Date(c.timestamp.getTime() + IST_OFFSET_MS).getUTCDay();
    const shift = shiftByUserDay.get(`${c.userId}:${weekday}`) ?? null;
    const baseTarget = overtimeEnd.get(c.id) ?? (shift ? combineDateAndShiftEndTime(c.timestamp, shift) : null);
    if (!baseTarget) continue; // no shift entered for that day: nothing to count from
    const target = extendForMeetings(baseTarget, meetingsByUser.get(c.userId) ?? []);

    const decision = decideAutoCheckout({ now, target, checkInAt: c.timestamp, warnedAt: c.autoCheckoutWarnedAt });
    if (decision === "wait") continue;

    if (decision === "warn") {
      // Claim the warning first so two overlapping runs cannot both send it.
      const claimed = await prisma.attendance.updateMany({
        where: { id: c.id, autoCheckoutWarnedAt: c.autoCheckoutWarnedAt },
        data: { autoCheckoutWarnedAt: now },
      });
      if (claimed.count === 0) continue;
      void logAttendanceEvent({
        userId: c.userId,
        attendanceId: c.id,
        kind: "AUTO_CHECKOUT_WARNING",
        actor: "SYSTEM",
        summary: `Still checked in ${Math.round(AUTO_CHECKOUT_WARN_AFTER_MS / 60000)} minutes after the ${
          overtimeEnd.has(c.id) ? "overtime end" : "shift end"
        } (${formatIstTime(target)}): warned that an automatic check-out follows in ${Math.round(AUTO_CHECKOUT_GRACE_MS / 60000)} minutes.`,
        detail: {
          target: target.toISOString(),
          checkInAt: c.timestamp.toISOString(),
          ranAt: now.toISOString(),
          shiftName: shift?.name ?? null,
          shiftStart: shift?.startTime ?? null,
          shiftEnd: shift?.endTime ?? null,
          trigger: overtimeEnd.has(c.id) ? "OVERTIME_END" : "SHIFT_END",
        },
      });
      await sendPushNotification(
        c.userId,
        "Your shift has ended",
        "You are still checked in. Please check out now, or you will be checked out automatically in 5 minutes.",
      );
      warned++;
      continue;
    }

    const endKm = c.odometerKm != null ? await estimateEndKm(c.id, c.userId, c.odometerKm, c.timestamp, target) : null;

    let createdOut: { id: string } | undefined;
    try {
      [createdOut] = await prisma.$transaction([
        prisma.attendance.create({
          data: {
            userId: c.userId,
            type: "CHECK_OUT",
            method: "AUTO",
            timestamp: target,
            // The session's own day: an overnight shift's end (e.g. 12:30 AM) is on the next date, and keying it
            // there would take that day's check-out slot.
            dayKey: istDateKey(c.timestamp),
            ...(endKm != null ? { odometerKm: endKm, odometerEstimated: true } : {}),
          },
        }),
        prisma.attendancePause.updateMany({ where: { attendanceId: c.id, resumedAt: null }, data: { resumedAt: target } }),
        prisma.attendance.update({ where: { id: c.id }, data: { pauseWarningAt: null } }),
        prisma.workSegment.updateMany({ where: { attendanceId: c.id, endedAt: null }, data: { endedAt: target } }),
        prisma.overtimeRequest.updateMany({
          where: { attendanceId: c.id, submittedAt: null },
          data: { submittedAt: target },
        }),
      ]);
    } catch (err) {
      // Something already holds this day's check-out slot (a manual check-out that
      // raced this run, or older data): leave the record as it is.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
    checkedOut++;
    await backfillPermissionPauses({ attendanceId: c.id });
    const byOvertime = overtimeEnd.has(c.id);
    void logAttendanceEvent({
      userId: c.userId,
      attendanceId: c.id,
      kind: "AUTO_CHECKOUT",
      actor: "SYSTEM",
      summary: `Checked out automatically by the system at ${formatIstTime(target)}: the ${
        byOvertime ? "approved overtime end time" : "assigned shift end"
      } passed, the employee was still checked in${
        c.autoCheckoutWarnedAt ? ` after the ${formatIstTime(c.autoCheckoutWarnedAt)} warning` : ""
      }, and did not check out. The check-out is recorded at ${formatIstTime(target)}, not at the time the system acted (${formatIstTime(now)}).`,
      detail: {
        trigger: byOvertime ? "OVERTIME_END" : "SHIFT_END",
        recordedAt: target.toISOString(),
        ranAt: now.toISOString(),
        checkInAt: c.timestamp.toISOString(),
        shiftName: shift?.name ?? null,
        shiftStart: shift?.startTime ?? null,
        shiftEnd: shift?.endTime ?? null,
        target: target.toISOString(),
        warnedAt: c.autoCheckoutWarnedAt ? c.autoCheckoutWarnedAt.toISOString() : null,
        checkOutId: createdOut?.id ?? null,
      },
    });
    await sendPushNotification(
      c.userId,
      "You were checked out automatically",
      `Your shift ended at ${formatIstTime(target)}, so your check-out was recorded then.${endKm != null ? " Your end km was worked out from your tracked distance." : ""} Tell your admin if this is wrong.`,
    );
  }
  return { checked: open.length, warned, checkedOut };
}
