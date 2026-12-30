"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  Clock,
  CalendarDays,
  X,
  Pencil,
  Check,
  ScanFace,
  ScanEye,
  CalendarCheck,
  Timer,
  CircleAlert,
  WifiOff,
  MapPinOff,
  RotateCcw,
} from "lucide-react";
import { computeSegmentSplit, computeWorkedMs, pausedMsWithin } from "@/lib/attendanceHours";
import { istHHmmOrNull } from "@/lib/istTime";

type AttendanceRecord = {
  id: string;
  type: "CHECK_IN" | "CHECK_OUT";
  method: string;
  timestamp: string;
  hasPhoto?: boolean;
  // Absent on older serialized data that predates this field, same as
  // pauses[].reason below — treated identically to "NOT_CHECKED" (no badge).
  faceVerifyStatus?: "NOT_CHECKED" | "MATCHED" | "MISMATCH" | "UNAVAILABLE";
  // Saved on the phone while offline and sent later (see /api/kiosk/scan). Absent on older serialized data.
  recordedOffline?: boolean;
  offlineOutsideArea?: boolean;
  offlineTimeVerified?: boolean | null;
  // "permission": this pause was opened by an approved TimedPermission
  // request, not a detected geofence departure — see AttendancePause.
  // timedPermissionId. Falls back to "geofence" for older serialized data
  // that predates this field.
  // `id` is only sent to the admin employee page, for "Count as worked".
  pauses?: { id?: string; pausedAt: string; resumedAt: string | null; reason?: "geofence" | "permission" | "break" }[];
  // The CHECK_IN's work-segment timeline (FIELD: Office/Field; HYBRID:
  // Office/Transit/Home) — absent/empty for everyone else. TRANSIT time is
  // not work, so it's left out of the hours below.
  segments?: {
    mode: "OFFICE" | "FIELD" | "HOME" | "TRANSIT";
    heading?: "OFFICE" | "FIELD" | "HOME" | "TRANSIT" | null;
    startedAt: string;
    endedAt: string | null;
  }[];
};

type Event = AttendanceRecord & { date: Date };

export type CalendarSpecialDay = { kind: "holiday" | "leave"; label: string };

/** An approved meeting whose time counts on `dayKey` (IST "YYYY-MM-DD", see lib/meetings.ts's workDayKey). */
export type CalendarMeeting = { id: string; dayKey: string; title: string; startAt: string; endAt: string; creditMs: number };

/** A permission or overtime request of a session, keyed by its work day (see lib/dayBreakdown.ts). */
export type { DayPermission as CalendarPermission, DayOvertime as CalendarOvertime } from "@/lib/dayBreakdown";
import type { DayPermission, DayOvertime } from "@/lib/dayBreakdown";
// Same text as NOT_PAUSED_LABEL in lib/dayBreakdown.ts (that file reads the database, so it can't be imported here).
const NOT_PAUSED = { upcoming: "Not started yet", running: "Not paused yet", outside: "Outside work time" } as const;

const DECISION_LABEL = { PENDING: "Waiting for approval", APPROVED: "Approved", REJECTED: "Declined" } as const;

