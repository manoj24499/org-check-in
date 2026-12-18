import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCrmAdmin } from "@/lib/crm/access";
import { nextNumber } from "@/lib/crm/numbering";
import { writeAudit } from "@/lib/crm/audit";
import { contactInputSchema, findDuplicateContacts, listContacts, parseContactListParams } from "@/lib/crm/contacts";

export const dynamic = "force-dynamic";

/** A page of contacts for the list screen (search, view, sort and paging come from the query string). */
export async function GET(req: NextRequest) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = parseContactListParams(req.nextUrl.searchParams);
  const result = await listContacts(admin.organizationId, admin.userId, params);
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const json = await req.json().catch(() => null);
  const confirmDuplicate = Boolean(json && typeof json === "object" && (json as { confirmDuplicate?: unknown }).confirmDuplicate);
  const parsed = contactInputSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
  }
  const data = parsed.data;

  if (data.ownerId) {
    const owner = await prisma.user.findFirst({ where: { id: data.ownerId, organizationId: admin.organizationId, active: true }, select: { id: true } });
    if (!owner) return NextResponse.json({ error: "That owner is not an active employee here." }, { status: 400 });
  }
  if (data.accountId) {
    const account = await prisma.crmAccount.findFirst({ where: { id: data.accountId, organizationId: admin.organizationId, archivedAt: null }, select: { id: true } });
    if (!account) return NextResponse.json({ error: "That account does not exist or is archived." }, { status: 400 });
  }
  if (data.isPrimary && !data.accountId) {
    return NextResponse.json({ error: "Pick an account before marking this as its primary contact." }, { status: 400 });
  }

  if (!confirmDuplicate) {
    const duplicates = await findDuplicateContacts(admin.organizationId, {
      name: data.name,
      email: data.email ?? null,
      accountId: data.accountId ?? null,
    });
    if (duplicates.length) {
      return NextResponse.json({ error: "A contact with the same email, or the same name at this account, already exists.", duplicates }, { status: 409 });
    }
  }

  const contact = await prisma.$transaction(async (tx) => {
    const contactNumber = await nextNumber(tx, admin.organizationId, "contact", "CNT");
    if (data.isPrimary && data.accountId) {
      await tx.crmContact.updateMany({ where: { organizationId: admin.organizationId, accountId: data.accountId, isPrimary: true }, data: { isPrimary: false } });
    }
    const created = await tx.crmContact.create({
      data: {
        organizationId: admin.organizationId,
        contactNumber,
        name: data.name,
        designation: data.designation ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
        status: data.status ?? "ACTIVE",
        accountId: data.accountId ?? null,
        isPrimary: Boolean(data.isPrimary && data.accountId),
        ownerId: data.ownerId ?? admin.userId,
        createdByName: admin.actorName,
        updatedByName: admin.actorName,
      },
      select: { id: true, contactNumber: true },
    });
    await writeAudit(tx, {
      organizationId: admin.organizationId,
      entity: "contact",
      recordId: created.id,
      action: "create",
      actorName: admin.actorName,
    });
    return created;
  });

  return NextResponse.json({ contact }, { status: 201 });
}
