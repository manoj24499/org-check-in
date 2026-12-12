import { notFound } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Hourglass, Presentation } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Avatar, CARD, EmptyState, Page, PageHeader, Pill, StatCard } from "@/components/admin/ui";
import MeetingReviewButtons from "@/components/admin/MeetingReviewButtons";
import { workDayKey } from "@/lib/meetings";

export const metadata = { title: "Meetings" };

export const dynamic = "force-dynamic";

const dayTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const timeOnly = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

function minutesBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

const dayOnly = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

/** "2026-12-11" → "Fri, 11 Dec". */
function fmtDayKey(key: string) {
  return dayOnly.format(new Date(`${key}T00:00:00Z`));
}

/**
 * Meetings employees added outside their shift hours (before or after), no check-in needed. Each waits here for
 * the admin: approving one adds its time to the employee's worked hours on its work day (a meeting before
 * 6:00 AM counts on the day before). A meeting inside shift hours is never logged (the app and API refuse it).
 */
export default async function MeetingsPage() {
  const session = await auth();
  if (!session?.user.organizationId) notFound();
  const organizationId = session.user.organizationId;

  const now = new Date();
  const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const meetings = await prisma.meeting.findMany({
    where: { OR: [{ status: "PENDING" }, { endAt: { gte: since } }], user: { organizationId } },
    orderBy: { startAt: "desc" },
    take: 300,
    select: {
      id: true,
      title: true,
      startAt: true,
      endAt: true,
      createdAt: true,
      status: true,
      reviewedByName: true,
      user: { select: { id: true, name: true, employeeCode: true } },
    },
  });

  const pending = meetings.filter((m) => m.status === "PENDING").sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const reviewed = meetings.filter((m) => m.status !== "PENDING");
  const approved = reviewed.filter((m) => m.status === "APPROVED").length;

  const Row = ({ m }: { m: (typeof meetings)[number] }) => (
    <li className="flex flex-wrap items-start gap-3 px-5 py-4">
      <Avatar name={m.user.name} size={32} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/employees/${m.user.id}`} className="text-[14px] font-semibold text-slate-900 hover:text-orange-600">
            {m.user.name}
          </Link>
          <span className="text-xs text-slate-500">{m.user.employeeCode}</span>
          {m.startAt <= now && m.endAt > now ? <Pill tone="orange">In progress</Pill> : null}
        </div>
        <p className="mt-1 text-[13px] text-slate-700">{m.title}</p>
        <p className="mt-1 text-xs tabular-nums text-slate-500">
          {dayTime.format(m.startAt)} to {timeOnly.format(m.endAt)} · {minutesBetween(m.startAt, m.endAt)} min · logged{" "}
          {dayTime.format(m.createdAt)}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">Counts on {fmtDayKey(workDayKey(m.startAt))}</p>
      </div>
      {m.status === "PENDING" ? (
        <MeetingReviewButtons id={m.id} />
      ) : (
        <Pill tone={m.status === "APPROVED" ? "green" : "red"} dot>
          {m.status === "APPROVED" ? "Approved" : "Declined"}
          {m.reviewedByName ? ` · ${m.reviewedByName}` : ""}
        </Pill>
      )}
    </li>
  );

  return (
    <Page>
      <PageHeader
        eyebrow="Requests"
        title="Meetings"
        subtitle="Meetings employees added outside their shift hours. Approve one to add its time to their worked hours on the day shown (a meeting before 6 AM counts on the day before). Time they were already checked in for isn't counted twice."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Waiting" value={pending.length} hint="Need your approval" icon={Hourglass} tone="orange" />
        <StatCard label="Approved" value={approved} hint="Last 30 days" icon={CheckCircle2} tone="green" />
        <StatCard label="Reviewed" value={reviewed.length} hint="Last 30 days" icon={Presentation} tone="indigo" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <section>
          <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">Waiting for approval</h2>
          {pending.length === 0 ? (
            <div className={CARD}>
              <EmptyState icon={Hourglass} title="Nothing waiting" text="Meetings employees add appear here for you to approve." />
            </div>
          ) : (
            <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
              {pending.map((m) => (
                <Row key={m.id} m={m} />
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">Reviewed, last 30 days</h2>
          {reviewed.length === 0 ? (
            <div className={CARD}>
              <EmptyState icon={Presentation} title="Nothing yet" text="Approved and declined meetings are kept here for 30 days." />
            </div>
          ) : (
            <ul className={`${CARD} divide-y divide-black/[0.06] overflow-hidden`}>
              {reviewed.map((m) => (
                <Row key={m.id} m={m} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}
