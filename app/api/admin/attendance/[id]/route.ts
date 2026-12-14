import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { computeLateness } from "@/lib/shiftTime";
import { loadShiftAssignments, shiftForDate } from "@/lib/shiftAssignment";
import { getSettings } from "@/lib/settings";
import { combineISTDateAndTime, istHHmmOrNull, parseDateOnlyKey, startOfISTDay } from "@/lib/istTime";
import { WORK_DAY_ROLLOVER_HOUR } from "@/lib/meetings";

// `time` is the new IST wall-clock "HH:mm". `timestamp` (an ISO instant) is still accepted from older pages.
const bodySchema = z.union([z.object({ time: z.string() }), z.object({ timestamp: z.string() })]);

/**
 * Admin correction of a single attendance record's timestamp — for fixing a
 * stale-checkin auto-checkout's estimate (see /api/kiosk/scan's
 * autoCloseStaleCheckIns), a kiosk misfire, or any other wrong time. Only
 * the time-of-day can move, on the record's own work day (its dayKey), so a
 * record never moves to a different day. A check-in stays on that date. A
 * check-out may run past midnight until 6 AM the next morning (the 6 AM
 * rule, lib/meetings.ts): a time before 06:00 that is not after the check-in
 * is taken as the next morning.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const json = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const record = await prisma.attendance.findFirst({
    where: { id, user: { organizationId: admin.organizationId } },
    select: { userId: true, type: true, timestamp: true, dayKey: true },
  });
  if (!record) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const hhmm = "time" in parsed.data ? parsed.data.time : istHHmmOrNull(new Date(parsed.data.timestamp));
  const workDay = parseDateOnlyKey(record.dayKey) ?? startOfISTDay(record.timestamp);
  const sameDay = hhmm ? combineISTDateAndTime(workDay, hhmm) : null;
  if (!hhmm || !sameDay) {
    return NextResponse.json({ error: "Enter a valid time." }, { status: 400 });
  }

  // The paired record of the same work day (one check-in plus one check-out per dayKey, a unique constraint).
  const pairedType = record.type === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
  const paired = await prisma.attendance.findFirst({
    where: { userId: record.userId, type: pairedType, dayKey: record.dayKey },
    select: { id: true, timestamp: true },
  });

  let newTimestamp = sameDay;
  if (record.type === "CHECK_OUT" && Number(hhmm.slice(0, 2)) < WORK_DAY_ROLLOVER_HOUR) {
    // Past midnight: next morning when it would otherwise not follow the check-in, or, with no check-in to
    // compare against, when the current check-out is already on the next morning.
    const nextMorning = new Date(sameDay.getTime() + 86_400_000);
    const workDayEnd = startOfISTDay(workDay).getTime() + 86_400_000;
    if (paired ? sameDay <= paired.timestamp : record.timestamp.getTime() >= workDayEnd) newTimestamp = nextMorning;
  }

  if (record.type === "CHECK_IN" && paired && newTimestamp >= paired.timestamp) {
    return NextResponse.json({ error: "Check-in must be before check-out." }, { status: 400 });
  }
  if (record.type === "CHECK_OUT" && paired && newTimestamp <= paired.timestamp) {
    return NextResponse.json(
      { error: "Check-out must be after check-in. A check-out after midnight must be before 6:00 AM." },
      { status: 400 },
    );
  }

  const oldTimestamp = record.timestamp;

  if (record.type === "CHECK_IN") {
    const [user, settings] = await Promise.all([
      prisma.user.findUnique({ where: { id: record.userId } }),
      getSettings(admin.organizationId),
    ]);
    // Resolved for the *new* timestamp's weekday (same calendar day as
    // before per the check above, so same weekday too — this is just the
    // correct, general lookup rather than assuming one fixed shift).
    const lateness = user
      ? computeLateness(
          { workMode: user.workMode, shift: shiftForDate(await loadShiftAssignments(user.id), newTimestamp) },
          newTimestamp,
          settings.lateThresholdMinutes,
        )
      : { lateMinutes: null, leaveType: "NONE" as const };

    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.attendance.update({
        where: { id },
        data: { timestamp: newTimestamp, lateMinutes: lateness.lateMinutes, leaveType: lateness.leaveType },
      });
      // The very first WorkSegment (see /api/kiosk/scan) was stamped with
      // the check-in's own timestamp — keep it in step so there's no
      // phantom gap/overlap between "officially checked in" and "work
      // started". Only the one still pinned to the old value; anything a
      // later auto/manual switch already moved past is left alone.
      await tx.workSegment.updateMany({
        where: { attendanceId: id, startMethod: "CHECKIN", startedAt: oldTimestamp },
        data: { startedAt: newTimestamp },
      });
      return result;
    });

    return NextResponse.json({
      id: updated.id,
      type: updated.type,
      timestamp: updated.timestamp.toISOString(),
      lateMinutes: updated.lateMinutes,
      leaveType: updated.leaveType,
    });
  }

  // CHECK_OUT: also shift any pause/segment that was closed exactly at the
  // *old* checkout time (see /api/kiosk/scan's checkout-closing transaction
  // and autoCloseStaleCheckIns) so they still end at the new checkout
  // instead of being stranded at the old, now-wrong time.
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.attendance.update({ where: { id }, data: { timestamp: newTimestamp } });
    if (paired) {
      await tx.attendancePause.updateMany({
        where: { attendanceId: paired.id, resumedAt: oldTimestamp },
        data: { resumedAt: newTimestamp },
      });
      await tx.workSegment.updateMany({
        where: { attendanceId: paired.id, endedAt: oldTimestamp },
        data: { endedAt: newTimestamp },
      });
    }
    return result;
  });

  return NextResponse.json({
    id: updated.id,
    type: updated.type,
    timestamp: updated.timestamp.toISOString(),
    lateMinutes: updated.lateMinutes,
    leaveType: updated.leaveType,
  });
}
