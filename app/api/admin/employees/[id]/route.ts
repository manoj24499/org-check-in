import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { checkTrialEmployeeLimit } from "@/lib/trial";
import { generateUniquePin, hashPin, pinLookupHash } from "@/lib/credentials";
import { generateResetCode, RESET_CODE_TTL_MS } from "@/lib/pinReset";
import { DEFAULT_GEOFENCE_RADIUS_METERS, HYBRID_DEFAULT_HOME_RADIUS_METERS } from "@/lib/geofence";
import { decodePhoto, MAX_PHOTO_BYTES } from "@/lib/photoUpload";
import { embedFace } from "@/lib/faceVerify";
import { PayloadTooLargeError, readJsonWithLimit } from "@/lib/readJsonBody";
import { istDateKey, parseDateOnlyKey } from "@/lib/istTime";
import { formatPersonName, normalizeEmail } from "@/lib/textFormat";
import { cleanWorkField } from "@/lib/workProfile";

const actionSchema = z.object({
  action: z.enum([
    "regenerate-pin",
    "generate-reset-code",
    "set-active",
    // Set, correct or clear the employee's date of birth (they can only give it once themselves).
    "set-date-of-birth",
    // Set, correct or clear the employee's role (job title).
    "set-work-profile",
    // Correct the name and/or email given at creation (single add or bulk upload).
    "update-details",
    "update-wfh-location",
    "update-hybrid-location",
    "clear-wfh-location",
    "set-field-mode",
    "set-face-verification",
    "set-face-verification-exempt",
    // Phone binding (lib/deviceBinding.ts): approve the phone that tried to sign in, or clear the registered
    // phone so the next one to sign in becomes it.
    "approve-device",
    "reset-device",
    // Web portal browser binding (lib/browserBinding.ts), same idea as the phone actions above.
    "approve-browser",
    "reset-browser",
  ]),
  active: z.boolean().optional(),
  // "YYYY-MM-DD" for "set-date-of-birth"; null clears it.
  dateOfBirth: z.string().nullable().optional(),
  // For "set-work-profile"; null (or empty) clears that value.
  jobTitle: z.string().nullable().optional(),
  // For "update-details"; either may be omitted to leave it unchanged.
  name: z.string().trim().min(1).max(120).transform(formatPersonName).optional(),
  email: z.string().trim().email().max(254).transform(normalizeEmail).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusMeters: z.number().min(1).max(100_000).optional(),
  // Optional second home for update-wfh-location; null removes it.
  second: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      radiusMeters: z.number().min(1).max(100_000).optional(),
    })
    .nullable()
    .optional(),
  enabled: z.boolean().optional(),
  // For "reset-browser": which registered browser to remove (1 or 2); omitted clears both.
  slot: z.union([z.literal(1), z.literal(2)]).optional(),
  // For "set-face-verification-exempt" only.
  exempt: z.boolean().optional(),
  // Optional (re-)enrollment photo for "set-face-verification" — same data
  // URL convention as /api/admin/employees. When supplied, it's sent to the
  // face-verification service's /embed endpoint (see lib/faceVerify.ts) and
  // faceVerificationEnabled only flips on if that succeeds. Omitting it
  // preserves the original behavior: just flip the flag, trusting
  // enrollment already happened out-of-band.
  photo: z.string().optional(),
});

