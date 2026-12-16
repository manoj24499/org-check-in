import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireMobileUser } from "@/lib/mobileAuth";
import { requireEmployee } from "@/lib/webEmployee";
import { limitEmployeeAction } from "@/lib/actionLimit";
import { startOfISTDay } from "@/lib/istTime";
import { findActiveCheckIn } from "@/lib/activeSession";

const bodySchema = z.object({
  startTime: z.string(),
  endTime: z.string(),
});

/**
 * Asks for a pause window today. Work pauses during it whatever the admin later decides (pending, approved or
 * declined): /api/kiosk/location's evaluateTimedPermission opens and resolves the pause as location pings arrive.
 * The admin's decision is the record; a wrong one is fixed with a manual entry. The employee can end a running one
 * with "I'm back" (./[id]/end).
 */
export async function POST(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitEmployeeAction(auth.sub, "permission", 15);
  if (limited) return limited;

  const json = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const startTime = new Date(parsed.data.startTime);
  const endTime = new Date(parsed.data.endTime);
  if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
    return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  }
  if (endTime <= startTime) {
    return NextResponse.json({ error: "End time must be after start time." }, { status: 400 });
  }

  const today = startOfISTDay();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (startTime < today || startTime >= tomorrow) {
    return NextResponse.json({ error: "Timed permission must be for today." }, { status: 400 });
  }

  const checkIn = await findActiveCheckIn(auth.sub);
  if (!checkIn) {
    return NextResponse.json(
      { error: "Check in before requesting a timed permission." },
      { status: 409 },
    );
  }

  // Refuse a second request while one hasn't finished — avoids ambiguity about which permission governs the pause
  // /api/kiosk/location manages. Any decision counts, since every permission pauses.
  const existing = await prisma.timedPermission.findFirst({
    where: {
      attendanceId: checkIn.id,
      OR: [{ pause: null }, { pause: { resumedAt: null } }],
    },
  });
  if (existing) {
    return NextResponse.json(
      { error: "You already have an active timed permission today." },
      { status: 409 },
    );
  }

  const permission = await prisma.timedPermission.create({
    data: { attendanceId: checkIn.id, startTime, endTime },
  });

  return NextResponse.json({
    id: permission.id,
    startTime: permission.startTime.toISOString(),
    endTime: permission.endTime.toISOString(),
    status: "pending",
  });
}

/** Today's timed permissions for the caller's own active session, if any. */
export async function GET(req: NextRequest) {
  const auth = await requireMobileUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const checkIn = await findActiveCheckIn(auth.sub);
  if (!checkIn) return NextResponse.json({ permissions: [] });

  const permissions = await prisma.timedPermission.findMany({
    where: { attendanceId: checkIn.id },
    orderBy: { startTime: "asc" },
    include: { pause: true },
  });

  return NextResponse.json({
    permissions: permissions.map((p) => ({
      id: p.id,
      startTime: p.startTime.toISOString(),
      endTime: p.endTime.toISOString(),
      status: derivePermissionStatus(p),
      // Work is paused by it right now (any decision): started, and not ended by a location update or "I'm back".
      pauseOpen: p.startTime <= new Date() && (!p.pause || p.pause.resumedAt === null),
      // "I'm back": the pause ended before the requested end time.
      endedEarlyAt: p.pause?.resumedAt && p.pause.resumedAt < p.endTime ? p.pause.resumedAt.toISOString() : null,
    })),
  });
}

function derivePermissionStatus(permission: {
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  pause: { resumedAt: Date | null } | null;
}): "pending" | "rejected" | "scheduled" | "active" | "resolved" {
  if (permission.approvalStatus === "PENDING") return "pending";
  if (permission.approvalStatus === "REJECTED") return "rejected";
  if (!permission.pause) return "scheduled";
  return permission.pause.resumedAt ? "resolved" : "active";
}
