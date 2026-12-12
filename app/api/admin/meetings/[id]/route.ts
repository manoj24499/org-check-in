import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { sendPushNotification } from "@/lib/pushNotifications";

const bodySchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
});

const dayTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/**
 * Approve or reject a meeting an employee added. Approving it adds its time to the worked hours of its work day
 * (see lib/meetings.ts). Only acts on a still-PENDING meeting: once decided, the decision is final.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const meeting = await prisma.meeting.findFirst({
    where: { id, user: { organizationId: admin.organizationId } },
    select: { id: true, userId: true, status: true, startAt: true },
  });
  if (!meeting) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (meeting.status !== "PENDING") {
    return NextResponse.json({ error: "This meeting has already been reviewed." }, { status: 409 });
  }

  const updated = await prisma.meeting.update({
    where: { id },
    data: {
      status: parsed.data.decision,
      reviewedAt: new Date(),
      reviewedByName: admin.session.user.name ?? admin.session.user.email ?? "Admin",
    },
  });

  const when = dayTime.format(meeting.startAt);
  await sendPushNotification(
    meeting.userId,
    parsed.data.decision === "APPROVED" ? "Meeting approved" : "Meeting declined",
    parsed.data.decision === "APPROVED"
      ? `Your meeting on ${when} was approved. Its time is added to your worked hours.`
      : `Your meeting on ${when} was declined.`,
  );

  return NextResponse.json({ id: updated.id, status: updated.status });
}