// Same cap as /api/admin/employees's identical constant, for the same
// reason: a base64 photo inflates the request body well past
// MAX_PHOTO_BYTES.
const MAX_REQUEST_BYTES = 6 * 1024 * 1024;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const user = await prisma.user.findUnique({
    where: { id, organizationId: admin.organizationId },
    select: {
      id: true,
      employeeCode: true,
      name: true,
      email: true,
      active: true,
      deactivatedAt: true,
      createdAt: true,
      faceVerificationEnabled: true,
      faceVerificationExempt: true,
    },
  });

  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ employee: user });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  let json: unknown;
  try {
    json = await readJsonWithLimit(req, MAX_REQUEST_BYTES);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id, organizationId: admin.organizationId } });
  if (!user || user.role !== "EMPLOYEE") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (parsed.data.action === "regenerate-pin") {
    const pin = await generateUniquePin(admin.organizationId, id);
    const pinHash = await hashPin(pin);
    await prisma.user.update({
      where: { id },
      data: { pinHash, pinLookupHash: pinLookupHash(admin.organizationId, pin), pinMustChange: true },
    });
    return NextResponse.json({ pin });
  }

  // A one-time code the employee types into the app to choose a new PIN themselves (see
  // /api/mobile/pin-reset/*). Their current PIN keeps working until they finish the reset.
  if (parsed.data.action === "generate-reset-code") {
    if (!user.active) return NextResponse.json({ error: "This employee is deactivated." }, { status: 400 });
    const resetCode = generateResetCode();
    const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS);
    await prisma.user.update({
      where: { id },
      data: { pinResetHash: await hashPin(resetCode), pinResetExpiresAt: expiresAt, pinResetAttempts: 0 },
    });
    return NextResponse.json({ resetCode, expiresAt });
  }

  if (parsed.data.action === "set-date-of-birth") {
    const raw = parsed.data.dateOfBirth;
    if (raw === undefined) return NextResponse.json({ error: "Date of birth is required." }, { status: 400 });
    let dob: Date | null = null;
    if (raw !== null) {
      dob = parseDateOnlyKey(raw);
      const age = dob ? (parseDateOnlyKey(istDateKey())!.getTime() - dob.getTime()) / (365.25 * 24 * 3600_000) : 0;
      if (!dob || age < 14 || age > 100) {
        return NextResponse.json({ error: "Enter a valid date of birth." }, { status: 400 });
      }
    }
    await prisma.user.update({ where: { id }, data: { dateOfBirth: dob } });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "set-work-profile") {
    const { jobTitle: rawTitle } = parsed.data;
    if (rawTitle === undefined) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    let jobTitle: string | null = null;
    if (rawTitle !== null && rawTitle.trim() !== "") {
      jobTitle = cleanWorkField(rawTitle);
      if (!jobTitle) return NextResponse.json({ error: "Enter a role of 2 to 80 characters." }, { status: 400 });
    }
    await prisma.user.update({ where: { id }, data: { jobTitle } });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "update-details") {
    const { name, email } = parsed.data;
    if (name === undefined && email === undefined) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }
    // email is globally unique (see the User model), so check across every organization.
    if (email !== undefined && email !== user.email.toLowerCase()) {
      const taken = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, NOT: { id } },
        select: { id: true },
      });
      if (taken) return NextResponse.json({ error: "Email already in use." }, { status: 409 });
    }
    try {
      const updated = await prisma.user.update({
        where: { id },
        data: { ...(name !== undefined ? { name } : {}), ...(email !== undefined ? { email } : {}) },
        select: { name: true, email: true },
      });
      return NextResponse.json({ ok: true, employee: updated });
    } catch (err) {
      // Lost a race with another write claiming the same email.
      if ((err as { code?: string }).code === "P2002") {
        return NextResponse.json({ error: "Email already in use." }, { status: 409 });
      }
      throw err;
    }
  }

  if (parsed.data.action === "set-active") {
    const active = parsed.data.active ?? true;
    if (active && !user.active) {
      const limit = await checkTrialEmployeeLimit(admin.organizationId, 1);
      if (!limit.ok) return NextResponse.json({ error: limit.error }, { status: 403 });
    }
    await prisma.user.update({
      where: { id },
      // Stamping/clearing deactivatedAt here is what lib/employeeCleanup.ts's
      // 7-day countdown is based on — reactivating (active: true) clears it,
      // so the countdown restarts from scratch if deactivated again later.
      data: { active, deactivatedAt: active ? null : new Date() },
    });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "update-wfh-location") {
    if (parsed.data.latitude === undefined || parsed.data.longitude === undefined) {
      return NextResponse.json(
        { error: "Latitude and longitude are required." },
        { status: 400 },
      );
    }
    const updated = await prisma.user.update({
      where: { id },
      data: {
        workMode: "WFH",
        homeLatitude: parsed.data.latitude,
        homeLongitude: parsed.data.longitude,
        homeRadiusMeters: parsed.data.radiusMeters ?? DEFAULT_GEOFENCE_RADIUS_METERS,
        // Second home: set when given, removed on null, left alone when the field is absent.
        ...(parsed.data.second === undefined
          ? {}
          : parsed.data.second === null
            ? { home2Latitude: null, home2Longitude: null, home2RadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS }
            : {
                home2Latitude: parsed.data.second.latitude,
                home2Longitude: parsed.data.second.longitude,
                home2RadiusMeters: parsed.data.second.radiusMeters ?? DEFAULT_GEOFENCE_RADIUS_METERS,
              }),
      },
    });
    return NextResponse.json({
      workMode: updated.workMode,
      homeLatitude: updated.homeLatitude,
      homeLongitude: updated.homeLongitude,
      homeRadiusMeters: updated.homeRadiusMeters,
    });
  }

  // HYBRID: office part of the day, home part of the day (see WorkMode.HYBRID).
  // The home location is set by an admin only, and the organization must
  // already have an office location — a hybrid employee checks in at either.
  if (parsed.data.action === "update-hybrid-location") {
    if (parsed.data.latitude === undefined || parsed.data.longitude === undefined) {
      return NextResponse.json({ error: "Home latitude and longitude are required." }, { status: 400 });
    }
    const office = await prisma.officeLocation.findUnique({
      where: { organizationId: admin.organizationId },
      select: { id: true },
    });
    if (!office) {
      return NextResponse.json(
        { error: "Set the office location first — hybrid employees check in at the office or at home." },
        { status: 400 },
      );
    }
    const updated = await prisma.user.update({
      where: { id },
      data: {
        workMode: "HYBRID",
        homeLatitude: parsed.data.latitude,
        homeLongitude: parsed.data.longitude,
        homeRadiusMeters: parsed.data.radiusMeters ?? HYBRID_DEFAULT_HOME_RADIUS_METERS,
        home2Latitude: null,
        home2Longitude: null,
      },
    });
    return NextResponse.json({
      workMode: updated.workMode,
      homeLatitude: updated.homeLatitude,
      homeLongitude: updated.homeLongitude,
      homeRadiusMeters: updated.homeRadiusMeters,
    });
  }

  if (parsed.data.action === "clear-wfh-location") {
    // Also doubles as "remove from Anywhere/FIELD/HYBRID" — resetting to OFFICE +
    // null coords is the correct revert regardless of which mode the
    // employee is leaving.
    await prisma.user.update({
      where: { id },
      data: {
        workMode: "OFFICE",
        homeLatitude: null,
        homeLongitude: null,
        homeRadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
        home2Latitude: null,
        home2Longitude: null,
        home2RadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
      },
    });
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "set-face-verification") {
    const enabled = parsed.data.enabled ?? true;

    // A photo means "(re-)enroll now" — decode, embed, and only flip the
    // flag on if the service actually accepts it. Turning verification off,
    // or turning it on with no photo, keeps the original behavior: just
    // flip the flag, trusting enrollment already happened out-of-band.
    if (enabled && parsed.data.photo) {
      const photoBuffer = await decodePhoto(parsed.data.photo);
      if (!photoBuffer) {
        return NextResponse.json({ error: "Invalid photo data." }, { status: 400 });
      }
      if (photoBuffer.length > MAX_PHOTO_BYTES) {
        return NextResponse.json({ error: "Photo is too large." }, { status: 413 });
      }

      const result = await embedFace(admin.organizationId, user.employeeCode, photoBuffer);
      if (result.outcome !== "enrolled") {
        const message = result.outcome === "failed" ? result.message : result.reason;
        return NextResponse.json({
          faceVerificationEnabled: user.faceVerificationEnabled,
          faceEnrollment: { status: result.outcome, message },
        });
      }

      const updated = await prisma.user.update({
        where: { id },
        data: { faceVerificationEnabled: true },
      });
      return NextResponse.json({
        faceVerificationEnabled: updated.faceVerificationEnabled,
        faceEnrollment: { status: "enrolled" },
      });
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { faceVerificationEnabled: enabled },
    });
    return NextResponse.json({ faceVerificationEnabled: updated.faceVerificationEnabled });
  }

  if (parsed.data.action === "approve-device" || parsed.data.action === "reset-device") {
    const current = await prisma.user.findUnique({
      where: { id },
      select: { pendingDeviceId: true, pendingDeviceLabel: true },
    });
    if (parsed.data.action === "approve-device") {
      if (!current?.pendingDeviceId) {
        return NextResponse.json({ error: "No phone is waiting for approval." }, { status: 400 });
      }
      await prisma.user.update({
        where: { id },
        data: {
          boundDeviceId: current.pendingDeviceId,
          boundDeviceLabel: current.pendingDeviceLabel,
          boundDeviceAt: new Date(),
          pendingDeviceId: null,
          pendingDeviceLabel: null,
          pendingDeviceAt: null,
          // Signs the old phone out everywhere: its refresh token no longer matches the registered phone anyway,
          // this just makes it immediate for sessions that are still live.
          tokenVersion: { increment: 1 },
        },
      });
    } else {
      await prisma.user.update({
        where: { id },
        data: {
          boundDeviceId: null,
          boundDeviceLabel: null,
          boundDeviceAt: null,
          pendingDeviceId: null,
          pendingDeviceLabel: null,
          pendingDeviceAt: null,
          tokenVersion: { increment: 1 },
        },
      });
    }
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "approve-browser" || parsed.data.action === "reset-browser") {
    // Registered browsers are a reminder for the admin, not a lock: removing one frees its slot, it doesn't sign it out.
    const now = new Date();
    const noPending = { pendingBrowserId: null, pendingBrowserLabel: null, pendingBrowserAt: null };
    if (parsed.data.action === "approve-browser") {
      if (!user.pendingBrowserId) {
        return NextResponse.json({ error: "No browser is waiting for approval." }, { status: 400 });
      }
      const slotData = !user.boundBrowserId
        ? { boundBrowserId: user.pendingBrowserId, boundBrowserLabel: user.pendingBrowserLabel, boundBrowserAt: now }
        : !user.boundBrowser2Id
          ? { boundBrowser2Id: user.pendingBrowserId, boundBrowser2Label: user.pendingBrowserLabel, boundBrowser2At: now }
          : null;
      if (!slotData) {
        return NextResponse.json(
          { error: "Both browser slots are in use. Remove one of the registered browsers first, then approve this one. (The employee is not blocked from signing in either way.)" },
          { status: 400 },
        );
      }
      await prisma.user.update({ where: { id }, data: { ...slotData, ...noPending } });
    } else {
      const slot = parsed.data.slot;
      const clear1 = { boundBrowserId: null, boundBrowserLabel: null, boundBrowserAt: null };
      const clear2 = { boundBrowser2Id: null, boundBrowser2Label: null, boundBrowser2At: null };
      await prisma.user.update({
        where: { id },
        data: slot === 1 ? clear1 : slot === 2 ? clear2 : { ...clear1, ...clear2, ...noPending },
      });
    }
    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "set-face-verification-exempt") {
    // Deliberately never touches faceVerificationEnabled — see that field's
    // schema comment for why conflating the two would be dangerous (it
    // would turn on check-in *enforcement* for someone who was never
    // actually enrolled, hard-blocking every check-in as a MISMATCH instead
    // of skipping the check). This only ever bypasses the mobile app's own
    // mandatory-enrollment gate.
    const exempt = parsed.data.exempt ?? true;
    const updated = await prisma.user.update({
      where: { id },
      data: { faceVerificationExempt: exempt },
    });
    return NextResponse.json({ faceVerificationExempt: updated.faceVerificationExempt });
  }

  if (parsed.data.action === "set-field-mode") {
    // Field workers check in from anywhere — no coordinates are stored.
    const updated = await prisma.user.update({
      where: { id },
      data: {
        workMode: "FIELD",
        homeLatitude: null,
        homeLongitude: null,
        homeRadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
        home2Latitude: null,
        home2Longitude: null,
        home2RadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS,
      },
    });
    return NextResponse.json({ workMode: updated.workMode });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
