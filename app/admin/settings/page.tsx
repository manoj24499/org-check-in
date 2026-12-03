import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import AppSettingsForm from "@/components/AppSettingsForm";
import ReimbursementRateForm from "@/components/ReimbursementRateForm";
import LeaveQuotaForm from "@/components/LeaveQuotaForm";
import LatenessThresholdForm from "@/components/LatenessThresholdForm";
import OutsideAlertForm from "@/components/OutsideAlertForm";
import AdminsPanel from "@/components/AdminsPanel";
import OrgCodePanel from "@/components/OrgCodePanel";
import ApiKeysPanel from "@/components/ApiKeysPanel";
import PlanPanel from "@/components/PlanPanel";
import { listApiKeys } from "@/lib/partnerApi/apiKey";
import { Page, PageHeader } from "@/components/admin/ui";
import { trialState } from "@/lib/trial";

export const metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user.organizationId) notFound();
  const [settings, admins, organization, apiKeys] = await Promise.all([
    getSettings(session.user.organizationId),
    prisma.user.findMany({
      where: { organizationId: session.user.organizationId, role: "ADMIN" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, email: true, isOwner: true, active: true },
    }),
    prisma.organization.findUniqueOrThrow({
      where: { id: session.user.organizationId },
      select: { name: true, slug: true, planTier: true, seatLimit: true, isTrial: true, trialEndsAt: true, billingEmail: true },
    }),
    listApiKeys(session.user.organizationId),
  ]);

  return (
    <Page>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        subtitle="App-wide configuration for the kiosk and mobile check-in flows."
      />

      {/* Side-by-side grid — each card sizes to its column (see each form's own
          `h-full flex flex-col` for how they stay equal-height). */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <AppSettingsForm
          checkOutPhotoRequired={settings.checkOutPhotoRequired}
          offlineCheckInEnabled={settings.offlineCheckInEnabled}
        />
        <ReimbursementRateForm reimbursementRatePerKm={settings.reimbursementRatePerKm} />
        <LeaveQuotaForm
          quotas={{
            casualLeaveQuota: settings.casualLeaveQuota,
            sickLeaveQuota: settings.sickLeaveQuota,
            earnedLeaveQuota: settings.earnedLeaveQuota,
          }}
        />
        <LatenessThresholdForm lateThresholdMinutes={settings.lateThresholdMinutes} />
        <OutsideAlertForm outsideAlertMinutes={settings.outsideAlertMinutes} />
        <OrgCodePanel name={organization.name} slug={organization.slug} />
        <PlanPanel
          billingEmail={organization.billingEmail}
          planId={organization.planTier}
          seatLimit={organization.seatLimit}
          trial={(() => {
            const t = trialState(organization);
            return t.onTrial && t.endsAt && t.daysLeft !== null ? { daysLeft: t.daysLeft, endsAt: t.endsAt } : null;
          })()}
        />
        <AdminsPanel admins={admins} />
        <ApiKeysPanel
          keys={apiKeys.map((k) => ({
            id: k.id,
            name: k.name,
            keyPrefix: k.keyPrefix,
            createdAt: k.createdAt.toISOString(),
            lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
            revokedAt: k.revokedAt ? k.revokedAt.toISOString() : null,
          }))}
        />
      </div>
    </Page>
  );
}
