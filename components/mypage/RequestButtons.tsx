"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, Hourglass, Loader2, Moon, PencilLine, Users } from "lucide-react";

type LeaveOption = { type: "CASUAL" | "SICK" | "EARNED"; label: string; remaining: number };

/** Today's date in IST as YYYY-MM-DD (the app's calendar), whatever the browser's own timezone is. */
function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

const TITLE = { leave: "Request Leave", permission: "Request Permission", overtime: "Request Overtime", meeting: "Add Meeting", manual: "Request Manual Entry" } as const;

type Kind = keyof typeof TITLE;

/** How far back a manual entry may reach (MANUAL_ENTRY_MAX_DAYS_BACK in lib/manualEntry.ts). */
const MANUAL_DAYS_BACK = 7;

const KIND_META = {
  leave: { Icon: CalendarPlus, c: "#ef6c00", sub: "Ask for days off. Your admin decides." },
  permission: { Icon: Hourglass, c: "#5b6bd6", sub: "A short break while you are checked in." },
  overtime: { Icon: Moon, c: "#2e7d5b", sub: "Let your admin know you are working late." },
  meeting: { Icon: Users, c: "#1f7a99", sub: "A meeting before or after your shift. Counts as worked hours once approved." },
  manual: { Icon: PencilLine, c: "#8a4fc4", sub: "Fix a day the device missed. Your admin decides." },
} as const;

