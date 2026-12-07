import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireMobileUser } from "@/lib/mobileAuth";
import { logAttendanceEvent } from "@/lib/attendanceEvents";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  attendanceId: z.string().max(100).optional(),
  // Why the phone thinks sharing stopped: TASK_KILLED (the OS stopped the background task), START_FAILED
  // (Android refused to start it), PERMISSION_LOST (location permission was taken away).
  reason: z.enum(["TASK_KILLED", "START_FAILED", "PERMISSION_LOST"]),
  brand: z.string().max(60).optional(),
  model: z.string().max(80).optional(),
  osVersion: z.string().max(40).optional(),
  batteryRestricted: z.boolean().optional(),
});

const REASON_TEXT: Record<z.infer<typeof bodySchema>["reason"], string> = {
  TASK_KILLED: "the phone's system stopped the app's background location",
  START_FAILED: "Android refused to start background location (permission is not 'Allow all the time')",
  PERMISSION_LOST: "location permission was taken away",
};

/**
 * The phone reports that its own location sharing stopped, with the phone model, so an admin can see WHY
 * sharing stops and whether it is one brand of phone. Recorded as an AttendanceEvent (no new table). At most one
 * per employee per 10 minutes, since a phone that keeps failing would otherwise report every minute.
 */
export async function POST(req: NextRequest) {
  const auth = await requireMobileUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const d = parsed.data;

  const recent = await prisma.attendanceEvent
    .findFirst({
      where: { userId: auth.sub, kind: "TRACKING_STOPPED", createdAt: { gte: new Date(Date.now() - 10 * 60_000) } },
      select: { id: true },
    })
    .catch(() => null);
  if (recent) return NextResponse.json({ success: true, duplicate: true });

  const phone = [d.brand, d.model].filter(Boolean).join(" ") || "an unknown phone";
  await logAttendanceEvent({
    userId: auth.sub,
    organizationId: auth.organizationId,
    attendanceId: d.attendanceId && !d.attendanceId.startsWith("local-") ? d.attendanceId : null,
    kind: "TRACKING_STOPPED",
    actor: "SYSTEM",
    summary: `Location sharing stopped on ${phone}: ${REASON_TEXT[d.reason]}.`,
    detail: { reason: d.reason, brand: d.brand, model: d.model, osVersion: d.osVersion, batteryRestricted: d.batteryRestricted },
  });
  return NextResponse.json({ success: true });
}
