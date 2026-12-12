"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { refreshAdminCounts } from "../adminCountsEvent";
import { BTN_PRIMARY, BTN_SECONDARY } from "./ui";

/** Approve / Decline for one meeting waiting on /admin/meetings. Approving adds its time to the employee's hours. */
export default function MeetingReviewButtons({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "APPROVED" | "REJECTED") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/meetings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "Something went wrong.");
      }
      refreshAdminCounts();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => decide("REJECTED")}
          disabled={busy}
          className={`${BTN_SECONDARY} !px-3 !py-1.5 !text-xs !text-red-600 hover:!bg-red-50`}
        >
          Decline
        </button>
        <button type="button" onClick={() => decide("APPROVED")} disabled={busy} className={`${BTN_PRIMARY} !px-3 !py-1.5 !text-xs`}>
          Approve
        </button>
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
