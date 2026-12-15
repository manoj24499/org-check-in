import type { Prisma } from "@prisma/client";

export type FieldChanges = Record<string, [unknown, unknown]>;

/** Only the fields whose value actually changed, as { field: [before, after] }. Empty when nothing changed. */
export function diffFields<T extends Record<string, unknown>>(before: T, after: T, fields: (keyof T & string)[]): FieldChanges {
  const out: FieldChanges = {};
  for (const f of fields) {
    const a = before[f] ?? null;
    const b = after[f] ?? null;
    if (a !== b) out[f] = [a, b];
  }
  return out;
}

export function writeAudit(
  tx: Prisma.TransactionClient,
  entry: { organizationId: string; entity: string; recordId: string; action: string; actorName: string; changes?: FieldChanges },
) {
  return tx.crmAuditLog.create({
    data: {
      organizationId: entry.organizationId,
      entity: entry.entity,
      recordId: entry.recordId,
      action: entry.action,
      actorName: entry.actorName,
      changes: entry.changes && Object.keys(entry.changes).length ? (entry.changes as Prisma.InputJsonValue) : undefined,
    },
  });
}
