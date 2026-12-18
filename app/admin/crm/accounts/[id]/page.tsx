import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Globe, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Card, IconChip, Page, Pill, SectionTitle } from "@/components/admin/ui";
import AccountDetailActions from "@/components/crm/AccountDetailActions";
import AddContactButton from "@/components/crm/AddContactButton";
import { listOwnerChoices, toAccountRow, accountSelect } from "@/lib/crm/accounts";
import { listAccountChoices } from "@/lib/crm/contacts";

export const metadata = { title: "Account" };
export const dynamic = "force-dynamic";

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  industry: "Industry",
  website: "Website",
  email: "Email",
  phone: "Phone",
  address: "Address",
  status: "Status",
  ownerId: "Owner",
};

function describe(action: string, changes: unknown): string {
  if (action === "create") return "created the account";
  if (action === "archive") return "archived the account";
  if (action === "restore") return "restored the account";
  if (changes && typeof changes === "object") {
    const parts = Object.entries(changes as Record<string, [unknown, unknown]>).map(([k, v]) => {
      if (k === "ownerId") return "changed the owner";
      const before = v[0] ? String(v[0]) : "empty";
      const after = v[1] ? String(v[1]) : "empty";
      return `${FIELD_LABELS[k] ?? k}: ${before} to ${after}`;
    });
    return parts.length ? `updated ${parts.join("; ")}` : "updated the account";
  }
  return "updated the account";
}

export default async function AccountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN" || !session.user.organizationId) notFound();
  const organizationId = session.user.organizationId;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { crmEnabled: true } });
  if (!org?.crmEnabled) notFound();

  const { id } = await params;
  const [account, history, owners, contacts, accountChoices] = await Promise.all([
    prisma.crmAccount.findFirst({ where: { id, organizationId }, select: accountSelect }),
    prisma.crmAuditLog.findMany({
      where: { organizationId, entity: "account", recordId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, action: true, actorName: true, changes: true, createdAt: true },
    }),
    listOwnerChoices(organizationId),
    prisma.crmContact.findMany({
      where: { organizationId, accountId: id, archivedAt: null },
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
      take: 50,
      select: { id: true, contactNumber: true, name: true, designation: true, email: true, phone: true, isPrimary: true },
    }),
    listAccountChoices(organizationId),
  ]);
  if (!account) notFound();
  const row = toAccountRow(account);

  const info: { icon: typeof Mail; label: string; value: string | null; href?: string }[] = [
    { icon: Mail, label: "Email", value: row.email, href: row.email ? `mailto:${row.email}` : undefined },
    { icon: Phone, label: "Phone", value: row.phone, href: row.phone ? `tel:${row.phone}` : undefined },
    { icon: Globe, label: "Website", value: row.website, href: row.website ?? undefined },
    { icon: UserRound, label: "Owner", value: row.ownerName },
    { icon: MapPin, label: "Address", value: row.address },
  ];

  return (
    <Page>
      <Link href="/admin/crm/accounts" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" /> All accounts
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <IconChip icon={Building2} size="lg" />
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-slate-900">{row.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="font-mono text-[12.5px]">{row.accountNumber}</span>
              {row.industry && <span>· {row.industry}</span>}
              {row.archived ? <Pill tone="slate">Archived</Pill> : <Pill tone={row.status === "ACTIVE" ? "green" : "amber"} dot>{row.status === "ACTIVE" ? "Active" : "Inactive"}</Pill>}
            </p>
          </div>
        </div>
        <AccountDetailActions account={row} owners={owners} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <SectionTitle title="Overview" />
          <dl className="divide-y divide-slate-100 border-t border-slate-100">
            {info.map(({ icon: Icon, label, value, href }) => (
              <div key={label} className="flex items-start gap-3 px-5 py-3.5">
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">{label}</dt>
                  <dd className="mt-0.5 break-words text-sm text-slate-800">
                    {value ? href ? <a href={href} className="text-orange-700 hover:underline" target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{value}</a> : value : <span className="text-slate-400">Not set</span>}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <SectionTitle title="History" hint="Who changed this account, and when" />
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {history.length === 0 && <li className="px-5 py-6 text-sm text-slate-500">No changes recorded yet.</li>}
            {history.map((h) => (
              <li key={h.id} className="px-5 py-3 text-sm text-slate-700">
                <span className="font-medium text-slate-900">{h.actorName}</span> {describe(h.action, h.changes)}
                <span className="mt-0.5 block text-[12px] text-slate-400">{h.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-2">
          <SectionTitle
            title="Contacts"
            hint="People at this account"
            right={row.archived ? undefined : <AddContactButton accountId={row.id} owners={owners} accounts={accountChoices} />}
          />
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {contacts.length === 0 && <li className="px-5 py-6 text-sm text-slate-500">No contacts yet.</li>}
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <Link href={`/admin/crm/contacts/${c.id}`} className="font-medium text-slate-900 hover:text-orange-700 hover:underline">
                    {c.name}
                  </Link>
                  {c.isPrimary && <span className="ml-2 align-middle"><Pill tone="indigo">Primary</Pill></span>}
                  <span className="block text-[12px] text-slate-500">{[c.designation, c.email, c.phone].filter(Boolean).join(" · ") || c.contactNumber}</span>
                </div>
                <span className="font-mono text-[12px] text-slate-400">{c.contactNumber}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
