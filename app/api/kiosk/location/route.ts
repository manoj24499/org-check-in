import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getClientIp, isRateLimited } from "@/lib/rateLimit";
import { haversineDistanceMeters } from "@/lib/geofence";
import { resolveGeofenceTarget, resolveOfficeLocationTarget, type GeofenceTarget } from "@/lib/geofenceTarget";
import type { CheckInMode } from "@prisma/client";
import { sendPushNotification } from "@/lib/pushNotifications";
import { combineDateAndShiftEndTime } from "@/lib/shiftTime";
import { extendTargetForMeetings } from "@/lib/meetings";
import { loadShiftAssignments, shiftForDate } from "@/lib/shiftAssignment";
import { istDateKey } from "@/lib/istTime";
import { requireMobileUser } from "@/lib/mobileAuth";
import { trackingTokenMatches } from "@/lib/trackingToken";
import { logAttendanceEvent } from "@/lib/attendanceEvents";
import { checkOutForLeavingOffice, LEFT_OFFICE_CHECKOUT_AFTER_MS } from "@/lib/autoCheckout";
import { MAX_STREAK_GAP_MS, GRACE_PERIOD_MS, STREAK_LENGTH, MAX_RELIABLE_ACCURACY_M, computePauseIntervals } from "@/lib/pauseReplay";
import {
  findOpenSegment,
  isTransitExpired,
  resolveHybridPlaceTarget,
  switchHybridSegment,
  type HybridPlace,
} from "@/lib/hybridSegments";


/**
 * Checks whether the given ping represents a *confirmed* reading — the last
 * STREAK_LENGTH pings (this one plus recent history) all agree on in-range
 * vs. out-of-range, with no gap between them wide enough to suggest a
 * missed/delayed ping rather than a genuine streak. Shared by the geofence
 * auto-pause below and the timed-permission resume check, so both apply the
 * exact same "is this really confirmed, or just a blip" standard.
 */
async function evaluateRangeStreak(
  userId: string,
  sinceTimestamp: Date,
  target: { latitude: number; longitude: number; radiusMeters: number },
  ping: { latitude: number; longitude: number; timestamp: Date },
): Promise<{ inRange: boolean; confirmed: boolean; streakStart: Date }> {
  const inRange =
    haversineDistanceMeters(ping.latitude, ping.longitude, target.latitude, target.longitude) <=
    target.radiusMeters;

  const priorPings = await prisma.locationPing.findMany({
    // Trail samples are dense extras for distance accuracy only — counting them
    // would make three readings seconds apart look like a confirmed streak.
    // Only precise readings count: a coarse network fix (see MAX_RELIABLE_ACCURACY_M) says nothing either way.
    where: { userId, isTrail: false, accuracy: { lte: MAX_RELIABLE_ACCURACY_M }, timestamp: { gte: sinceTimestamp, lt: ping.timestamp } },
    orderBy: { timestamp: "desc" },
    take: STREAK_LENGTH - 1,
  });

  const readings = [
    { timestamp: ping.timestamp, inRange },
    ...priorPings.map((p) => ({
      timestamp: p.timestamp,
      inRange:
        haversineDistanceMeters(p.latitude, p.longitude, target.latitude, target.longitude) <=
        target.radiusMeters,
    })),
  ];

  let streak = 1;
  for (let i = 1; i < readings.length; i++) {
    const gapMs = readings[i - 1].timestamp.getTime() - readings[i].timestamp.getTime();
    if (gapMs > MAX_STREAK_GAP_MS || readings[i].inRange !== readings[0].inRange) break;
    streak++;
  }

  // streakStart: the oldest reading of the run that agrees with this one (when it began).
  return { inRange, confirmed: streak >= STREAK_LENGTH, streakStart: readings[streak - 1].timestamp };
}

/**
 * When the current unbroken stretch outside `target` began (this ping is outside): walks back through the recent
 * precise pings while each is outside and no gap between them is wider than MAX_STREAK_GAP_MS — a missing stretch of
 * pings ends the run, same as for the 3-reading streak. Returns the ping's own time when nothing earlier qualifies.
 */
async function continuousOutsideSince(
  userId: string,
  sinceTimestamp: Date,
  target: { latitude: number; longitude: number; radiusMeters: number },
  ping: { latitude: number; longitude: number; timestamp: Date },
): Promise<Date> {
  const prior = await prisma.locationPing.findMany({
    where: { userId, isTrail: false, accuracy: { lte: MAX_RELIABLE_ACCURACY_M }, timestamp: { gte: sinceTimestamp, lt: ping.timestamp } },
    orderBy: { timestamp: "desc" },
    take: 60,
    select: { latitude: true, longitude: true, timestamp: true },
  });
  let start = ping.timestamp;
  for (const p of prior) {
    if (start.getTime() - p.timestamp.getTime() > MAX_STREAK_GAP_MS) break;
    if (haversineDistanceMeters(p.latitude, p.longitude, target.latitude, target.longitude) <= target.radiusMeters) break;
    start = p.timestamp;
  }
  return start;
}

