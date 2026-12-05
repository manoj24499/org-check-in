// Server-safe presentational cards for My Page (no hooks): monthly rings, weekly hours, up next and leave balance.

export type Tone = "ok" | "wait" | "bad" | "info" | "plain";

export const TONE_STYLE: Record<Tone, { bg: string; color: string }> = {
  ok: { bg: "var(--mp-success-muted)", color: "var(--mp-success)" },
  wait: { bg: "var(--mp-warning-muted)", color: "var(--mp-warn-text)" },
  bad: { bg: "var(--mp-danger-muted)", color: "var(--mp-danger)" },
  info: { bg: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)" },
  plain: { bg: "var(--mp-muted)", color: "var(--mp-text)" },
};

const UP_GRADIENT: Record<Tone, string> = {
  ok: "linear-gradient(135deg, #4fc08d, #2e7d5b)",
  wait: "linear-gradient(135deg, #ffb347, #e08a00)",
  bad: "linear-gradient(135deg, #f08a8a, #c94444)",
  info: "linear-gradient(135deg, #ff9a3c, #ef6c00)",
  plain: "linear-gradient(135deg, #8d97b8, #5f6a8f)",
};

export type WeekBar = { day: string; hours: number; today: boolean };
export type UpNext = { mon: string; day: string; title: string; sub: string; tone: Tone };
export type LeaveRing = { name: string; used: number; quota: number; color: string };

export type InsightsData = {
  monthRange: string;
  onTimePct: number;
  onTimeLine: string;
  hours7: number;
  hoursTarget: number;
  leaveLine: string;
  leaveUsedPct: number;
  avgStart: string;
  week: WeekBar[];
  upNext: UpNext[];
};

const R1 = 72, R2 = 55, R3 = 38;
const circ = (r: number) => 2 * Math.PI * r;

function Ring({ r, pct, color }: { r: number; pct: number; color: string }) {
  const c = circ(r);
  const off = c * (1 - Math.min(1, Math.max(0, pct)));
  return (
    <circle
      className="ringarc"
      cx="84" cy="84" r={r} fill="none" strokeWidth="11" strokeLinecap="round"
      style={{ stroke: color, ["--c" as string]: c.toFixed(1), ["--off" as string]: off.toFixed(1) }}
    />
  );
}

