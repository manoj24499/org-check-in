import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { requireCrmAdmin } from "@/lib/crm/access";
import { CSV_EXPORT_ROW_CAP, buildCsv, csvField } from "@/lib/csv";
import { contactSelect, contactWhere, parseContactListParams, toContactRow } from "@/lib/crm/contacts";
import { istDateKey } from "@/lib/istTime";

export const dynamic = "force-dynamic";

const COLUMNS: { key: string; header: string; width: number }[] = [
  { key: "contactNumber", header: "Contact Number", width: 16 },
  { key: "name", header: "Contact Name", width: 28 },
  { key: "accountName", header: "Account", width: 30 },
  { key: "designation", header: "Designation", width: 22 },
  { key: "email", header: "Email", width: 28 },
  { key: "phone", header: "Phone", width: 18 },
  { key: "isPrimary", header: "Primary Contact", width: 15 },
  { key: "ownerName", header: "Contact Owner", width: 22 },
  { key: "status", header: "Status", width: 12 },
  { key: "createdAt", header: "Created", width: 14 },
];

/**
 * Export contacts. scope=filtered (default) uses the same filters as the list screen, scope=all ignores search and
 * filters (but still hides archived unless that view is open), scope=selected exports only ?ids=a,b,c.
 * format=xlsx (default) or csv.
 */
export async function GET(req: NextRequest) {
  const admin = await requireCrmAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope") ?? "filtered";
  const format = sp.get("format") === "csv" ? "csv" : "xlsx";
  const params = parseContactListParams(sp);

  let where = contactWhere(admin.organizationId, admin.userId, params);
  if (scope === "all") {
    where = contactWhere(admin.organizationId, admin.userId, { ...params, q: "", ownerId: null, accountId: null, view: params.view === "archived" ? "archived" : "all" });
  } else if (scope === "selected") {
    const ids = (sp.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 1000);
    where = { organizationId: admin.organizationId, id: { in: ids } };
  }

  const rows = (
    await prisma.crmContact.findMany({ where, select: contactSelect, orderBy: [{ name: "asc" }, { id: "asc" }], take: CSV_EXPORT_ROW_CAP })
  ).map(toContactRow);

  const cell = (r: ReturnType<typeof toContactRow>, key: string): string => {
    if (key === "createdAt") return r.createdAt.slice(0, 10);
    if (key === "isPrimary") return r.isPrimary ? "Yes" : "No";
    if (key === "status") return r.archived ? "Archived" : r.status === "ACTIVE" ? "Active" : "Inactive";
    const v = (r as unknown as Record<string, unknown>)[key];
    return v == null ? "" : String(v);
  };

  const stamp = istDateKey();
  if (format === "csv") {
    const csv = buildCsv(
      COLUMNS.map((c) => csvField(c.header)).join(","),
      rows.map((r) => COLUMNS.map((c) => csvField(cell(r, c.key))).join(",")),
    );
    return new NextResponse(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contacts-${stamp}.csv"` },
    });
  }

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Contacts");
  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  for (const r of rows) {
    const rowObj: Record<string, string> = {};
    for (const c of COLUMNS) {
      const v = cell(r, c.key);
      // Same spreadsheet-formula guard as the CSV helper.
      rowObj[c.key] = /^[=+\-@]/.test(v) ? `'${v}` : v;
    }
    sheet.addRow(rowObj);
  }
  const head = sheet.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="contacts-${stamp}.xlsx"`,
    },
  });
}
