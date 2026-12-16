import { NextRequest, NextResponse } from "next/server";
import { requireEmployee } from "@/lib/webEmployee";
import { loadDayExtras } from "@/lib/dayBreakdown";

/**
 * The caller's permissions and overtime requests per work day, for the phone's day breakdown (History day detail):
 * each permission with its real paused time and the admin's decision, each overtime request with the time worked
 * past the shift end. `?days=N` (1–400, default 60) limits it to sessions that started in the last N days.
 */
export async function GET(req: NextRequest) {
  const auth = await requireEmployee(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days")) || 60, 1), 400);
  const extras = await loadDayExtras(auth.sub, { from: new Date(Date.now() - days * 86_400_000) });
  return NextResponse.json(extras);
}
