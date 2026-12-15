import type { Prisma } from "@prisma/client";

/**
 * The next running number for a CRM record type, e.g. nextNumber(tx, orgId, "account", "ACC") -> "ACC-0001".
 * The increment is one atomic upsert, so concurrent creates never receive the same number.
 */
export async function nextNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  key: string,
  prefix: string,
): Promise<string> {
  const row = await tx.crmCounter.upsert({
    where: { organizationId_key: { organizationId, key } },
    create: { organizationId, key, value: 1 },
    update: { value: { increment: 1 } },
    select: { value: true },
  });
  return `${prefix}-${String(row.value).padStart(4, "0")}`;
}
