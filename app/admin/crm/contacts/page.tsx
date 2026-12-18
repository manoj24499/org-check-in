import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Page, PageHeader } from "@/components/admin/ui";
import ContactsList from "@/components/crm/ContactsList";
import { listOwnerChoices } from "@/lib/crm/accounts";
import { listAccountChoices, listContacts, parseContactListParams } from "@/lib/crm/contacts";

export const metadata = { title: "Contacts" };
export const dynamic = "force-dynamic";

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN" || !session.user.organizationId) notFound();
  const organizationId = session.user.organizationId;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { crmEnabled: true } });
  if (!org?.crmEnabled) notFound();

  const params = parseContactListParams(await searchParams);
  const [{ rows, total }, owners, accounts] = await Promise.all([
    listContacts(organizationId, session.user.id, params),
    listOwnerChoices(organizationId),
    listAccountChoices(organizationId),
  ]);

  return (
    <Page>
      <PageHeader eyebrow="CRM" title="Contacts" subtitle="The people you deal with at your customers." />
      <ContactsList rows={rows} total={total} params={params} owners={owners} accounts={accounts} />
    </Page>
  );
}
