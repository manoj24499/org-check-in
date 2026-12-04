import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireMobileUser } from "@/lib/mobileAuth";
import { istDateKey } from "@/lib/istTime";
import { formatPersonName } from "@/lib/textFormat";

const DAY_MS = 24 * 3600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The next few birthdays in the caller's organization, for the phone app's dashboard (the same list My Page shows
 * under the day timeline). Only the day and month leave the server: the year of birth is never sent.
 */
export async function GET(req: NextRequest) {
  const auth = await requireMobileUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const users = await prisma.user.findMany({
    where: { organizationId: auth.organizationId, active: true, role: "EMPLOYEE", dateOfBirth: { not: null } },
    select: { id: true, name: true, dateOfBirth: true },
  });

  const today = new Date(`${istDateKey()}T00:00:00Z`);
  const birthdays = users
    .map((u) => {
      const dob = u.dateOfBirth!;
      const m = dob.getUTCMonth();
      const d = dob.getUTCDate();
      const next = (year: number) => {
        // 29 Feb falls on 28 Feb in years without one.
        const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
        return new Date(Date.UTC(year, m, m === 1 && d === 29 && !leap ? 28 : d));
      };
      let when = next(today.getUTCFullYear());
      if (when.getTime() < today.getTime()) when = next(today.getUTCFullYear() + 1);
      const name = formatPersonName(u.name);
      const parts = name.split(/\s+/).filter(Boolean);
      return {
        id: u.id,
        name,
        initials: parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?",
        dateLabel: `${when.getUTCDate()} ${MONTHS[when.getUTCMonth()]}`,
        inDays: Math.round((when.getTime() - today.getTime()) / DAY_MS),
        isYou: u.id === auth.sub,
      };
    })
    .sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name))
    .slice(0, 5);

  return NextResponse.json({ birthdays });
}
