import { combineDateAndShiftEndTime } from "@/lib/shiftTime";

/**
 * Rules for "I'm back" (POST /api/mobile/me/timed-permission/[id]/end), shared with GET /api/kiosk/status which
 * decides whether to offer the button.
 *
 * - Before the permission's end: work starts again at the tap.
 * - After the end, while the pause is still open (no location ping has confirmed them back, e.g. My Page was
 *   closed): a tap within PERMISSION_END_GRACE_MS of the end counts from the end time; a later tap counts from
 *   the tap.
 * - A permission that runs to or past the shift end is not ended by "I'm back" after its end: there is no shift to
 *   return to, and the location pings check the employee out at the permission's end.
 */
export const PERMISSION_END_GRACE_MS = 15 * 60_000;

/** When work starts again for a tap at `now`. */
export function permissionResumeAt(now: Date, endTime: Date): Date {
  if (now < endTime) return now;
  return now.getTime() - endTime.getTime() <= PERMISSION_END_GRACE_MS ? endTime : now;
}

/** True when the permission runs to or past that day's shift end (no shift = never). */
export function permissionRunsThroughShiftEnd(
  endTime: Date,
  checkInAt: Date,
  shift: { startTime: string; endTime: string } | null,
): boolean {
  const shiftEnd = shift ? combineDateAndShiftEndTime(checkInAt, shift) : null;
  return Boolean(shiftEnd && endTime >= shiftEnd);
}
