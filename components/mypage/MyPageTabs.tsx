"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { TONE_STYLE, type Tone } from "./MyPageCards";

export type CalCell = { n: string; tag: string; kind: "present" | "late" | "leave" | "holiday" | "today" | "off" | "none" | "blank" };
/** What the notifications panel sends (as the "mp-tab" window event) to open a tab, and for "calendar" a day. */
export type MpTabRequest = { tab: "calendar" | "requests"; day?: string };

const fmtTotal = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};
export type RequestKind = "leave" | "permission" | "overtime" | "manual";
export type RequestItem = {
  id: string;
  kind: RequestKind;
  /** True while it is still pending, i.e. the employee can withdraw it. */
  canCancel: boolean;
  letter: string;
  title: string;
  sub: string;
  status: string;
  tone: Tone;
};

const CANCEL_PATH: Record<RequestKind, string> = {
  leave: "leave-requests",
  permission: "timed-permission",
  overtime: "overtime",
  manual: "manual-entry-requests",
};

/** Everything the calendar's day panel shows for one worked day (times already in IST, "HH:MM"). */
export type DaySummary = {
  firstIn: string | null;
  lastOut: string | null;
  late: number;
  halfDay: boolean;
  workedMs: number;
  officeMs: number;
  fieldMs: number;
  homeMs: number;
  /** Still checked in. */
  open: boolean;
  sessions: { in: string; out: string | null; workedMs: number }[];
};
export type SpecialDay = { kind: "holiday" | "leave"; label: string };

export type TabsData = {
  /** IST "YYYY-MM-DD". */
  todayKey: string;
  /** The first day with any attendance: the calendar pages back no further than its month. */
  firstDayKey: string;
  days: Record<string, DaySummary>;
  special: Record<string, SpecialDay>;
  showSplit: boolean;
  requests: RequestItem[];
};

