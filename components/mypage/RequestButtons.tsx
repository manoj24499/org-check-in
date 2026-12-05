"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { CalendarPlus, Hourglass, Loader2, Moon } from "lucide-react";

type LeaveOption = { type: "CASUAL" | "SICK" | "EARNED"; label: string; remaining: number };

/** Today's date in IST as YYYY-MM-DD (the app's calendar), whatever the browser's own timezone is. */
function istToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

const TITLE = { leave: "Request Leave", permission: "Request Permission", overtime: "Request Overtime" } as const;

export default function RequestButtons({ leaveOptions }: { leaveOptions: LeaveOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "leave" | "permission" | "overtime">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [leaveType, setLeaveType] = useState<LeaveOption["type"]>(leaveOptions[0]?.type ?? "CASUAL");
  // The leave dates are controlled so the end date follows the start date (it can never be before it).
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  function openDialog(kind: "leave" | "permission" | "overtime") {
    const day = istToday();
    setStartDate(day);
    setEndDate(day);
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
      } else if (open === "overtime") {
        res = await fetch("/api/mobile/me/overtime", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            estimatedEndAt: new Date(`${istToday()}T${String(f.get("until"))}:00+05:30`).toISOString(),
            reason: String(f.get("reason") ?? "").trim(),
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
          ? "Leave request sent. You'll see it under Requests once it's reviewed."
          : open === "overtime"
            ? "Overtime noted. Check out when you finish and add a short work summary."
            : "Permission request sent.",
      );
      close();
      router.refresh();
      setTimeout(() => setSent(null), 6000);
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
        ] as const).map(({ kind, label, Icon, c }) => (
          <button key={kind} type="button" className="req-btn" aria-label={TITLE[kind]} title={TITLE[kind]} style={{ ["--rc" as string]: c }} onClick={() => openDialog(kind)}>
            <span className="req-btn-ico" aria-hidden>
              <Icon size={16} strokeWidth={2.2} />
            </span>
            {label}
          </button>
        ))}
        {sent && (
          <p role="status" style={{ margin: 0, fontSize: 13, color: "var(--mp-success)", flexBasis: "100%" }}>
            {sent}
          </p>
        )}
      </div>

      {open &&
        createPortal(
          <div className="mp mp-modal" style={{ minHeight: 0, background: "var(--mp-scrim)" }} onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
            <form className="mp-dialog" onSubmit={submit} aria-label={TITLE[open]}>
              <h2>{TITLE[open]}</h2>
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
              ) : open === "overtime" ? (
                <>
                  <p style={{ margin: 0, color: "var(--mp-text2)", fontSize: 14 }}>
                    Working past your shift today? Tell us when you expect to finish. You need to be checked in, and you&apos;ll get a reminder before that time.
                  </p>
                  <label>
                    Expected finish (today)
                    <input name="until" type="time" required />
                  </label>
                  <label>
                    Reason
                    <textarea name="reason" maxLength={300} required placeholder="What are you working on?" />
                  </label>
                </>
              ) : (
                <>
                  <p style={{ margin: 0, color: "var(--mp-text2)", fontSize: 14 }}>
                    A short break today (a bank visit, an errand). Time outside your area during it isn&apos;t counted against you. You need to be checked in.
                  </p>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label>
                      From
                      <input name="from" type="time" required />
                    </label>
                    <label>
                      To
                      <input name="to" type="time" required />
                    </label>
                  </div>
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
