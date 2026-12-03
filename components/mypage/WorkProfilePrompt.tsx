"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Briefcase, Loader2 } from "lucide-react";

/**
 * Asks for the department and role when the employee hasn't given them. Like the date of birth prompt it can't be
 * dismissed: it stays over My Page until both are saved. `departments` are the ones colleagues already use, offered as
 * suggestions so the same team isn't typed three different ways.
 */
export default function WorkProfilePrompt({ departments, initialDepartment, initialJobTitle }: { departments: string[]; initialDepartment: string; initialJobTitle: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(t);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/mobile/me/work-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ department: String(form.get("department") ?? ""), jobTitle: String(form.get("jobTitle") ?? "") }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? `Something went wrong (error ${res.status}). Please try again.`);
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setBusy(false);
    }
  }

  if (!mounted) return null;

  return createPortal(
    <div className="mp mp-modal" style={{ minHeight: 0, background: "rgba(26,21,18,0.55)" }}>
      <form className="mp-dialog" onSubmit={submit} aria-label="Add your department and role">
        <span style={{ width: 48, height: 48, borderRadius: 999, background: "var(--mp-primary-muted)", color: "var(--mp-primary-dark)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Briefcase size={24} />
        </span>
        <h2>Where do you work?</h2>
        <p style={{ margin: 0, color: "#6f6259", fontSize: 14 }}>Please add your department and role to continue. They show under your name on your profile.</p>
        <label>
          Department
          <input name="department" type="text" list="mp-departments" placeholder="e.g. Engineering" defaultValue={initialDepartment} minLength={2} maxLength={80} required autoComplete="off" />
          <datalist id="mp-departments">
            {departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        <label>
          Role
          <input name="jobTitle" type="text" placeholder="e.g. Developer" defaultValue={initialJobTitle} minLength={2} maxLength={80} required autoComplete="off" />
        </label>
        {error && (
          <div role="alert" style={{ padding: "10px 14px", borderRadius: 8, background: "rgba(179,69,63,0.1)", color: "#b3453f", fontSize: 14 }}>
            {error}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
            <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              {busy && <Loader2 size={16} className="animate-spin" />}
              {busy ? "Saving…" : "Save"}
            </span>
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