/**
 * The geofence target for a WFH/OFFICE employee's session — not just at
 * check-in. A WFH employee who chose "Office" for the day (see
 * /api/kiosk/scan's effectiveWorkMode) needs to keep being checked against
 * the office location for every ping afterward too, not just the initial
 * check-in gate; otherwise the very next ping would see them "away from
 * home" and start the auto-pause countdown despite them having said they'd
 * be in the office. FIELD is resolved separately via its own segment-based
 * target and never calls this.
 */
async function resolveSessionTarget(
  user: Parameters<typeof resolveGeofenceTarget>[0],
  checkInMode: CheckInMode | null,
  near?: { latitude: number; longitude: number } | null,
): Promise<GeofenceTarget | null> {
  if (user.workMode === "WFH" && checkInMode === "OFFICE") {
    return user.organizationId ? resolveOfficeLocationTarget(user.organizationId) : null;
  }
  return resolveGeofenceTarget(user, near);
}

/**
 * Auto-pause/resume evaluation, run on every ping against whichever target
 * (if any) applies right now — the caller resolves that, since it's no
 * longer a static per-profile decision: an OFFICE/WFH employee's target is
 * fixed for the whole day, but a FIELD employee's is null or the office
 * target depending on their *current* WorkSegment (see evaluateWorkSegment
 * below). No target == not enforced, same precedent as the check-in gate.
 * Best-effort: never throws, so a bug here can never break ping ingestion.
 *
 * Only manages geofence-departure pauses (`timedPermissionId: null`) —
 * a pause opened by evaluateTimedPermission below is resolved on its own
 * timeline, not this one, so the open-pause lookup here deliberately
 * excludes it.
 */
async function evaluatePauseState(
  checkIn: { id: string; userId: string; timestamp: Date; pauseWarningAt: Date | null },
  target: GeofenceTarget | null,
  ping: { latitude: number; longitude: number; timestamp: Date },
  // HYBRID: their own departure prompt ("Heading home?") already went out for
  // the same departure (see evaluateHybridSegment), so the generic warning
  // push is skipped; the warning/pause itself is unchanged.
  // OFFICE employees: leaving the area with no permission checks them out (instead of warning and pausing).
  options: { skipWarningPush?: boolean; checkOutWhenLeft?: boolean } = {},
): Promise<{ checkedOut: boolean }> {
  try {
    if (!target) return { checkedOut: false };

    const { inRange, confirmed, streakStart } = await evaluateRangeStreak(checkIn.userId, checkIn.timestamp, target, ping);

    if (options.checkOutWhenLeft && !inRange && confirmed) {
      // Checked out only after LEFT_OFFICE_CHECKOUT_AFTER_MS continuously outside (the usual warning and pause run
      // in the meantime). The check-out is recorded where that time outside began.
      const outSince = await continuousOutsideSince(checkIn.userId, checkIn.timestamp, target, ping);
      if (ping.timestamp.getTime() - outSince.getTime() >= LEFT_OFFICE_CHECKOUT_AFTER_MS) {
        // A permission they applied for (waiting or approved) that covers right now excuses it: the usual
        // warning and pause rules apply instead.
        const excused = await prisma.timedPermission.findFirst({
          where: {
            attendanceId: checkIn.id,
            approvalStatus: { in: ["PENDING", "APPROVED"] },
            startTime: { lte: ping.timestamp },
            endTime: { gte: ping.timestamp },
          },
          select: { id: true },
        });
        if (!excused && (await checkOutForLeavingOffice(checkIn, outSince))) return { checkedOut: true };
      }
    }

    const openPause = await prisma.attendancePause.findFirst({
      where: { attendanceId: checkIn.id, resumedAt: null, timedPermissionId: null },
    });

    if (openPause) {
      // Currently paused — resume only once back-in-range is confirmed.
      if (inRange && confirmed) {
        await prisma.attendancePause.update({
          where: { id: openPause.id },
          data: { resumedAt: ping.timestamp },
        });
      }
      return { checkedOut: false };
    }

    if (inRange) {
      // Not paused, in range — clear a pending warning if there was one
      // (they returned before the grace period expired; false alarm).
      if (checkIn.pauseWarningAt) {
        await prisma.attendance.update({ where: { id: checkIn.id }, data: { pauseWarningAt: null } });
      }
      return { checkedOut: false };
    }

    // Not paused, out of range.
    if (!checkIn.pauseWarningAt) {
      if (confirmed) {
        await prisma.attendance.update({
          where: { id: checkIn.id },
          data: { pauseWarningAt: ping.timestamp },
        });
        if (!options.skipWarningPush) {
          await sendPushNotification(
            checkIn.userId,
            "You've left your work area",
            options.checkOutWhenLeft
              ? "Return within 5 minutes or your working time will be paused. After 20 minutes away you'll be checked out."
              : "Return within 5 minutes or your working time will be paused.",
          );
        }
      }
      return { checkedOut: false };
    }

    const graceElapsedMs = ping.timestamp.getTime() - checkIn.pauseWarningAt.getTime();
    if (graceElapsedMs >= GRACE_PERIOD_MS) {
      // A burst of pings arriving close together (backgrounded app catching
      // up, network retries, etc.) can otherwise all read the same
      // `checkIn.pauseWarningAt` snapshot before any of them commits, each
      // independently conclude "grace period elapsed, create a pause", and
      // each create its own duplicate AttendancePause row for the same
      // actual departure — silently inflating pause totals (and therefore
      // under-counting worked hours) by however many pings raced. The
      // conditional updateMany below is an atomic compare-and-swap: it only
      // matches (and nulls pauseWarningAt) if the column still holds the
      // exact value this request read, so at most one racing request can
      // "win" and go on to create the pause; every other racer sees
      // count === 0 and does nothing.
      const pauseWarningAt = checkIn.pauseWarningAt; // narrow once — see note below
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.attendance.updateMany({
          where: { id: checkIn.id, pauseWarningAt },
          data: { pauseWarningAt: null },
        });
        if (claimed.count > 0) {
          await tx.attendancePause.create({
            data: { attendanceId: checkIn.id, pausedAt: pauseWarningAt },
          });
        }
      });
    }
    return { checkedOut: false };
  } catch (error) {
    console.error("[evaluatePauseState] failed:", error);
    return { checkedOut: false };
  }
}

