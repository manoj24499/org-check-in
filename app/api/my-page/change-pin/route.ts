import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { employeeAuth as auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashPin, verifyPin, isPinTakenByAnotherEmployee, pinLookupHash, MIN_PIN_LENGTH } from "@/lib/credentials";
import { isRateLimited } from "@/lib/rateLimit";
import { revokeAllRefreshTokensForUser } from "@/lib/mobileAuth";

const bodySchema = z.object({
  currentPin: z.string().min(4).max(10),
  newPin: z
    .string()
    .min(MIN_PIN_LENGTH, `PIN must be at least ${MIN_PIN_LENGTH} digits.`)
    .max(10)
    .regex(/^\d+$/, "PIN must be numeric."),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  // organizationId checked explicitly, not just role — a session issued
  // before organizationId existed on the JWT (see lib/auth.config.ts's jwt
  // callback, only set on fresh sign-in) would otherwise pass `undefined`
  // into isPinTakenByAnotherEmployee below, which Prisma treats as "no
  // filter" rather than "match nothing" — silently checking PIN uniqueness
  // across every organization instead of just this one.
  if (!session || session.user.role !== "EMPLOYEE" || !session.user.organizationId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (await isRateLimited(`change-pin:${session.user.id}`, 60_000, 5)) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a moment and try again." },
      { status: 429 },
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    // Say why a new PIN was refused (too short, not numeric) instead of a bare "Invalid request."
    const pinIssue = parsed.error.issues.find((i) => i.path[0] === "newPin");
    return NextResponse.json({ error: pinIssue?.message ?? "Invalid request." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user || user.role !== "EMPLOYEE" || !user.pinHash || !user.active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const currentValid = await verifyPin(parsed.data.currentPin, user.pinHash);
  if (!currentValid) {
    return NextResponse.json({ error: "Current PIN is incorrect." }, { status: 403 });
  }

  if (parsed.data.newPin === parsed.data.currentPin) {
    return NextResponse.json(
      { error: "New PIN must be different from the current PIN." },
      { status: 400 },
    );
  }

  // See isPinTakenByAnotherEmployee's own comment — employeeCode isn't
  // secret, so a knowingly-shared PIN lets either employee deliberately log
  // in as the other, even though login itself stays correctly scoped.
  if (await isPinTakenByAnotherEmployee(parsed.data.newPin, session.user.organizationId, user.id)) {
    return NextResponse.json(
      { error: "That PIN is already taken. Please choose a different one." },
      { status: 409 },
    );
  }

  const newPinHash = await hashPin(parsed.data.newPin);
  // Bumping tokenVersion invalidates every mobile access/refresh token
  // issued before this change (see the schema comment on
  // User.tokenVersion) — this PIN is shared with the mobile app/kiosk
  // login, so a PIN change made here needs the same "stolen mobile token
  // doesn't survive it" guarantee as changing it from the mobile app
  // itself (see /api/mobile/change-pin). No mobile tokens to reissue here
  // — this route only ever runs inside a NextAuth web session, a separate
  // token system tokenVersion doesn't touch.
  await prisma.user.update({
    where: { id: user.id },
    data: {
      pinHash: newPinHash,
      pinLookupHash: pinLookupHash(session.user.organizationId, parsed.data.newPin),
      tokenVersion: { increment: 1 },
    },
  });

  // Keeps RefreshToken.revokedAt in sync with the tokenVersion bump above
  // (see that function's own comment) — no mobile tokens are reissued from
  // this web-only route, so unlike /api/mobile/change-pin there's no
  // "current device" session to preserve here.
  await revokeAllRefreshTokensForUser(user.id);

  return NextResponse.json({ success: true });
}
