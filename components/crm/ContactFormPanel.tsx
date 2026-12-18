"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/admin/ui";
import type { ContactRow } from "@/lib/crm/contacts";
import type { OwnerChoice } from "./AccountFormPanel";

export type AccountChoice = { id: string; name: string; accountNumber: string };

const INPUT =
  "w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30";

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-slate-600">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}

/** Slide-over form used for both "New contact" and "Edit contact". `defaultAccountId` pre-fills the account for a new contact. */
export default function ContactFormPanel({
  contact,
  owners,
  accounts,
  defaultAccountId,
  onClose,
}: {
  contact: ContactRow | null;
  owners: OwnerChoice[];
  accounts: AccountChoice[];
  defaultAccountId?: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = contact !== null;
  const [name, setName] = useState(contact?.name ?? "");
  const [designation, setDesignation] = useState(contact?.designation ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [accountId, setAccountId] = useState(contact?.accountId ?? defaultAccountId ?? "");
  const [isPrimary, setIsPrimary] = useState(contact?.isPrimary ?? false);
  const [ownerId, setOwnerId] = useState(contact?.ownerId ?? "");
  const [status, setStatus] = useState<"ACTIVE" | "INACTIVE">(contact?.status ?? "ACTIVE");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<{ id: string; contactNumber: string; name: string }[] | null>(null);

  // An editing admin may be looking at a contact whose account has since been archived; keep it selectable.
  const accountOptions =
    contact?.accountId && !accounts.some((a) => a.id === contact.accountId)
      ? [{ id: contact.accountId, name: contact.accountName ?? "Archived account", accountNumber: contact.accountNumber ?? "" }, ...accounts]
      : accounts;

  async function save(confirmDuplicate: boolean) {
    setSaving(true);
    setError(null);
    const body = {
      name,
      designation,
      email,
      phone,
      status,
      accountId: accountId || null,
      isPrimary: accountId ? isPrimary : false,
      ownerId: ownerId || null,
      confirmDuplicate,
    };
    try {
      const res = await fetch(editing ? `/api/admin/crm/contacts/${contact.id}` : "/api/admin/crm/contacts", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.duplicates) {
        setDuplicates(data.duplicates);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "Something went wrong.");
        return;
      }
      onClose();
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
        className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-[16px] font-semibold text-slate-900">{editing ? "Edit contact" : "New contact"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {editing && (
            <p className="text-[12px] text-slate-500">
              Contact number <span className="font-mono">{contact.contactNumber}</span> is assigned automatically and cannot be changed.
            </p>
          )}
          <Field label="Contact name" required>
            <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} maxLength={160} autoFocus required />
          </Field>
          <Field label="Related account">
            <select
              className={INPUT}
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                if (!e.target.value) setIsPrimary(false);
              }}
            >
              <option value="">No account</option>
              {accountOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.accountNumber})
                </option>
              ))}
            </select>
          </Field>
          {accountId && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />
              Primary contact for this account
            </label>
          )}
          <Field label="Designation">
            <input className={INPUT} value={designation} onChange={(e) => setDesignation(e.target.value)} maxLength={120} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email">
              <input className={INPUT} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
            </Field>
            <Field label="Phone">
              <input className={INPUT} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
            </Field>
          </div>
          <Field label="Contact owner">
            <select className={INPUT} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">{editing ? "No owner" : "Me"}</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.employeeCode})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className={INPUT} value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "INACTIVE")}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </Field>

          {duplicates && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-900">
              <p className="font-medium">Possible duplicate</p>
              <ul className="mt-1 list-disc pl-5">
                {duplicates.map((d) => (
                  <li key={d.id}>
                    {d.name} <span className="font-mono text-[12px]">({d.contactNumber})</span>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => void save(true)} disabled={saving} className="mt-2 text-[13px] font-medium underline">
                Save anyway
              </button>
            </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={saving || !name.trim()} className={BTN_PRIMARY}>
            {saving ? "Saving…" : editing ? "Save changes" : "Create contact"}
          </button>
        </div>
      </form>
    </div>
  );
}
