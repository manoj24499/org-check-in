import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCrmAdmin } from "@/lib/crm/access";
import { nextNumber } from "@/lib/crm/numbering";
import { writeAudit } from "@/lib/crm/audit";
import {
  accountInputSchema,
  findDuplicateAccounts,
  listAccounts,
  normalizeWebsite,
  parseAccountListParams,
} from "@/lib/crm/accounts";

export const dynamic = "force-dynamic";

/** A page of accounts for the list screen (search, view, sort and paging come from the query string). */
export async function GET(req: NextRequest) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const params = parseAccountListParams(req.nextUrl.searchParams);
  const result = await listAccounts(admin.organizationId, admin.userId, params);
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const json = await req.json().catch(() => null);
  const confirmDuplicate = Boolean(json && typeof json === "object" && (json as { confirmDuplicate?: unknown }).confirmDuplicate);
  const parsed = accountInputSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
  }
  const data = { ...parsed.data, website: normalizeWebsite(parsed.data.website) };

  if (data.ownerId) {
    const owner = await prisma.user.findFirst({ where: { id: data.ownerId, organizationId: admin.organizationId, active: true }, select: { id: true } });
    if (!owner) return NextResponse.json({ error: "That owner is not an active employee here." }, { status: 400 });
  }

  if (!confirmDuplicate) {
    const duplicates = await findDuplicateAccounts(admin.organizationId, {
      name: data.name,
      email: data.email ?? null,
      website: data.website,
    });
    if (duplicates.length) {
      return NextResponse.json(
        { error: "An account with the same name, email or website already exists.", duplicates },
        { status: 409 },
      );
    }
  }

  const account = await prisma.$transaction(async (tx) => {
    const accountNumber = await nextNumber(tx, admin.organizationId, "account", "ACC");
    const created = await tx.crmAccount.create({
      data: {
        organizationId: admin.organizationId,
        accountNumber,
        name: data.name,
        industry: data.industry ?? null,
        website: data.website,
        email: data.email ?? null,
        phone: data.phone ?? null,
        address: data.address ?? null,
        status: data.status ?? "ACTIVE",
        ownerId: data.ownerId ?? admin.userId,
        createdByName: admin.actorName,
        updatedByName: admin.actorName,
      },
      select: { id: true, accountNumber: true },
    });
    await writeAudit(tx, {
      organizationId: admin.organizationId,
      entity: "account",
      recordId: created.id,
      action: "create",
      actorName: admin.actorName,
    });
    return created;
  });

  return NextResponse.json({ account }, { status: 201 });
}
