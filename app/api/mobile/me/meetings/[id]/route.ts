import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireEmployee } from "@/lib/webEmployee";

/** Cancels one of the caller's own meetings: any still waiting for approval, or an approved one that hasn't finished. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const removed = await prisma.meeting.deleteMany({
    where: { id, userId: auth.sub, OR: [{ status: "PENDING" }, { status: "APPROVED", endAt: { gt: new Date() } }] },
  });
  if (removed.count === 0) {
    return NextResponse.json({ error: "Meeting not found, or it can no longer be cancelled." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
