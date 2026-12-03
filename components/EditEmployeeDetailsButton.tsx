"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, X } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/admin/ui";

const INPUT =
  "w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/40";

/** Admin: correct an employee's name or email after they were added (singly or by bulk upload). */
export default function EditEmployeeDetailsButton({
  employeeId,
  name,
  email,
}: {
  employeeId: string;
  name: string;
  email: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name, email });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function openDialog() {
    setForm({ name, email });
    setError(null);
    setOpen(true);
  }

  const trimmed = { name: form.name.trim(), email: form.email.trim() };
  const changed = trimmed.name !== name || trimmed.email !== email;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed.name) return setError("Name is required.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.email)) return setError("Enter a valid email address.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/employees/${employeeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-details",
          ...(trimmed.name !== name ? { name: trimmed.name } : {}),
          ...(trimmed.email !== email ? { email: trimmed.email } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? `Something went wrong (error ${res.status}).`);
      } else {
        setOpen(false);
        router.refresh();
      }
    } catch {
      setError("Network error. Please try again.");
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" onClick={openDialog} className={BTN_SECONDARY}>
        <Pencil className="h-4 w-4" />
        Edit details
      </button>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
          <form onSubmit={submit} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Edit employee details</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  The employee code and PIN stay the same.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Name
                <input
                  className={INPUT}
                  value={form.name}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Email
                <input
                  className={INPUT}
                  type="email"
                  value={form.email}
                  maxLength={254}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </label>
            </div>

            {error && (
              <p role="alert" className="mt-3 text-sm text-red-600">
                {error}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className={BTN_SECONDARY}>
                Cancel
              </button>
              <button type="submit" disabled={busy || !changed} className={`${BTN_PRIMARY} disabled:opacity-50`}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
