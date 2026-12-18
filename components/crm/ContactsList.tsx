"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Columns3, Download, Plus, Search, UserRound } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY, Card, EmptyState, Pill, TABLE } from "@/components/admin/ui";
import { CONTACT_PAGE_SIZES, type ContactListParams, type ContactView } from "@/lib/crm/contactParams";
import type { ContactRow } from "@/lib/crm/contacts";
import type { OwnerChoice } from "./AccountFormPanel";
import ContactFormPanel, { type AccountChoice } from "./ContactFormPanel";

const VIEWS: { key: ContactView; label: string }[] = [
  { key: "all", label: "All contacts" },
  { key: "mine", label: "My contacts" },
  { key: "active", label: "Active" },
  { key: "inactive", label: "Inactive" },
  { key: "archived", label: "Archived" },
];

type ColKey = "name" | "contactNumber" | "account" | "designation" | "email" | "phone" | "owner" | "status";
const COLUMNS: { key: ColKey; label: string; sort?: ContactListParams["sort"] }[] = [
  { key: "name", label: "Contact name", sort: "name" },
  { key: "contactNumber", label: "Contact number", sort: "contactNumber" },
  { key: "account", label: "Account" },
  { key: "designation", label: "Designation", sort: "designation" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "owner", label: "Contact owner" },
  { key: "status", label: "Status" },
];
const DEFAULT_COLS: ColKey[] = COLUMNS.map((c) => c.key);
const STORAGE_KEY = "crm.contacts.columns";

function cellText(r: ContactRow, key: ColKey) {
  switch (key) {
    case "owner":
      return r.ownerName ?? "";
    case "account":
      return r.accountName ?? "";
    case "status":
      return "";
    default:
      return (r[key] as string | null) ?? "";
  }
}

