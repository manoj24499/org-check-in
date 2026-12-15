import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";

export type CrmAdmin = { userId: string; organizationId: string; actorName: string };

/**
 * The admin guard every CRM route uses: signed-in admin whose organization has CRM switched on.
 * Returns null otherwise (callers answer 401/404), so a tenant without CRM cannot reach it by guessing URLs.
 */
export async function requireCrmAdmin(): Promise<CrmAdmin | null> {
  const admin = await requireAdmin();
  if (!admin) return null;
  const [org, user] = await Promise.all([
    prisma.organization.findUnique({ where: { id: admin.organizationId }, select: { crmEnabled: true } }),
    prisma.user.findUnique({ where: { id: admin.userId }, select: { name: true } }),
  ]);
  if (!org?.crmEnabled) return null;
  return { userId: admin.userId, organizationId: admin.organizationId, actorName: user?.name ?? "Admin" };
}
