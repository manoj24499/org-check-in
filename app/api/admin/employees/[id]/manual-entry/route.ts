import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  addManualPermission,
  createManualAttendance,
  ManualEntryConflictError,
  MANUAL_ENTRY_MAX_DAYS_BACK,
  resolveManualEntryTimes,
  resolveManualPermissionWindow,
} from "@/lib/manualEntry";
import { parseDateOnlyKey, startOfISTDay } from "@/lib/istTime";

// kind DAY (default): check-in + check-out for a day with nothing recorded, plus an optional permission inside it.
// kind PERMISSION: only a permission, added to a day that already has a check-in.
const bodySchema = z.object({
  kind: z.enum(["DAY", "PERMISSION"]).default("DAY"),
  date: z.string(),
  checkIn: z.string().optional(),
  checkOut: z.string().optional(),
  permissionFrom: z.string().optional(),
  permissionTo: z.string().optional(),
  reason: z.string().trim().min(3, "Please give a reason.").max(500),
});

/**
 * Admin records a day's check-in and check-out directly (no employee request)
 * — for a device failure or similar. Limited to the last 7 days, refuses a day
 * that already has a punch, and stamps both rows MANUAL with the reason and
 * this admin's name. Since 16 Dec it can also record a permission: inside the
 * new day, or on its own for a day that already has attendance (a permission
 * the employee took without applying in the app). See lib/manualEntry.ts.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  const employee = await prisma.user.findFirst({
    where: { id, organizationId: admin.organizationId, role: "EMPLOYEE" },
    select: { id: true },
  });
  if (!employee) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const { kind, date, permissionFrom, permissionTo, reason } = parsed.data;
  const approvedByName = admin.session.user.name ?? admin.session.user.email ?? "Admin";
  const wantsPermission = Boolean(permissionFrom || permissionTo);
  if (wantsPermission && !(permissionFrom && permissionTo)) {
    return NextResponse.json({ error: "Enter both permission times, or leave both empty." }, { status: 400 });
  }

  if (kind === "PERMISSION") {
    if (!wantsPermission) return NextResponse.json({ error: "Enter the permission's from and to times." }, { status: 400 });
    const day = parseDateOnlyKey(date);
    const oldest = startOfISTDay(new Date(Date.now() - MANUAL_ENTRY_MAX_DAYS_BACK * 86_400_000));
    if (!day || startOfISTDay(day) < oldest) {
      return NextResponse.json({ error: `Manual entries can only go back ${MANUAL_ENTRY_MAX_DAYS_BACK} days.` }, { status: 400 });
    }
    try {
      await addManualPermission({ userId: id, organizationId: admin.organizationId, dateKey: date, from: permissionFrom!, to: permissionTo!, reason, approvedByName });
    } catch (err) {
      if (err instanceof ManualEntryConflictError) return NextResponse.json({ error: err.message }, { status: 409 });
      throw err;
    }
    return NextResponse.json({ ok: true });
  }

  if (!parsed.data.checkIn || !parsed.data.checkOut) {
    return NextResponse.json({ error: "Enter the check-in and check-out times." }, { status: 400 });
  }
  const times = resolveManualEntryTimes({ date, checkIn: parsed.data.checkIn, checkOut: parsed.data.checkOut }, { enforceWindow: true });
  if ("error" in times) return NextResponse.json({ error: times.error }, { status: 400 });
  // Check the permission fits before anything is saved.
  if (wantsPermission) {
    const window = resolveManualPermissionWindow(times.dateKey, permissionFrom!, permissionTo!, { checkInAt: times.checkInAt, checkOutAt: times.checkOutAt });
    if ("error" in window) return NextResponse.json({ error: window.error }, { status: 400 });
  }

  try {
    await createManualAttendance({
      userId: id,
      organizationId: admin.organizationId,
      times,
      reason,
      approvedByName,
    });
    if (wantsPermission) {
      await addManualPermission({ userId: id, organizationId: admin.organizationId, dateKey: times.dateKey, from: permissionFrom!, to: permissionTo!, reason, approvedByName });
    }
  } catch (err) {
    if (err instanceof ManualEntryConflictError) return NextResponse.json({ error: err.message }, { status: 409 });
    throw err;
  }
  return NextResponse.json({ ok: true });
}
