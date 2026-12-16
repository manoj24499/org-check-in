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
export type RequestKind = "leave" | "permission" | "overtime" | "manual" | "meeting";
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

const KIND_STYLE: Record<RequestKind, { bg: string; fg: string; label: string }> = {
  leave: { bg: "linear-gradient(135deg, #ff9a3c, #ef6c00)", fg: "#fff", label: "Leave" },
  permission: { bg: "linear-gradient(135deg, #7c8cf0, #5b6bd6)", fg: "#fff", label: "Permission" },
  overtime: { bg: "linear-gradient(135deg, #4fc08d, #2e7d5b)", fg: "#fff", label: "Overtime" },
  manual: { bg: "linear-gradient(135deg, #b583e6, #8a4fc4)", fg: "#fff", label: "Manual entry" },
  meeting: { bg: "linear-gradient(135deg, #3ea6c4, #1f7a99)", fg: "#fff", label: "Meeting" },
};
const TILE_NAME: Partial<Record<Tone, string>> = { wait: "Pending", ok: "Approved", bad: "Declined" };

const CANCEL_PATH: Record<RequestKind, string> = {
  leave: "leave-requests",
  permission: "timed-permission",
  overtime: "overtime",
  manual: "manual-entry-requests",
  meeting: "meetings",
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
  /** Approved meetings counted on this day (already included in workedMs). A day can have meetings and no check-in. */
  meetings?: { title: string; time: string; creditMs: number }[];
  /** Each kind of time on its own (workMs = check-in sessions only, without meetings; overtime is part of workMs). */
  breakdown?: { workMs: number; permissionMs: number; awayMs: number; meetingMs: number; overtimeMs: number | null };
  /** Every permission of the day (any decision; they all pause work): the real paused time and the admin's decision. */
  permissions?: { time: string; note: string; ms: number | null; idle?: string }[];
  /** Overtime requests: until when, decision, reason, summary, and time worked past the shift end. */
  overtime?: { until: string; status: string; reason: string; summary: string | null; ms: number | null }[];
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

/** How a holiday cell looks and moves, picked from the holiday's name. `fx` names the CSS animation; `glyph` is what drifts through the cell. */
type HolidayTheme = { icon: string; fx: string; glyph: string };
function holidayTheme(label: string): HolidayTheme {
  const l = label.toLowerCase();
  const map: [RegExp, HolidayTheme][] = [
    [/christmas|xmas/, { icon: "🎄", fx: "snow", glyph: "❄" }],
    [/new year/, { icon: "🎆", fx: "sparkle", glyph: "✦" }],
    [/diwali|deepavali|deepawali/, { icon: "🪔", fx: "diya", glyph: "✦" }],
    [/republic|independence|gandhi|national/, { icon: "🇮🇳", fx: "flag", glyph: "" }],
    [/holi/, { icon: "🎨", fx: "colors", glyph: "●" }],
    [/pongal|sankranti|makar|onam|vishu|ugadi|puthandu|tamil/, { icon: "🌾", fx: "harvest", glyph: "🌾" }],
    [/eid|ramzan|ramadan|bakrid|muharram/, { icon: "🌙", fx: "moon", glyph: "★" }],
  ];
  return map.find(([re]) => re.test(l))?.[1] ?? { icon: "🎉", fx: "party", glyph: "•" };
}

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
    // Just the start time, so it fits a narrow cell; the full range is in Day Details.
    const span = rec ? (rec.firstIn ?? "Meeting") : "";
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
  today: { bg: "linear-gradient(135deg, #ef6c00 0%, #ff8f2e 55%, #ffb347 100%)", color: "#fff", border: "transparent" },
  off: { bg: "transparent", color: "var(--mp-text3)", border: "transparent" },
  none: { bg: "transparent", color: "var(--mp-text3)", border: "transparent" },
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
  const [reqFilter, setReqFilter] = useState<"all" | Tone>("all");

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
              <button type="button" className="btn btn-outline" aria-label="Previous month" disabled={month <= minMonth} onClick={() => setMonth(shiftMonth(month, -1))} style={{ minHeight: 38, width: 38, padding: 0, borderRadius: 999 }}>‹</button>
              <h2 style={{ margin: 0, fontSize: 22, lineHeight: "28px", fontWeight: 700, minWidth: 170, textAlign: "center" }}>{cal.label}</h2>
              <button type="button" className="btn btn-outline" aria-label="Next month" disabled={month >= maxMonth} onClick={() => setMonth(shiftMonth(month, 1))} style={{ minHeight: 38, width: 38, padding: 0, borderRadius: 999 }}>›</button>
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
              <span key={d} className="label" style={{ textAlign: "center", padding: "4px 0", opacity: d === "Sat" || d === "Sun" ? 0.6 : 1 }}>{d}</span>
            ))}
            {cal.cells.map((c, i) => {
              const s = CELL[c.kind];
              if (c.kind === "blank" || !c.key) return <div key={i} />;
              const isSel = c.key === selected;
              const ht = c.kind === "holiday" ? holidayTheme(c.tag) : null;
              return (
                <button
                  key={i}
                  type="button"
                  className={c.kind === "today" ? "cell cell-today" : c.kind === "holiday" ? `cell hol hol-${ht!.fx}` : "cell"}
                  aria-pressed={isSel}
                  aria-label={`${c.n} ${cal.label}${c.tag ? `, ${c.tag}` : ""}`}
                  onClick={() => setSelected(c.key!)}
                  style={{
                    animationDelay: `${(0.05 + i * 0.012).toFixed(2)}s`, minHeight: 76, borderRadius: 16, padding: "10px 10px 8px 12px", boxSizing: "border-box", cursor: "pointer", font: "inherit", textAlign: "left", minWidth: 0,
                    display: "flex", flexDirection: "column", justifyContent: "space-between", background: ht ? undefined : s.bg, position: "relative", overflow: ht ? "hidden" : undefined,
                    border: `1px solid ${s.border}`, outline: isSel ? "2px solid var(--mp-primary)" : "none", outlineOffset: 2, boxShadow: c.kind === "today" ? "0 6px 14px rgba(239,108,0,0.3)" : "none",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                    <span style={{ fontSize: 16, lineHeight: "22px", fontWeight: 700, color: c.kind === "today" ? "#fff" : ht ? "#1a1512" : c.kind === "off" || c.kind === "none" ? "var(--mp-text2)" : "var(--mp-text)" }}>{c.n}</span>
                    {(c.kind === "present" || c.kind === "late" || c.kind === "leave") && <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: s.color }} />}
                    {ht && <span aria-hidden style={{ fontSize: 16, lineHeight: "20px" }}>{ht.icon}</span>}
                  </span>
                  <span title={c.tag} className="cell-tag" style={{ fontSize: 12, lineHeight: "16px", fontWeight: c.kind === "none" ? 400 : 500, color: ht ? "#5c4a3d" : s.color, position: "relative", zIndex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{c.tag}</span>
                  {ht?.glyph && [0, 1, 2, 3, 4].map((k) => (
                    <i key={k} aria-hidden className="hp" style={{ left: `${10 + k * 19}%`, animationDelay: `${k * 0.55}s`, animationDuration: `${2.6 + (k % 3) * 0.6}s` }}>{ht.glyph}</i>
                  ))}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 1 && (() => {
        const shown = data.requests.filter((r) => reqFilter === "all" || r.tone === reqFilter);
        const tiles: { key: Tone; label: string; bg: string; fg: string }[] = [
          { key: "wait", label: "Pending", bg: "linear-gradient(135deg, #ffe9c2, #ffcf85)", fg: "#9a5a00" },
          { key: "ok", label: "Approved", bg: "linear-gradient(135deg, #dcf3e6, #b6e4cb)", fg: "#1f6a49" },
          { key: "bad", label: "Declined", bg: "linear-gradient(135deg, #fde0e0, #f7bcbc)", fg: "#a32a2a" },
        ];
        return (
          <div className="tabin" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {data.requests.length === 0 && <p className="sub" style={{ margin: 0 }}>No requests yet. Leave, permission, overtime and manual-entry requests appear here with their status.</p>}
            {data.requests.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
                {tiles.map((t) => {
                  const on = reqFilter === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setReqFilter(on ? "all" : t.key)}
                      className="req-tile"
                      style={{ cursor: "pointer", font: "inherit", textAlign: "left", border: "none", borderRadius: 18, padding: "14px 16px", background: t.bg, color: t.fg, display: "flex", flexDirection: "column", gap: 2, outline: on ? `2px solid ${t.fg}` : "none", outlineOffset: 2 }}
                    >
                      <span style={{ fontSize: 28, lineHeight: "32px", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{data.requests.filter((r) => r.tone === t.key).length}</span>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {data.requests.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span className="label">{reqFilter === "all" ? "All Requests" : `${TILE_NAME[reqFilter] ?? "Filtered"} Requests`} · {shown.length}</span>
                {reqFilter !== "all" && <button type="button" className="mp-link" onClick={() => setReqFilter("all")}>Show All</button>}
              </div>
            )}
            {cancelError && (
              <div role="alert" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--mp-danger-muted)", color: "var(--mp-danger)", fontSize: 14 }}>
                {cancelError}
              </div>
            )}
            {data.requests.length > 0 && shown.length === 0 && <p className="sub" style={{ margin: 0 }}>Nothing here.</p>}
            {shown.length > 0 && (
              <div className="req-scroll" tabIndex={0} aria-label="Requests list" style={{ borderRadius: 20, border: "1px solid var(--mp-border)", maxHeight: 5 * 76, overflowY: "auto", overscrollBehavior: "contain" }}>
                {shown.map((r, i) => (
                  <div key={r.id} className="req-row" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, padding: "14px 18px", borderTop: i ? "1px solid var(--mp-border)" : "none" }}>
                    <span aria-hidden style={{ width: 42, height: 42, borderRadius: 999, background: KIND_STYLE[r.kind].bg, color: KIND_STYLE[r.kind].fg, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, flexShrink: 0 }}>{r.letter}</span>
                    <div style={{ flex: "1 1 200px", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontWeight: 600 }}>{r.title}</span>
                      <span className="sub">{KIND_STYLE[r.kind].label} · {r.sub}</span>
                    </div>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, fontSize: 13, fontWeight: 600, background: TONE_STYLE[r.tone].bg, color: TONE_STYLE[r.tone].color }}>
                      <span aria-hidden style={{ width: 7, height: 7, borderRadius: 999, background: "currentColor" }} />
                      {r.status}
                    </span>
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
          </div>
        );
      })()}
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
  if (rec && !rec.firstIn) badge = { text: "Meeting", tone: "info" };
  else if (rec) badge = rec.halfDay ? { text: "Half Day", tone: "bad" } : rec.late > 0 ? { text: `Late ${rec.late}m`, tone: "wait" } : { text: "On Time", tone: "ok" };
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
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div aria-hidden style={{ width: 56, flexShrink: 0, borderRadius: 16, overflow: "hidden", textAlign: "center", boxShadow: "0 4px 12px rgba(26,21,18,0.12)", border: "1px solid var(--mp-border)", background: "var(--mp-surface)" }}>
          <div style={{ background: "#2b2320", color: "#fff", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", padding: "3px 0" }}>{MONTH_NAMES[Number(dayKey.slice(5, 7)) - 1]!.slice(0, 3)}</div>
          <div style={{ fontSize: 24, lineHeight: "36px", fontWeight: 700 }}>{Number(dayKey.slice(8, 10))}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flexGrow: 1 }}>
          <span className="label">Day Details</span>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>{DAY_NAMES[new Date(`${dayKey}T00:00:00Z`).getUTCDay()]}</h3>
          <span className="sub">{dayTitle(dayKey).split(", ")[1]}</span>
        </div>
        <span style={{ padding: "4px 12px", borderRadius: 999, fontSize: 13, fontWeight: 600, background: TONE_STYLE[badge.tone].bg, color: TONE_STYLE[badge.tone].color, flexShrink: 0 }}>{badge.text}</span>
      </div>

      {rec ? (
        <>
          <div className="dd-hero" style={{ borderRadius: 20, padding: "20px 22px", color: "#fff", background: "linear-gradient(135deg, #2b2320 0%, #4a3b33 100%)", display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.9 }}>{rec.open ? "Worked So Far" : "Total Worked"}</span>
            <span style={{ fontSize: 40, lineHeight: "46px", fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>{fmtTotal(rec.workedMs)}</span>
            <div style={{ height: 8, borderRadius: 8, background: "rgba(255,255,255,0.3)", overflow: "hidden", margin: "10px 0 4px" }}>
              <div className="fillbar" style={{ height: 8, borderRadius: 8, background: "linear-gradient(90deg, #ef6c00, #ffb347)", width: `${Math.min(100, (rec.workedMs / (8 * 3600_000)) * 100)}%` }} />
            </div>
            <span style={{ fontSize: 13, opacity: 0.92 }}>{Math.min(100, Math.round((rec.workedMs / (8 * 3600_000)) * 100))}% of an 8h day{rec.firstIn ? ` · Arrived ${rec.firstIn}` : ""}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            {[
              { k: "Check In", v: rec.firstIn ?? "—", c: "#2e7d5b", ic: "↘" },
              { k: "Check Out", v: rec.open ? "In Progress" : (rec.lastOut ?? "—"), c: rec.open ? "#ef6c00" : "#5b6bd6", ic: "↗" },
            ].map((t) => (
              <div key={t.k} style={{ borderRadius: 18, padding: "14px 14px", background: `color-mix(in srgb, ${t.c} 11%, var(--mp-surface))`, display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span aria-hidden style={{ width: 24, height: 24, borderRadius: 999, background: t.c, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700 }}>{t.ic}</span>
                  <span className="label">{t.k}</span>
                </span>
                <span style={{ fontSize: 20, lineHeight: "26px", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: t.c }}>{t.v}</span>
              </div>
            ))}
          </div>
          {rec.firstIn && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 14, background: rec.late > 0 ? "var(--mp-warning-muted)" : "var(--mp-success-muted)" }}>
              <span aria-hidden style={{ fontSize: 16 }}>{rec.late > 0 ? "⏰" : "✅"}</span>
              <span style={{ flexGrow: 1, fontSize: 14 }}>{rec.late > 0 ? "Arrived late" : "Arrived on time"}</span>
              <span style={{ fontWeight: 700, color: rec.late > 0 ? "var(--mp-warn-text)" : "var(--mp-success)" }}>{rec.late > 0 ? `${rec.late} min` : "On Time"}</span>
            </div>
          )}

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

          {rec.breakdown && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="label">Hours Breakdown</span>
              {[
                { k: "Worked", v: rec.breakdown.workMs as number | null, show: true },
                { k: "Permission", v: rec.breakdown.permissionMs as number | null, show: rec.breakdown.permissionMs > 0 || (rec.permissions?.length ?? 0) > 0 },
                { k: "Away / Breaks", v: rec.breakdown.awayMs as number | null, show: rec.breakdown.awayMs > 0 },
                { k: "Meetings", v: rec.breakdown.meetingMs as number | null, show: rec.breakdown.meetingMs > 0 },
                { k: "Overtime (in worked)", v: rec.breakdown.overtimeMs, show: (rec.overtime?.length ?? 0) > 0 },
              ]
                .filter((r) => r.show)
                .map((r) => (
                  <div key={r.k} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                    <span>{r.k}</span>
                    <span style={{ fontWeight: 600 }}>{r.v == null ? "—" : fmtTotal(r.v)}</span>
                  </div>
                ))}
              {special?.kind === "leave" && (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>Leave</span>
                  <span style={{ fontWeight: 600, color: "var(--mp-success)" }}>{special.label}</span>
                </div>
              )}
            </div>
          )}

          {rec.permissions && rec.permissions.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="label">Permissions</span>
              {rec.permissions.map((p, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                  <span style={{ minWidth: 0 }}>
                    {p.time} <span className="sub">· {p.note}</span>
                  </span>
                  <span style={{ fontWeight: 600, flexShrink: 0 }}>{p.ms == null ? (p.idle ?? "Not started yet") : fmtTotal(p.ms)}</span>
                </div>
              ))}
            </div>
          )}

          {rec.overtime && rec.overtime.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="label">Overtime</span>
              {rec.overtime.map((o, i) => (
                <div key={i} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                    <span>
                      Until {o.until} <span className="sub">· {o.status}</span>
                    </span>
                    <span style={{ fontWeight: 600, flexShrink: 0 }}>{o.ms == null ? "No shift" : fmtTotal(o.ms)}</span>
                  </div>
                  <span className="sub" style={{ fontSize: 13 }}>Reason: {o.reason}</span>
                  {o.summary ? <span className="sub" style={{ fontSize: 13 }}>Summary: {o.summary}</span> : null}
                </div>
              ))}
            </div>
          )}

          {rec.meetings && rec.meetings.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="label">Approved Meetings</span>
              {rec.meetings.map((m, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontVariantNumeric: "tabular-nums" }}>
                  <span style={{ minWidth: 0 }}>{m.time} · {m.title}</span>
                  <span style={{ fontWeight: 600, flexShrink: 0 }}>+{fmtTotal(m.creditMs)}</span>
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