export default function ContactsList({
  rows,
  total,
  params,
  owners,
  accounts,
}: {
  rows: ContactRow[];
  total: number;
  params: ContactListParams;
  owners: OwnerChoice[];
  accounts: AccountChoice[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(params.q);
  const [cols, setCols] = useState<ColKey[]>(DEFAULT_COLS);
  const [colsOpen, setColsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formFor, setFormFor] = useState<ContactRow | "new" | null>(null);
  const lastQ = useRef(params.q);

  // Remember which columns this admin chose (per browser). Storage can be unavailable, so every access is guarded.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (Array.isArray(saved)) {
        const valid = saved.filter((k): k is ColKey => DEFAULT_COLS.includes(k));
        if (valid.length) setCols(valid); // eslint-disable-line react-hooks/set-state-in-effect
      }
    } catch {
      /* ignore */
    }
  }, []);

  function go(patch: Partial<Record<string, string | number | null>>) {
    const sp = new URLSearchParams();
    const merged: Record<string, string | number | null> = {
      q: params.q,
      view: params.view,
      page: params.page,
      pageSize: params.pageSize,
      sort: params.sort,
      dir: params.dir,
      ownerId: params.ownerId,
      accountId: params.accountId,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v === null || v === "" || v === undefined) continue;
      if (k === "view" && v === "all") continue;
      if (k === "page" && v === 1) continue;
      if (k === "pageSize" && v === 10) continue;
      if (k === "sort" && v === "name") continue;
      if (k === "dir" && v === "asc") continue;
      sp.set(k, String(v));
    }
    const qs = sp.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    if (search.trim() === lastQ.current) return;
    const t = setTimeout(() => {
      lastQ.current = search.trim();
      go({ q: search.trim(), page: 1 });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function toggleCol(k: ColKey) {
    const next = cols.includes(k) ? cols.filter((c) => c !== k) : DEFAULT_COLS.filter((c) => c === k || cols.includes(c));
    if (!next.length) return;
    setCols(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / params.pageSize));
  const from = total === 0 ? 0 : (params.page - 1) * params.pageSize + 1;
  const to = Math.min(total, params.page * params.pageSize);
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));

  function exportHref(scope: "selected" | "filtered" | "all", format: "xlsx" | "csv") {
    const sp = new URLSearchParams({ scope, format, view: params.view });
    if (params.q) sp.set("q", params.q);
    if (params.ownerId) sp.set("ownerId", params.ownerId);
    if (params.accountId) sp.set("accountId", params.accountId);
    if (scope === "selected") sp.set("ids", [...selected].join(","));
    return `/api/admin/crm/contacts/export?${sp.toString()}`;
  }

  function sortBy(sort: ContactListParams["sort"]) {
    go({ sort, dir: params.sort === sort && params.dir === "asc" ? "desc" : "asc", page: 1 });
  }

  const showCol = (k: ColKey) => cols.includes(k);

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-4">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, number, email, account…"
              aria-label="Search contacts"
              className="w-full rounded-xl border border-black/10 bg-white py-2 pl-9 pr-3 text-sm focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
          <select
            aria-label="View"
            value={params.view}
            onChange={(e) => go({ view: e.target.value, page: 1 })}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-sm"
          >
            {VIEWS.map((v) => (
              <option key={v.key} value={v.key}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Owner"
            value={params.ownerId ?? ""}
            onChange={(e) => go({ ownerId: e.target.value || null, page: 1 })}
            className="rounded-xl border border-black/10 bg-white px-3 py-2 text-sm"
          >
            <option value="">Any owner</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Account"
            value={params.accountId ?? ""}
            onChange={(e) => go({ accountId: e.target.value || null, page: 1 })}
            className="max-w-[220px] rounded-xl border border-black/10 bg-white px-3 py-2 text-sm"
          >
            <option value="">Any account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <div className="ml-auto flex items-center gap-2">
            <div className="relative">
              <button type="button" className={BTN_SECONDARY} onClick={() => { setColsOpen((v) => !v); setExportOpen(false); }} aria-expanded={colsOpen}>
                <Columns3 className="h-3.5 w-3.5" /> Columns
              </button>
              {colsOpen && (
                <div className="absolute right-0 z-20 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                  {COLUMNS.map((c) => (
                    <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                      <input type="checkbox" checked={cols.includes(c.key)} onChange={() => toggleCol(c.key)} />
                      {c.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="relative">
              <button type="button" className={BTN_SECONDARY} onClick={() => { setExportOpen((v) => !v); setColsOpen(false); }} aria-expanded={exportOpen}>
                <Download className="h-3.5 w-3.5" /> Export
              </button>
              {exportOpen && (
                <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 text-sm shadow-lg">
                  {(
                    [
                      ["selected", `Selected records (${selected.size})`],
                      ["filtered", "All filtered records"],
                      ["all", "Every contact"],
                    ] as const
                  ).map(([scope, label]) => (
                    <div key={scope} className="px-2 py-1.5">
                      <p className="mb-1 text-[12px] font-medium text-slate-500">{label}</p>
                      {scope === "selected" && selected.size === 0 ? (
                        <p className="text-[12px] text-slate-400">Tick rows first.</p>
                      ) : (
                        <div className="flex gap-3">
                          <a className="text-orange-700 hover:underline" href={exportHref(scope, "xlsx")} onClick={() => setExportOpen(false)}>
                            Excel
                          </a>
                          <a className="text-orange-700 hover:underline" href={exportHref(scope, "csv")} onClick={() => setExportOpen(false)}>
                            CSV
                          </a>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={BTN_PRIMARY} onClick={() => setFormFor("new")}>
              <Plus className="h-3.5 w-3.5" /> New contact
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={UserRound}
            title={params.q || params.ownerId || params.accountId || params.view !== "all" ? "No contacts match this view" : "No contacts yet"}
            text={params.q || params.ownerId || params.accountId || params.view !== "all" ? "Try a different search or view." : "Add the people you deal with at your customer companies."}
            action={
              !(params.q || params.ownerId || params.accountId || params.view !== "all") && (
                <button type="button" className={BTN_PRIMARY} onClick={() => setFormFor("new")}>
                  <Plus className="h-3.5 w-3.5" /> New contact
                </button>
              )
            }
          />
        ) : (
          <div className={TABLE.wrap}>
            <table className={TABLE.table}>
              <thead className={TABLE.thead}>
                <tr>
                  <th className={`${TABLE.th} w-10`}>
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allOnPage}
                      onChange={() => setSelected(allOnPage ? new Set() : new Set(rows.map((r) => r.id)))}
                    />
                  </th>
                  {COLUMNS.filter((c) => showCol(c.key)).map((c) => (
                    <th key={c.key} className={TABLE.th}>
                      {c.sort ? (
                        <button type="button" onClick={() => sortBy(c.sort!)} className="inline-flex items-center gap-1 uppercase hover:text-slate-800">
                          {c.label}
                          {params.sort === c.sort && <span aria-hidden>{params.dir === "asc" ? "↑" : "↓"}</span>}
                        </button>
                      ) : (
                        c.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className={TABLE.tbody}>
                {rows.map((r) => (
                  <tr key={r.id} className={TABLE.tr}>
                    <td className={TABLE.td}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.name}`}
                        checked={selected.has(r.id)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (next.has(r.id)) next.delete(r.id);
                          else next.add(r.id);
                          setSelected(next);
                        }}
                      />
                    </td>
                    {COLUMNS.filter((c) => showCol(c.key)).map((c) => (
                      <td key={c.key} className={TABLE.td}>
                        {c.key === "name" ? (
                          <Link href={`/admin/crm/contacts/${r.id}`} className="font-medium text-slate-900 hover:text-orange-700 hover:underline">
                            {r.name}
                            {r.isPrimary && <span className="ml-2 align-middle"><Pill tone="indigo">Primary</Pill></span>}
                          </Link>
                        ) : c.key === "account" ? (
                          r.accountId && r.accountName ? (
                            <Link href={`/admin/crm/accounts/${r.accountId}`} className="text-slate-700 hover:text-orange-700 hover:underline">
                              {r.accountName}
                            </Link>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )
                        ) : c.key === "status" ? (
                          r.archived ? <Pill tone="slate">Archived</Pill> : <Pill tone={r.status === "ACTIVE" ? "green" : "amber"} dot>{r.status === "ACTIVE" ? "Active" : "Inactive"}</Pill>
                        ) : c.key === "contactNumber" ? (
                          <span className="font-mono text-[12.5px] text-slate-600">{r.contactNumber}</span>
                        ) : (
                          <span className="text-slate-700">{cellText(r, c.key) || <span className="text-slate-300">-</span>}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-[13px] text-slate-600">
          <div className="flex items-center gap-2">
            <label htmlFor="page-size">Rows</label>
            <select
              id="page-size"
              value={params.pageSize}
              onChange={(e) => go({ pageSize: Number(e.target.value), page: 1 })}
              className="rounded-lg border border-black/10 bg-white px-2 py-1"
            >
              {CONTACT_PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span className="ml-2 tabular-nums">
              {total === 0 ? "0 records" : `${from}-${to} of ${total} records`} · Page {Math.min(params.page, pageCount)} of {pageCount}
            </span>
          </div>
          <div className="flex gap-2">
            <button type="button" className={BTN_SECONDARY} disabled={params.page <= 1} onClick={() => go({ page: params.page - 1 })}>
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </button>
            <button type="button" className={BTN_SECONDARY} disabled={params.page >= pageCount} onClick={() => go({ page: params.page + 1 })}>
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </Card>

      {formFor && <ContactFormPanel contact={formFor === "new" ? null : formFor} owners={owners} accounts={accounts} onClose={() => setFormFor(null)} />}
    </>
  );
}
