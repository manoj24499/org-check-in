import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveActiveOrgBySlug } from "@/lib/organization";
import { requireMobileUser } from "@/lib/mobileAuth";
import { requireWebEmployee } from "@/lib/webEmployee";
import { KIOSK_DEVICE_HEADER, resolveKioskDevice } from "@/lib/kioskDevice";

// Public, unauthenticated (same trust model as /api/kiosk/status) — lets the
// kiosk show a live distance indicator before check-in. No sensitive data.
// Resolves its organization from the orgSlug query param (see
// app/kiosk/[orgSlug]), defaulting to "default" for the plain, org-less
// /kiosk route kept for backward compatibility with already-bookmarked
// physical kiosks.
export async function GET(req: NextRequest) {
  // Mobile-app callers are scoped by their bearer token (the app sends no
  // orgSlug); anonymous kiosks resolve from the slug in their URL.
  const auth = (await requireMobileUser(req)) ?? (await requireWebEmployee());
  // An app whose login token has expired must be told so (it then renews it and asks again). Falling through to
  // the public lookup below answered with the "default" organization's office, or none.
  if (!auth && req.headers.get("authorization")?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const org = auth
    ? { id: auth.organizationId }
    : await resolveActiveOrgBySlug(req.nextUrl.searchParams.get("orgSlug") ?? "default");
  if (!org) {
    return NextResponse.json({ officeLocation: null });
  }

  // Lets the kiosk header say which organization it belongs to (employee IDs
  // like EMP001 repeat across organizations). Only the public kiosk needs it.
  const organizationName = auth
    ? null
    : ((await prisma.organization.findUnique({ where: { id: org.id }, select: { name: true } }))?.name ?? null);

  const officeLocation = await prisma.officeLocation.findUnique({
    where: { organizationId: org.id },
    select: { name: true, latitude: true, longitude: true, radiusMeters: true },
  });

  // Tells a kiosk that kept a device token whether the server still honours it (an admin may have removed the
  // device), so the page can drop a dead token instead of silently falling back to browser location.
  const deviceValid =
    !auth && req.headers.has(KIOSK_DEVICE_HEADER) ? Boolean(await resolveKioskDevice(req, org.id)) : undefined;

  return NextResponse.json({ officeLocation, organizationName, ...(deviceValid !== undefined ? { deviceValid } : {}) });
}
