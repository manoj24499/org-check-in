import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Page, PageHeader } from "@/components/admin/ui";
import AccountsList from "@/components/crm/AccountsList";
import { listAccounts, listOwnerChoices, parseAccountListParams } from "@/lib/crm/accounts";

export const metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN" || !session.user.organizationId) notFound();
  const organizationId = session.user.organizationId;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { crmEnabled: true } });
  if (!org?.crmEnabled) notFound();

  const params = parseAccountListParams(await searchParams);
  const [{ rows, total }, owners] = await Promise.all([
    listAccounts(organizationId, session.user.id, params),
    listOwnerChoices(organizationId),
  ]);

  return (
    <Page>
      <PageHeader eyebrow="CRM" title="Accounts" subtitle="The companies you sell to and support." />
      <AccountsList rows={rows} total={total} params={params} owners={owners} />
    </Page>
  );
}