// Calendar (0) and Requests (1). There is no separate Activity list: each calendar cell shows the day's times, and
// clicking it opens everything about that day in Day Details.
const TABS = ["Calendar", "Requests"] as const;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "YYYY-MM" shifted by n months. */
function shiftMonth(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const dowMon = (key: string) => (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;

function buildCells(ym: string, d: TabsData) {
  const y = Number(ym.slice(0, 4));
  const mi = Number(ym.slice(5, 7)) - 1;
  const count = new Date(Date.UTC(y, mi + 1, 0)).getUTCDate();
  const cells: (CalCell & { key?: string })[] = Array.from({ length: dowMon(`${ym}-01`) }, () => ({ n: "", tag: "", kind: "blank" as const }));
  const counts = { present: 0, late: 0, leave: 0 };
  for (let day = 1; day <= count; day++) {
    const key = `${ym}-${String(day).padStart(2, "0")}`;
    const rec = d.days[key];
    const special = d.special[key];
    if (rec) counts[rec.late > 0 ? "late" : "present"]++;
    else if (special?.kind === "leave") counts.leave++;
    // "09:05 – 18:10", or "09:05 –" while the day is still open.
    const span = rec ? `${rec.firstIn} –${rec.lastOut && !rec.open ? ` ${rec.lastOut}` : ""}` : "";
    const n = String(day);
    let cell: CalCell;
    if (key === d.todayKey) cell = { n, tag: rec ? span : "Today", kind: "today" };
    else if (rec) cell = { n, tag: span, kind: rec.late > 0 ? "late" : "present" };
    else if (special?.kind === "leave") cell = { n, tag: "Leave", kind: "leave" };
    else if (special?.kind === "holiday") cell = { n, tag: special.label, kind: "holiday" };
    else if (dowMon(key) >= 5) cell = { n, tag: "Off", kind: "off" };
    else cell = { n, tag: key < d.todayKey ? "–" : "", kind: "none" };
    cells.push({ ...cell, key });
  }
  return { cells, counts, label: `${MONTH_NAMES[mi]} ${y}` };
}

const CELL: Record<CalCell["kind"], { bg: string; color: string; border: string }> = {
  present: { bg: "var(--mp-success-muted)", color: "var(--mp-success)", border: "transparent" },
  late: { bg: "var(--mp-warning-muted)", color: "var(--mp-warn-text)", border: "transparent" },
  leave: { bg: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)", border: "transparent" },
  holiday: { bg: "var(--mp-muted)", color: "var(--mp-text)", border: "transparent" },
  today: { bg: "var(--mp-solid)", color: "var(--mp-primary-dark)", border: "var(--mp-primary)" },
  off: { bg: "var(--mp-muted)", color: "var(--mp-text2)", border: "transparent" },
  none: { bg: "transparent", color: "var(--mp-text3)", border: "var(--mp-border)" },
  blank: { bg: "transparent", color: "transparent", border: "transparent" },
};

export default function MyPageTabs({ data }: { data: TabsData }) {
  const [tab, setTab] = useState(0);
  const router = useRouter();
  const thisMonth = data.todayKey.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState(data.todayKey);
  const minMonth = data.firstDayKey.slice(0, 7) < thisMonth ? data.firstDayKey.slice(0, 7) : thisMonth;
  // Forward far enough to see upcoming holidays and approved leave.
  const maxMonth = shiftMonth(thisMonth, 12);
  const cal = buildCells(month, data);
  // Cancelling asks once more ("Yes, cancel") so a stray click can't withdraw a request.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  async function cancelRequest(r: RequestItem) {
    setBusyId(r.id);
    setCancelError(null);
    try {
      // A leave request is marked cancelled (it stays in the history); the others are simply withdrawn.
      const res = await fetch(`/api/mobile/me/${CANCEL_PATH[r.kind]}/${r.id}`, { method: r.kind === "leave" ? "PATCH" : "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setCancelError(data.error ?? `Something went wrong (error ${res.status}). Please try again.`);
      } else {
        setConfirmId(null);
        router.refresh();
      }
    } catch {
      setCancelError("Network error. Please try again.");
    }
    setBusyId(null);
  }

  // The notifications panel asks for a tab (Requests, or a day on the Calendar) before scrolling here.
  useEffect(() => {
    const onTab = (e: Event) => {
      const req = (e as CustomEvent<MpTabRequest>).detail;
      if (req?.tab === "requests") setTab(1);
      else if (req?.tab === "calendar") {
        setTab(0);
        if (req.day && /^\d{4}-\d{2}-\d{2}$/.test(req.day)) {
          setSelected(req.day);
          setMonth(req.day.slice(0, 7));
        }
      }
    };
    window.addEventListener("mp-tab", onTab);
    return () => window.removeEventListener("mp-tab", onTab);
  }, []);

  return (
    <>
    <section id="workspace" className="card nohover rise" style={{ animationDelay: ".3s", flex: "999 1 560px", minWidth: 0, padding: 24, display: "flex", flexDirection: "column", gap: 24 }}>
      <div role="tablist" aria-label="Workspace" className="tabs" style={{ alignSelf: "flex-start" }}>
        {TABS.map((t, i) => (
          <button key={t} type="button" role="tab" aria-selected={tab === i} className={tab === i ? "on" : ""} onClick={() => setTab(i)}>
            {t}
          </button>
        ))}
      </div>

      {tab === 0 && (
        <div className="tabin" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" className="btn btn-outline" aria-label="Previous month" disabled={month <= minMonth} onClick={() => setMonth(shiftMonth(month, -1))} style={{ minHeight: 34, width: 34, padding: 0 }}>‹</button>
              <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px", fontWeight: 700, minWidth: 170, textAlign: "center" }}>{cal.label}</h2>
              <button type="button" className="btn btn-outline" aria-label="Next month" disabled={month >= maxMonth} onClick={() => setMonth(shiftMonth(month, 1))} style={{ minHeight: 34, width: 34, padding: 0 }}>›</button>
              {month !== thisMonth && (
                <button type="button" className="mp-link" onClick={() => { setMonth(thisMonth); setSelected(data.todayKey); }}>Today</button>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <span className="chip" style={{ background: TONE_STYLE.ok.bg, color: TONE_STYLE.ok.color }}>{cal.counts.present} Present</span>
              <span className="chip" style={{ background: TONE_STYLE.wait.bg, color: TONE_STYLE.wait.color }}>{cal.counts.late} Late</span>
              <span className="chip" style={{ background: TONE_STYLE.info.bg, color: TONE_STYLE.info.color }}>{cal.counts.leave} Leave</span>
            </div>
          </div>
          <div key={month} style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 8 }}>
            {WEEKDAYS.map((d) => (
              <span key={d} className="label" style={{ textAlign: "center" }}>{d}</span>
            ))}
            {cal.cells.map((c, i) => {
              const s = CELL[c.kind];
              if (c.kind === "blank" || !c.key) return <div key={i} />;
              const isSel = c.key === selected;
              return (
                <button
                  key={i}
                  type="button"
                  className="cell"
                  aria-pressed={isSel}
                  aria-label={`${c.n} ${cal.label}${c.tag ? `, ${c.tag}` : ""}`}
                  onClick={() => setSelected(c.key!)}
                  style={{
                    animationDelay: `${(0.05 + i * 0.012).toFixed(2)}s`, minHeight: 72, borderRadius: 12, padding: "10px 8px 8px 10px", boxSizing: "border-box", cursor: "pointer", font: "inherit", textAlign: "left", minWidth: 0,
                    display: "flex", flexDirection: "column", justifyContent: "space-between", background: s.bg,
                    border: `1px solid ${s.border}`, outline: isSel ? "2px solid var(--mp-primary)" : "none", outlineOffset: 1,
                  }}
                >
                  <span style={{ fontSize: 13, lineHeight: "18px", fontWeight: 600, color: c.kind === "today" ? "var(--mp-primary-dark)" : "var(--mp-text)" }}>{c.n}</span>
                  <span title={c.tag} style={{ fontSize: 12, lineHeight: "16px", color: s.color, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{c.tag}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 1 && (
        <div className="tabin" style={{ display: "flex", flexDirection: "column" }}>
          {data.requests.length === 0 && <p className="sub" style={{ margin: 0 }}>No requests yet. Leave, permission, overtime and manual-entry requests appear here with their status.</p>}
          {cancelError && (
            <div role="alert" style={{ marginBottom: 12, padding: "10px 14px", borderRadius: 8, background: "var(--mp-danger-muted)", color: "var(--mp-danger)", fontSize: 14 }}>
              {cancelError}
            </div>
          )}
          {data.requests.map((r) => (
            <div key={r.id} className="row-hover" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, padding: 16, borderRadius: 8 }}>
              <span style={{ width: 44, height: 44, borderRadius: 999, background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flexShrink: 0 }}>{r.letter}</span>
              <div style={{ flex: "1 1 200px", minWidth: 0, display: "flex", flexDirection: "column" }}>
                <span style={{ fontWeight: 600 }}>{r.title}</span>
                <span className="sub">{r.sub}</span>
              </div>
              <span style={{ padding: "2px 14px", borderRadius: 999, fontSize: 13, fontWeight: 600, background: TONE_STYLE[r.tone].bg, color: TONE_STYLE[r.tone].color }}>{r.status}</span>
              {r.canCancel &&
                (confirmId === r.id ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexBasis: "100%", justifyContent: "flex-end", flexWrap: "wrap" }}>
                    <span className="sub" style={{ fontSize: 13 }}>{r.status === "Approved" ? "Already approved. Cancel it anyway?" : "Cancel this request?"}</span>
                    <button type="button" className="btn btn-primary" style={{ minHeight: 34, padding: "0 14px", fontSize: 13 }} disabled={busyId === r.id} onClick={() => void cancelRequest(r)}>
                      {busyId === r.id ? "Cancelling…" : "Yes, Cancel"}
                    </button>
                    <button type="button" className="mp-link" disabled={busyId === r.id} onClick={() => { setConfirmId(null); setCancelError(null); }}>
                      Keep It
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn btn-outline" style={{ minHeight: 34, padding: "0 14px", fontSize: 13 }} onClick={() => { setConfirmId(r.id); setCancelError(null); }}>
                    Cancel
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
    </section>
    <aside style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
      <DayDetail dayKey={selected} data={data} />
    </aside>
    </>
  );
}

function dayTitle(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** The clicked calendar day: times, lateness, hours worked and (hybrid / field) where those hours were spent. */
function DayDetail({ dayKey, data }: { dayKey: string; data: TabsData }) {
  const rec = data.days[dayKey];
  const special = data.special[dayKey];
  const isToday = dayKey === data.todayKey;
  const future = dayKey > data.todayKey;

  let badge: { text: string; tone: Tone };
  if (rec) badge = rec.halfDay ? { text: "Half Day", tone: "bad" } : rec.late > 0 ? { text: `Late ${rec.late}m`, tone: "wait" } : { text: "On Time", tone: "ok" };
  else if (special?.kind === "leave") badge = { text: `${special.label} Leave`, tone: "info" };
  else if (special?.kind === "holiday") badge = { text: "Holiday", tone: "info" };
  else if (dowMon(dayKey) >= 5) badge = { text: "Weekend", tone: "plain" };
  else if (future || isToday) badge = { text: isToday ? "Today" : "Upcoming", tone: "plain" };
  else badge = { text: "Absent", tone: "bad" };

  const split = rec && data.showSplit
    ? [
        { label: "Office", ms: rec.officeMs, color: "var(--mp-success)" },
        { label: "Field", ms: rec.fieldMs, color: "var(--mp-primary)" },
        { label: "WFH", ms: rec.homeMs, color: "#5b6bd6" },
      ].filter((s) => s.ms > 0)
    : [];
  const splitTotal = split.reduce((s, x) => s + x.ms, 0);

  return (
    <section className="card rise" aria-live="polite" style={{ animationDelay: ".35s", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span className="label">Day Details</span>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>{dayTitle(dayKey)}</h3>
        </div>
        <span style={{ padding: "2px 10px", borderRadius: 999, fontSize: 13, fontWeight: 600, background: TONE_STYLE[badge.tone].bg, color: TONE_STYLE[badge.tone].color }}>{badge.text}</span>
      </div>

      {rec ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            <Stat label="Check In" value={rec.firstIn ?? "—"} />
            <Stat label="Check Out" value={rec.open ? "In Progress" : (rec.lastOut ?? "—")} />
            <Stat label="Late By" value={rec.late > 0 ? `${rec.late} min` : "On Time"} />
            <Stat label={rec.open ? "Worked So Far" : "Total Worked"} value={fmtTotal(rec.workedMs)} />
          </div>

          {split.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="label">Where You Worked</span>
              <div style={{ display: "flex", height: 8, borderRadius: 999, overflow: "hidden", background: "var(--mp-muted)" }}>
                {split.map((s) => (
                  <span key={s.label} style={{ width: `${(s.ms / splitTotal) * 100}%`, background: s.color }} />
                ))}
              </div>
              {split.map((s) => (
                <div key={s.label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, background: s.color }} />
                  <span style={{ flexGrow: 1 }}>{s.label}</span>
                  <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtTotal(s.ms)}</span>
                </div>
              ))}
            </div>
          )}

          {rec.sessions.length > 1 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="label">Sessions</span>
              {rec.sessions.map((s, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                  <span>{s.in} → {s.out ?? "In Progress"}</span>
                  <span style={{ fontWeight: 600 }}>{fmtTotal(s.workedMs)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="sub" style={{ margin: 0 }}>
          {special?.kind === "holiday"
            ? `${special.label}. Public holiday.`
            : special?.kind === "leave"
              ? `You were on ${special.label.toLowerCase()} leave.`
              : future
                ? "This day hasn't happened yet."
                : isToday
                  ? "You haven't checked in today."
                  : dowMon(dayKey) >= 5
                    ? "Weekend. No check-in recorded."
                    : "No check-in recorded on this day."}
        </p>
      )}
      <span className="sub" style={{ fontSize: 12 }}>Tap any date on the calendar to see its details.</span>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: "var(--mp-muted)", borderRadius: 12, padding: 14, display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
      <span className="label">{label}</span>
      <span style={{ fontSize: 18, lineHeight: "24px", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

