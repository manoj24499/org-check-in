"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Copy, Check } from "lucide-react";

export interface ShiftOption {
  id: string;
  name: string | null;
  startTime: string;
  endTime: string;
}

function formatTimeLabel(value: string) {
  const [h, m] = value.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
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

export default function AddEmployeeForm({ shifts, departments = [] }: { shifts: ShiftOption[]; departments?: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // WFH and HYBRID need a home location (an admin sets it; employees can't).
  const [workMode, setWorkMode] = useState<"OFFICE" | "WFH" | "FIELD" | "HYBRID">("OFFICE");
  const needsHome = workMode === "WFH" || workMode === "HYBRID";
  const [created, setCreated] = useState<{
    name: string;
    employeeCode: string;
    pin: string;
    shift: { name: string | null; startTime: string; endTime: string } | null;
    faceEnrollment: { status: "enrolled" | "failed" | "unavailable"; message?: string } | null;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const form = new FormData(e.currentTarget);
    const shiftId = form.get("shiftId");
    const photoFile = form.get("photo") as File | null;

    let photo: string | undefined;
    if (photoFile && photoFile.size > 0) {
      try {
        photo = await readFileAsDataUrl(photoFile);
      } catch {
        setError("Couldn't read the selected photo. Please try another file.");
        setLoading(false);
        return;
      }
    }

    const res = await fetch("/api/admin/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.get("name"),
        email: form.get("email"),
        shiftId: shiftId ? shiftId : undefined,
        photo,
        workMode,
        department: form.get("department"),
        jobTitle: form.get("jobTitle"),
        ...(needsHome
          ? {
              homeLatitude: Number(form.get("homeLatitude")),
              homeLongitude: Number(form.get("homeLongitude")),
              homeRadiusMeters: Number(form.get("homeRadiusMeters")) || undefined,
            }
          : {}),
      }),
    });
    const data = await res
      .json()
      .catch(() => ({ error: "Unexpected server response." }));
    setLoading(false);

    if (!res.ok) {
      setError(data.error ?? "Something went wrong.");
      return;
    }

    setCreated(data);
    router.refresh();
  }

  function closeAll() {
    setOpen(false);
    setCreated(null);
    setError(null);
    setCopied(false);
    setWorkMode("OFFICE");
  }

  async function copyPin() {
    if (!created) return;
    await navigator.clipboard.writeText(created.pin);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-transparent bg-orange-600 shadow-sm text-white px-4 py-2 text-sm font-medium hover:bg-orange-700 transition"
      >
        <Plus className="w-4 h-4" />
        Add Employee
      </button>

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl p-6 border border-white/50">
            {created ? (
              <div className="flex flex-col gap-4">
                <h2 className="text-xl font-medium text-foreground">
                  Employee created!
                </h2>
                <p className="text-sm text-muted">
                  Share this temporary PIN with {created.name} now — it won&apos;t be
                  shown again. On first sign-in in the app they enter it and
                  choose their own PIN. You can always issue a new one from
                  their profile.
                </p>
                {created.shift && (
                  <p className="text-xs text-secondary -mt-2">
                    Assigned to {created.shift.name || "shift"} (
                    {formatTimeLabel(created.shift.startTime)}–{formatTimeLabel(created.shift.endTime)}) every day —
                    fine-tune specific days anytime from their profile.
                  </p>
                )}
                {created.faceEnrollment?.status === "enrolled" && (
                  <p className="text-xs text-green-700 -mt-2">
                    Face verification enrolled — this employee can now use face check-in.
                  </p>
                )}
                {created.faceEnrollment?.status === "failed" && (
                  <p className="text-xs text-red-600 -mt-2">
                    Face enrollment failed{created.faceEnrollment.message ? `: ${created.faceEnrollment.message}` : "."} Face
                    verification stays off for this employee until enrollment succeeds.
                  </p>
                )}
                {created.faceEnrollment?.status === "unavailable" && (
                  <p className="text-xs text-amber-600 -mt-2">
                    Couldn&apos;t reach the face-verification service, so enrollment was skipped. Face verification
                    stays off for this employee until enrollment succeeds.
                  </p>
                )}
                <div className="rounded-xl bg-primary/5 border border-primary/20 p-4 text-center">
                  <p className="text-xs text-secondary font-medium">
                    {created.employeeCode}
                  </p>
                  <p className="text-3xl font-medium tracking-widest mt-1 text-foreground">
                    {created.pin}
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
                <button
                  onClick={closeAll}
                  className="rounded-xl border border-transparent bg-orange-600 shadow-sm text-white py-2.5 text-sm font-medium hover:bg-orange-700 transition"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <h2 className="text-xl font-medium text-foreground">
                  Add Employee
                </h2>
                <div>
                  <label className="text-sm font-medium text-muted-2">
                    Full name
                  </label>
                  <input
                    name="name"
                    required
                    className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-2">
                    Email
                  </label>
                  <input
                    name="email"
                    type="email"
                    required
                    className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-sm font-medium text-muted-2">Department (optional)</label>
                    <input
                      name="department"
                      list="add-emp-departments"
                      maxLength={80}
                      placeholder="e.g. Engineering"
                      autoComplete="off"
                      className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                    />
                    <datalist id="add-emp-departments">
                      {departments.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-2">Role (optional)</label>
                    <input
                      name="jobTitle"
                      maxLength={80}
                      placeholder="e.g. Developer"
                      autoComplete="off"
                      className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                    />
                  </div>
                  <p className="col-span-2 text-xs text-secondary -mt-1">Optional. You can also set them later on the employee's page.</p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-2">
                    Photo for face verification (optional)
                  </label>
                  <input
                    name="photo"
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:text-primary-dark file:px-3 file:py-1.5 file:text-sm file:font-medium focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                  />
                  <p className="text-xs text-secondary mt-1">
                    A clear front-facing photo enrolls this employee for face check-in. Leave blank to skip — you can
                    enroll later.
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-2">
                    Shift (optional)
                  </label>
                  <select
                    name="shiftId"
                    defaultValue=""
                    disabled={shifts.length === 0}
                    className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all disabled:opacity-50"
                  >
                    <option value="">No shift for now</option>
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name || formatTimeLabel(s.startTime)} ({formatTimeLabel(s.startTime)}–
                        {formatTimeLabel(s.endTime)})
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-secondary mt-1">
                    {shifts.length === 0
                      ? "No shifts exist yet — create one from Shifts first if needed."
                      : "Applies to every day of the week — adjust individual days later from their profile."}
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-2">
                    Work mode
                  </label>
                  <select
                    value={workMode}
                    onChange={(e) => setWorkMode(e.target.value as typeof workMode)}
                    className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                  >
                    <option value="OFFICE">Office</option>
                    <option value="WFH">Work from home</option>
                    <option value="FIELD">Field</option>
                    <option value="HYBRID">Hybrid (office + home)</option>
                  </select>
                  {workMode === "HYBRID" && (
                    <p className="text-xs text-secondary mt-1">
                      Checks in at the office or at home and switches between them during the day. Needs the office
                      location to be set.
                    </p>
                  )}
                </div>
                {needsHome && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs font-medium text-muted-2">Home latitude</label>
                      <input
                        name="homeLatitude"
                        type="number"
                        step="any"
                        min={-90}
                        max={90}
                        required
                        className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-2">Home longitude</label>
                      <input
                        name="homeLongitude"
                        type="number"
                        step="any"
                        min={-180}
                        max={180}
                        required
                        className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-2">Radius (m)</label>
                      <input
                        key={workMode}
                        name="homeRadiusMeters"
                        type="number"
                        min={1}
                        step="1"
                        defaultValue={workMode === "HYBRID" ? 100 : 50}
                        className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400 focus:bg-white transition-all"
                      />
                    </div>
                    <p className="col-span-3 text-xs text-secondary -mt-1">
                      You can pick the spot on a map later from Office location.
                    </p>
                  </div>
                )}
                {error && (
                  <div className="rounded-xl bg-red-50 text-red-600 p-3 text-sm border border-red-100">
                    {error}
                  </div>
                )}
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={closeAll}
                    className="flex-1 rounded-xl bg-white border border-border py-2.5 text-sm font-medium text-muted hover:bg-surface transition"
                  >
                    Cancel
                  </button>
                  <button
                    disabled={loading}
                    className="flex-1 rounded-xl border border-transparent bg-orange-600 shadow-sm text-white py-2.5 text-sm font-medium hover:bg-orange-700 transition disabled:opacity-50"
                  >
                    {loading ? "Creating…" : "Create"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
