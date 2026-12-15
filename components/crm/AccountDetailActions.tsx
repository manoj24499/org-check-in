"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Pencil } from "lucide-react";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/admin/ui";
import type { AccountRow } from "@/lib/crm/accounts";
import AccountFormPanel, { type OwnerChoice } from "./AccountFormPanel";

export default function AccountDetailActions({ account, owners }: { account: AccountRow; owners: OwnerChoice[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setArchived(archived: boolean) {
    if (archived && !confirm(`Archive "${account.name}"? It will be hidden from the list but can be restored.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/crm/accounts/${account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Something went wrong.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <button type="button" className={BTN_PRIMARY} onClick={() => setEditing(true)}>
          <Pencil className="h-3.5 w-3.5" /> Edit
        </button>
        {account.archived ? (
          <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => void setArchived(false)}>
            <ArchiveRestore className="h-3.5 w-3.5" /> Restore
          </button>
        ) : (
          <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => void setArchived(true)}>
            <Archive className="h-3.5 w-3.5" /> Archive
          </button>
        )}
      </div>
      {error && <p className="text-[12px] text-red-600">{error}</p>}
      {editing && <AccountFormPanel account={account} owners={owners} onClose={() => setEditing(false)} />}
    </div>
  );
}
