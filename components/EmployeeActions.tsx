"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Power, Copy, Check, ScanFace, Camera, ShieldOff, ShieldCheck, Smartphone, Monitor } from "lucide-react";

interface Binding {
  bound: boolean;
  boundLabel: string | null;
  boundAt: string | null;
  pending: boolean;
  pendingLabel: string | null;
  pendingAt: string | null;
}

/** Reads a File as a `data:image/...;base64,...` URL — same format lib/photoUpload.ts's decodePhoto expects. */
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}

export default function EmployeeActions({
  employeeId,
  active,
  faceVerificationEnabled,
  faceVerificationExempt,
  device,
  browser,
}: {
  employeeId: string;
  active: boolean;
  faceVerificationEnabled: boolean;
  faceVerificationExempt: boolean;
  device: Binding;
  browser: Binding & { bound2: boolean; bound2Label: string | null; bound2At: string | null };
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  const [newPin, setNewPin] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);
  const [copied, setCopied] = useState(false);
  const [faceEnrollment, setFaceEnrollment] = useState<{
    status: "enrolled" | "failed" | "unavailable";
    message?: string;
  } | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  async function call(action: string, extra?: Record<string, unknown>) {
    setLoading(action);
    const res = await fetch(`/api/admin/employees/${employeeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...extra }),
    });
    const data = await res.json().catch(() => ({ error: "Unexpected server response." }));
    setLoading(null);

    if (action === "regenerate-pin" && data.pin) {
      setNewPin(data.pin);
      setCopied(false);
      setResetCode(null);
    }
    if (action === "generate-reset-code" && data.resetCode) {
      setResetCode({ code: data.resetCode, expiresAt: data.expiresAt });
      setCopiedReset(false);
      setNewPin(null);
    }
    if (action === "set-face-verification") {
      // Present only when a photo was submitted (see the route) — a plain
      // on/off toggle has nothing to report here.
      setFaceEnrollment(data.faceEnrollment ?? null);
    }
    router.refresh();
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file next time
    if (!file) return;
    const photo = await readFileAsDataUrl(file);
    await call("set-face-verification", { enabled: true, photo });
  }

  async function copyResetCode() {
    if (!resetCode) return;
    await navigator.clipboard.writeText(resetCode.code);
    setCopiedReset(true);
    setTimeout(() => setCopiedReset(false), 2000);
  }

  async function copyPin() {
    if (!newPin) return;
    await navigator.clipboard.writeText(newPin);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => call("regenerate-pin")}
          disabled={loading !== null}
          className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-surface transition disabled:opacity-50"
        >
          <KeyRound className="w-4 h-4" />
          {loading === "regenerate-pin" ? "Generating…" : "Regenerate PIN"}
        </button>
        <button
          onClick={() => call("generate-reset-code")}
          disabled={loading !== null || !active}
          title="Gives the employee a one-time code to choose their own new PIN in the app"
          className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-surface transition disabled:opacity-50"
        >
          <ShieldCheck className="w-4 h-4" />
          {loading === "generate-reset-code" ? "Generating…" : "Generate reset code"}
        </button>
        <button
          onClick={() => call("set-active", { active: !active })}
          disabled={loading !== null}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${
 active
 ? "border border-red-300 text-red-600 hover:bg-red-50"
 : "border border-emerald-300 text-emerald-600 hover:bg-emerald-50"
 }`}
        >
          <Power className="w-4 h-4" />
          {active ? "Deactivate" : "Reactivate"}
        </button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border px-4 py-3">
        <div className="flex items-start gap-3">
          <ScanFace className="w-4 h-4 mt-0.5 shrink-0 text-secondary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Face verification</p>
            <p className="text-xs text-secondary mt-0.5">
              Enroll a photo to turn this on, or upload a new one to re-enroll (e.g. if the first
              photo was rejected). While on, a check-in photo that doesn&apos;t match blocks the
              check-in.
            </p>
          </div>
          <button
            onClick={() => call("set-face-verification", { enabled: !faceVerificationEnabled })}
            disabled={loading !== null}
            className={`shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
 faceVerificationEnabled
 ? "bg-primary/10 text-primary border border-primary/20"
 : "bg-surface text-muted border border-border"
 }`}
          >
            {loading === "set-face-verification" ? "…" : faceVerificationEnabled ? "On" : "Off"}
          </button>
        </div>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          onChange={handlePhotoSelected}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          disabled={loading !== null}
          className="self-start inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-medium text-muted hover:bg-surface transition disabled:opacity-50"
        >
          <Camera className="w-3.5 h-3.5" />
          {loading === "set-face-verification"
            ? "Enrolling…"
            : faceVerificationEnabled
              ? "Re-enroll photo"
              : "Enroll photo"}
        </button>

        {faceEnrollment?.status === "enrolled" && (
          <p className="text-xs text-green-700">Face verification enrolled successfully.</p>
        )}
        {faceEnrollment?.status === "failed" && (
          <p className="text-xs text-red-600">
            Enrollment failed{faceEnrollment.message ? `: ${faceEnrollment.message}` : "."} Try a clearer,
            front-facing photo.
          </p>
        )}
        {faceEnrollment?.status === "unavailable" && (
          <p className="text-xs text-amber-600">
            Couldn&apos;t reach the face-verification service{faceEnrollment.message ? ` (${faceEnrollment.message})` : ""} —
            try again shortly.
          </p>
        )}
      </div>

      {!faceVerificationEnabled && (
        <div className="flex items-start gap-3 rounded-xl border border-border px-4 py-3">
          <ShieldOff className="w-4 h-4 mt-0.5 shrink-0 text-secondary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Mobile app enrollment exemption</p>
            <p className="text-xs text-secondary mt-0.5">
              The mobile app blocks an unenrolled employee with a mandatory selfie screen on first
              login. If they&apos;re stuck there (camera trouble, or a policy exception) and
              enrolling really isn&apos;t an option, exempt them to let them into the app without
              turning on check-in face verification — that only enrolling actually does.
            </p>
          </div>
          <button
            onClick={() => call("set-face-verification-exempt", { exempt: !faceVerificationExempt })}
            disabled={loading !== null}
            className={`shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
 faceVerificationExempt
 ? "bg-primary/10 text-primary border border-primary/20"
 : "bg-surface text-muted border border-border"
 }`}
          >
            {loading === "set-face-verification-exempt" ? "…" : faceVerificationExempt ? "Exempt" : "Not exempt"}
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-xl border border-border px-4 py-3">
        <div className="flex items-start gap-3">
          <Smartphone className="w-4 h-4 mt-0.5 shrink-0 text-secondary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Registered phone</p>
            <p className="text-xs text-secondary mt-0.5">
              {device.boundLabel || device.bound
                ? `${device.boundLabel ?? "Unknown phone"}${device.boundAt ? ` · since ${new Date(device.boundAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}` : ""}. Only this phone can sign in.`
                : "None yet. The first phone this employee signs in on becomes their registered phone."}
            </p>
          </div>
          {device.bound && (
            <button
              onClick={() => {
                if (window.confirm("Clear the registered phone? The next phone this employee signs in on becomes the registered one, and the current phone is signed out.")) {
                  void call("reset-device");
                }
              }}
              disabled={loading !== null}
              className="shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium border border-border text-muted hover:bg-surface transition disabled:opacity-50"
            >
              {loading === "reset-device" ? "…" : "Reset"}
            </button>
          )}
        </div>
        {device.pending && (
          <div className="flex items-start gap-3 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-2">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-amber-700">A different phone tried to sign in</p>
              <p className="text-xs text-amber-700/90 mt-0.5">
                {device.pendingLabel ?? "Unknown phone"}
                {device.pendingAt ? ` · ${new Date(device.pendingAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}.
                Approve it only if the employee really changed phones; approving signs the old phone out.
              </p>
            </div>
            <button
              onClick={() => call("approve-device")}
              disabled={loading !== null}
              className="shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 transition disabled:opacity-50"
            >
              {loading === "approve-device" ? "…" : "Approve"}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border px-4 py-3">
        <div className="flex items-start gap-3">
          <Monitor className="w-4 h-4 mt-0.5 shrink-0 text-secondary" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Registered browsers</p>
            <p className="text-xs text-secondary mt-0.5">
              {browser.bound || browser.bound2
                ? "Up to two browsers can sign in to the web portal. A third browser can still sign in, but you get a reminder about it."
                : "None yet. The first browser this employee signs in to the web portal on becomes their registered browser."}
            </p>
          </div>
        </div>
        {([
          { slot: 1 as const, on: browser.bound, label: browser.boundLabel, at: browser.boundAt },
          { slot: 2 as const, on: browser.bound2, label: browser.bound2Label, at: browser.bound2At },
        ]).map((b) =>
          b.on ? (
            <div key={b.slot} className="flex items-center gap-3 rounded-lg bg-surface px-3 py-2">
              <div className="flex-1 min-w-0 text-xs text-foreground">
                {b.label ?? "Unknown browser"}
                {b.at ? ` · since ${new Date(b.at).toLocaleDateString("en-IN", { dateStyle: "medium" })}` : ""}
              </div>
              <button
                onClick={() => {
                  if (window.confirm("Remove this browser from the list? Its slot is freed so another browser can be registered. It is not signed out.")) {
                    void call("reset-browser", { slot: b.slot });
                  }
                }}
                disabled={loading !== null}
                className="shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium border border-border text-muted hover:bg-surface transition disabled:opacity-50"
              >
                {loading === "reset-browser" ? "…" : "Remove"}
              </button>
            </div>
          ) : null,
        )}
        {browser.pending && (
          <div className="flex items-start gap-3 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-2">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-amber-700">A third browser signed in</p>
              <p className="text-xs text-amber-700/90 mt-0.5">
                {browser.pendingLabel ?? "Unknown browser"}
                {browser.pendingAt ? ` · ${new Date(browser.pendingAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}.
                They were not blocked. To register this browser, remove one of the two above and approve it; otherwise ignore this.
              </p>
            </div>
            <button
              onClick={() => call("approve-browser")}
              disabled={loading !== null || (browser.bound && browser.bound2)}
              className="shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 transition disabled:opacity-50"
            >
              {loading === "approve-browser" ? "…" : "Approve"}
            </button>
          </div>
        )}
      </div>

      {resetCode && (
        <div className="rounded-xl bg-primary/5 border border-primary/20 p-4 text-center">
          <p className="text-xs text-secondary font-medium">One-time reset code (shown once)</p>
          <p className="text-3xl font-medium tracking-widest mt-1 text-foreground">{resetCode.code}</p>
          <p className="mt-2 text-xs text-secondary">
            Give this to the employee. In the app they tap &ldquo;Forgot PIN?&rdquo; on the sign-in screen, enter their
            organization code, employee ID and this code, then choose a new PIN. Works once and expires{" "}
            {new Date(resetCode.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.
          </p>
          <button
            onClick={copyResetCode}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-primary/30 text-primary px-3 py-1.5 text-xs font-semibold hover:bg-primary/10 transition"
          >
            {copiedReset ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedReset ? "Copied" : "Copy code"}
          </button>
        </div>
      )}

      {newPin && (
        <div className="rounded-xl bg-primary/5 border border-primary/20 p-4 text-center">
          <p className="text-xs text-secondary font-medium">
            New temporary PIN (shown once). The employee sets their own at next sign-in in the app.
          </p>
          <p className="text-3xl font-medium tracking-widest mt-1 text-foreground">
            {newPin}
          </p>
          <button
            onClick={copyPin}
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-primary/30 text-primary px-3 py-1.5 text-xs font-semibold hover:bg-primary/10 transition"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? "Copied" : "Copy PIN"}
          </button>
        </div>
      )}
    </div>
  );
}
