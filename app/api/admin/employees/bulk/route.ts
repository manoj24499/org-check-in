import { cleanWorkField } from "@/lib/workProfile";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/requireAdmin";
import { checkTrialEmployeeLimit } from "@/lib/trial";
import { generateUniquePins, hashPin, allocateNextEmployeeCode, pinLookupHash } from "@/lib/credentials";
import { DEFAULT_GEOFENCE_RADIUS_METERS, HYBRID_DEFAULT_HOME_RADIUS_METERS } from "@/lib/geofence";
import { formatPersonName, normalizeEmail } from "@/lib/textFormat";

// Postgres' default transaction timeout comfortably covers a normal admin
// batch, but this loop's per-row work (a PIN hash at bcrypt cost 12, ~100ms
// each — see lib/credentials.ts) adds up for a large one. 30s covers a
// batch of a few hundred rows with headroom; a batch that large is unusual
// enough that failing loudly (rather than silently truncating) is the right
// behavior.
const BULK_CREATE_TRANSACTION_TIMEOUT_MS = 30_000;

// Kept in step with MAX_BULK_ROWS in lib/bulkEmployeeCsv.ts (the dialog's cap).
const MAX_BULK_ROWS = 50;

const bulkCreateSchema = z.array(
  z
    .object({
      // Stored as "Sakthi S" / "sakthi@company.com" whatever case was typed (lib/textFormat.ts).
      name: z.string().trim().min(1).transform(formatPersonName),
      email: z.string().trim().email().transform(normalizeEmail),
      workMode: z.enum(["OFFICE", "WFH", "FIELD", "HYBRID"]).default("OFFICE"),
      homeLatitude: z.coerce.number().min(-90).max(90).optional(),
      homeLongitude: z.coerce.number().min(-180).max(180).optional(),
      homeRadiusMeters: z.coerce.number().min(1).max(100_000).optional(),
      // Optional department / role (free text). Only an admin sets them; they can also be added later on the employee's page.
      department: z.string().max(80).optional().transform((v) => (v ? cleanWorkField(v) ?? undefined : undefined)),
      jobTitle: z.string().max(80).optional().transform((v) => (v ? cleanWorkField(v) ?? undefined : undefined)),
    })
    .refine(
      (row) =>
        (row.workMode !== "WFH" && row.workMode !== "HYBRID") ||
        (row.homeLatitude !== undefined && row.homeLongitude !== undefined),
      { message: "WFH and HYBRID employees require Home Latitude and Home Longitude." },
    ),
).max(MAX_BULK_ROWS, `Add at most ${MAX_BULK_ROWS} employees at a time.`);

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const json = await req.json().catch(() => null);
  const parsed = bulkCreateSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const rowIndex = typeof issue?.path[0] === "number" ? issue.path[0] : undefined;
    const rowLabel =
      rowIndex !== undefined && Array.isArray(json)
        ? (json[rowIndex]?.email ?? `row ${rowIndex + 1}`)
        : undefined;
    return NextResponse.json(
      {
        error: rowLabel
          ? `Invalid data for ${rowLabel}: ${issue?.message ?? "check the row and try again."}`
          : "Invalid input. Ensure rows have valid name, email, and (for WFH/HYBRID) home coordinates.",
      },
      { status: 400 },
    );
  }

  // The free trial allows a handful of employees (lib/trial.ts); other organizations are not limited.
  const limit = await checkTrialEmployeeLimit(admin.organizationId, parsed.data.length);
  if (!limit.ok) return NextResponse.json({ error: limit.error }, { status: 403 });

  // HYBRID employees check in at the office or at home, so the office location has to exist.
  if (parsed.data.some((row) => row.workMode === "HYBRID")) {
    const office = await prisma.officeLocation.findUnique({
      where: { organizationId: admin.organizationId },
      select: { id: true },
    });
    if (!office) {
      return NextResponse.json(
        { error: "Set the office location first — HYBRID employees check in at the office or at home." },
        { status: 400 },
      );
    }
  }

  // Duplicates *within* the submitted batch — the DB check just below only
  // catches an email already belonging to an existing user, so two rows in
  // the same batch sharing an email would otherwise both pass it, then fail
  // on the `email` unique constraint mid-loop (see the transaction note
  // below for why that used to be a real problem).
  const emailCounts = new Map<string, number>();
  for (const row of parsed.data) {
    emailCounts.set(row.email, (emailCounts.get(row.email) ?? 0) + 1);
  }
  const duplicatesInBatch = [...emailCounts.entries()].filter(([, count]) => count > 1).map(([email]) => email);
  if (duplicatesInBatch.length > 0) {
    return NextResponse.json({
      error: `Duplicate emails within this batch: ${duplicatesInBatch.join(', ')}`
    }, { status: 400 });
  }

  // Case-insensitive so older accounts stored with capitals still count as taken.
  const existingEmails = await prisma.user.findMany({
    where: { OR: parsed.data.map((u) => ({ email: { equals: u.email, mode: "insensitive" as const } })) },
    select: { email: true }
  });

  if (existingEmails.length > 0) {
    return NextResponse.json({
      error: `Some emails are already in use: ${existingEmails.map(e => e.email).join(', ')}`
    }, { status: 409 });
  }

  // PIN generation + hashing happens BEFORE the transaction, not inside it —
  // hashPin() is bcrypt cost 12, and none of this needs the transaction's
  // atomicity. generateUniquePins() checks the whole batch in one query and
  // guarantees the PINs are distinct from each other; it does NOT run the
  // per-row legacy bcrypt scan generateUniquePin() does, which made a
  // 30-row import take minutes and 504 at the gateway (see its comment).
  const pins = await generateUniquePins(admin.organizationId, parsed.data.length);
  const pinHashes = await Promise.all(pins.map((pin) => hashPin(pin)));
  const rowsWithPins = parsed.data.map((empData, i) => ({ ...empData, pin: pins[i], pinHash: pinHashes[i] }));

  // Whole batch succeeds or none of it does — previously each row was
  // created one at a time with no transaction, so a failure partway through
  // (e.g. a constraint violation this route hadn't anticipated) left the
  // earlier rows already committed as real employee accounts with generated
  // PINs, while the request itself 500'd before those PINs were ever
  // returned to the admin — orphaned accounts nobody had credentials for.
  let createdEmployees;
  try {
    createdEmployees = await prisma.$transaction(
      async (tx) => {
        const created = [];
        // Looped (not createMany) because each row needs its own
        // allocateNextEmployeeCode() call (an atomic DB counter, not
        // COUNT(*)/MAX() — see its own comment) rather than incrementing a
        // local variable: COUNT(*) undercounts once anyone's ever been
        // deleted (lib/employeeCleanup.ts), producing employeeCode
        // collisions with currently-active employees. PIN + hash are
        // already computed above, so this loop is just the DB write.
        for (const empData of rowsWithPins) {
          const employeeCode = await allocateNextEmployeeCode(admin.organizationId);
          const { pin, pinHash } = empData;
          const lookupHash = pinLookupHash(admin.organizationId, pin);

          const user = await tx.user.create({
            data: {
              organizationId: admin.organizationId,
              name: empData.name,
              email: empData.email,
              department: empData.department ?? null,
              jobTitle: empData.jobTitle ?? null,
              role: "EMPLOYEE",
              employeeCode,
              pinHash,
              pinLookupHash: lookupHash,
              pinMustChange: true,
              workMode: empData.workMode,
              homeLatitude: empData.workMode === "WFH" || empData.workMode === "HYBRID" ? empData.homeLatitude : null,
              homeLongitude: empData.workMode === "WFH" || empData.workMode === "HYBRID" ? empData.homeLongitude : null,
              homeRadiusMeters:
                empData.homeRadiusMeters ??
                (empData.workMode === "HYBRID" ? HYBRID_DEFAULT_HOME_RADIUS_METERS : DEFAULT_GEOFENCE_RADIUS_METERS),
            },
          });

          created.push({
            id: user.id,
            employeeCode: user.employeeCode,
            name: user.name,
            email: user.email,
            pin,
          });
        }
        return created;
      },
      { timeout: BULK_CREATE_TRANSACTION_TIMEOUT_MS },
    );
  } catch (err) {
    console.error("[POST /api/admin/employees/bulk] Batch failed, nothing was created:", err);
    return NextResponse.json(
      { error: "Couldn't create these employees — nothing was saved. Please check the data and try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    created: createdEmployees
  });
}