export function InsightsRow({ d }: { d: InsightsData }) {
  const maxH = Math.max(9, ...d.week.map((w) => w.hours));
  const CH = 190;
  const weekTotal = d.week.reduce((n, w) => n + w.hours, 0);
  const worked = d.week.filter((w) => w.hours > 0);
  const daysHit = worked.filter((w) => w.hours >= 8).length;
  return (
    <section id="insights" aria-label="Insights" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
      <div className="card rise" style={{ animationDelay: ".2s", padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>This Month</h3>
          <span className="chip">{d.monthRange}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "center", padding: "8px 0" }}>
          <div style={{ position: "relative", width: 180, height: 180, borderRadius: 999, background: "radial-gradient(circle, color-mix(in srgb, #ef6c00 10%, var(--mp-surface)) 0 55%, transparent 56%)" }}>
            <svg width="180" height="180" viewBox="0 0 168 168" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
              {[R1, R2, R3].map((r) => (
                <circle key={r} cx="84" cy="84" r={r} fill="none" style={{ stroke: "var(--mp-track)" }} strokeWidth="11" />
              ))}
              <Ring r={R1} pct={d.onTimePct / 100} color="#2e6f52" />
              <Ring r={R2} pct={d.hours7 / d.hoursTarget} color="#ef6c00" />
              <Ring r={R3} pct={d.leaveUsedPct / 100} color="#5b6bd6" />
            </svg>
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <span style={{ fontSize: 30, lineHeight: "34px", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{d.onTimePct}%</span>
              <span className="sub" style={{ lineHeight: "16px", fontWeight: 600 }}>On Time</span>
            </div>
          </div>
        </div>
        <div className="fit-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
          {[
            { c: "#2e6f52", v: d.onTimeLine, k: "On Time" },
            { c: "#ef6c00", v: `${d.hours7.toFixed(1)}h`, k: `of ${d.hoursTarget}h · 7 Days` },
            { c: "#5b6bd6", v: d.leaveLine, k: "Leave Used" },
          ].map((t) => (
            <div key={t.k} style={{ borderRadius: 16, padding: "12px 10px", background: `color-mix(in srgb, ${t.c} 11%, var(--mp-surface))`, borderTop: `3px solid ${t.c}`, display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
              <span style={{ fontWeight: 700, fontSize: 15, lineHeight: "20px", fontVariantNumeric: "tabular-nums", color: t.c }}>{t.v}</span>
              <span className="sub" style={{ fontSize: 12, lineHeight: "15px" }}>{t.k}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card rise" style={{ animationDelay: ".25s", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>Hours This Week</h3>
            <span className="sub">Avg Start {d.avgStart}</span>
          </div>
          <div style={{ textAlign: "right", display: "flex", flexDirection: "column", lineHeight: 1.1 }}>
            <span style={{ fontSize: 28, fontWeight: 700, color: "var(--mp-primary-dark)", fontVariantNumeric: "tabular-nums" }}>{weekTotal.toFixed(1)}h</span>
            <span className="sub">{daysHit} of {worked.length || 0} days at 8h</span>
          </div>
        </div>
        <div style={{ flex: 1, minHeight: CH + 44, display: "flex", gap: 10 }}>
          {d.week.map((w) => {
            const hit = w.hours >= 8;
            return (
              <div key={w.day} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <span style={{ height: 18, fontSize: 12, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: w.today ? "var(--mp-primary-dark)" : "var(--mp-text2)" }}>{w.hours ? w.hours.toFixed(1) : "–"}</span>
                <div style={{ position: "relative", width: "100%", maxWidth: 52, flex: 1, minHeight: CH, borderRadius: 16, background: "var(--mp-muted)", display: "flex", alignItems: "flex-end", overflow: "hidden", outline: w.today ? "2px solid var(--mp-primary)" : "none", outlineOffset: 2 }}>
                  <div className="bar" style={{ width: "100%", height: `${Math.max(3, (w.hours / maxH) * 100)}%`, borderRadius: 16, background: hit || w.today ? "linear-gradient(180deg, #ffb347, #ef6c00)" : "var(--mp-seg)" }} />
                  <div aria-hidden style={{ position: "absolute", left: 6, right: 6, bottom: `${(8 / maxH) * 100}%`, borderTop: "2px dashed var(--mp-text3)", opacity: 0.55, pointerEvents: "none" }} />
                </div>
                <span className="sub" style={{ lineHeight: "16px", fontWeight: w.today ? 700 : 500, color: w.today ? "var(--mp-primary-dark)" : undefined }}>{w.day}</span>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, fontWeight: 600 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)" }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: "#ef6c00" }} /> 8h or more
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-muted)", color: "var(--mp-text2)" }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: "var(--mp-seg)" }} /> Under 8h
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 12px", borderRadius: 999, background: "var(--mp-muted)", color: "var(--mp-text2)" }}>
            <span style={{ width: 14, borderTop: "2px dashed var(--mp-text3)" }} /> 8h goal
          </span>
        </div>
      </div>

      <div className="card rise" style={{ animationDelay: ".3s", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>Up Next</h3>
          {d.upNext.length > 0 && <span className="sub">{d.upNext.length} coming up</span>}
        </div>
        {d.upNext.length === 0 && <p className="sub" style={{ margin: 0 }}>Nothing coming up. Holidays, approved leave and permissions appear here.</p>}
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 10 }}>
          {d.upNext.length > 1 && <div aria-hidden style={{ position: "absolute", left: 31, top: 30, bottom: 30, width: 2, background: "var(--mp-border)" }} />}
          {d.upNext.map((u, i) => (
            <div key={`${u.mon}${u.day}${i}`} className="upnext-row" style={{ position: "relative", display: "flex", alignItems: "center", gap: 14, padding: 8, borderRadius: 18, background: i === 0 ? "var(--mp-muted)" : "transparent" }}>
              <div style={{ width: 48, flexShrink: 0, borderRadius: 14, background: UP_GRADIENT[u.tone], padding: "8px 0", textAlign: "center", display: "flex", flexDirection: "column", color: "#fff", boxShadow: "0 4px 10px rgba(26,21,18,0.14)", position: "relative", zIndex: 1 }}>
                <span style={{ fontSize: 11, lineHeight: "13px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.92 }}>{u.mon}</span>
                <span style={{ fontSize: 20, lineHeight: "24px", fontWeight: 700 }}>{u.day}</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flexGrow: 1 }}>
                <span style={{ fontWeight: 600 }}>{u.title}</span>
                <span className="sub">{u.sub}</span>
              </div>
              {i === 0 && <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 999, background: "linear-gradient(135deg, #ef6c00, #ff8f2e)", color: "#fff" }}>Next</span>}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LeavePanel({
  rings,
  pendingLeave,
  permissionsApproved,
  overtimePending,
}: {
  rings: LeaveRing[];
  pendingLeave: string | null;
  permissionsApproved: number;
  overtimePending: number;
}) {
  const totalLeft = rings.reduce((n, l) => n + Math.max(0, l.quota - l.used), 0);
  const totalQuota = rings.reduce((n, l) => n + l.quota, 0);
  return (
    <section id="leave" className="card rise nohover" style={{ animationDelay: ".35s", padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <h3 style={{ margin: 0, fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>Leave Balance</h3>
          <span className="sub">This year</span>
        </div>
        <div style={{ textAlign: "right", display: "flex", flexDirection: "column", lineHeight: 1.1 }}>
          <span style={{ fontSize: 28, fontWeight: 700, color: "var(--mp-primary-dark)", fontVariantNumeric: "tabular-nums" }}>{totalLeft}</span>
          <span className="sub">of {totalQuota} days left</span>
        </div>
      </div>
      <div className="fit-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 10 }}>
        {rings.map((l) => {
          const remaining = Math.max(0, l.quota - l.used);
          const frac = l.quota > 0 ? remaining / l.quota : 0;
          const c = 2 * Math.PI * 34;
          return (
            <div key={l.name} className="leave-tile" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, minWidth: 0, padding: "20px 12px 16px", borderRadius: 20, background: `color-mix(in srgb, ${l.color} 13%, var(--mp-surface))` }}>
              <div style={{ position: "relative", width: 88, height: 88 }}>
                <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
                  <circle cx="44" cy="44" r="34" fill="none" style={{ stroke: "var(--mp-surface)" }} strokeWidth="10" />
                  <circle className="ringarc" cx="44" cy="44" r="34" fill="none" strokeWidth="10" strokeLinecap="round" style={{ stroke: l.color, ["--c" as string]: c.toFixed(1), ["--off" as string]: (c * (1 - frac)).toFixed(1) }} />
                </svg>
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                  <span style={{ fontSize: 26, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{remaining}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.6, marginTop: 2 }}>LEFT</span>
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 2 }}>
                <span style={{ fontWeight: 600, fontSize: 14, lineHeight: "18px" }}>{l.name}</span>
                <span className="sub">{l.used} used · {l.quota} total</span>
              </div>
            </div>
          );
        })}
      </div>
      {pendingLeave && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "10px 16px", borderRadius: 14, background: "var(--mp-warning-muted)" }}>
          <span style={{ fontSize: 13 }}>{pendingLeave}</span>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Pending</span>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
        {[
          { k: "Permissions", v: permissionsApproved, s: "Approved This Month", icon: "⏱", bg: "linear-gradient(135deg, #e6e9ff, #cdd3fa)" },
          { k: "Overtime", v: overtimePending, s: "Awaiting Approval", icon: "🌙", bg: "linear-gradient(135deg, #ffe9c2, #ffd08a)" },
        ].map((t) => (
          <div key={t.k} style={{ background: t.bg, color: "#1a1512", borderRadius: 18, padding: 16, display: "flex", alignItems: "center", gap: 12 }}>
            <span aria-hidden style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(255,255,255,0.7)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>{t.icon}</span>
            <div style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.2 }}>
              <span style={{ fontSize: 24, fontWeight: 700 }}>{t.v}</span>
              <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.75 }}>{t.k} · {t.s}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