/** Paused time of the given reasons inside a day's sessions, overlapping pauses counted once. */
function pausedForDay(list: Event[] | undefined, reasons: ("geofence" | "permission" | "break")[]) {
  if (!list) return 0;
  let total = 0;
  let openIn: Event | null = null;
  const close = (end: Date) => {
    if (!openIn) return;
    const pauses = (openIn.pauses ?? [])
      .filter((p) => reasons.includes(p.reason ?? "geofence"))
      .map((p) => ({ pausedAt: new Date(p.pausedAt), resumedAt: p.resumedAt ? new Date(p.resumedAt) : null }));
    total += pausedMsWithin(openIn.date, end, pauses);
  };
  for (const e of list) {
    if (e.type === "CHECK_IN") openIn = e;
    else if (e.type === "CHECK_OUT" && openIn) {
      close(e.date);
      openIn = null;
    }
  }
  return total;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function toSegmentIntervals(segments: AttendanceRecord["segments"]) {
  return (segments ?? []).map((s) => ({
    mode: s.mode,
    startedAt: new Date(s.startedAt),
    endedAt: s.endedAt ? new Date(s.endedAt) : null,
  }));
}

const SEGMENT_LABEL = { OFFICE: "Office", HOME: "Home", TRANSIT: "Transit", FIELD: "Field" } as const;
const SEGMENT_BADGE = {
  OFFICE: "bg-indigo-50 text-indigo-700 border-indigo-200",
  HOME: "bg-emerald-50 text-emerald-700 border-emerald-200",
  TRANSIT: "bg-surface text-muted-2 border-border",
  FIELD: "bg-amber-50 text-amber-700 border-amber-200",
} as const;

function formatMinutes(ms: number) {
  const mins = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

function hoursForDay(list: Event[] | undefined) {
  if (!list) return 0;
  let total = 0;
  let openIn: Event | null = null;
  for (const e of list) {
    if (e.type === "CHECK_IN") {
      openIn = e;
    } else if (e.type === "CHECK_OUT" && openIn) {
      const pauses = (openIn.pauses ?? []).map((p) => ({
        pausedAt: new Date(p.pausedAt),
        resumedAt: p.resumedAt ? new Date(p.resumedAt) : null,
      }));
      total += computeWorkedMs(openIn.date, e.date, pauses, toSegmentIntervals(openIn.segments)) / (1000 * 60 * 60);
      openIn = null;
    }
  }
  return total;
}

function formatTimeOfDay(d: Date) {
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// "break": the gap between a check-out and the "Resume work" that reopened the same day.
const PAUSE_REASON_LABEL = { geofence: "Geofence", permission: "Permission", break: "Break after check-out" } as const;

// NOT_CHECKED (or missing, for older data) renders no badge at all — it just
// means face verification wasn't enabled for this employee/record, which
// isn't worth calling out on every single row.
const FACE_STATUS_BADGE = {
  MATCHED: { label: "Face verified", icon: ScanFace, className: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  MISMATCH: { label: "Face mismatch", icon: ScanEye, className: "bg-red-50 text-red-600 border-red-200" },
  UNAVAILABLE: { label: "Face check unavailable", icon: ScanEye, className: "bg-amber-50 text-amber-700 border-amber-200" },
} as const;

function dayStatus(list: Event[] | undefined) {
  if (!list || list.length === 0) return "none" as const;
  const hasIn = list.some((e) => e.type === "CHECK_IN");
  const hasOut = list.some((e) => e.type === "CHECK_OUT");
  return hasIn && hasOut ? ("complete" as const) : ("partial" as const);
}

export default function AttendanceCalendar({
  attendances,
  specialDays = {},
  layout = "stacked",
  editable = false,
  workMode,
  meetings = [],
  permissions = [],
  overtime = [],
}: {
  attendances: AttendanceRecord[];
  /** Every permission of each session (any decision; they all pause work). */
  permissions?: DayPermission[];
  /** Overtime requests, with the time worked past the shift end. */
  overtime?: DayOvertime[];
  /** Approved meetings: their time is added to the day they count on. */
  meetings?: CalendarMeeting[];
  /** Keyed "YYYY-MM-DD" — see lib/timeOff.ts's getCalendarSpecialDays. A day
   * with no attendance record renders as a bare blank cell unless it has an
   * entry here, so an approved leave day or a public holiday reads as such
   * instead of looking like an unexplained gap. */
  specialDays?: Record<string, CalendarSpecialDay>;
  /** "split" puts the calendar grid on the left and the summary/day-detail on the right — better for a full-width card. Defaults to the original stacked layout. */
  layout?: "stacked" | "split";
  /** Lets an admin correct a record's time (see /api/admin/attendance/[id])
   * — e.g. a stale-checkin auto-checkout's estimate was wrong. Off by
   * default: an employee viewing their own history (my-page) must never be
   * able to edit their own attendance, only an admin viewing someone else's. */
  editable?: boolean;
  /** The employee's work mode. A hybrid employee who has only been at the office so far still gets the Office / Home / Transit totals, not Office / Field. */
  workMode?: string;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  // "Count as worked": the away pause whose reason box is open.
  const [countingId, setCountingId] = useState<string | null>(null);
  const [countReason, setCountReason] = useState("");
  const [savingCount, setSavingCount] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const events = useMemo<Event[]>(
    () =>
      attendances
        .map((a) => ({ ...a, date: new Date(a.timestamp) }))
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
    [attendances],
  );

  // Days are keyed by the day each SESSION started. A check-out is filed under the check-in it closes, even when
  // it falls after midnight (an overnight shift such as 3:30 PM – 12:30 AM): grouping by each record's own date
  // would leave the shift's day without a check-out and show a stray check-out on the next day.
  const byDay = useMemo(() => {
    const map = new Map<string, Event[]>();
    const add = (key: string, e: Event) => {
      const list = map.get(key) ?? [];
      list.push(e);
      map.set(key, list);
    };
    let openKey: string | null = null;
    for (const e of events) {
      if (e.type === "CHECK_IN") {
        const key = dateKey(e.date);
        add(key, e);
        openKey = key;
      } else if (openKey) {
        add(openKey, e);
        openKey = null;
      } else {
        add(dateKey(e.date), e);
      }
    }
    return map;
  }, [events]);

  const meetingsByDay = useMemo(() => {
    const map = new Map<string, CalendarMeeting[]>();
    for (const m of meetings) map.set(m.dayKey, [...(map.get(m.dayKey) ?? []), m]);
    return map;
  }, [meetings]);
  const meetingHours = (key: string | null) =>
    key ? (meetingsByDay.get(key) ?? []).reduce((sum, m) => sum + m.creditMs, 0) / (1000 * 60 * 60) : 0;

  const latest = events[events.length - 1]?.date ?? new Date();
  const [viewDate, setViewDate] = useState(
    () => new Date(latest.getFullYear(), latest.getMonth(), 1),
  );
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  // Which way the month grid slides in (visual only).
  const [navDir, setNavDir] = useState(1);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const monthStartWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  const todayKey = dateKey(today);

  const monthSummary = (() => {
    let daysPresent = 0;
    let totalHours = 0;
    let incompleteDays = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(new Date(year, month, d));
      const list = byDay.get(key);
      totalHours += meetingHours(key);
      if (!list || list.length === 0) continue;
      daysPresent++;
      totalHours += hoursForDay(list);
      if (dayStatus(list) === "partial") incompleteDays++;
    }
    return { daysPresent, totalHours, incompleteDays };
  })();

  const cells: (number | null)[] = [
    ...Array(monthStartWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const selectedKey = selectedDay ? dateKey(new Date(year, month, selectedDay)) : null;
  const selectedList = selectedKey ? byDay.get(selectedKey) : undefined;
  const selectedMeetings = selectedKey ? (meetingsByDay.get(selectedKey) ?? []) : [];
  const selectedHours = hoursForDay(selectedList) + meetingHours(selectedKey);
  const selectedSpecial = selectedKey && !selectedList?.length ? specialDays[selectedKey] : undefined;
  // Day breakdown: each kind of time on its own line.
  const selectedPermissions = selectedKey ? permissions.filter((p) => p.dayKey === selectedKey) : [];
  const selectedOvertime = selectedKey ? overtime.filter((o) => o.dayKey === selectedKey) : [];
  const selectedLeave = selectedKey && specialDays[selectedKey]?.kind === "leave" ? specialDays[selectedKey] : undefined;
  const selectedWorkMs = hoursForDay(selectedList) * 3_600_000;
  const selectedPermissionMs = pausedForDay(selectedList, ["permission"]);
  const selectedAwayMs = pausedForDay(selectedList, ["geofence", "break"]);
  const selectedMeetingMs = meetingHours(selectedKey) * 3_600_000;
  const selectedOvertimeMs = selectedOvertime.reduce((sum, o) => sum + (o.overtimeMs ?? 0), 0);
  const showBreakdown =
    (selectedList?.length ?? 0) > 0 || selectedMeetings.length > 0 || selectedPermissions.length > 0 || selectedOvertime.length > 0;

  function changeMonth(delta: number) {
    setNavDir(delta);
    setViewDate(new Date(year, month + delta, 1));
    setSelectedDay(null);
  }

  function goToToday() {
    setViewDate(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDay(today.getDate());
  }

  function startEdit(e: Event) {
    setEditingId(e.id);
    setEditValue(istHHmmOrNull(e.date) ?? "");
    setEditError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditError(null);
  }

  async function saveEdit(e: Event) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(editValue);
    if (!match) {
      setEditError("Enter a valid time.");
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/admin/attendance/${e.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // The server places the time on the record's own work day; a check-out before 6 AM may be the next morning.
        body: JSON.stringify({ time: editValue }),
      });
      const data = await res.json().catch(() => ({ error: "Unexpected server response." }));
      if (!res.ok) {
        setEditError(data.error ?? "Something went wrong.");
        return;
      }
      setEditingId(null);
      router.refresh();
    } finally {
      setSavingEdit(false);
    }
  }

  async function countAsWorked(checkInId: string, pauseId: string) {
    setSavingCount(true);
    setCountError(null);
    try {
      const res = await fetch(`/api/admin/attendance/${checkInId}/pauses/${pauseId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: countReason }),
      });
      const data = await res.json().catch(() => ({ error: "Unexpected server response." }));
      if (!res.ok) {
        setCountError(data.error ?? "Something went wrong.");
        return;
      }
      setCountingId(null);
      router.refresh();
    } catch {
      setCountError("Could not reach the server. Try again.");
    } finally {
      setSavingCount(false);
    }
  }

  const monthNav = (
    <div className="flex items-center justify-between">
      <button
        onClick={() => changeMonth(-1)}
        className="grid h-9 w-9 place-items-center rounded-full text-muted transition-all duration-200 hover:bg-primary/10 hover:text-primary active:scale-90"
        aria-label="Previous month"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        onClick={goToToday}
        className="flex items-center gap-2 rounded-full px-4 py-1.5 transition-all duration-200 hover:bg-primary/10 active:scale-95"
        title="Jump to today"
      >
        <CalendarDays className="w-4 h-4 text-primary" />
        <span className="text-[15px] font-semibold tracking-tight text-foreground">
          {viewDate.toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          })}
        </span>
      </button>
      <button
        onClick={() => changeMonth(1)}
        className="grid h-9 w-9 place-items-center rounded-full text-muted transition-all duration-200 hover:bg-primary/10 hover:text-primary active:scale-90"
        aria-label="Next month"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );

  const monthSummaryEl = (
    <div className="grid grid-cols-3 gap-3">
      {[
        { label: "Days present", value: String(monthSummary.daysPresent), icon: CalendarCheck, accent: true },
        { label: "Total hours", value: formatMinutes(monthSummary.totalHours * 3_600_000), icon: Timer, accent: false },
        { label: "Incomplete", value: String(monthSummary.incompleteDays), icon: CircleAlert, accent: false },
      ].map((s) => (
        <div
          key={s.label}
          className={`lift rounded-2xl border px-3 py-3 ${
            s.accent ? "border-primary/25 bg-primary/[0.06]" : "border-border bg-surface"
          }`}
        >
          <s.icon className={`h-4 w-4 ${s.accent ? "text-primary" : "text-muted"}`} />
          <p className={`mt-2 whitespace-nowrap ${s.value.length > 5 ? "text-xl" : "text-2xl"} font-semibold leading-none tracking-tight tabular-nums ${s.accent ? "text-primary" : "text-foreground"}`}>
            {s.value}
          </p>
          <p className="mt-1.5 text-[11px] font-medium text-secondary">{s.label}</p>
        </div>
      ))}
    </div>
  );

  const weekdayHeader = (
    <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted tracking-wider">
      {WEEKDAYS.map((w) => (
        <div key={w}>{w}</div>
      ))}
    </div>
  );

  const dayGrid = (
    <div
      key={`${year}-${month}`}
      className="cal-swap grid grid-cols-7 gap-1.5"
      style={{ ["--cal-from" as string]: `${navDir * 14}px` }}
    >
      {cells.map((day, i) => {
        if (day === null) return <div key={`blank-${i}`} />;
        const cellDate = new Date(year, month, day);
        const key = dateKey(cellDate);
        const list = byDay.get(key);
        const status = dayStatus(list);
        const isToday = key === todayKey;
        const isSelected = day === selectedDay;
        const isFuture = cellDate > today;
        // Only relevant when there's no actual attendance record — a real
        // check-in/out always takes precedence over a leave/holiday label.
        const special = !list?.length ? specialDays[key] : undefined;

        return (
          <button
            key={key}
            onClick={() => setSelectedDay(isSelected ? null : day)}
            disabled={isFuture}
            className={`cal-day relative aspect-square rounded-xl flex items-center justify-center text-sm font-medium ${
              isSelected
                ? "bg-primary text-white shadow-[0_6px_14px_-6px_rgba(240,100,0,0.7)]"
                : isToday
                  ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/40"
                  : special?.kind === "holiday"
                    ? "bg-sky-50 text-sky-700"
                    : special?.kind === "leave"
                      ? "bg-emerald-50 text-emerald-700"
                      : "text-muted-2 hover:bg-primary/10 hover:text-primary"
            } ${isFuture ? "cursor-not-allowed opacity-30" : "cursor-pointer"}`}
          >
            {day}
            {list && list.length > 0 ? (
              <span
                className={`absolute bottom-1 w-1.5 h-1.5 rounded-full ${
                  isSelected
                    ? "bg-white"
                    : status === "complete"
                      ? "bg-primary"
                      : "bg-amber-500"
                }`}
              />
            ) : special ? (
              <span
                className={`absolute bottom-1 w-1.5 h-1.5 rounded-full ${
                  isSelected ? "bg-white" : special.kind === "holiday" ? "bg-sky-500" : "bg-emerald-500"
                }`}
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );

  const dayDetail = (
    <div key={selectedDay ?? "none"} className="cal-swap rounded-2xl border border-border bg-surface p-4 min-h-[92px]">
      {!selectedDay && (
        <p className="text-sm text-secondary text-center py-2">
          Select a date to see check-in / check-out times.
        </p>
      )}
      {selectedDay && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="font-medium text-foreground">
              {new Date(year, month, selectedDay).toLocaleDateString(
                undefined,
                {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                },
              )}
            </p>
            {selectedHours > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary bg-primary/10 border border-primary/20 rounded-full px-2.5 py-1">
                <Clock className="w-3.5 h-3.5" />
                {formatMinutes(selectedHours * 3_600_000)}
              </span>
            )}
          </div>

          {showBreakdown && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg border border-border bg-white px-3 py-2 text-sm sm:grid-cols-3">
              {[
                { k: "Worked", v: selectedWorkMs, show: true },
                { k: "Permission", v: selectedPermissionMs, show: selectedPermissions.length > 0 || selectedPermissionMs > 0 },
                { k: "Away / breaks", v: selectedAwayMs, show: selectedAwayMs > 0 },
                { k: "Meetings", v: selectedMeetingMs, show: selectedMeetingMs > 0 },
                { k: "Overtime (in worked)", v: selectedOvertimeMs, show: selectedOvertime.length > 0 },
              ]
                .filter((r) => r.show)
                .map((r) => (
                  <div key={r.k} className="flex flex-col">
                    <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">{r.k}</dt>
                    <dd className="font-semibold tabular-nums text-foreground">{formatMinutes(r.v)}</dd>
                  </div>
                ))}
              {selectedLeave && (
                <div className="flex flex-col">
                  <dt className="text-[11px] font-medium uppercase tracking-wide text-muted">Leave</dt>
                  <dd className="font-semibold text-emerald-700">{selectedLeave.label}</dd>
                </div>
              )}
            </dl>
          )}

          {selectedPermissions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Permissions</p>
              {selectedPermissions.map((p) => {
                const from = new Date(p.pausedFrom ?? p.startTime);
                const to = p.pausedTo ? new Date(p.pausedTo) : null;
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg bg-white border border-border px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium tabular-nums">
                        {formatTimeOfDay(from)}–{to ? formatTimeOfDay(to) : p.pausedFrom ? "now" : formatTimeOfDay(new Date(p.endTime))}
                      </span>
                      <span className="text-muted">
                        {" "}
                        · {p.manual ? "Added by admin" : DECISION_LABEL[p.status]}
                        {p.pausedTo && p.pausedTo !== p.endTime ? ` · asked ${formatTimeOfDay(new Date(p.startTime))}–${formatTimeOfDay(new Date(p.endTime))}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-indigo-600">{p.pausedFrom ? formatMinutes(p.pausedMs) : NOT_PAUSED[p.notPaused ?? "upcoming"]}</span>
                  </div>
                );
              })}
            </div>
          )}

          {selectedOvertime.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Overtime</p>
              {selectedOvertime.map((o) => (
                <div key={o.id} className="flex flex-col gap-0.5 rounded-lg bg-white border border-border px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-medium">Until {formatTimeOfDay(new Date(o.estimatedEndAt))}</span>
                      <span className="text-muted"> · {DECISION_LABEL[o.status]}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-amber-700">
                      {o.overtimeMs == null ? "No shift" : formatMinutes(o.overtimeMs)}
                    </span>
                  </div>
                  <span className="text-xs text-muted">Reason: {o.reason}</span>
                  {o.workSummary ? <span className="text-xs text-muted">Summary: {o.workSummary}</span> : null}
                </div>
              ))}
            </div>
          )}

          {selectedMeetings.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Approved meetings</p>
              {selectedMeetings.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg bg-white border border-border px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    {formatTimeOfDay(new Date(m.startAt))}–{formatTimeOfDay(new Date(m.endAt))} · {m.title}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-primary">+{formatMinutes(m.creditMs)}</span>
                </div>
              ))}
            </div>
          )}

          {(!selectedList || selectedList.length === 0) && selectedMeetings.length === 0 &&
            (selectedSpecial ? (
              <p
                className={`text-sm font-medium ${
                  selectedSpecial.kind === "holiday" ? "text-sky-700" : "text-emerald-700"
                }`}
              >
                {selectedSpecial.kind === "holiday" ? "Public holiday" : "Approved leave"} —{" "}
                {selectedSpecial.label}
              </p>
            ) : (
              <p className="text-sm text-secondary">No attendance recorded for this date.</p>
            ))}

          <div className="flex flex-col gap-2">
            {(selectedList ?? []).map((e) => (
              <div
                key={e.id}
                className="flex items-center justify-between gap-3 rounded-lg bg-white border border-border px-3 py-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {e.hasPhoto && (
                    <button
                      onClick={() => setLightboxId(e.id)}
                      className="shrink-0"
                      aria-label="View check-in photo"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/attendance/${e.id}/photo`}
                        alt="Check-in photo"
                        className="w-9 h-9 rounded-md object-cover border border-border hover:opacity-80 transition-opacity"
                      />
                    </button>
                  )}
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold truncate ${
                      e.type === "CHECK_IN" ? "text-primary" : "text-muted"
                    }`}
                  >
                    {e.type === "CHECK_IN" ? (
                      <LogIn className="w-4 h-4 shrink-0" />
                    ) : (
                      <LogOut className="w-4 h-4 shrink-0" />
                    )}
                    {e.type === "CHECK_IN" ? "Check In" : "Check Out"}
                  </span>
                </div>
                {editable && editingId === e.id ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="time"
                      value={editValue}
                      onChange={(ev) => setEditValue(ev.target.value)}
                      className="rounded-md border border-border px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-transparent transition-all"
                      autoFocus
                    />
                    <button
                      onClick={() => saveEdit(e)}
                      disabled={savingEdit}
                      className="p-2.5 -m-1 rounded-md text-primary hover:bg-primary/10 transition disabled:opacity-50"
                      aria-label="Save time"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      onClick={cancelEdit}
                      disabled={savingEdit}
                      className="p-2.5 -m-1 rounded-md text-muted hover:bg-surface transition disabled:opacity-50"
                      aria-label="Cancel"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <span className="text-sm text-muted">
                      {e.date.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span className="inline-flex items-center rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-muted border border-border">
                      {e.method}
                    </span>
                    {e.type === "CHECK_IN" && (e.pauses ?? []).some((p) => p.reason === "break") && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700"
                        title="Checked out earlier and checked in again on the same day. The time away is recorded as a break."
                      >
                        <RotateCcw className="w-3 h-3" />
                        Resumed
                        {(e.pauses ?? []).filter((p) => p.reason === "break").length > 1
                          ? ` ×${(e.pauses ?? []).filter((p) => p.reason === "break").length}`
                          : ""}
                      </span>
                    )}
                    {e.recordedOffline && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
                        title="Saved on the phone while it had no signal and sent later"
                      >
                        <WifiOff className="w-3 h-3" />
                        Recorded offline
                      </span>
                    )}
                    {e.recordedOffline && e.offlineOutsideArea && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
                        title="The saved location was outside the allowed area. Accepted, but worth a look."
                      >
                        <MapPinOff className="w-3 h-3" />
                        Outside area
                      </span>
                    )}
                    {e.recordedOffline && e.offlineTimeVerified === false && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
                        title="The phone could not prove its clock was untouched while offline"
                      >
                        <Clock className="w-3 h-3" />
                        Time unverified
                      </span>
                    )}
                    {e.faceVerifyStatus && e.faceVerifyStatus !== "NOT_CHECKED" && (() => {
                      const badge = FACE_STATUS_BADGE[e.faceVerifyStatus];
                      const Icon = badge.icon;
                      return (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium border ${badge.className}`}
                        >
                          <Icon className="w-3 h-3" />
                          {badge.label}
                        </span>
                      );
                    })()}
                    {editable && (
                      <button
                        onClick={() => startEdit(e)}
                        className="p-2 -m-1 rounded-md text-muted hover:text-foreground hover:bg-surface transition"
                        aria-label="Edit time"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          {editable && editError && <p className="text-xs text-red-600">{editError}</p>}

          {(() => {
            const checkIn = (selectedList ?? []).find((e) => e.type === "CHECK_IN");
            const segments = checkIn?.segments ?? [];
            if (!checkIn || segments.length === 0) return null;
            const checkOut = (selectedList ?? []).find((e) => e.type === "CHECK_OUT" && e.date > checkIn.date);
            const end = checkOut?.date ?? new Date();
            const split = computeSegmentSplit(
              checkIn.date,
              end,
              toSegmentIntervals(segments),
              (checkIn.pauses ?? []).map((p) => ({
                pausedAt: new Date(p.pausedAt),
                resumedAt: p.resumedAt ? new Date(p.resumedAt) : null,
              })),
            );
            const isHybrid = workMode === "HYBRID" || segments.some((s) => s.mode === "HOME" || s.mode === "TRANSIT");
            const totals = isHybrid
              ? [
                  { label: "Office", ms: split.officeMs },
                  { label: "Home", ms: split.homeMs },
                  { label: "Transit (not counted)", ms: split.transitMs },
                ]
              : [
                  { label: "Office", ms: split.officeMs },
                  { label: "Field", ms: split.fieldMs },
                ];
            return (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-medium text-secondary uppercase tracking-wide">
                  Work timeline{checkOut ? "" : " (so far)"}
                </p>
                <div className="flex flex-wrap gap-2 text-xs text-muted-2">
                  {totals.map((t) => (
                    <span key={t.label} className="rounded-lg bg-white border border-border px-2.5 py-1">
                      {t.label}: <span className="font-semibold text-foreground">{formatMinutes(t.ms)}</span>
                    </span>
                  ))}
                </div>
                {segments.map((s, i) => {
                  const startedAt = new Date(s.startedAt);
                  const endedAt = s.endedAt ? new Date(s.endedAt) : null;
                  return (
                    <div
                      key={i}
                      className="flex items-center justify-between gap-3 rounded-lg bg-white border border-border px-3 py-2"
                    >
                      <span className="text-sm text-muted-2">
                        {formatTimeOfDay(startedAt)} – {endedAt ? formatTimeOfDay(endedAt) : "now"}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border ${SEGMENT_BADGE[s.mode]}`}
                      >
                        {SEGMENT_LABEL[s.mode]}
                        {s.mode === "TRANSIT" && (s.heading === "HOME" || s.heading === "OFFICE")
                          ? ` → ${SEGMENT_LABEL[s.heading]}`
                          : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {(() => {
            const checkIn = (selectedList ?? []).find((e) => e.type === "CHECK_IN");
            const pauses = checkIn?.pauses ?? [];
            if (!checkIn || pauses.length === 0) return null;
            const dayFinished = (selectedList ?? []).some((e) => e.type === "CHECK_OUT");
            return (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-medium text-secondary uppercase tracking-wide">
                  Paused time
                </p>
                {pauses.map((p, i) => {
                  const pausedAt = new Date(p.pausedAt);
                  const resumedAt = p.resumedAt ? new Date(p.resumedAt) : null;
                  const reason = p.reason ?? "geofence";
                  const pauseId = p.id;
                  // A permission or break is never worked time, and a day still running would just pause again.
                  const canCount = editable && pauseId && reason === "geofence" && resumedAt && dayFinished;
                  const workedAfterMs =
                    pauseId && countingId === pauseId
                      ? hoursForDay(
                          selectedList?.map((e) => (e.id === checkIn.id ? { ...e, pauses: pauses.filter((x) => x !== p) } : e)),
                        ) * 3_600_000
                      : 0;
                  return (
                    <div key={pauseId ?? i} className="rounded-lg bg-white border border-border px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                      <span className="text-sm text-muted-2">
                        {formatTimeOfDay(pausedAt)} – {resumedAt ? formatTimeOfDay(resumedAt) : "still paused"}
                      </span>
                      <span className="flex items-center gap-2">
                      {canCount && countingId !== pauseId && (
                        <button
                          type="button"
                          onClick={() => {
                            setCountingId(pauseId);
                            setCountReason("");
                            setCountError(null);
                          }}
                          className="rounded-md px-2 py-1 text-xs font-semibold text-primary transition hover:bg-primary/10"
                        >
                          Count as worked
                        </button>
                      )}
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium border ${
                          reason === "permission"
                            ? "bg-surface text-muted-2 border-border"
                            : reason === "break"
                              ? "bg-violet-50 text-violet-700 border-violet-200"
                              : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {PAUSE_REASON_LABEL[reason]}
                      </span>
                      </span>
                    </div>
                    {canCount && countingId === pauseId && (
                      <form
                        className="mt-2 flex flex-col gap-2 border-t border-border pt-2"
                        onSubmit={(ev) => {
                          ev.preventDefault();
                          void countAsWorked(checkIn.id, pauseId);
                        }}
                      >
                        <p className="text-xs text-muted-2">
                          Worked time changes from {formatMinutes(selectedWorkMs)} to{" "}
                          <span className="font-semibold text-foreground">{formatMinutes(workedAfterMs)}</span>. Your name and
                          the reason are saved.
                        </p>
                        <label className="text-xs font-medium text-secondary">
                          Reason
                          <input
                            type="text"
                            required
                            minLength={3}
                            maxLength={500}
                            autoFocus
                            value={countReason}
                            onChange={(ev) => setCountReason(ev.target.value)}
                            placeholder="e.g. Worked from home, saved home location was old"
                            className="mt-1 w-full rounded-md border border-border px-2 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-transparent"
                          />
                        </label>
                        {countError && <p className="text-xs text-red-600">{countError}</p>}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setCountingId(null)}
                            disabled={savingCount}
                            className="rounded-md px-3 py-1.5 text-xs font-medium text-muted transition hover:bg-surface disabled:opacity-50"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingCount || countReason.trim().length < 3}
                            className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                          >
                            {savingCount ? "Saving…" : "Count as worked"}
                          </button>
                        </div>
                      </form>
                    )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {layout === "split" ? (
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <div className="lg:w-80 lg:shrink-0 flex flex-col gap-4">
            {monthNav}
            {weekdayHeader}
            {dayGrid}
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-5">
            {monthSummaryEl}
            {dayDetail}
          </div>
        </div>
      ) : (
        <>
          {monthNav}
          {monthSummaryEl}
          {weekdayHeader}
          {dayGrid}
          {dayDetail}
        </>
      )}

      {lightboxId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6"
          onClick={() => setLightboxId(null)}
        >
          <div className="relative max-w-sm w-full">
            <button
              onClick={() => setLightboxId(null)}
              className="absolute -top-10 right-0 text-white/80 hover:text-white"
              aria-label="Close"
            >
              <X className="w-6 h-6" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/attendance/${lightboxId}/photo`}
              alt="Check-in photo"
              className="w-full rounded-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </div>
      )}
    </div>
  );
}
