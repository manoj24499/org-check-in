/**
 * One-off: brings names and emails saved before lib/textFormat.ts existed into the same shape new ones are
 * saved in ("sakthi s" → "Sakthi S", "Ravi@Co.COM" → "ravi@co.com"). Covers every user (employees and admins).
 *
 * Dry run by default — prints what would change and touches nothing:
 *   npx tsx --env-file=.env scripts/normalize-names-emails.ts
 * Then apply:
 *   npx tsx --env-file=.env scripts/normalize-names-emails.ts --apply
 *
 * An email whose lowercase form already belongs to another account is left alone and reported, since emails
 * must be unique; sort those out by hand.
 */
import { prisma } from "../lib/prisma";
import { formatPersonName, normalizeEmail } from "../lib/textFormat";

async function main() {
  const apply = process.argv.includes("--apply");
  const users = await prisma.user.findMany({ select: { id: true, name: true, email: true, employeeCode: true } });
  const taken = new Map(users.map((u) => [u.email.toLowerCase(), u.id]));

  let changed = 0;
  const conflicts: string[] = [];
  for (const u of users) {
    const name = formatPersonName(u.name);
    let email = normalizeEmail(u.email);
    const owner = taken.get(email);
    if (email !== u.email && owner && owner !== u.id) {
      conflicts.push(`${u.employeeCode}: ${u.email} (lowercase is already used by another account)`);
      email = u.email;
    }
    if (name === u.name && email === u.email) continue;
    changed++;
    console.log(`${u.employeeCode}: ${JSON.stringify(u.name)} → ${JSON.stringify(name)}  ${u.email === email ? "" : `${u.email} → ${email}`}`);
    // updateMany returns only a count, so this works even before newer columns have been migrated.
    if (apply) await prisma.user.updateMany({ where: { id: u.id }, data: { name, email } });
  }

  console.log(`\n${changed} of ${users.length} users ${apply ? "updated" : "would change (dry run, pass --apply to save)"}.`);
  if (conflicts.length) console.log(`Skipped emails:\n  ${conflicts.join("\n  ")}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
