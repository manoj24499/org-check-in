import type { Prisma, CrmRecordStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

import {
  ACCOUNT_PAGE_SIZES,
  ACCOUNT_VIEWS,
  ACCOUNT_SORTS,
  parseAccountListParams,
  type AccountListParams,
  type AccountSort,
  type AccountView,
} from "./accountParams";

export { ACCOUNT_PAGE_SIZES, ACCOUNT_VIEWS, ACCOUNT_SORTS, parseAccountListParams };
export type { AccountListParams, AccountSort, AccountView };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

/** The fields an admin can set on an account (create and edit use the same shape). */
export const accountInputSchema = z.object({
  name: z.string().trim().min(1, "Account name is required.").max(160),
  industry: optionalText(80),
  website: optionalText(200),
  email: optionalText(200).refine((v) => v == null || z.string().email().safeParse(v).success, "Enter a valid email."),
  phone: optionalText(40),
  address: optionalText(500),
  ownerId: z.string().trim().min(1).nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
export type AccountInput = z.infer<typeof accountInputSchema>;

/** The database filter for a set of list parameters, always scoped to one organization. */
export function accountWhere(organizationId: string, userId: string, p: AccountListParams): Prisma.CrmAccountWhereInput {
  const where: Prisma.CrmAccountWhereInput = { organizationId };
  if (p.view === "archived") where.archivedAt = { not: null };
  else where.archivedAt = null;
  if (p.view === "mine") where.ownerId = userId;
  if (p.view === "active") where.status = "ACTIVE";
  if (p.view === "inactive") where.status = "INACTIVE";
  if (p.ownerId) where.ownerId = p.ownerId;
  if (p.industry) where.industry = { equals: p.industry, mode: "insensitive" };
  if (p.q) {
    where.OR = [
      { name: { contains: p.q, mode: "insensitive" } },
      { accountNumber: { contains: p.q, mode: "insensitive" } },
      { email: { contains: p.q, mode: "insensitive" } },
      { phone: { contains: p.q, mode: "insensitive" } },
      { website: { contains: p.q, mode: "insensitive" } },
      { industry: { contains: p.q, mode: "insensitive" } },
    ];
  }
  return where;
}

const accountSelect = {
  id: true,
  accountNumber: true,
  name: true,
  industry: true,
  website: true,
  email: true,
  phone: true,
  address: true,
  status: true,
  ownerId: true,
  owner: { select: { id: true, name: true } },
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CrmAccountSelect;

export type AccountRow = {
  id: string;
  accountNumber: string;
  name: string;
  industry: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: CrmRecordStatus;
  ownerId: string | null;
  ownerName: string | null;
  archived: boolean;
  createdAt: string;
};

type Selected = Prisma.CrmAccountGetPayload<{ select: typeof accountSelect }>;
export function toAccountRow(a: Selected): AccountRow {
  return {
    id: a.id,
    accountNumber: a.accountNumber,
    name: a.name,
    industry: a.industry,
    website: a.website,
    email: a.email,
    phone: a.phone,
    address: a.address,
    status: a.status,
    ownerId: a.ownerId,
    ownerName: a.owner?.name ?? null,
    archived: a.archivedAt !== null,
    createdAt: a.createdAt.toISOString(),
  };
}

/** One page of accounts plus the total, used by both the page and the list API. */
export async function listAccounts(organizationId: string, userId: string, p: AccountListParams) {
  const where = accountWhere(organizationId, userId, p);
  const [total, rows] = await Promise.all([
    prisma.crmAccount.count({ where }),
    prisma.crmAccount.findMany({
      where,
      select: accountSelect,
      orderBy: [{ [p.sort]: p.dir }, { id: "asc" }],
      skip: (p.page - 1) * p.pageSize,
      take: p.pageSize,
    }),
  ]);
  return { total, rows: rows.map(toAccountRow) };
}

export { accountSelect };

/** Employees that can own an account: active people in this organization. */
export function listOwnerChoices(organizationId: string) {
  return prisma.user.findMany({
    where: { organizationId, active: true },
    select: { id: true, name: true, employeeCode: true },
    orderBy: { name: "asc" },
  });
}

/** Normalises a website the admin typed ("acme.com" -> "https://acme.com"). */
export function normalizeWebsite(v: string | null | undefined): string | null {
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Possible duplicates of an account being created or edited: same name, email or website within the organization. */
export async function findDuplicateAccounts(
  organizationId: string,
  input: { name: string; email: string | null; website: string | null },
  excludeId?: string,
) {
  const or: Prisma.CrmAccountWhereInput[] = [{ name: { equals: input.name, mode: "insensitive" } }];
  if (input.email) or.push({ email: { equals: input.email, mode: "insensitive" } });
  if (input.website) or.push({ website: { equals: input.website, mode: "insensitive" } });
  return prisma.crmAccount.findMany({
    where: { organizationId, archivedAt: null, OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true, accountNumber: true, name: true },
    take: 3,
  });
}
