"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { BTN_SECONDARY } from "@/components/admin/ui";
import type { OwnerChoice } from "./AccountFormPanel";
import ContactFormPanel, { type AccountChoice } from "./ContactFormPanel";

/** "Add contact" button on an account page: opens the contact form with that account already chosen. */
export default function AddContactButton({ accountId, owners, accounts }: { accountId: string; owners: OwnerChoice[]; accounts: AccountChoice[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={BTN_SECONDARY} onClick={() => setOpen(true)}>
        <Plus className="h-3.5 w-3.5" /> Add contact
      </button>
      {open && <ContactFormPanel contact={null} owners={owners} accounts={accounts} defaultAccountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}
