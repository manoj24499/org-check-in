import type { CheckInMode } from "@prisma/client";
import { resolveGeofenceTarget, resolveOfficeLocationTarget, type GeofenceTarget } from "@/lib/geofenceTarget";
import { findOpenSegment, resolveHybridPlaceTarget } from "@/lib/hybridSegments";

// The area an employee is held to during a session. Shared by the location pings (/api/kiosk/location) and the
// "I'm back" end of a timed permission (/api/mobile/me/timed-permission/[id]/end), so both apply the same rules.

/**
 * The geofence target for a WFH/OFFICE employee's session — not just at
 * check-in. A WFH employee who chose "Office" for the day (see
 * /api/kiosk/scan's effectiveWorkMode) needs to keep being checked against
 * the office location for every ping afterward too, not just the initial
 * check-in gate; otherwise the very next ping would see them "away from
 * home" and start the auto-pause countdown despite them having said they'd
 * be in the office. FIELD is resolved separately via its own segment-based
 * target and never calls this.
 */
export async function resolveSessionTarget(
  user: Parameters<typeof resolveGeofenceTarget>[0],
  checkInMode: CheckInMode | null,
  near?: { latitude: number; longitude: number } | null,
): Promise<GeofenceTarget | null> {
  if (user.workMode === "WFH" && checkInMode === "OFFICE") {
    return user.organizationId ? resolveOfficeLocationTarget(user.organizationId) : null;
  }
  return resolveGeofenceTarget(user, near);
}

/**
 * The geofence a HYBRID employee is held to right now: their current
 * segment's place (OFFICE -> office, HOME -> home), none while in TRANSIT or
 * with no open segment. Used where the timeline isn't being advanced, e.g.
 * the timed-permission resume check.
 */
export async function resolveHybridCurrentTarget(
  checkInId: string,
  user: Parameters<typeof resolveGeofenceTarget>[0],
): Promise<GeofenceTarget | null> {
  const current = await findOpenSegment(checkInId);
  if (!current || (current.mode !== "OFFICE" && current.mode !== "HOME")) return null;
  return resolveHybridPlaceTarget(current.mode, user);
}
