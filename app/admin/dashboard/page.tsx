import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarOff, Clock, UserCheck, UserPlus, Users } from "lucide-react";
import { BTN_PRIMARY, Card, Page, PageHeader, StatCard } from "@/components/admin/ui";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { findActiveCheckIn } from "@/lib/activeSession";
import DashboardWorkspace from "@/components/DashboardWorkspace";
import { istDateKey, startOfISTDay, todayDateOnlyIST } from "@/lib/istTime";
import { istGreeting } from "@/lib/greeting";

export const metadata = { title: "Dashboard" };

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const session = await auth();
  if (!session?.user.organizationId) notFound();
  const organizationId = session.user.organizationId;

  // Explicit `select` at both levels — this is the admin's landing page,
  // re-fetched on every navigation to it (`force-dynamic`), and was
  // previously pulling every active employee's full User row (pinHash
  // included) plus every one of today's Attendance rows in full (photo
  // bytes included) just to compute a few booleans and two numbers.
  const officeQ = prisma.officeLocation.findUnique({
    where: { organizationId },
    select: { name: true, latitude: true, longitude: true, radiusMeters: true },
  });
  const employeesQ = prisma.user.findMany({
    where: { organizationId, role: "EMPLOYEE", active: true },
    // Join order (oldest first), matching /admin/employees and /admin/shifts.
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      employeeCode: true,
      name: true,
      workMode: true,
      attendances: {
        where: { timestamp: { gte: startOfISTDay() } },
        orderBy: { timestamp: "asc" },
        select: { type: true, timestamp: true, lateMinutes: true, leaveType: true, faceVerifyStatus: true, recordedOffline: true, offlineOutsideArea: true },
      },
    },
  });

  // The rest of the page's queries, started right away so they all run at the same time
  // (every one is an independent round trip to the database; one after another they added up
  // to a noticeably slow page).
  // Most recent location ping per employee (one query via `distinct`, rather
  // than a per-employee lookup).
  const latestQ = prisma.locationPing.findMany({
    where: { user: { organizationId, role: "EMPLOYEE", active: true } },
    orderBy: { timestamp: "desc" },
    distinct: ["userId"],
  });

  const todayDateOnly = todayDateOnlyIST();
  const leaveQ = prisma.timeOffRequest.findMany({
    where: {
      status: "APPROVED",
      startDate: { lte: todayDateOnly },
      endDate: { gte: todayDateOnly },
      user: { organizationId },
    },
    select: { id: true, userId: true, type: true, markedByAdmin: true },
  });

  const pausesQ = prisma.attendancePause.findMany({
    where: {
      resumedAt: null,
      timedPermissionId: null,
      attendance: { user: { organizationId, active: true } },
    },
    select: { pausedAt: true, attendance: { select: { userId: true } } },
    orderBy: { pausedAt: "asc" },
  });

  // Breaks taken between a check-out and the next check-in today ("Check in again"), for the Resumed tag.
  const resumedQ = prisma.attendancePause.findMany({
    where: { isBreak: true, attendance: { timestamp: { gte: startOfISTDay() }, user: { organizationId, active: true } } },
    select: { attendance: { select: { userId: true } } },
  });

  const [employeesRaw, latestPings, leaveTodayRaw, openPausesRaw, resumedRaw] = await Promise.all([employeesQ, latestQ, leaveQ, pausesQ, resumedQ]);
  const resumedByUser = new Map<string, number>();
  for (const p of resumedRaw) resumedByUser.set(p.attendance.userId, (resumedByUser.get(p.attendance.userId) ?? 0) + 1);
  const locationByUser = new Map(
    latestPings.map((p) => [
      p.userId,
      {
        latitude: p.latitude,
        longitude: p.longitude,
        accuracy: p.accuracy,
        timestamp: p.timestamp.toISOString(),
      },
    ]),
  );

  // Full-day leave covering today, any origin (employee-submitted-and-
  // approved, or admin-quick-marked via /api/admin/employees/[id]/leave-today)
  // — see DashboardWorkspace's leaveBadge/MarkLeaveControl for how this
  // renders. Unrelated to Attendance.leaveType (an auto-computed lateness
  // classification, despite the similar name — see its own schema comment).
  const leaveByUser = new Map(leaveTodayRaw.map((r) => [r.userId, r]));

  // Currently outside the working area: an open geofence pause (an approved
  // timed permission also opens a pause, but that one is expected, so it's
  // excluded via timedPermissionId: null).
  const outsideSinceByUser = new Map<string, string>();
  for (const p of openPausesRaw) {
    if (!outsideSinceByUser.has(p.attendance.userId)) outsideSinceByUser.set(p.attendance.userId, p.pausedAt.toISOString());
  }

  // An overnight shift's session started yesterday, so it isn't among today's records: without this a night worker
  // reads "Not in yet" while working after midnight, and "Checked out" with no check-in time once done.
  type TodayAttendance = (typeof employeesRaw)[number]["attendances"][number];
  const overnightByUser = new Map<string, TodayAttendance>();
  const noCheckInToday = employeesRaw.filter((e) => !e.attendances.some((a) => a.type === "CHECK_IN"));
  if (noCheckInToday.length > 0) {
    const today0 = startOfISTDay();
    const yesterdayIns = await prisma.attendance.findMany({
      where: {
        type: "CHECK_IN",
        userId: { in: noCheckInToday.map((e) => e.id) },
        timestamp: { gte: new Date(today0.getTime() - 24 * 3600_000), lt: today0 },
      },
      orderBy: { timestamp: "desc" },
      select: { id: true, userId: true, type: true, timestamp: true, lateMinutes: true, leaveType: true, faceVerifyStatus: true, recordedOffline: true, offlineOutsideArea: true },
    });
    const lastIn = new Map<string, (typeof yesterdayIns)[number]>();
    for (const r of yesterdayIns) if (!lastIn.has(r.userId)) lastIn.set(r.userId, r);
    await Promise.all(
      [...lastIn.values()].map(async (r) => {
        const emp = noCheckInToday.find((e) => e.id === r.userId);
        // Closed after midnight today (a check-out dated today after that check-in), or still open on an overnight shift.
        const closedToday = emp?.attendances.some((a) => a.type === "CHECK_OUT" && a.timestamp > r.timestamp);
        const stillOpen = closedToday ? false : Boolean(await findActiveCheckIn(r.userId));
        if (closedToday || stillOpen) overnightByUser.set(r.userId, r);
      }),
    );
  }

  const employees = employeesRaw.map((e) => {
    const checkIn = e.attendances.find((a) => a.type === "CHECK_IN") ?? overnightByUser.get(e.id);
    // Only a check-out after today's check-in counts (an overnight shift closes last night's session after midnight).
    const checkOut = e.attendances.find(
      (a) => a.type === "CHECK_OUT" && (!checkIn || a.timestamp > checkIn.timestamp),
    );
    const leave = leaveByUser.get(e.id);
    return {
      id: e.id,
      employeeCode: e.employeeCode,
      name: e.name,
      workMode: e.workMode,
      checkInAt: checkIn ? checkIn.timestamp.toISOString() : null,
      checkOutAt: checkOut ? checkOut.timestamp.toISOString() : null,
      lateMinutes: checkIn?.lateMinutes ?? null,
      leaveType: checkIn?.leaveType ?? "NONE",
      faceSkipped: checkIn?.faceVerifyStatus === "UNAVAILABLE",
      resumedCount: resumedByUser.get(e.id) ?? 0,
      recordedOffline: checkIn?.recordedOffline ?? false,
      offlineOutsideArea: checkIn?.offlineOutsideArea ?? false,
      location: locationByUser.get(e.id) ?? null,
      outsideSince: outsideSinceByUser.get(e.id) ?? null,
      onLeaveToday: leave
        ? {
            requestId: leave.id,
            type: leave.type,
            isQuickMarked: leave.markedByAdmin,
          }
        : null,
    };
  });

  const currentlyIn = employees.filter((e) => e.checkInAt && !e.checkOutAt).length;
  const lateToday = employees.filter((e) => e.lateMinutes !== null && e.lateMinutes > 0).length;

  const total = employeesRaw.length;
  const checkedOut = employees.filter((e) => e.checkOutAt).length;
  const onLeave = employees.filter((e) => e.onLeaveToday).length;
  const notIn = employees.filter((e) => !e.checkInAt && !e.onLeaveToday).length;
  const presentPct = total ? Math.round((currentlyIn / total) * 100) : 0;

  const { greeting, dateLabel } = istGreeting();
  const firstName = session.user.name?.trim().split(/\s+/)[0];

  // Today's attendance split, drawn as one stacked bar.
  const segments = [
    { label: "Working", value: currentlyIn, bar: "bg-emerald-500", dot: "bg-emerald-500" },
    { label: "Checked out", value: checkedOut, bar: "bg-slate-400", dot: "bg-slate-400" },
    { label: "On leave", value: onLeave, bar: "bg-indigo-500", dot: "bg-indigo-500" },
    { label: "Not in yet", value: notIn, bar: "bg-amber-400", dot: "bg-amber-400" },
  ];

  return (
    <Page>
      <PageHeader
        eyebrow={dateLabel}
        title={`${greeting}${firstName ? `, ${firstName}` : ""}`}
        subtitle="Here is how your team is doing today."
        actions={
          <Link href="/admin/employees" className={BTN_PRIMARY}>
            <UserPlus className="h-4 w-4" />
            Add employee
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total employees" value={total} icon={Users} tone="indigo" hint="Active on your plan" />
        <StatCard
          label="Working now"
          value={currentlyIn}
          icon={UserCheck}
          tone="green"
          hint={`${presentPct}% of your team is in`}
          progress={presentPct}
        />
        <StatCard
          label="Late today"
          value={lateToday}
          icon={Clock}
          tone="amber"
          hint={lateToday === 0 ? "Everyone is on time" : "Checked in after their shift start"}
        />
        <StatCard
          label="On leave"
          value={onLeave}
          icon={CalendarOff}
          tone="slate"
          hint={onLeave === 0 ? "No one is away today" : "Approved leave covering today"}
        />
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-slate-900">Today at a glance</h2>
          <p className="text-[12px] text-slate-500">
            {total} {total === 1 ? "employee" : "employees"}
          </p>
        </div>
        <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100">
          {total > 0 &&
            segments
              .filter((s) => s.value > 0)
              .map((s) => (
                <div
                  key={s.label}
                  className={`${s.bar} first:rounded-l-full last:rounded-r-full`}
                  style={{ width: `${(s.value / total) * 100}%` }}
                  title={`${s.label}: ${s.value}`}
                />
              ))}
        </div>
        <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
          {segments.map((s) => (
            <li key={s.label} className="flex items-center gap-2 text-[13px] text-slate-600">
              <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} />
              {s.label}
              <span className="font-semibold tabular-nums text-slate-900">{s.value}</span>
            </li>
          ))}
        </ul>
      </Card>


      <DashboardWorkspace employees={employees} office={await officeQ} />
    </Page>
  );
}