/** Current IST clock time as HH:mm. */
function istNowHHmm(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

function addMinutes(hhmm: string, add: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + add);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function minutesBetween(from: string, to: string): number {
  const [fh, fm] = from.split(":").map(Number);
  const [th, tm] = to.split(":").map(Number);
  return th * 60 + tm - (fh * 60 + fm);
}

function durationLabel(mins: number): string {
  if (mins < 60) return `${mins} min`;
  return mins % 60 === 0 ? `${mins / 60} h` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

/**
 * When overtime picked as "HH:mm" ends: today in IST, or tomorrow if that time has already passed today. Overtime
 * often runs past midnight (a 9:30–6:30 shift worked until 2 AM), and a finish time earlier than now can only mean
 * the next morning.
 */
function overtimeEnd(hhmm: string): { at: Date; nextDay: boolean } {
  const today = new Date(`${istToday()}T${hhmm}:00+05:30`);
  if (today.getTime() > Date.now()) return { at: today, nextDay: false };
  return { at: new Date(today.getTime() + 86_400_000), nextDay: true };
}

/**
 * A meeting picked as a work date + "HH:mm" times, in IST. Work up to 6:00 AM belongs to the day before, so a
 * start time before 06:00 means the night after the picked date (pick 11 Dec, 3:00 AM = 12 Dec 3:00 AM, counted
 * on 11 Dec). An end time at or before the start means the day after the start.
 */
function meetingSpan(date: string, from: string, to: string): { startAt: Date; endAt: Date } {
  const shift = from < "06:00" ? 86_400_000 : 0;
  const startAt = new Date(new Date(`${date}T${from}:00+05:30`).getTime() + shift);
  let endAt = new Date(new Date(`${date}T${to}:00+05:30`).getTime() + shift);
  if (endAt.getTime() <= startAt.getTime()) endAt = new Date(endAt.getTime() + 86_400_000);
  return { startAt, endAt };
}

/** "2026-12-11" → "Fri, 11 Dec". */
function fmtDateKey(key: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${key}T00:00:00Z`));
}

const fmtIstDayTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const fmtIstTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

function istDaysAgo(n: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() - n * 86_400_000));
}

export default function RequestButtons({ leaveOptions }: { leaveOptions: LeaveOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | Kind>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The success card shown after a request went through: what was sent and what happens next.
  const [sent, setSent] = useState<{ title: string; message: string } | null>(null);
  const [leaveType, setLeaveType] = useState<LeaveOption["type"]>(leaveOptions[0]?.type ?? "CASUAL");
  // The leave dates are controlled so the end date follows the start date (it can never be before it).
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  // The permission window is controlled so the quick-pick chips and the duration summary can follow it.
  const [permFrom, setPermFrom] = useState("");
  const [permTo, setPermTo] = useState("");
  // The overtime finish time is controlled so the dialog can say when it falls on the next day.
  const [otUntil, setOtUntil] = useState("");
  // The meeting's day and times are controlled so the dialog can show exactly which day and hours were understood.
  const [mtDate, setMtDate] = useState("");
  const [mtFrom, setMtFrom] = useState("");
  const [mtTo, setMtTo] = useState("");

  function openDialog(kind: Kind) {
    const day = istToday();
    setStartDate(day);
    setEndDate(day);
    if (kind === "permission") {
      const now = istNowHHmm();
      setPermFrom(now);
      setPermTo(addMinutes(now, 30));
    }
    if (kind === "overtime") setOtUntil("");
    if (kind === "meeting") {
      setMtDate(day);
      setMtFrom("");
      setMtTo("");
    }
    setOpen(kind);
  }

  function changeStart(value: string) {
    setStartDate(value);
    // Moving the start date carries the end date with it, so a one-day leave is just one date to pick; the end
    // date can still be set later for a longer leave.
    setEndDate(value);
  }

  function close() {
    setOpen(null);
    setError(null);
    setBusy(false);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !open) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      let res: Response;
      if (open === "leave") {
        res = await fetch("/api/mobile/me/leave-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: leaveType,
            startDate: String(f.get("start")),
            endDate: String(f.get("end") || f.get("start")),
            reason: String(f.get("reason") ?? "").trim() || undefined,
          }),
        });
      } else if (open === "manual") {
        res = await fetch("/api/mobile/me/manual-entry-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date: String(f.get("date")),
            checkIn: String(f.get("checkIn") ?? "") || undefined,
            checkOut: String(f.get("checkOut")),
            reason: String(f.get("reason") ?? "").trim(),
          }),
        });
      } else if (open === "overtime") {
        res = await fetch("/api/mobile/me/overtime", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estimatedEndAt: overtimeEnd(String(f.get("until"))).at.toISOString(),
            reason: String(f.get("reason") ?? "").trim(),
          }),
        });
      } else if (open === "meeting") {
        const span = meetingSpan(String(f.get("mtDate")), String(f.get("mtFrom")), String(f.get("mtTo")));
        res = await fetch("/api/mobile/me/meetings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: String(f.get("title") ?? "").trim(),
            startAt: span.startAt.toISOString(),
            endAt: span.endAt.toISOString(),
          }),
        });
      } else {
        const day = istToday();
        res = await fetch("/api/mobile/me/timed-permission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startTime: new Date(`${day}T${String(f.get("from"))}:00+05:30`).toISOString(),
            endTime: new Date(`${day}T${String(f.get("to"))}:00+05:30`).toISOString(),
          }),
        });
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? `Something went wrong (error ${res.status}). Please try again.`);
        setBusy(false);
        return;
      }
      setSent(
        open === "leave"
          ? { title: "Leave request sent", message: "Your admin has been notified. You'll see the decision under Requests." }
          : open === "manual"
            ? { title: "Manual entry request sent", message: "Your admin has been notified and will review it. You'll see the decision under Requests." }
            : open === "overtime"
              ? { title: "Overtime noted", message: "Your admin can see it. Check out when you finish and add a short work summary." }
              : open === "meeting"
                ? { title: "Meeting sent for approval", message: "Once your admin approves it, its time is added to your worked hours on the date you picked. You'll see the decision under Requests." }
                : { title: "Permission request sent", message: "Your admin has been notified. Time outside your area isn't counted against you once it's approved." },
      );
      close();
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setBusy(false);
    }
  }

  const today = istToday();

  return (
    <>
      <div className="req-wrap" style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {([
          { kind: "leave", label: "Leave", Icon: CalendarPlus, c: "#ef6c00" },
          { kind: "permission", label: "Permission", Icon: Hourglass, c: "#5b6bd6" },
          { kind: "overtime", label: "Overtime", Icon: Moon, c: "#2e7d5b" },
          { kind: "meeting", label: "Meeting", Icon: Users, c: "#1f7a99" },
          { kind: "manual", label: "Manual entry", Icon: PencilLine, c: "#8a4fc4" },
        ] as const).map(({ kind, label, Icon, c }) => (
          <button key={kind} type="button" className="req-btn" aria-label={TITLE[kind]} title={TITLE[kind]} style={{ ["--rc" as string]: c }} onClick={() => openDialog(kind)}>
            <span className="req-btn-ico" aria-hidden>
              <Icon size={16} strokeWidth={2.2} />
            </span>
            {label}
          </button>
        ))}
      </div>

      {sent &&
        createPortal(
          <div className="mp mp-modal" style={{ minHeight: 0, background: "var(--mp-scrim)" }} onMouseDown={(e) => e.target === e.currentTarget && setSent(null)}>
            <div className="mp-dialog mp-success" role="status" aria-live="polite" style={{ alignItems: "center", textAlign: "center" }}>
              <span className="mp-success-badge" aria-hidden>
                <Check size={30} strokeWidth={3} />
              </span>
              <h2 style={{ margin: 0 }}>{sent.title}</h2>
              <p style={{ margin: 0, color: "var(--mp-text2)", fontSize: 14, lineHeight: 1.5 }}>{sent.message}</p>
              <button type="button" className="btn btn-primary" style={{ alignSelf: "stretch" }} onClick={() => setSent(null)} autoFocus>
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}

      {open &&
        createPortal(
          <div className="mp mp-modal" style={{ minHeight: 0, background: "var(--mp-scrim)" }} onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
            <form className="mp-dialog" onSubmit={submit} aria-label={TITLE[open]}>
              <div className="mp-dlg-head">
                {(() => {
                  const { Icon, c, sub } = KIND_META[open];
                  return (
                    <>
                      <span className="mp-dlg-ico" aria-hidden style={{ ["--rc" as string]: c }}>
                        <Icon size={22} strokeWidth={2.2} />
                      </span>
                      <div>
                        <h2>{TITLE[open]}</h2>
                        <p>{sub}</p>
                      </div>
                    </>
                  );
                })()}
              </div>
              {open === "leave" ? (
                <>
                  <label>
                    Leave type
                    <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveOption["type"])}>
                      {leaveOptions.map((o) => (
                        <option key={o.type} value={o.type}>
                          {o.label} · {o.remaining} Left
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label>
                      From
                      <input name="start" type="date" min={today} value={startDate} onChange={(e) => changeStart(e.target.value)} required />
                    </label>
                    <label>
                      To
                      <input name="end" type="date" min={startDate || today} value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
                    </label>
                  </div>
                  <label>
                    Reason (optional)
                    <textarea name="reason" maxLength={500} placeholder="A line for your manager" />
                  </label>
                </>
              ) : open === "meeting" ? (
                <>
                  <p className="mp-note">
                    Only for meetings before or after your shift; you don&apos;t need to be checked in. Pick the work day the hours belong to: a time between 12:00 AM and 6:00 AM means that night, after midnight (for a 3:00 AM meeting after your 11 Dec shift, pick 11 Dec). Once your admin approves it, its time is added to that day&apos;s worked hours.
                  </p>
                  <label>
                    Date
                    <input name="mtDate" type="date" min={istDaysAgo(7)} value={mtDate} onChange={(e) => setMtDate(e.target.value)} required />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label>
                      From
                      <input name="mtFrom" type="time" value={mtFrom} onChange={(e) => setMtFrom(e.target.value)} required />
                    </label>
                    <label>
                      To
                      <input name="mtTo" type="time" value={mtTo} onChange={(e) => setMtTo(e.target.value)} required />
                    </label>
                  </div>
                  <label>
                    Reason
                    <textarea name="title" maxLength={120} required placeholder="What is the meeting about?" />
                  </label>
                  {/^\d{4}-\d{2}-\d{2}$/.test(mtDate) && /^\d{2}:\d{2}$/.test(mtFrom) && /^\d{2}:\d{2}$/.test(mtTo) && (
                    <p className="mp-note" aria-live="polite">
                      {(() => {
                        const span = meetingSpan(mtDate, mtFrom, mtTo);
                        const sameDay = fmtIstDayTime.format(span.startAt).split(",")[0] === fmtIstDayTime.format(span.endAt).split(",")[0];
                        return `${fmtIstDayTime.format(span.startAt)} – ${sameDay ? fmtIstTime.format(span.endAt) : fmtIstDayTime.format(span.endAt)} · counts on ${fmtDateKey(mtDate)}`;
                      })()}
                    </p>
                  )}
                </>
              ) : open === "manual" ? (
                <>
                  <p className="mp-note">
                    Missed a check-in or check-out (phone or network problem), or were checked out too early? Ask your admin to fix it. Only the last {MANUAL_DAYS_BACK} days. If that day already has a check-in, it is kept and only your check-out time is changed. A check-out before 6:00 AM that is earlier than the check-in means the next morning.
                  </p>
                  <label>
                    Date
                    <input name="date" type="date" min={istDaysAgo(MANUAL_DAYS_BACK)} max={today} defaultValue={today} required />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label>
                      Check-in time
                      <input name="checkIn" type="time" />
                    </label>
                    <label>
                      Check-out time
                      <input name="checkOut" type="time" required />
                    </label>
                  </div>
                  <label>
                    Reason
                    <textarea name="reason" minLength={3} maxLength={500} required placeholder="What went wrong?" />
                  </label>
                </>
              ) : open === "overtime" ? (
                <>
                  <p className="mp-note">
                    Working past your shift today? Tell us when you expect to finish. You need to be checked in, and you&apos;ll get a reminder before that time.
                    A time earlier than now (for example 2:00 AM) means tomorrow morning.
                  </p>
                  <label>
                    Expected finish
                    <input name="until" type="time" value={otUntil} onChange={(e) => setOtUntil(e.target.value)} required />
                  </label>
                  {/^\d{2}:\d{2}$/.test(otUntil) && (
                    <p className="mp-note" aria-live="polite">
                      {(() => {
                        const end = overtimeEnd(otUntil);
                        const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(end.at);
                        return end.nextDay ? `Finishes tomorrow: ${when}` : `Finishes today: ${when}`;
                      })()}
                    </p>
                  )}
                  <label>
                    Reason
                    <textarea name="reason" maxLength={300} required placeholder="What are you working on?" />
                  </label>
                </>
              ) : (
                <>
                  <p className="mp-note">
                    A short break today (a bank visit, an errand). Time outside your area during it isn&apos;t counted against you. You need to be checked in.
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label>
                      From
                      <input name="from" type="time" value={permFrom} onChange={(e) => setPermFrom(e.target.value)} required />
                    </label>
                    <label>
                      To
                      <input name="to" type="time" value={permTo} onChange={(e) => setPermTo(e.target.value)} required />
                    </label>
                  </div>
                  <div className="mp-chips" role="group" aria-label="Quick durations">
                    {[30, 60, 120].map((m) => (
                      <button key={m} type="button" className="mp-chip" data-on={permFrom && permTo && minutesBetween(permFrom, permTo) === m ? "1" : undefined} onClick={() => permFrom && setPermTo(addMinutes(permFrom, m))}>
                        {durationLabel(m)}
                      </button>
                    ))}
                  </div>
                  {permFrom && permTo && (
                    <p className="mp-sum" data-bad={minutesBetween(permFrom, permTo) <= 0 ? "1" : undefined}>
                      {minutesBetween(permFrom, permTo) > 0 ? `Pause for ${durationLabel(minutesBetween(permFrom, permTo))}` : "End time must be after the start time"}
                    </p>
                  )}
                </>
              )}
              {error && (
                <div role="alert" style={{ padding: "10px 14px", borderRadius: 8, background: "var(--mp-danger-muted)", color: "var(--mp-danger)", fontSize: 14 }}>
                  {error}
                </div>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn" style={{ flex: 1, border: "1px solid var(--mp-dialog-border)", background: "var(--mp-solid)", color: "var(--mp-text)" }} onClick={close} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                  <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                    {busy && <Loader2 size={16} className="animate-spin" />}
                    {busy ? "Sending…" : "Send Request"}
                  </span>
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </>
  );
}
