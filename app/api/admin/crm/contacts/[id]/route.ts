import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireCrmAdmin } from "@/lib/crm/access";
import { diffFields, writeAudit } from "@/lib/crm/audit";
import { contactInputSchema, findDuplicateContacts } from "@/lib/crm/contacts";

export const dynamic = "force-dynamic";

const TRACKED = ["name", "designation", "email", "phone", "status", "accountId", "isPrimary", "ownerId"] as const;

const patchSchema = contactInputSchema.partial().extend({
  // true archives the contact, false restores it.
  archived: z.boolean().optional(),
  confirmDuplicate: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
  }
  const { archived, confirmDuplicate, ...fields } = parsed.data;

  const existing = await prisma.crmContact.findFirst({ where: { id, organizationId: admin.organizationId } });
  if (!existing) return NextResponse.json({ error: "Contact not found." }, { status: 404 });

  if (fields.ownerId) {
    const owner = await prisma.user.findFirst({ where: { id: fields.ownerId, organizationId: admin.organizationId, active: true }, select: { id: true } });
    if (!owner) return NextResponse.json({ error: "That owner is not an active employee here." }, { status: 400 });
  }
  // The account may stay as it is even if it was archived since; only a newly chosen account must be live.
  if (fields.accountId && fields.accountId !== existing.accountId) {
    const account = await prisma.crmAccount.findFirst({ where: { id: fields.accountId, organizationId: admin.organizationId, archivedAt: null }, select: { id: true } });
    if (!account) return NextResponse.json({ error: "That account does not exist or is archived." }, { status: 400 });
  }

  const archiveChange = archived !== undefined && archived !== (existing.archivedAt !== null);
  const willBeArchived = archived !== undefined ? archived : existing.archivedAt !== null;

  const accountId = fields.accountId !== undefined ? fields.accountId : existing.accountId;
  let isPrimary = fields.isPrimary !== undefined ? fields.isPrimary : existing.isPrimary;
  if (isPrimary && !accountId) {
    return NextResponse.json({ error: "Pick an account before marking this as its primary contact." }, { status: 400 });
  }
  // An archived contact, or one with no account, cannot be an account's primary contact.
  if (willBeArchived || !accountId) isPrimary = false;

  const next = {
    name: fields.name ?? existing.name,
    designation: fields.designation !== undefined ? fields.designation : existing.designation,
    email: fields.email !== undefined ? fields.email : existing.email,
    phone: fields.phone !== undefined ? fields.phone : existing.phone,
    status: fields.status ?? existing.status,
    accountId,
    isPrimary,
    ownerId: fields.ownerId !== undefined ? fields.ownerId : existing.ownerId,
  };

  const identityChanged = next.name !== existing.name || next.email !== existing.email || next.accountId !== existing.accountId;
  if (identityChanged && !confirmDuplicate) {
    const duplicates = await findDuplicateContacts(admin.organizationId, { name: next.name, email: next.email, accountId: next.accountId }, id);
    if (duplicates.length) {
      return NextResponse.json({ error: "A contact with the same email, or the same name at this account, already exists.", duplicates }, { status: 409 });
    }
  }

  const changes = diffFields(existing as Record<string, unknown>, next as Record<string, unknown>, [...TRACKED]);

  await prisma.$transaction(async (tx) => {
    if (next.isPrimary && next.accountId) {
      await tx.crmContact.updateMany({ where: { organizationId: admin.organizationId, accountId: next.accountId, isPrimary: true, id: { not: id } }, data: { isPrimary: false } });
    }
    await tx.crmContact.update({
      where: { id },
      data: {
        ...next,
        updatedByName: admin.actorName,
        ...(archiveChange ? { archivedAt: archived ? new Date() : null } : {}),
      },
    });
    if (Object.keys(changes).length) {
      await writeAudit(tx, { organizationId: admin.organizationId, entity: "contact", recordId: id, action: "update", actorName: admin.actorName, changes });
    }
    if (archiveChange) {
      await writeAudit(tx, { organizationId: admin.organizationId, entity: "contact", recordId: id, action: archived ? "archive" : "restore", actorName: admin.actorName });
    }
  });

  return NextResponse.json({ success: true });
}
