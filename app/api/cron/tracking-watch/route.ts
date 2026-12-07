import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendPushNotification } from "@/lib/pushNotifications";
import { runAutoCheckout } from "@/lib/autoCheckout";
import { runShiftStartReminders } from "@/lib/shiftReminders";
import { runTrialWatch } from "@/lib/trialWatch";
import { findSilentFieldWorkers, GIVE_UP_AFTER_MS, REALERT_AFTER_MS } from "@/lib/trackingWatch";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  const given = req.headers.get("x-cron-secret");
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Run every few minutes by a scheduler on the server (see README / crontab). Finds checked-in
 * field workers whose phone has stopped sending location and nudges them with a push
 * notification, so the problem is fixed during the day instead of discovered in the report.
 * Each worker is nudged at most once per REALERT_AFTER_MS, and not at all after GIVE_UP_AFTER_MS.
 */
async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const silent = await findSilentFieldWorkers(undefined, now, "all");
  let alerted = 0;
  // Someone who checks in on the kiosk and has no phone app has no push token: nudging them would only log a
  // "not delivered" event every half hour.
  const withPhone = new Set(
    (await prisma.pushToken.findMany({ where: { userId: { in: silent.map((w) => w.userId) } }, select: { userId: true } })).map(
      (t) => t.userId,
    ),
  );
  for (const w of silent) {
    if (w.silentMs > GIVE_UP_AFTER_MS) continue;
    if (!withPhone.has(w.userId)) continue;
    if (w.trackingAlertSentAt && now.getTime() - w.trackingAlertSentAt.getTime() < REALERT_AFTER_MS) continue;
    await sendPushNotification(
      w.userId,
      "Location sharing has stopped",
      "Tap to open Inzivo and resume it. If it keeps stopping, set location to “Allow all the time” and turn battery saving off for the app.",
      { type: "tracking_stopped" },
    );
    await prisma.attendance.update({ where: { id: w.attendanceId }, data: { trackingAlertSentAt: now } });
    alerted++;
  }
  // The same 5-minute run also handles forgotten check-outs and check-in reminders, so no
  // second scheduler entry is needed.
  const autoCheckout = await runAutoCheckout(now);
  const shiftReminders = await runShiftStartReminders(now);
  // Free-trial reminders and stopping expired trials: also on this run.
  const trials = await runTrialWatch(now).catch((err) => {
    console.error("[trial-watch] failed:", err);
    return null;
  });
  return NextResponse.json({ silent: silent.length, alerted, autoCheckout, shiftReminders, trials });
}

export const GET = handle;
export const POST = handle;
