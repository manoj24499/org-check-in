import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCalendarSpecialDays } from "@/lib/timeOff";
import { loadMeetingCredits } from "@/lib/meetings";
import EmployeeActions from "@/components/EmployeeActions";
import AttendanceCalendar from "@/components/AttendanceCalendar";
import { loadDayExtras } from "@/lib/dayBreakdown";
import ManualEntryButton from "@/components/ManualEntryButton";
import ShiftScheduleEditor from "@/components/ShiftScheduleEditor";
import EmployeeDobEditor from "@/components/EmployeeDobEditor";
import EmployeeWorkProfileEditor from "@/components/EmployeeWorkProfileEditor";
import EditEmployeeDetailsButton from "@/components/EditEmployeeDetailsButton";
import { RecentActivityList } from "@/components/RecentActivityList";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { Avatar, CARD, Page, Pill } from "@/components/admin/ui";
import { backfillPermissionPauses } from "@/lib/permissionBackfill";

export const metadata = { title: "Employee" };

export const dynamic = "force-dynamic";

// Must match lib/employeeCleanup.ts's RETENTION_DAYS — duplicated here as a
// plain constant rather than importing it, since it's just one integer and
// this keeps the page from depending on the cleanup module's internals.
const DELETION_RETENTION_DAYS = 7;

const WORK_MODE_LABEL: Record<string, string> = {
  OFFICE: "Office",
  WFH: "Work from home",
  FIELD: "Field",
  HYBRID: "Hybrid",
};

