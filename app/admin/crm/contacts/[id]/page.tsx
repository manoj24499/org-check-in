import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Briefcase, Building2, Mail, Phone, UserRound } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Card, IconChip, Page, Pill, SectionTitle } from "@/components/admin/ui";
import ContactDetailActions from "@/components/crm/ContactDetailActions";
import { listOwnerChoices } from "@/lib/crm/accounts";
import { contactSelect, listAccountChoices, toContactRow } from "@/lib/crm/contacts";

export const metadata = { title: "Contact" };
export const dynamic = "force-dynamic";

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  designation: "Designation",
  email: "Email",
  phone: "Phone",
  status: "Status",
  isPrimary: "Primary contact",
};

function describe(action: string, changes: unknown): string {
  if (action === "create") return "created the contact";
  if (action === "archive") return "archived the contact";
  if (action === "restore") return "restored the contact";
  if (changes && typeof changes === "object") {
    const parts = Object.entries(changes as Record<string, [unknown, unknown]>).map(([k, v]) => {
      if (k === "ownerId") return "changed the owner";
      if (k === "accountId") return "changed the account";
      if (k === "isPrimary") return v[1] ? "made primary contact" : "removed as primary contact";
      const before = v[0] ? String(v[0]) : "empty";
      const after = v[1] ? String(v[1]) : "empty";
      return `${FIELD_LABELS[k] ?? k}: ${before} to ${after}`;
    });
    return parts.length ? `updated ${parts.join("; ")}` : "updated the contact";
  }
  return "updated the contact";
}

export default async function ContactDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN" || !session.user.organizationId) notFound();
  const organizationId = session.user.organizationId;
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { crmEnabled: true } });
  if (!org?.crmEnabled) notFound();

  const { id } = await params;
  const [contact, history, owners, accounts] = await Promise.all([
    prisma.crmContact.findFirst({ where: { id, organizationId }, select: contactSelect }),
    prisma.crmAuditLog.findMany({
      where: { organizationId, entity: "contact", recordId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, action: true, actorName: true, changes: true, createdAt: true },
    }),
    listOwnerChoices(organizationId),
    listAccountChoices(organizationId),
  ]);
  if (!contact) notFound();
  const row = toContactRow(contact);

  const info: { icon: typeof Mail; label: string; value: string | null; href?: string }[] = [
    { icon: Building2, label: "Account", value: row.accountName, href: row.accountId ? `/admin/crm/accounts/${row.accountId}` : undefined },
    { icon: Briefcase, label: "Designation", value: row.designation },
    { icon: Mail, label: "Email", value: row.email, href: row.email ? `mailto:${row.email}` : undefined },
    { icon: Phone, label: "Phone", value: row.phone, href: row.phone ? `tel:${row.phone}` : undefined },
    { icon: UserRound, label: "Owner", value: row.ownerName },
  ];

  return (
    <Page>
      <Link href="/admin/crm/contacts" className="inline-flex items-center gap-1.5 text-[13px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" /> All contacts
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <IconChip icon={UserRound} size="lg" />
          <div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-slate-900">{row.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
              <span className="font-mono text-[12.5px]">{row.contactNumber}</span>
              {row.designation && <span>· {row.designation}</span>}
              {row.archived ? <Pill tone="slate">Archived</Pill> : <Pill tone={row.status === "ACTIVE" ? "green" : "amber"} dot>{row.status === "ACTIVE" ? "Active" : "Inactive"}</Pill>}
              {row.isPrimary && <Pill tone="indigo">Primary contact</Pill>}
            </p>
          </div>
        </div>
        <ContactDetailActions contact={row} owners={owners} accounts={accounts} />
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
                    {value ? (
                      href ? (
                        href.startsWith("/") ? (
                          <Link href={href} className="text-orange-700 hover:underline">{value}</Link>
                        ) : (
                          <a href={href} className="text-orange-700 hover:underline">{value}</a>
                        )
                      ) : (
                        value
                      )
                    ) : (
                      <span className="text-slate-400">Not set</span>
                    )}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
        </Card>

        <Card>
          <SectionTitle title="History" hint="Who changed this contact, and when" />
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
      </div>
    </Page>
  );
}
