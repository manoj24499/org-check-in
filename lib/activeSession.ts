import { prisma } from "@/lib/prisma";
import { startOfISTDay } from "@/lib/istTime";
import { loadShiftAssignments, shiftForDate, isOvernightShift } from "@/lib/shiftAssignment";
import { combineDateAndShiftEndTime } from "@/lib/shiftTime";
import { istHour, WORK_DAY_ROLLOVER_HOUR } from "@/lib/meetings";

export interface ActiveCheckIn {
  id: string;
  timestamp: Date;
}

/**
 * The employee's currently active session — the CHECK_IN to hang a new
 * overtime request / timed permission / work-segment switch / field visit
 * off of, or to report status against. Shared by /api/kiosk/status,
 * /api/kiosk/scan (checkout gating), and every /api/mobile/me/* route that
 * needs "am I actively checked in right now" (this used to be a
 * hand-copied `findActiveCheckIn` in three separate route files).
 *
 * Ordinarily this is just today's IST-day check-in with no CHECK_OUT after
 * it yet. The one extension: an overnight shift (see the schema comment on
 * Shift, and isOvernightShift — endTime at or before startTime, e.g.
 * 16:00-02:00). An employee who checked in yesterday evening for one is
 * still on a legitimate open session after midnight, even though that
 * check-in's own timestamp is technically "yesterday." This only ever
 * extends the lookup back to yesterday when (a) there's no check-in yet
 * today, (b) yesterday's check-in has no CHECK_OUT after it, and (c)
 * yesterday's own assigned shift (for whichever weekday it fell on) was
 * itself overnight, or it is still before 6:00 AM IST (WORK_DAY_ROLLOVER_HOUR): work up to 6 AM belongs to
 * the previous day, so a day-shift employee doing overtime past midnight can still check out at 1 AM.
 */
export async function findActiveCheckIn(userId: string, now: Date = new Date()): Promise<ActiveCheckIn | null> {
  const today = startOfISTDay(now);

  const todaysCheckIn = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_IN", timestamp: { gte: today } },
    orderBy: { timestamp: "desc" },
    select: { id: true, timestamp: true },
  });
  if (todaysCheckIn) {
    const laterCheckOut = await prisma.attendance.findFirst({
      where: { userId, type: "CHECK_OUT", timestamp: { gt: todaysCheckIn.timestamp } },
      select: { id: true },
    });
    return laterCheckOut ? null : todaysCheckIn;
  }

  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const yesterdaysCheckIn = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_IN", timestamp: { gte: yesterday, lt: today } },
    orderBy: { timestamp: "desc" },
    select: { id: true, timestamp: true },
  });
  if (!yesterdaysCheckIn) return null;

  const laterCheckOut = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_OUT", timestamp: { gt: yesterdaysCheckIn.timestamp } },
    select: { id: true },
  });
  if (laterCheckOut) return null;

  if (istHour(now) < WORK_DAY_ROLLOVER_HOUR) return yesterdaysCheckIn;

  const shiftMap = await loadShiftAssignments(userId);
  const shiftThatDay = shiftForDate(shiftMap, yesterdaysCheckIn.timestamp);
  if (!shiftThatDay || !isOvernightShift(shiftThatDay)) return null;

  return yesterdaysCheckIn;
}

/**
 * Yesterday's overnight session that was closed after midnight (the check-out is dated today) while its shift is still
 * running, e.g. a 22:00 - 06:30 shift checked out at 00:40 (by the employee, or automatically for leaving the office).
 * Until the shift's own end, that session is still "today's" for the employee: it is what "Check in again" reopens,
 * not a fresh day. Returns null when nothing was checked in yesterday, today already has its own check-in, the
 * check-out is dated yesterday (an ordinary closed day), the shift isn't overnight, or the shift has ended.
 */
export async function findClosedOvernightSession(
  userId: string,
  now: Date = new Date(),
): Promise<{ checkIn: ActiveCheckIn; checkOut: { id: string; timestamp: Date } } | null> {
  const today = startOfISTDay(now);
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

  const todaysCheckIn = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_IN", timestamp: { gte: today } },
    select: { id: true },
  });
  if (todaysCheckIn) return null;

  const checkIn = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_IN", timestamp: { gte: yesterday, lt: today } },
    orderBy: { timestamp: "desc" },
    select: { id: true, timestamp: true },
  });
  if (!checkIn) return null;

  const checkOut = await prisma.attendance.findFirst({
    where: { userId, type: "CHECK_OUT", timestamp: { gt: checkIn.timestamp, gte: today } },
    orderBy: { timestamp: "asc" },
    select: { id: true, timestamp: true },
  });
  if (!checkOut) return null;

  const shiftMap = await loadShiftAssignments(userId);
  const shift = shiftForDate(shiftMap, checkIn.timestamp);
  if (!shift || !isOvernightShift(shift)) return null;
  const shiftEnd = combineDateAndShiftEndTime(checkIn.timestamp, shift);
  if (!shiftEnd || now.getTime() >= shiftEnd.getTime()) return null;

  return { checkIn, checkOut };
}
