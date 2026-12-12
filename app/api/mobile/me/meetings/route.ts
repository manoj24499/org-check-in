import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireEmployee } from "@/lib/webEmployee";
import { loadShiftAssignments } from "@/lib/shiftAssignment";
import { istWeekday, isInsideShift, loadMeetingCredits, workDayKey } from "@/lib/meetings";

const bodySchema = z.object({
  title: z.string().trim().min(1).max(120),
  startAt: z.string(),
  endAt: z.string(),
});

const MAX_DURATION_MS = 12 * 3600 * 1000;
/** Can be logged up to this long after it started (one remembered late; the admin approves it anyway)... */
const MAX_PAST_MS = 7 * 24 * 3600 * 1000;
/** ...and this far ahead. */
const MAX_AHEAD_MS = 14 * 24 * 3600 * 1000;

function toJson(
  m: { id: string; title: string; startAt: Date; endAt: Date; createdAt: Date; status: "PENDING" | "APPROVED" | "REJECTED" },
  now = new Date(),
  creditMs: number | null = null,
) {
  return {
    id: m.id,
    title: m.title,
    startAt: m.startAt.toISOString(),
    endAt: m.endAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    status: m.status,
    // IST "YYYY-MM-DD" whose worked hours it adds to once approved (before 6 AM counts on the day before).
    workDay: workDayKey(m.startAt),
    // "upcoming": hasn't finished yet.
    upcoming: m.endAt > now,
    canCancel: m.status === "PENDING" || (m.status === "APPROVED" && m.endAt > now),
    // APPROVED only: milliseconds added to workDay's worked hours (the part not already inside a check-in).
    creditMs,
  };
}

/**
 * Declares a meeting outside shift hours (before the shift starts or after it ends); no check-in needed. It
 * waits for an admin's approval on /admin/meetings; once approved, its time is added to the worked hours of
 * its work day (see lib/meetings.ts's workDayKey). A meeting that sits entirely inside the employee's shift is
 * refused, since they are already on the clock for that time.
 */
export async function POST(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const startAt = new Date(parsed.data.startAt);
  const endAt = new Date(parsed.data.endAt);
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  }
  if (endAt <= startAt) return NextResponse.json({ error: "The meeting must end after it starts." }, { status: 400 });
  if (endAt.getTime() - startAt.getTime() > MAX_DURATION_MS) {
    return NextResponse.json({ error: "A meeting can be at most 12 hours long." }, { status: 400 });
  }
  const now = Date.now();
  if (startAt.getTime() < now - MAX_PAST_MS) {
    return NextResponse.json({ error: "You can only add meetings from the last 7 days." }, { status: 400 });
  }
  if (startAt.getTime() > now + MAX_AHEAD_MS) {
    return NextResponse.json({ error: "You can only log meetings up to 14 days ahead." }, { status: 400 });
  }

  const shifts = await loadShiftAssignments(auth.sub);
  if (isInsideShift(startAt, endAt, shifts.get(istWeekday(startAt)) ?? null)) {
    return NextResponse.json(
      { error: "This meeting is during your shift, so there's nothing to log. Only meetings before or after your shift need to be added." },
      { status: 400 },
    );
  }

  const overlapping = await prisma.meeting.findFirst({
    where: { userId: auth.sub, status: { not: "REJECTED" }, startAt: { lt: endAt }, endAt: { gt: startAt } },
    select: { id: true },
  });
  if (overlapping) {
    return NextResponse.json({ error: "You already have a meeting logged at that time." }, { status: 409 });
  }

  const meeting = await prisma.meeting.create({
    data: { userId: auth.sub, title: parsed.data.title, startAt, endAt },
  });
  return NextResponse.json(toJson(meeting));
}

/**
 * The caller's own meetings, newest start first: the last 7 days and everything ahead (at most 50). `?days=N`
 * (1-400) looks further back, up to 500 meetings, for the app's History screen. Approved ones carry `creditMs`,
 * the time they add to their work day.
 */
export async function GET(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const daysParam = Number(req.nextUrl.searchParams.get("days"));
  const days = Number.isInteger(daysParam) && daysParam >= 1 && daysParam <= 400 ? daysParam : null;
  const now = new Date();
  const since = new Date(now.getTime() - (days ?? 7) * 24 * 3600 * 1000);
  const [meetings, credits] = await Promise.all([
    prisma.meeting.findMany({
      where: { userId: auth.sub, endAt: { gte: since } },
      orderBy: { startAt: "desc" },
      take: days ? 500 : 50,
    }),
    loadMeetingCredits({ userId: auth.sub, from: new Date(since.getTime() - 24 * 3600 * 1000) }),
  ]);
  const creditById = new Map(credits.map((c) => [c.id, c.creditMs]));
  return NextResponse.json({ meetings: meetings.map((m) => toJson(m, now, creditById.get(m.id) ?? null)) });
}
