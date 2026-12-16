import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { getCalendarSpecialDays } from "@/lib/timeOff";
import { loadDayExtras } from "@/lib/dayBreakdown";
import { loadMeetingCredits } from "@/lib/meetings";
import { backfillPermissionPauses } from "@/lib/permissionBackfill";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const employee = await prisma.user.findUnique({
    where: { id, organizationId: admin.organizationId },
    select: { id: true },
  });
  if (!employee) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // A permission with no location update during it got no pause: add it now, so the hours below are right.
  await backfillPermissionPauses({ userId: id });
  const [attendances, specialDays, dayExtras, meetingCredits] = await Promise.all([
    // Explicit `select` — same reasoning as /api/mobile/me/attendance: the
    // response never sends photo bytes, only `hasPhoto`, so pulling up to
    // 2000 full presence-photo blobs per employee-history view was pure waste.
    prisma.attendance.findMany({
      where: { userId: id },
      orderBy: { timestamp: "desc" },
      take: 2000,
      select: {
        id: true,
        type: true,
        method: true,
        timestamp: true,
        hasPhoto: true,
        faceVerifyStatus: true,
        recordedOffline: true,
        offlineOutsideArea: true,
        offlineTimeVerified: true,
        pauses: { select: { pausedAt: true, resumedAt: true, timedPermissionId: true, isBreak: true } },
        workSegments: {
          orderBy: { startedAt: "asc" },
          select: { mode: true, heading: true, startedAt: true, endedAt: true },
        },
      },
    }),
    getCalendarSpecialDays(id, admin.organizationId),
    loadDayExtras(id),
    loadMeetingCredits({ userId: id }),
  ]);

  return NextResponse.json({
    attendances: attendances.map((r) => ({
      id: r.id,
      type: r.type,
      method: r.method,
      timestamp: r.timestamp.toISOString(),
      hasPhoto: r.hasPhoto,
      faceVerifyStatus: r.faceVerifyStatus,
      recordedOffline: r.recordedOffline,
      offlineOutsideArea: r.offlineOutsideArea,
      offlineTimeVerified: r.offlineTimeVerified,
      pauses: r.pauses.map((p) => ({
        pausedAt: p.pausedAt.toISOString(),
        resumedAt: p.resumedAt?.toISOString() ?? null,
        reason: p.isBreak ? ("break" as const) : p.timedPermissionId ? ("permission" as const) : ("geofence" as const),
      })),
      segments: r.workSegments.map((s) => ({
        mode: s.mode,
        heading: s.heading,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
      })),
    })),
    specialDays,
    // Day breakdown: permissions and overtime per day, and approved meetings (lib/dayBreakdown.ts, lib/meetings.ts).
    permissions: dayExtras.permissions,
    overtime: dayExtras.overtime,
    meetings: meetingCredits.map((m) => ({
      id: m.id,
      dayKey: m.dayKey,
      title: m.title,
      startAt: m.startAt.toISOString(),
      endAt: m.endAt.toISOString(),
      creditMs: m.creditMs,
    })),
  });
}
