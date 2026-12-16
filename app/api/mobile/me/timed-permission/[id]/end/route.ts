import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireEmployee } from "@/lib/webEmployee";
import { limitEmployeeAction } from "@/lib/actionLimit";
import { findActiveCheckIn } from "@/lib/activeSession";
import { resolveHybridCurrentTarget, resolveSessionTarget } from "@/lib/sessionTarget";
import { isInsideArea, MAX_RELIABLE_ACCURACY_M } from "@/lib/pauseReplay";
import { haversineDistanceMeters } from "@/lib/geofence";
import { logAttendanceEvent } from "@/lib/attendanceEvents";
import { loadShiftAssignments, shiftForDate } from "@/lib/shiftAssignment";
import { permissionResumeAt, permissionRunsThroughShiftEnd } from "@/lib/permissionEnd";

const bodySchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).nullable().optional(),
});

/**
 * "I'm back": ends the caller's timed permission (any decision; they all pause) whose pause is still open. Before its end time it ends
 * now, so the time between coming back and the end counts as worked. After its end (no location ping confirmed
 * them back yet, e.g. My Page was closed) work counts from the end time if they tap within 15 minutes of it, else
 * from the tap (lib/permissionEnd.ts). The employee must be inside the area they are
 * held to (the same one the automatic resume at the end of a permission checks, lib/sessionTarget.ts): OFFICE the
 * office, WFH their home (or the office if they checked in there), HYBRID their current place. FIELD, and HYBRID
 * while travelling, have no area and end it on the tap alone. The permission's requested times are kept; its pause
 * records when it really ended (resumedAt earlier than endTime = ended early).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitEmployeeAction(auth.sub, "permission-end", 30);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { latitude, longitude, accuracy } = parsed.data;

  const { id } = await params;
  const permission = await prisma.timedPermission.findFirst({
    where: { id, attendance: { userId: auth.sub } },
    include: { pause: true, attendance: { select: { id: true, checkInMode: true, user: true } } },
  });
  if (!permission) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const now = new Date();
  const checkIn = await findActiveCheckIn(auth.sub);
  if (!checkIn || checkIn.id !== permission.attendanceId) {
    return NextResponse.json({ error: "You're no longer checked in for this permission's day." }, { status: 409 });
  }
  if (now < permission.startTime) {
    return NextResponse.json({ error: "This permission hasn't started yet. Cancel it instead if you don't need it." }, { status: 409 });
  }
  if (permission.pause?.resumedAt) {
    return NextResponse.json({ error: "This permission has already ended and your work time has started again." }, { status: 409 });
  }
  if (now >= permission.endTime) {
    const shift = shiftForDate(await loadShiftAssignments(auth.sub), checkIn.timestamp);
    if (permissionRunsThroughShiftEnd(permission.endTime, checkIn.timestamp, shift)) {
      return NextResponse.json(
        { error: "This permission ran to the end of your shift, so there is no work time to start again. Check out instead." },
        { status: 409 },
      );
    }
  }
  const resumeAt = permissionResumeAt(now, permission.endTime);

  const user = permission.attendance.user;
  const coords = latitude != null && longitude != null ? { latitude, longitude } : null;
  const target =
    user.workMode === "FIELD"
      ? null
      : user.workMode === "HYBRID"
        ? await resolveHybridCurrentTarget(checkIn.id, user)
        : await resolveSessionTarget(user, permission.attendance.checkInMode, coords);
  if (target) {
    if (!coords) {
      return NextResponse.json({ error: "Your location is needed to confirm you're back. Allow location and try again." }, { status: 400 });
    }
    if (accuracy != null && accuracy > MAX_RELIABLE_ACCURACY_M) {
      return NextResponse.json({ error: "Your location isn't precise enough yet. Wait a moment and try again." }, { status: 400 });
    }
    if (!isInsideArea({ ...coords, accuracy }, target)) {
      const away = Math.round(
        haversineDistanceMeters(coords.latitude, coords.longitude, target.latitude, target.longitude) - target.radiusMeters,
      );
      return NextResponse.json(
        { error: `You're not back in your work area yet (about ${Math.max(away, 1)} m outside). Try again when you're there.` },
        { status: 409 },
      );
    }
  }

  // The pause opens on the first location ping after the start time; if none came yet, record the whole stretch.
  if (permission.pause) {
    const res = await prisma.attendancePause.updateMany({
      where: { id: permission.pause.id, resumedAt: null },
      data: { resumedAt: resumeAt },
    });
    if (res.count === 0) return NextResponse.json({ error: "This permission has already ended." }, { status: 409 });
  } else {
    await prisma.attendancePause.create({
      data: { attendanceId: checkIn.id, pausedAt: permission.startTime, resumedAt: resumeAt, timedPermissionId: permission.id },
    });
  }

  void logAttendanceEvent({
    userId: auth.sub,
    organizationId: user.organizationId,
    attendanceId: checkIn.id,
    kind: "PERMISSION_ENDED_BY_EMPLOYEE",
    actor: "EMPLOYEE",
    summary: `Permission ${permission.startTime.toISOString()} to ${permission.endTime.toISOString()} ended by the employee ("I'm back") at ${now.toISOString()}; work counted from ${resumeAt.toISOString()}.`,
    detail: {
      permissionId: permission.id,
      tappedAt: now.toISOString(),
      resumedAt: resumeAt.toISOString(),
      requestedEnd: permission.endTime.toISOString(),
      afterEnd: now >= permission.endTime,
      checkedArea: Boolean(target),
    },
  });

  return NextResponse.json({ ok: true, endedAt: resumeAt.toISOString() });
}
