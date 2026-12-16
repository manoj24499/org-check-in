/**
 * One-off: adds the missing pause to every past permission that never paused work (no location update during it,
 * or still pending before 16 Dec when only approved ones paused), so its time stops counting as worked. The app
 * now does this by itself at check-out, on the admin's decision and when a day is viewed; this catches every
 * employee's past days at once (payroll, reports).
 *
 * Dry run by default — prints what would be added and touches nothing:
 *   npx tsx --env-file=.env scripts/backfill-permission-pauses.ts
 * Then apply:
 *   npx tsx --env-file=.env scripts/backfill-permission-pauses.ts --apply
 * Optional: --days=90 (how far back; default every permission).
 */
import { prisma } from "../lib/prisma";
import { backfillPermissionPauses } from "../lib/permissionBackfill";

async function main() {
  const apply = process.argv.includes("--apply");
  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const from = daysArg ? new Date(Date.now() - Number(daysArg.slice(7)) * 86_400_000) : undefined;
  const n = await backfillPermissionPauses({ from, dryRun: !apply });
  console.log(apply ? `Added ${n} permission pause(s).` : `${n} permission pause(s) would be added. Run again with --apply.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
