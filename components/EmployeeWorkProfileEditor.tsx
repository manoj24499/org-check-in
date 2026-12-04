"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const inputCls = "w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/40";

/** Admin: see, set, correct or clear an employee's role (job title). */
export default function EmployeeWorkProfileEditor({ employeeId, jobTitle }: { employeeId: string; jobTitle: string | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(jobTitle ?? "");
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function send(next: { jobTitle: string | null }, kind: "save" | "clear") {
    setBusy(kind);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/employees/${employeeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-work-profile", ...next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMessage({ tone: "error", text: data.error ?? `Something went wrong (error ${res.status}).` });
      } else {
        if (kind === "clear") {
          setTitle("");
        }
        setMessage({ tone: "ok", text: kind === "clear" ? "Cleared." : "Saved." });
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "Network error. Please try again." });
    }
    setBusy(null);
  }

  const unchanged = title.trim() === (jobTitle ?? "");
  const hasValue = Boolean(jobTitle);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-700">
        {hasValue ? (
          <>
            Currently <strong>{jobTitle}</strong>
          </>
        ) : (
          <span className="text-slate-500">Not set yet. Only an admin can set the role; the employee sees it but can't change it.</span>
        )}
      </p>
      <div className="grid gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Role
          <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Developer" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy !== null || unchanged}
          onClick={() => void send({ jobTitle: title }, "save")}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1d1f26] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </button>
        {hasValue && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void send({ jobTitle: null }, "clear")}
            className="inline-flex items-center gap-2 rounded-lg border border-black/10 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            {busy === "clear" && <Loader2 className="h-4 w-4 animate-spin" />}
            Clear
          </button>
        )}
      </div>
      {message && (
        <p role="status" className={`text-sm ${message.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
