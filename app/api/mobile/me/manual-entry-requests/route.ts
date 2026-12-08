import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireEmployee } from "@/lib/webEmployee";
import { limitEmployeeAction } from "@/lib/actionLimit";
import { istHHmm, loadDayState, resolveManualEntryTimes } from "@/lib/manualEntry";
import { istDateKey } from "@/lib/istTime";

const bodySchema = z.object({
  date: z.string(),
  // Optional: when the day already has a check-in, that one is kept and only the check-out time is used.
  checkIn: z.string().optional(),
  checkOut: z.string(),
  reason: z.string().trim().min(3, "Please give a reason.").max(500),
});

/**
 * Employee asks an admin to record a day they worked but could not punch (e.g.
 * device problem). Does nothing until approved — see
 * /api/admin/manual-entry-requests/[id]. Last 7 days only, one open request
 * per day, and not for a day that already has a punch.
 */
export async function POST(req: NextRequest) {
  // Phone (Bearer token) or the My Page web session.
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limited = await limitEmployeeAction(auth.sub, "manual-entry", 10);
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  }

  // What the day already holds decides what this request does (see DayState): add the whole day, add the missing
  // check-out, or correct the check-out time. The check-in of an existing day is never changed.
  const state = await loadDayState(auth.sub, parsed.data.date);
  if (state.kind === "orphan") {
    return NextResponse.json({ error: "That day has a check-out but no check-in. Please ask your admin to fix it." }, { status: 409 });
  }
  if (state.kind === "none" && !parsed.data.checkIn) {
    return NextResponse.json({ error: "Enter your check-in time." }, { status: 400 });
  }
  const checkInHHmm = state.kind === "none" ? parsed.data.checkIn! : istHHmm(state.checkIn.timestamp);
  const times = resolveManualEntryTimes(
    { date: parsed.data.date, checkIn: checkInHHmm, checkOut: parsed.data.checkOut },
    { enforceWindow: true },
  );
  if ("error" in times) return NextResponse.json({ error: times.error }, { status: 400 });

  if (state.kind !== "none") {
    // The times above are rounded to the minute; the real check-in instant is what the check-out must follow.
    if (times.checkOutAt <= state.checkIn.timestamp) {
      return NextResponse.json({ error: `Check-out must be after your check-in at ${checkInHHmm}.` }, { status: 400 });
    }
    if (state.kind === "open" && times.dateKey === istDateKey(new Date())) {
      return NextResponse.json({ error: "You are still checked in today. Check out in the app instead." }, { status: 409 });
    }
    if (state.kind === "closed" && Math.abs(times.checkOutAt.getTime() - state.checkOut.timestamp.getTime()) < 60_000) {
      return NextResponse.json({ error: "That is the check-out time you already have for that day." }, { status: 409 });
    }
  }
  const openRequest = await prisma.manualEntryRequest.findFirst({
    where: { userId: auth.sub, date: times.dateKey, status: "PENDING" },
    select: { id: true },
  });
  if (openRequest) {
    return NextResponse.json({ error: "You already have a pending request for that day." }, { status: 409 });
  }

  const created = await prisma.manualEntryRequest.create({
    data: {
      userId: auth.sub,
      date: times.dateKey,
      checkInAt: state.kind === "none" ? times.checkInAt : state.checkIn.timestamp,
      checkOutAt: times.checkOutAt,
      reason: parsed.data.reason,
    },
  });
  return NextResponse.json({ id: created.id, date: created.date, status: created.status });
}

/** The caller's recent manual-entry requests, newest first. */
export async function GET(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const requests = await prisma.manualEntryRequest.findMany({
    where: { userId: auth.sub },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return NextResponse.json({
    requests: requests.map((r) => ({
      id: r.id,
      date: r.date,
      checkInAt: r.checkInAt.toISOString(),
      checkOutAt: r.checkOutAt.toISOString(),
      reason: r.reason,
      status: r.status,
      reviewedByName: r.reviewedByName,
      reviewNote: r.reviewNote,
    })),
  });
}
