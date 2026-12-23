import { prisma } from "@/lib/prisma";

export interface LatestPing {
  userId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: Date;
}

/**
 * The most recent location ping of each active employee in an organization.
 *
 * Raw SQL on purpose: Prisma's `distinct` and a relation `take: 1` both fetch every ping ever recorded and pick
 * the newest in the app, which on a large LocationPing table moves tens of megabytes per call. The lateral join
 * makes the database return one row per employee, using the (userId, timestamp) index.
 */
export function latestPingsForOrganization(organizationId: string): Promise<LatestPing[]> {
  return prisma.$queryRaw<LatestPing[]>`
    SELECT u."id" AS "userId", p."latitude", p."longitude", p."accuracy", p."timestamp"
    FROM "User" u
    CROSS JOIN LATERAL (
      SELECT "latitude", "longitude", "accuracy", "timestamp"
      FROM "LocationPing"
      WHERE "userId" = u."id"
      ORDER BY "timestamp" DESC
      LIMIT 1
    ) p
    WHERE u."organizationId" = ${organizationId} AND u."role" = 'EMPLOYEE' AND u."active"
  `;
}
