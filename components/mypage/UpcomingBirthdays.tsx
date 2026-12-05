import { Cake } from "lucide-react";

export type Birthday = { id: string; name: string; initials: string; dateLabel: string; inDays: number; isYou: boolean };

const when = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} Days`);

/** The next few birthdays in the organization (day and month only), shown under the day timeline. */
const AVATAR = [
  "linear-gradient(135deg, #ff9a3c, #ef6c00)",
  "linear-gradient(135deg, #7c8cf0, #5b6bd6)",
  "linear-gradient(135deg, #4fc08d, #2e7d5b)",
  "linear-gradient(135deg, #b583e6, #8a4fc4)",
  "linear-gradient(135deg, #f08a8a, #c94444)",
];

export default function UpcomingBirthdays({ items }: { items: Birthday[] }) {
  return (
    <div style={{ borderTop: "1px solid var(--mp-border)", paddingTop: 20 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
        <span aria-hidden style={{ width: 28, height: 28, borderRadius: 10, background: "var(--mp-muted)", color: "var(--mp-primary-dark)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
          <Cake size={15} aria-hidden />
        </span>
        <span className="label">Upcoming birthdays</span>
      </div>
      {items.length === 0 ? (
        <p className="sub" style={{ margin: 0 }}>No birthdays to show yet. They appear here as teammates add their date of birth.</p>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
          {items.map((b, i) => {
            const today = b.inDays === 0;
            return (
              <div key={b.id} className={`bday${today ? " bday-today" : ""}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 18, minWidth: 0 }}>
                <span style={{ width: 40, height: 40, borderRadius: 999, flexShrink: 0, background: today ? "#fff" : AVATAR[i % AVATAR.length], color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: today ? 20 : 14, fontWeight: 700, boxShadow: "0 4px 10px rgba(26,21,18,0.14)" }}>
                  {today ? "🎂" : b.initials}
                </span>
                <span style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.25, flexGrow: 1 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.isYou ? "You" : b.name}</span>
                  <span style={{ fontSize: 12, opacity: 0.8 }}>{b.dateLabel}</span>
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", padding: "3px 9px", borderRadius: 999, background: today ? "rgba(255,255,255,0.28)" : "var(--mp-primary-muted)", color: today ? "#fff" : "var(--mp-primary-dark)" }}>{when(b.inDays)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
