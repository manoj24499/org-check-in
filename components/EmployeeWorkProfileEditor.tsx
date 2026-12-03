"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const inputCls = "w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary/40";

/** Admin: see, set, correct or clear an employee's department and role. */
export default function EmployeeWorkProfileEditor({ employeeId, department, jobTitle, departments }: { employeeId: string; department: string | null; jobTitle: string | null; departments: string[] }) {
  const router = useRouter();
  const [dept, setDept] = useState(department ?? "");
  const [title, setTitle] = useState(jobTitle ?? "");
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function send(next: { department: string | null; jobTitle: string | null }, kind: "save" | "clear") {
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
          setDept("");
          setTitle("");
        }
        setMessage({ tone: "ok", text: kind === "clear" ? "Cleared. The employee will be asked again." : "Saved." });
        router.refresh();
      }
    } catch {
      setMessage({ tone: "error", text: "Network error. Please try again." });
    }
    setBusy(null);
  }

  const unchanged = dept.trim() === (department ?? "") && title.trim() === (jobTitle ?? "");
  const hasValue = Boolean(department || jobTitle);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-700">
        {hasValue ? (
          <>
            Currently <strong>{jobTitle ?? "no role"}</strong> in <strong>{department ?? "no department"}</strong>
          </>
        ) : (
          <span className="text-slate-500">Not given yet. The employee is asked for it each time they open My Page or the app.</span>
        )}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Department
          <input className={inputCls} value={dept} onChange={(e) => setDept(e.target.value)} list="admin-departments" maxLength={80} placeholder="e.g. Engineering" />
          <datalist id="admin-departments">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Role
          <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Developer" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy !== null || unchanged}
          onClick={() => void send({ department: dept, jobTitle: title }, "save")}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1d1f26] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </button>
        {hasValue && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void send({ department: null, jobTitle: null }, "clear")}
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