export default async function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user.organizationId) notFound();

  // Explicit `select` on the attendances relation — same egress-audit fix as
  // my-page/api/admin/employees/[id]/attendance: this was pulling up to 2000
  // full Attendance rows (photo bytes included) per employee-detail-page
  // view, and the RecentActivityList/AttendanceCalendar below never render
  // photo bytes directly (only `hasPhoto`).
  // Scoped to the admin's own organization — not found (rather than someone
  // else's data) if this id belongs to a different org.
  const employee = await prisma.user.findUnique({
    where: { id, organizationId: session.user.organizationId },
    include: {
      attendances: {
        orderBy: { timestamp: "desc" },
        take: 2000,
        select: {
          id: true,
          type: true,
          method: true,
          timestamp: true,
          hasPhoto: true,
          faceVerifyStatus: true,
          recordedOffline: true,
          offlineOutsideArea: true,
          offlineTimeVerified: true,
          pauses: { orderBy: { pausedAt: "asc" }, select: { id: true, pausedAt: true, resumedAt: true, timedPermissionId: true, isBreak: true } },
          // Office / Home / Transit (HYBRID) or Office / Field (FIELD) timeline —
          // empty for everyone else. Transit is excluded from worked hours.
          workSegments: {
            orderBy: { startedAt: "asc" },
            select: { mode: true, heading: true, startedAt: true, endedAt: true },
          },
        },
      },
    },
  });
  // `include` above already brings back every scalar column (deactivatedAt
  // included) alongside the relation — no separate select needed.

  if (!employee || employee.role !== "EMPLOYEE") notFound();

  // A permission with no location update during it got no pause: add it now, so the hours below are right.
  await backfillPermissionPauses({ userId: employee.id });
  const [specialDays, shiftAssignments, shifts, meetingCredits, dayExtras] = await Promise.all([
    getCalendarSpecialDays(employee.id, session.user.organizationId),
    prisma.shiftAssignment.findMany({
      where: { userId: employee.id },
      select: { weekday: true, shiftId: true },
    }),
    prisma.shift.findMany({
      where: { organizationId: session.user.organizationId },
      orderBy: { startTime: "asc" },
      select: { id: true, name: true, startTime: true, endTime: true },
    }),
    // Approved meetings: their time is added to the calendar day they count on (see lib/meetings.ts).
    loadMeetingCredits({ userId: employee.id }),
    // Permissions and overtime per day, shown separately from worked hours in the day detail.
    loadDayExtras(employee.id),
  ]);
  const meetings = meetingCredits.map((m) => ({
    id: m.id,
    dayKey: m.dayKey,
    title: m.title,
    startAt: m.startAt.toISOString(),
    endAt: m.endAt.toISOString(),
    creditMs: m.creditMs,
  }));

  const attendances = employee.attendances.map((r) => ({
    id: r.id,
    type: r.type,
    method: r.method,
    timestamp: r.timestamp.toISOString(),
    hasPhoto: r.hasPhoto,
    faceVerifyStatus: r.faceVerifyStatus,
    recordedOffline: r.recordedOffline,
    offlineOutsideArea: r.offlineOutsideArea,
    offlineTimeVerified: r.offlineTimeVerified,
    pauses: r.pauses.map((p) => ({
      id: p.id,
      pausedAt: p.pausedAt.toISOString(),
      resumedAt: p.resumedAt?.toISOString() ?? null,
      reason: p.isBreak ? ("break" as const) : p.timedPermissionId ? ("permission" as const) : ("geofence" as const),
    })),
    segments: r.workSegments.map((s) => ({
      mode: s.mode,
      heading: s.heading,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
    })),
  }));

  return (
    <Page>
      <div className="flex flex-col gap-4">
        <Link
          href="/admin/employees"
          className="inline-flex w-fit items-center gap-2 text-sm font-medium text-slate-500 transition-colors hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Employees
        </Link>

        <div className={`${CARD} overflow-hidden`}>
          <div className="h-24 bg-[#1d1f26] bg-[radial-gradient(420px_160px_at_85%_-20%,rgba(240,100,0,0.55),transparent_70%),radial-gradient(300px_120px_at_0%_120%,rgba(99,102,241,0.35),transparent_70%)]" />
          <div className="px-6 pb-6">
            <div className="-mt-11 flex flex-wrap items-start gap-x-5 gap-y-3">
              {employee.hasProfilePhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/admin/employees/${employee.id}/profile-photo`}
                  alt={employee.name}
                  className="h-[88px] w-[88px] shrink-0 rounded-2xl object-cover shadow-md ring-4 ring-white"
                />
              ) : (
                <span className="rounded-2xl shadow-md ring-4 ring-white">
                  <Avatar name={employee.name} size={88} />
                </span>
              )}
              <div className="min-w-0 sm:mt-[52px]">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="break-words text-[26px] font-semibold leading-tight tracking-[-0.03em] text-slate-900">
                    {employee.name}
                  </h1>
                  <Pill tone={employee.active ? "green" : "slate"} dot>
                    {employee.active ? "Active" : "Deactivated"}
                  </Pill>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
                  <span className="font-mono text-[13px] text-slate-600">{employee.employeeCode}</span>
                  <span className="text-slate-300">&middot;</span>
                  <span className="break-all">{employee.email}</span>
                </p>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2 sm:mt-[56px]">
                <Pill tone="indigo">{WORK_MODE_LABEL[employee.workMode] ?? employee.workMode}</Pill>
                {employee.faceVerificationEnabled && <Pill tone="green">Face verification on</Pill>}
                <EditEmployeeDetailsButton employeeId={employee.id} name={employee.name} email={employee.email} />
              </div>
            </div>
          </div>
        </div>

        {!employee.active && employee.deactivatedAt && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              Deactivated on{" "}
              {employee.deactivatedAt.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}.
              Unless reactivated first, this employee and their attendance/reimbursement/leave history will be{" "}
              <strong>permanently deleted</strong> on{" "}
              {new Date(
                employee.deactivatedAt.getTime() + DELETION_RETENTION_DAYS * 24 * 60 * 60 * 1000,
              ).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}{" "}
              (a CSV snapshot is kept — see{" "}
              <Link href="/admin/employees/deleted" className="font-semibold underline hover:no-underline">
                Deleted employees
              </Link>
              ).
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-6">
        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)]">
          <h2 className="mb-4 text-[16px] font-semibold tracking-[-0.01em] text-slate-900">
            Credentials
          </h2>
          <EmployeeActions
            employeeId={employee.id}
            active={employee.active}
            faceVerificationEnabled={employee.faceVerificationEnabled}
            faceVerificationExempt={employee.faceVerificationExempt}
            device={{
              bound: !!employee.boundDeviceId,
              boundLabel: employee.boundDeviceLabel,
              boundAt: employee.boundDeviceAt?.toISOString() ?? null,
              pending: !!employee.pendingDeviceId,
              pendingLabel: employee.pendingDeviceLabel,
              pendingAt: employee.pendingDeviceAt?.toISOString() ?? null,
            }}
            browser={{
              bound: !!employee.boundBrowserId,
              boundLabel: employee.boundBrowserLabel,
              boundAt: employee.boundBrowserAt?.toISOString() ?? null,
              pending: !!employee.pendingBrowserId,
              pendingLabel: employee.pendingBrowserLabel,
              pendingAt: employee.pendingBrowserAt?.toISOString() ?? null,
              bound2: !!employee.boundBrowser2Id,
              bound2Label: employee.boundBrowser2Label,
              bound2At: employee.boundBrowser2At?.toISOString() ?? null,
            }}
          />
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)]">
          <h2 className="mb-1 text-[16px] font-semibold tracking-[-0.01em] text-slate-900">Role</h2>
          <p className="mb-4 text-sm text-slate-500">What the employee does. Shown under their name on My Page and in the phone app.</p>
          <EmployeeWorkProfileEditor
            employeeId={employee.id}
            jobTitle={employee.jobTitle}
          />
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)]">
          <h2 className="mb-1 text-[16px] font-semibold tracking-[-0.01em] text-slate-900">Date of birth</h2>
          <p className="mb-4 text-sm text-slate-500">
            Shown to teammates as day and month only, in the upcoming birthdays list on My Page.
          </p>
          <EmployeeDobEditor employeeId={employee.id} value={employee.dateOfBirth ? employee.dateOfBirth.toISOString().slice(0, 10) : null} />
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)]">
          <h2 className="mb-4 text-[16px] font-semibold tracking-[-0.01em] text-slate-900">
            Shift &amp; Lateness
          </h2>
          <p className="text-secondary text-sm mb-4">
            A day left as &quot;No shift&quot; isn&apos;t tracked for lateness.
          </p>
          <ShiftScheduleEditor
            userId={employee.id}
            shifts={shifts}
            initialAssignments={shiftAssignments}
          />
          <Link
            href="/admin/shifts"
            className="inline-flex items-center gap-1.5 mt-4 text-sm font-semibold text-primary hover:text-primary-dark transition-colors"
          >
            Manage shift definitions →
          </Link>
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)] p-6">
          <h2 className="mb-4 text-[16px] font-semibold tracking-[-0.01em] text-slate-900">
            Recent Activity
          </h2>
          <RecentActivityList records={attendances} />
        </div>

        <div className="rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-20px_rgba(16,24,40,0.14)] p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-slate-900">Attendance Calendar</h2>
            <ManualEntryButton employeeId={employee.id} employeeName={employee.name} />
          </div>
          <AttendanceCalendar
            attendances={attendances}
            specialDays={specialDays}
            meetings={meetings}
            permissions={dayExtras.permissions}
            overtime={dayExtras.overtime}
            layout="split"
            editable
            workMode={employee.workMode}
          />
        </div>
      </div>
    </Page>
  );
}
