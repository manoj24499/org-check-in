import type { Prisma, CrmRecordStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

import {
  CONTACT_PAGE_SIZES,
  CONTACT_VIEWS,
  CONTACT_SORTS,
  parseContactListParams,
  type ContactListParams,
  type ContactSort,
  type ContactView,
} from "./contactParams";

export { CONTACT_PAGE_SIZES, CONTACT_VIEWS, CONTACT_SORTS, parseContactListParams };
export type { ContactListParams, ContactSort, ContactView };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

/** The fields an admin can set on a contact (create and edit use the same shape). */
export const contactInputSchema = z.object({
  name: z.string().trim().min(1, "Contact name is required.").max(160),
  designation: optionalText(120),
  email: optionalText(200).refine((v) => v == null || z.string().email().safeParse(v).success, "Enter a valid email."),
  phone: optionalText(40),
  accountId: z.string().trim().min(1).nullable().optional(),
  isPrimary: z.boolean().optional(),
  ownerId: z.string().trim().min(1).nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
export type ContactInput = z.infer<typeof contactInputSchema>;

/** The database filter for a set of list parameters, always scoped to one organization. */
export function contactWhere(organizationId: string, userId: string, p: ContactListParams): Prisma.CrmContactWhereInput {
  const where: Prisma.CrmContactWhereInput = { organizationId };
  if (p.view === "archived") where.archivedAt = { not: null };
  else where.archivedAt = null;
  if (p.view === "mine") where.ownerId = userId;
  if (p.view === "active") where.status = "ACTIVE";
  if (p.view === "inactive") where.status = "INACTIVE";
  if (p.ownerId) where.ownerId = p.ownerId;
  if (p.accountId) where.accountId = p.accountId;
  if (p.q) {
    where.OR = [
      { name: { contains: p.q, mode: "insensitive" } },
      { contactNumber: { contains: p.q, mode: "insensitive" } },
      { email: { contains: p.q, mode: "insensitive" } },
      { phone: { contains: p.q, mode: "insensitive" } },
      { designation: { contains: p.q, mode: "insensitive" } },
      { account: { name: { contains: p.q, mode: "insensitive" } } },
    ];
  }
  return where;
}

export const contactSelect = {
  id: true,
  contactNumber: true,
  name: true,
  designation: true,
  email: true,
  phone: true,
  status: true,
  isPrimary: true,
  accountId: true,
  account: { select: { id: true, name: true, accountNumber: true } },
  ownerId: true,
  owner: { select: { id: true, name: true } },
  archivedAt: true,
  createdAt: true,
} satisfies Prisma.CrmContactSelect;

export type ContactRow = {
  id: string;
  contactNumber: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  status: CrmRecordStatus;
  isPrimary: boolean;
  accountId: string | null;
  accountName: string | null;
  accountNumber: string | null;
  ownerId: string | null;
  ownerName: string | null;
  archived: boolean;
  createdAt: string;
};

type Selected = Prisma.CrmContactGetPayload<{ select: typeof contactSelect }>;
export function toContactRow(c: Selected): ContactRow {
  return {
    id: c.id,
    contactNumber: c.contactNumber,
    name: c.name,
    designation: c.designation,
    email: c.email,
    phone: c.phone,
    status: c.status,
    isPrimary: c.isPrimary,
    accountId: c.accountId,
    accountName: c.account?.name ?? null,
    accountNumber: c.account?.accountNumber ?? null,
    ownerId: c.ownerId,
    ownerName: c.owner?.name ?? null,
    archived: c.archivedAt !== null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** One page of contacts plus the total, used by both the page and the list API. */
export async function listContacts(organizationId: string, userId: string, p: ContactListParams) {
  const where = contactWhere(organizationId, userId, p);
  const [total, rows] = await Promise.all([
    prisma.crmContact.count({ where }),
    prisma.crmContact.findMany({
      where,
      select: contactSelect,
      orderBy: [{ [p.sort]: p.dir }, { id: "asc" }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
    }),
  ]);
  return { total, rows: rows.map(toContactRow) };
}

/** Accounts a contact can belong to: not archived, in this organization. */
export function listAccountChoices(organizationId: string) {
  return prisma.crmAccount.findMany({
    where: { organizationId, archivedAt: null },
    select: { id: true, name: true, accountNumber: true },
    orderBy: { name: "asc" },
    take: 1000,
  });
}

/** Possible duplicates of a contact being created or edited: same email, or same name at the same account. */
export async function findDuplicateContacts(
  organizationId: string,
  input: { name: string; email: string | null; accountId: string | null },
  excludeId?: string,
) {
  const or: Prisma.CrmContactWhereInput[] = [];
  if (input.email) or.push({ email: { equals: input.email, mode: "insensitive" } });
  if (input.accountId) or.push({ accountId: input.accountId, name: { equals: input.name, mode: "insensitive" } });
  if (!or.length) return [];
  return prisma.crmContact.findMany({
    where: { organizationId, archivedAt: null, OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, contactNumber: true, name: true },
    take: 3,
  });
}