/**
 * After a phone uploads readings it saved while offline, the live pause logic never saw them, so a
 * departure during the gap would go unrecorded and its hours would count as worked. This replays the whole
 * session's readings (the late ones included) through the same rules and brings the stored pauses in line:
 *  - a pause the replay finds that overlaps no stored pause is added (with its end, if the employee came back);
 *  - a stored geofence pause that is still open, but that the replay shows was already over, is closed.
 * It never deletes or shortens anything, and skips a stretch already covered by any stored pause (including an
 * approved timed permission), since overlapping pauses would be subtracted twice from the hours worked.
 * Office and work-from-home only: a Field or Hybrid employee's geofence depends on their work segment,
 * which isn't replayed. Best-effort: never throws.
 */
async function reconcilePausesAfterBackfill(
  checkIn: { id: string; userId: string; timestamp: Date; checkInMode: CheckInMode | null },
  user: Parameters<typeof resolveGeofenceTarget>[0],
  endedAt: Date | null,
) {
  try {
    if (user.workMode === "FIELD" || user.workMode === "HYBRID") return;
    const target = await resolveSessionTarget(user, checkIn.checkInMode);
    if (!target) return;

    const [readings, stored] = await Promise.all([
      prisma.locationPing.findMany({
        where: { userId: checkIn.userId, timestamp: { gte: checkIn.timestamp, ...(endedAt ? { lte: endedAt } : {}) } },
        orderBy: { timestamp: "asc" },
        select: { latitude: true, longitude: true, timestamp: true, accuracy: true },
      }),
      prisma.attendancePause.findMany({
        where: { attendanceId: checkIn.id },
        select: { id: true, pausedAt: true, resumedAt: true, timedPermissionId: true },
      }),
    ]);

    const FOREVER = Number.POSITIVE_INFINITY;
    let changed = false;
    for (const d of computePauseIntervals(readings, target)) {
      const end = d.end ?? endedAt; // a pause still open when the session already ended stops at check-out
      const overlapping = stored.find(
        (e) => e.pausedAt.getTime() <= (end?.getTime() ?? FOREVER) && (e.resumedAt?.getTime() ?? FOREVER) >= d.start.getTime(),
      );
      if (overlapping) {
        if (overlapping.timedPermissionId === null && overlapping.resumedAt === null && end && end > overlapping.pausedAt) {
          await prisma.attendancePause.update({ where: { id: overlapping.id }, data: { resumedAt: end } });
          changed = true;
        }
        continue;
      }
      await prisma.attendancePause.create({ data: { attendanceId: checkIn.id, pausedAt: d.start, resumedAt: end } });
      changed = true;
    }
    // A warning that led to a pause found above is used up.
    if (changed) await prisma.attendance.updateMany({ where: { id: checkIn.id, pauseWarningAt: { not: null } }, data: { pauseWarningAt: null } });
  } catch (error) {
    console.error("[reconcilePausesAfterBackfill] failed:", error);
  }
}

/**
 * Field/Office segment-switch detection for FIELD-workMode employees only —
 * OFFICE/WFH employees have no WorkSegment timeline at all (see
 * /api/kiosk/scan) and never reach this. Runs on every ping regardless of
 * whether a timed-permission or geofence pause is currently active — where
 * someone physically is doesn't depend on whether their time is paused.
 *
 * Symmetric in both directions, using the same 3-consecutive-ping streak
 * standard as the geofence auto-pause: confirmed arrival at the office
 * closes the current FIELD segment and opens an OFFICE one (which then
 * behaves exactly like a normal office day for evaluatePauseState above —
 * geofenced, auto-pause-on-departure applies); confirmed departure does the
 * reverse. A single stray reading near the office boundary never flips this
 * on its own. A manual correction (see /api/mobile/me/work-segment) can
 * always override the current segment directly, independent of this.
 *
 * Returns the *current* segment's mode after this ping, plus the office
 * target already resolved along the way (so the caller doesn't need to
 * re-fetch it) — or null if this employee somehow has no open segment yet
 * (shouldn't happen once checked in; the caller just skips geofencing for
 * this ping if so, same fail-open precedent as everywhere else here).
 */
