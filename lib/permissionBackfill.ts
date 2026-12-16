import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAttendanceEvent } from "@/lib/attendanceEvents";

/**
 * Every permission pauses work (since 16 Dec), but the live pause only opens on a location update during the
 * window. With no update then (app closed, sharing off, or a permission still pending before the rule changed),
 * the permission had no pause and its time counted as worked. This adds the missing pause afterwards: a closed
 * pause over the part of the permission inside the session (check-in to check-out, or to now while still checked
 * in). It touches only permissions that have ended, or whose session is over, and that have no pause; running it
 * again does nothing. Never throws.
 */
export async function backfillPermissionPauses(scope: {
  userId?: string;
  attendanceId?: string;
  permissionId?: string;
  from?: Date;
  /** Count and print what would be added, change nothing (the one-off script's default). */
  dryRun?: boolean;
}): Promise<number> {
  try {
    const now = new Date();
    const candidates = await prisma.timedPermission.findMany({
      where: {
        pause: { is: null },
        startTime: { lt: now },
        ...(scope.permissionId ? { id: scope.permissionId } : {}),
        ...(scope.attendanceId ? { attendanceId: scope.attendanceId } : {}),
        attendance: {
          type: "CHECK_IN",
          ...(scope.userId ? { userId: scope.userId } : {}),
          ...(scope.from ? { timestamp: { gte: scope.from } } : {}),
        },
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        attendance: { select: { id: true, userId: true, dayKey: true, timestamp: true, user: { select: { organizationId: true } } } },
      },
    });
    if (candidates.length === 0) return 0;

    // Each session's check-out: same person and work day, after the check-in.
    const checkOuts = await prisma.attendance.findMany({
      where: {
        type: "CHECK_OUT",
        OR: [...new Map(candidates.map((c) => [`${c.attendance.userId}|${c.attendance.dayKey}`, c.attendance])).values()].map((a) => ({
          userId: a.userId,
          dayKey: a.dayKey,
          timestamp: { gt: a.timestamp },
        })),
      },
      select: { userId: true, dayKey: true, timestamp: true },
    });
    const outOf = (a: { userId: string; dayKey: string }) =>
      checkOuts.find((o) => o.userId === a.userId && o.dayKey === a.dayKey)?.timestamp ?? null;

    let added = 0;
    for (const p of candidates) {
      const checkOut = outOf(p.attendance);
      // Still checked in and the permission still running: the live location updates handle it.
      if (!checkOut && p.endTime > now) continue;
      const from = new Date(Math.max(p.startTime.getTime(), p.attendance.timestamp.getTime()));
      const to = new Date(Math.min(p.endTime.getTime(), (checkOut ?? now).getTime()));
      if (to <= from) continue;
      if (scope.dryRun) {
        console.log(`would pause ${p.attendance.dayKey} ${from.toISOString()} → ${to.toISOString()} (user ${p.attendance.userId}, permission ${p.id})`);
        added++;
        continue;
      }
      try {
        await prisma.attendancePause.create({
          data: { attendanceId: p.attendance.id, timedPermissionId: p.id, pausedAt: from, resumedAt: to },
        });
      } catch (err) {
        // The live update opened it meanwhile.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
      added++;
      void logAttendanceEvent({
        userId: p.attendance.userId,
        organizationId: p.attendance.user.organizationId,
        attendanceId: p.attendance.id,
        kind: "PERMISSION_PAUSE_ADDED",
        actor: "SYSTEM",
        summary: `Permission time not paused live (no location update during it); paused afterwards from ${from.toISOString()} to ${to.toISOString()}.`,
        detail: { timedPermissionId: p.id, pausedAt: from.toISOString(), resumedAt: to.toISOString() },
      });
    }
    return added;
  } catch (err) {
    console.error("[backfillPermissionPauses] failed:", err instanceof Error ? err.message : err);
    return 0;
  }
}
