import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireCrmAdmin } from "@/lib/crm/access";
import { diffFields, writeAudit } from "@/lib/crm/audit";
import { accountInputSchema, findDuplicateAccounts, normalizeWebsite } from "@/lib/crm/accounts";

export const dynamic = "force-dynamic";

const TRACKED = ["name", "industry", "website", "email", "phone", "address", "status", "ownerId"] as const;

const patchSchema = accountInputSchema.partial().extend({
  // true archives the account, false restores it.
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

  const existing = await prisma.crmAccount.findFirst({ where: { id, organizationId: admin.organizationId } });
  if (!existing) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  if (fields.ownerId) {
    const owner = await prisma.user.findFirst({ where: { id: fields.ownerId, organizationId: admin.organizationId, active: true }, select: { id: true } });
    if (!owner) return NextResponse.json({ error: "That owner is not an active employee here." }, { status: 400 });
  }

  const next = {
    name: fields.name ?? existing.name,
    industry: fields.industry !== undefined ? fields.industry : existing.industry,
    website: fields.website !== undefined ? normalizeWebsite(fields.website) : existing.website,
    email: fields.email !== undefined ? fields.email : existing.email,
    phone: fields.phone !== undefined ? fields.phone : existing.phone,
    address: fields.address !== undefined ? fields.address : existing.address,
    status: fields.status ?? existing.status,
    ownerId: fields.ownerId !== undefined ? fields.ownerId : existing.ownerId,
  };

  const identityChanged = next.name !== existing.name || next.email !== existing.email || next.website !== existing.website;
  if (identityChanged && !confirmDuplicate) {
    const duplicates = await findDuplicateAccounts(admin.organizationId, { name: next.name, email: next.email, website: next.website }, id);
    if (duplicates.length) {
      return NextResponse.json({ error: "An account with the same name, email or website already exists.", duplicates }, { status: 409 });
    }
  }

  const changes = diffFields(existing as Record<string, unknown>, next as Record<string, unknown>, [...TRACKED]);
  const archiveChange = archived !== undefined && archived !== (existing.archivedAt !== null);

  await prisma.$transaction(async (tx) => {
    await tx.crmAccount.update({
      where: { id },
      data: {
        ...next,
        updatedByName: admin.actorName,
        ...(archiveChange ? { archivedAt: archived ? new Date() : null } : {}),
      },
    });
    if (Object.keys(changes).length) {
      await writeAudit(tx, { organizationId: admin.organizationId, entity: "account", recordId: id, action: "update", actorName: admin.actorName, changes });
    }
    if (archiveChange) {
      await writeAudit(tx, { organizationId: admin.organizationId, entity: "account", recordId: id, action: archived ? "archive" : "restore", actorName: admin.actorName });
    }
  });

  return NextResponse.json({ success: true });
}