async function evaluateWorkSegment(
  checkIn: { id: string; userId: string },
  ping: { latitude: number; longitude: number; timestamp: Date },
  organizationId: string | null,
): Promise<{ mode: "OFFICE" | "FIELD"; officeTarget: GeofenceTarget | null } | null> {
  try {
    const current = await prisma.workSegment.findFirst({
      where: { attendanceId: checkIn.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });
    if (!current) return null;
    // HOME/TRANSIT are HYBRID-only and never appear on a FIELD timeline.
    if (current.mode !== "OFFICE" && current.mode !== "FIELD") return null;

    const officeTarget = organizationId ? await resolveOfficeLocationTarget(organizationId) : null;
    if (!officeTarget) return { mode: current.mode, officeTarget: null };

    const { inRange, confirmed } = await evaluateRangeStreak(
      checkIn.userId,
      current.startedAt,
      officeTarget,
      ping,
    );
    if (!confirmed) return { mode: current.mode, officeTarget };

    const shouldSwitch = current.mode === "FIELD" ? inRange : !inRange;
    if (!shouldSwitch) return { mode: current.mode, officeTarget };

    const nextMode = current.mode === "FIELD" ? "OFFICE" : "FIELD";
    await prisma.$transaction([
      prisma.workSegment.update({ where: { id: current.id }, data: { endedAt: ping.timestamp } }),
      prisma.workSegment.create({
        data: { attendanceId: checkIn.id, mode: nextMode, startedAt: ping.timestamp, startMethod: "AUTO" },
      }),
    ]);
    return { mode: nextMode, officeTarget };
  } catch (error) {
    console.error("[evaluateWorkSegment] failed:", error);
    return null;
  }
}


/**
 * The geofence a HYBRID employee is held to right now: their current
 * segment's place (OFFICE -> office, HOME -> home), none while in TRANSIT or
 * with no open segment. Used where the timeline isn't being advanced, e.g.
 * the timed-permission resume check.
 */
async function resolveHybridCurrentTarget(
  checkInId: string,
  user: Parameters<typeof resolveGeofenceTarget>[0],
): Promise<GeofenceTarget | null> {
  const current = await findOpenSegment(checkInId);
  if (!current || (current.mode !== "OFFICE" && current.mode !== "HOME")) return null;
  return resolveHybridPlaceTarget(current.mode, user);
}

const OTHER_PLACE: Record<HybridPlace, HybridPlace> = { OFFICE: "HOME", HOME: "OFFICE" };

/**
 * OFFICE / TRANSIT / HOME timeline for HYBRID-workMode employees — the HYBRID
 * counterpart of evaluateWorkSegment above, with the same 3-consecutive-ping
 * confirmed streak (evaluateRangeStreak), so a single stray reading never
 * changes anything. Runs on every ping regardless of pause state.
 *
 *  - TRANSIT heading X: confirmed inside X's geofence -> TRANSIT ends, an X
 *    segment opens (AUTO). Otherwise, once the transit window
 *    (HYBRID_TRANSIT_WINDOW_MS, measured from extendedAt ?? startedAt) has run
 *    out, one "have you arrived?" push is sent and promptedAt is set. The day
 *    is never ended and pings keep being accepted; the app answers via
 *    /api/mobile/me/work-segment (arrived, or {extend: true}).
 *  - OFFICE / HOME: confirmed outside the current place -> never switches on
 *    its own; sends one "Heading home? / Heading to the office?" push per
 *    departure (departurePromptedAt, cleared once confirmed back inside). The
 *    normal grace-period auto-pause (evaluatePauseState) keeps running against
 *    this place as the fallback.
 *
 * Returns the geofence evaluatePauseState should use for this ping: the
 * current OFFICE/HOME place, or null in TRANSIT (no pause, no warning). Null
 * when there's no open segment, same fail-open precedent as everywhere else.
 * Best-effort: never throws.
 */
async function evaluateHybridSegment(
  checkIn: { id: string; userId: string },
  user: Parameters<typeof resolveGeofenceTarget>[0],
  ping: { latitude: number; longitude: number; timestamp: Date },
  // While an approved timed permission is running they're expected to be away — no departure prompt.
  permissionActive: boolean,
): Promise<GeofenceTarget | null> {
  try {
    const current = await findOpenSegment(checkIn.id);
    if (!current) return null;

    if (current.mode === "TRANSIT") {
      const heading: HybridPlace | null =
        current.heading === "OFFICE" || current.heading === "HOME" ? current.heading : null;
      const destination = heading ? await resolveHybridPlaceTarget(heading, user) : null;
      if (heading && destination) {
        // Only readings since the transit began count — the ones from the
        // place they just left say nothing about arriving.
        const { inRange, confirmed } = await evaluateRangeStreak(checkIn.userId, current.startedAt, destination, ping);
        if (inRange && confirmed) {
          // A racing ping that already switched makes this a no-op (see switchHybridSegment).
          await switchHybridSegment({
            attendanceId: checkIn.id,
            current,
            mode: heading,
            startMethod: "AUTO",
            at: ping.timestamp,
          });
          return destination;
        }
      }

      if (current.promptedAt === null && isTransitExpired(current, ping.timestamp)) {
        const claimed = await prisma.workSegment.updateMany({
          where: { id: current.id, endedAt: null, promptedAt: null },
          data: { promptedAt: ping.timestamp },
        });
        if (claimed.count > 0) {
          await sendPushNotification(
            checkIn.userId,
            heading === "OFFICE" ? "Have you reached the office?" : "Are you home yet?",
            "Open the app to confirm you've arrived, or tell us you're still travelling.",
            {
              type: "HYBRID_TRANSIT_EXPIRED",
              attendanceId: checkIn.id,
              segmentId: current.id,
              heading: heading ?? "",
            },
          );
        }
      }
      return null;
    }

    if (current.mode !== "OFFICE" && current.mode !== "HOME") return null;
    const place: HybridPlace = current.mode;
    const target = await resolveHybridPlaceTarget(place, user);
    if (!target) return null;

    const { inRange, confirmed } = await evaluateRangeStreak(checkIn.userId, current.startedAt, target, ping);
    if (confirmed && !inRange && current.departurePromptedAt === null && !permissionActive) {
      const claimed = await prisma.workSegment.updateMany({
        where: { id: current.id, endedAt: null, departurePromptedAt: null },
        data: { departurePromptedAt: ping.timestamp },
      });
      if (claimed.count > 0) {
        const next = OTHER_PLACE[place];
        await sendPushNotification(
          checkIn.userId,
          next === "HOME" ? "Heading home?" : "Heading to the office?",
          next === "HOME"
            ? "Tap Switch to Home in the app. If you're not travelling, return within 5 minutes or your working time will be paused."
            : "Tap Switch to Office in the app. If you're not travelling, return within 5 minutes or your working time will be paused.",
          {
            type: "HYBRID_DEPARTURE",
            attendanceId: checkIn.id,
            segmentId: current.id,
            from: place,
            suggestedHeading: next,
          },
        );
      }
    } else if (confirmed && inRange && current.departurePromptedAt !== null) {
      // Back inside — the next departure gets its own prompt.
      await prisma.workSegment.updateMany({
        where: { id: current.id, endedAt: null },
        data: { departurePromptedAt: null },
      });
    }
    return target;
  } catch (error) {
    console.error("[evaluateHybridSegment] failed:", error);
    return null;
  }
}

/**
 * Timed-permission evaluation, run on every ping *before* the geofence
 * auto-pause above — an employee's manually-requested "pause me from 2pm to
 * 4pm" window. Unlike the geofence pause, this one starts on a clock, not a
 * detected departure:
 *  - Opens a pause the first ping at/after the requested start time.
 *  - Past the requested end time: FIELD employees (no fixed geofence to
 *    return to) resume immediately; OFFICE/WFH employees only resume once
 *    back-in-range is *confirmed* — otherwise the pause simply stays open
 *    ("extends") until they are.
 *  - If the permission runs through the employee's shift end, auto-checks
 *    them out instead of waiting for a resume that was never coming.
 *
 * Returns `active: true` while a permission-linked pause is open, so the
 * caller can skip the geofence auto-pause for this ping — the two must never
 * both try to manage the same session's pause state at once.
 *
 * Only ever considers APPROVED permissions — a PENDING or REJECTED one is
 * invisible here, so an unapproved request simply does nothing until an
 * admin decides it (see /api/admin/timed-permissions/[id]). Approving one
 * whose window already started (or even already ended) still works
 * correctly with no special-casing, since this is purely a function of
 * "where does ping.timestamp fall relative to startTime/endTime" — it
 * doesn't matter when the approval itself happened.
 */
async function evaluateTimedPermission(
  checkIn: { id: string; userId: string; timestamp: Date; checkInMode: CheckInMode | null },
  user: Parameters<typeof resolveGeofenceTarget>[0],
  shiftThatDay: { startTime: string; endTime: string } | null,
  ping: { latitude: number; longitude: number; timestamp: Date },
): Promise<{ active: boolean; autoCheckedOut: boolean }> {
  try {
    const permission = await prisma.timedPermission.findFirst({
      where: {
        attendanceId: checkIn.id,
        approvalStatus: "APPROVED",
        startTime: { lte: ping.timestamp },
        OR: [{ pause: null }, { pause: { resumedAt: null } }],
      },
      orderBy: { startTime: "desc" },
      include: { pause: true },
    });
    if (!permission) return { active: false, autoCheckedOut: false };

    if (!permission.pause) {
      // First ping at/after the requested start — open the pause.
      await prisma.attendancePause.create({
        data: { attendanceId: checkIn.id, pausedAt: permission.startTime, timedPermissionId: permission.id },
      });
      return { active: true, autoCheckedOut: false };
    }

    if (ping.timestamp < permission.endTime) {
      // Still within the requested window — stay paused.
      return { active: true, autoCheckedOut: false };
    }

    // Requested end time has passed. If it runs through the employee's
    // shift end, there's no shift left to resume into — auto-checkout.
    const shiftEnd = shiftThatDay ? combineDateAndShiftEndTime(checkIn.timestamp, shiftThatDay) : null;
    if (shiftEnd && permission.endTime >= shiftEnd) {
      await prisma.$transaction([
        prisma.attendancePause.update({
          where: { id: permission.pause.id },
          data: { resumedAt: permission.endTime },
        }),
        prisma.attendance.create({
          data: {
            userId: checkIn.userId,
            type: "CHECK_OUT",
            method: "AUTO",
            timestamp: permission.endTime,
            dayKey: istDateKey(permission.endTime),
          },
        }),
      ]);
      void logAttendanceEvent({
        userId: checkIn.userId,
        attendanceId: checkIn.id,
        kind: "AUTO_CHECKOUT",
        actor: "SYSTEM",
        summary: `Checked out automatically: an approved permission (${permission.startTime.toISOString()} to ${permission.endTime.toISOString()}) ran through the assigned shift end, so there was no shift left to return to. Recorded at the permission end.`,
        detail: {
          trigger: "PERMISSION_END",
          recordedAt: permission.endTime.toISOString(),
          ranAt: new Date().toISOString(),
          checkInAt: checkIn.timestamp.toISOString(),
          shiftStart: shiftThatDay?.startTime ?? null,
          shiftEnd: shiftThatDay?.endTime ?? null,
          target: permission.endTime.toISOString(),
          permissionId: permission.id,
        },
      });
      return { active: true, autoCheckedOut: true };
    }

    // FIELD employees have no fixed geofence to return to (same precedent
    // as the geofence auto-pause skipping them entirely) — resume on the
    // clock alone, no presence check. HYBRID: their current segment's place,
    // or none (resume on the clock) while in TRANSIT.
    const target =
      user.workMode === "FIELD"
        ? null
        : user.workMode === "HYBRID"
          ? await resolveHybridCurrentTarget(checkIn.id, user)
          : await resolveSessionTarget(user, checkIn.checkInMode, ping);
    if (!target) {
      await prisma.attendancePause.update({
        where: { id: permission.pause.id },
        data: { resumedAt: permission.endTime },
      });
      return { active: false, autoCheckedOut: false };
    }

    // OFFICE/WFH — only resume once back-in-range is confirmed; otherwise
    // the pause stays open, i.e. the permission "extends" past its
    // requested end time until they actually return.
    const { inRange, confirmed } = await evaluateRangeStreak(checkIn.userId, permission.startTime, target, ping);
    if (inRange && confirmed) {
      await prisma.attendancePause.update({
        where: { id: permission.pause.id },
        data: { resumedAt: ping.timestamp },
      });
      return { active: false, autoCheckedOut: false };
    }

    return { active: true, autoCheckedOut: false };
  } catch (error) {
    console.error("[evaluateTimedPermission] failed:", error);
    return { active: false, autoCheckedOut: false };
  }
}

const SHIFT_REMINDER_LEAD_MS = 10 * 60 * 1000;

/**
 * Reminds a checked-in employee ~10 minutes before they're expected to
 * check out — either their shift end (any workMode with a shift assigned;
 * see lib/shiftAssignment.ts) or, if they have an active OvertimeRequest,
 * its estimatedEndAt instead (overtime supersedes the plain shift-end
 * reminder — the whole point of requesting it is to stay past the normal
 * end). Fires at most once per target: `checkIn.shiftReminderSentAt` guards
 * the plain case, `OvertimeRequest.reminderSentAt` guards the overtime one,
 * each set the moment the push actually goes out. No active OvertimeRequest
 * and no shift assigned that day == nothing to remind about. Best-effort:
 * never throws, matching every other evaluator in this file.
 */
async function evaluateEndOfWorkReminder(
  checkIn: { id: string; userId: string; timestamp: Date; shiftReminderSentAt: Date | null },
  shiftThatDay: { startTime: string; endTime: string } | null,
  ping: { timestamp: Date },
): Promise<void> {
  try {
    const overtimeRequest = await prisma.overtimeRequest.findFirst({
      where: { attendanceId: checkIn.id, submittedAt: null },
      orderBy: { createdAt: "desc" },
    });

    const baseTarget = overtimeRequest
      ? overtimeRequest.estimatedEndAt
      : shiftThatDay
        ? combineDateAndShiftEndTime(checkIn.timestamp, shiftThatDay)
        : null;
    if (!baseTarget) return;
    // A declared meeting at the end of the day moves the reminder to its end, so the employee isn't told to
    // check out in the middle of it.
    const target = await extendTargetForMeetings(checkIn.userId, baseTarget);

    const alreadySent = overtimeRequest ? overtimeRequest.reminderSentAt : checkIn.shiftReminderSentAt;
    if (alreadySent) return;

    const windowStart = new Date(target.getTime() - SHIFT_REMINDER_LEAD_MS);
    if (ping.timestamp < windowStart || ping.timestamp >= target) return;

    if (overtimeRequest) {
      await prisma.overtimeRequest.update({
        where: { id: overtimeRequest.id },
        data: { reminderSentAt: ping.timestamp },
      });
    } else {
      await prisma.attendance.update({
        where: { id: checkIn.id },
        data: { shiftReminderSentAt: ping.timestamp },
      });
    }

    await sendPushNotification(
      checkIn.userId,
      overtimeRequest ? "Your overtime is ending soon" : "Your shift is ending soon",
      overtimeRequest
        ? "Don't forget to check out and log a quick summary of what you worked on."
        : "Don't forget to check out.",
    );
  } catch (error) {
    console.error("[evaluateEndOfWorkReminder] failed:", error);
  }
}

// The check-in attendance id doubles as an unguessable, session-scoped
// capability token — no PIN re-entry needed for a background 1-minute ping.
const bodySchema = z.object({
  attendanceId: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0),
  timestamp: z.string(),
  // Extra GPS samples collected on the device between regular pings (see the
  // mobile app's locationTracking). Stored only to make distance accurate.
  trail: z
    .array(
      z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0),
        timestamp: z.string(),
      }),
    )
    .max(120)
    .optional(),
  // Set when the phone is uploading samples it saved while it had no signal. Only the `trail` is
  // stored (for the route/distance record); the main fields are ignored, no pause/geofence logic
  // runs, and it is accepted even after the session has ended, so nothing recorded offline is lost.
  backfill: z.boolean().optional(),
});

