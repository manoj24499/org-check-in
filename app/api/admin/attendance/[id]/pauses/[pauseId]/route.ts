import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { istHHmm } from "@/lib/manualEntry";
import type { AttendanceEventKind } from "@/lib/attendanceEvents";

const bodySchema = z.object({ reason: z.string().trim().min(3, "Please give a reason.").max(500) });

/**
 * "Count as worked": an admin removes an away (geofence) pause that was wrong, e.g. the employee worked from home but
 * the saved home location was an old address. `id` is the CHECK_IN the pause belongs to. Only ordinary away pauses of
 * a finished day: a permission or a break after check-out is never worked time, and a pause still running would be
 * opened again by the next location update.
 *
 * The removal and its AttendanceEvent (who, when, why, and the pause's times, so it can be put back) are saved
 * together: hours are never changed without a record of it.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string; pauseId: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id, pauseId } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  const pause = await prisma.attendancePause.findFirst({
    where: { id: pauseId, attendanceId: id, attendance: { user: { organizationId: admin.organizationId } } },
    select: {
      pausedAt: true,
      resumedAt: true,
      timedPermissionId: true,
      isBreak: true,
      attendance: { select: { userId: true, dayKey: true } },
    },
  });
  if (!pause) return NextResponse.json({ error: "Not found. Refresh and try again." }, { status: 404 });
  if (pause.timedPermissionId || pause.isBreak) {
    return NextResponse.json({ error: "Only away time can be counted as worked, not a permission or a break." }, { status: 400 });
  }

  const { userId, dayKey } = pause.attendance;
  const checkOut = await prisma.attendance.findFirst({ where: { userId, dayKey, type: "CHECK_OUT" }, select: { id: true } });
  if (!checkOut || !pause.resumedAt) {
    return NextResponse.json({ error: "You can do this after the employee has checked out." }, { status: 409 });
  }

  const { reason } = parsed.data;
  const adminName = admin.session.user.name ?? admin.session.user.email ?? "Admin";
  const kind: AttendanceEventKind = "PAUSE_COUNTED_AS_WORKED";
  const removed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.attendancePause.deleteMany({
      where: { id: pauseId, attendanceId: id, timedPermissionId: null, isBreak: false },
    });
    if (count === 0) return false;
    await tx.attendanceEvent.create({
      data: {
        userId,
        organizationId: admin.organizationId,
        attendanceId: id,
        kind,
        actor: "ADMIN",
        summary: `Away time ${istHHmm(pause.pausedAt)}–${istHHmm(pause.resumedAt!)} on ${dayKey} counted as worked by ${adminName}. Reason given: ${reason}`.slice(0, 600),
        detail: {
          approvedBy: adminName,
          reason,
          dateKey: dayKey,
          pausedAt: pause.pausedAt.toISOString(),
          resumedAt: pause.resumedAt!.toISOString(),
        },
      },
    });
    return true;
  });
  if (!removed) return NextResponse.json({ error: "That was just updated. Refresh and try again." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