type TrailInput = { latitude: number; longitude: number; accuracy: number; timestamp: string };

/**
 * Stores extra GPS samples for a user: only plausible ones (within [from, to]), never ones already
 * stored (a phone that never got our answer will send the same batch again), and none that
 * coincide with `excludeTs`. Returns how many rows were added.
 */
async function storeTrailSamples(
  userId: string,
  trail: TrailInput[],
  from: Date,
  to: Date,
  excludeTs?: Date,
): Promise<number> {
  const candidates = trail
    .map((p) => ({ ...p, ts: new Date(p.timestamp) }))
    .filter(
      (p) =>
        !Number.isNaN(p.ts.getTime()) &&
        p.ts.getTime() >= from.getTime() &&
        p.ts.getTime() <= to.getTime() &&
        p.ts.getTime() !== excludeTs?.getTime(),
    );
  if (candidates.length === 0) return 0;

  const times = candidates.map((p) => p.ts.getTime());
  const existing = await prisma.locationPing.findMany({
    where: { userId, timestamp: { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times)) } },
    select: { timestamp: true },
  });
  const have = new Set(existing.map((e) => e.timestamp.getTime()));
  const seen = new Set<number>();
  const rows = candidates
    .filter((p) => {
      const t = p.ts.getTime();
      if (have.has(t) || seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .map((p) => ({
      userId,
      latitude: p.latitude,
      longitude: p.longitude,
      accuracy: p.accuracy,
      timestamp: p.ts,
      isTrail: true,
    }));
  if (rows.length > 0) await prisma.locationPing.createMany({ data: rows });
  return rows.length;
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  // Generous enough for many employees behind one shared office IP each
  // pinging ~once a minute (plus the occasional immediate wake-up ping),
  // while still guarding against genuine abuse.
  if (await isRateLimited(`location:${ip}`, 60_000, 120)) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }

  const json = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Explicit `select` — this runs on *every* location ping (~once/minute per
  // checked-in device, all day) and previously pulled the full row including
  // the presence photo on each one; across a whole workday and every
  // checked-in employee, this was almost certainly the single largest
  // contributor to this app's database egress.
  const checkIn = await prisma.attendance.findUnique({
    where: { id: parsed.data.attendanceId },
    select: {
      id: true,
      userId: true,
      type: true,
      timestamp: true,
      pauseWarningAt: true,
      checkInMode: true,
      shiftReminderSentAt: true,
      trackingTokenHash: true,
    },
  });

  if (!checkIn || checkIn.type !== "CHECK_IN") {
    return NextResponse.json({ tracking: false, error: "Session not found." }, { status: 404 });
  }

  // Whoever uploads location into this session has to prove it is theirs: either the secret given
  // out at check-in, or (for the phone app) a valid sign-in belonging to this session's employee.
  // The attendance id alone no longer works.
  const presentedToken = req.headers.get("x-tracking-token");
  let authorised = trackingTokenMatches(presentedToken, checkIn.trackingTokenHash);
  if (!authorised) {
    const mobile = await requireMobileUser(req);
    authorised = Boolean(mobile && mobile.sub === checkIn.userId);
  }
  if (!authorised) {
    // 403 (not 401): this is "not allowed for this session", never a signal to sign the user out.
    return NextResponse.json({ tracking: false, error: "Not allowed to send location for this session." }, { status: 403 });
  }

  const user = await prisma.user.findUnique({
    where: { id: checkIn.userId },
  });
  if (!user || !user.active) {
    return NextResponse.json({ tracking: false });
  }

  // Offline catch-up upload: store the samples and stop — none of the live checks below apply to
  // readings that are minutes or hours old. Allowed for an ended session too (capped at its check-out).
  if (parsed.data.backfill) {
    const endedAt = await prisma.attendance.findFirst({
      where: { userId: checkIn.userId, type: "CHECK_OUT", timestamp: { gt: checkIn.timestamp } },
      orderBy: { timestamp: "asc" },
      select: { timestamp: true },
    });
    const upper = new Date((endedAt?.timestamp.getTime() ?? Date.now()) + 60_000);
    const stored = await storeTrailSamples(checkIn.userId, parsed.data.trail ?? [], checkIn.timestamp, upper);
    // Late readings may show the employee was outside the area during the gap: bring the pauses up to date.
    if (stored > 0) await reconcilePausesAfterBackfill(checkIn, user, endedAt?.timestamp ?? null);
    return NextResponse.json({ tracking: !endedAt, stored });
  }

  // Whatever shift applies on the check-in's own weekday — an employee can
  // be on a different shift on different days (see lib/shiftAssignment.ts).
  const shiftMap = await loadShiftAssignments(user.id);
  const shiftThatDay = shiftForDate(shiftMap, checkIn.timestamp);

  // If the employee has since checked out (from any device), the session is
  // over — tell the client to stop, without recording a stray ping.
  const laterCheckOut = await prisma.attendance.findFirst({
    where: {
      userId: checkIn.userId,
      type: "CHECK_OUT",
      timestamp: { gt: checkIn.timestamp },
    },
    select: { id: true },
  });

  if (laterCheckOut) {
    return NextResponse.json({ tracking: false });
  }

  const timestamp = new Date(parsed.data.timestamp);
  const ping = { latitude: parsed.data.latitude, longitude: parsed.data.longitude, timestamp };

  const permissionResult = await evaluateTimedPermission(checkIn, user, shiftThatDay, ping);

  if (user.shiftRemindersEnabled) {
    await evaluateEndOfWorkReminder(checkIn, shiftThatDay, ping);
  }

  // Field/office segment tracking runs regardless of pause state — where
  // someone physically is doesn't depend on whether their time is paused.
  // Not applicable at all outside FIELD-workMode profiles.
  // A coarse reading (the phone had no GPS lock and fell back to a network position) cannot say whether anyone
  // is inside or outside the area, so it is stored below but takes no part in any position-based decision:
  // nothing starts, pauses or resumes on it. That used to pause people at home for over an hour.
  const reliable = parsed.data.accuracy <= MAX_RELIABLE_ACCURACY_M;
  const segmentResult =
    user.workMode === "FIELD" && reliable ? await evaluateWorkSegment(checkIn, ping, user.organizationId) : null;
  // HYBRID: same idea for the OFFICE / TRANSIT / HOME timeline; gives back
  // the geofence for this ping (none while in TRANSIT).
  const hybridTarget =
    user.workMode === "HYBRID" && reliable ? await evaluateHybridSegment(checkIn, user, ping, permissionResult.active) : null;

  // A timed permission's pause is managed on its own timeline — skip the
  // geofence auto-pause entirely while one is open, so the two never both
  // try to act on the same session's pause state for the same ping.
  let leftOffice = false;
  if (!permissionResult.active && reliable) {
    // For a FIELD profile, geofencing only applies while their *current*
    // segment is OFFICE — reusing the office target evaluateWorkSegment
    // already resolved, rather than fetching it again. Non-FIELD profiles
    // are unaffected: same fixed-for-the-day target as before.
    const target =
      user.workMode === "FIELD"
        ? segmentResult?.mode === "OFFICE"
          ? segmentResult.officeTarget
          : null
        : user.workMode === "HYBRID"
          ? hybridTarget
          : await resolveSessionTarget(user, checkIn.checkInMode, ping);
    const outcome = await evaluatePauseState(checkIn, target, ping, {
      skipWarningPush: user.workMode === "HYBRID",
      checkOutWhenLeft: user.workMode === "OFFICE",
    });
    leftOffice = outcome.checkedOut;
  }

  await prisma.locationPing.create({
    data: {
      userId: checkIn.userId,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      accuracy: parsed.data.accuracy,
      timestamp,
    },
  });

  // Batched dense samples: keep only plausible ones (after this session began,
  // not from the future), drop duplicates, and any that coincide with the main ping.
  if (parsed.data.trail?.length) {
    await storeTrailSamples(checkIn.userId, parsed.data.trail, checkIn.timestamp, new Date(Date.now() + 60_000), timestamp);
  }

  if (leftOffice) {
    // The client stops tracking and tells the employee why (see lib/locationTracker.ts).
    return NextResponse.json({ tracking: false, reason: "LEFT_AREA" });
  }

  if (permissionResult.autoCheckedOut) {
    return NextResponse.json({ tracking: false });
  }

  return NextResponse.json({ tracking: true });
}
