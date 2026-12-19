/**
 * Site copy and feature data. Kept out of the section components so wording
 * can be revised without touching layout or animation code.
 *
 * Every capability listed here maps to something that exists in the product —
 * the admin routes under app/admin/**, the mobile screens, or the API surface.
 */

export const HOW_IT_WORKS = [
  {
    n: "01",
    title: "Identify yourself",
    body: "An employee ID and a 4-digit PIN on their own phone, or Face ID if they've turned it on. No email, no password reset queue, no card to lose. PINs are bcrypt-hashed, and regenerating one kills the old PIN instantly.",
    meta: "Mobile app",
  },
  {
    n: "02",
    title: "Trawos checks where they are",
    body: "The app reads the device's location and measures the distance to the applicable target — the office, the employee's registered home address, or nothing at all for field staff. Being close enough is not a suggestion; the server recomputes it independently on every attempt.",
    meta: "Geofence · Haversine",
  },
  {
    n: "03",
    title: "One deliberate hold, one photo",
    body: "A press-and-hold ring instead of a tap, so nobody checks in by accident in their pocket, and a presence photo captured at the moment of confirmation. That photo is attached to the record permanently.",
    meta: "Hold to confirm · Presence photo",
  },
  {
    n: "04",
    title: "They're on the clock, visibly",
    body: "A live timer, the shift they're measured against, and — for field teams — a location ping every two minutes. Your dashboard shows them as Live until their pings stop for three minutes.",
    meta: "Live presence · Background pings",
  },
  {
    n: "05",
    title: "The day closes itself",
    body: "Check-out ends the segment and the day is grouped into one row: in, out, total hours, late against the assigned shift. The same row appears in the employee's app and in your export. Nobody re-types anything.",
    meta: "Timesheet · Payroll export",
  },
];

export const SURFACES = [
  {
    id: "mobile",
    name: "The app employees use",
    where: "On the phone they already carry",
    body: "Check in, check out, and then everything else an employee normally emails HR about: their own timesheet, how much leave they have left, overtime, field visits, and a PIN they can change themselves.",
    points: [
      "iOS and Android, with Face ID or fingerprint unlock",
      "Their own attendance history, grouped by day",
      "Apply for leave and log overtime in-app",
      "Push notifications for reminders and decisions",
      "Check-ins and field visits queue offline and sync when signal returns",
    ],
  },
  {
    id: "console",
    name: "The console you run it from",
    where: "Any browser, nothing to install",
    body: "One place for the whole operation: live presence, the employee register, shift rosters, leave and overtime approvals, field trails, and the export your payroll run actually needs.",
    points: [
      "Live dashboard with per-employee ping status",
      "Bulk import, soft delete and restore",
      "Approvals with a full audit trail",
      "CSV export, one row per employee per day",
    ],
  },
];

/**
 * The "More in the box" section.
 *
 * `size: "wide"` cells carry a mockup and take two columns; the rest are text.
 * Every entry maps to something that exists in the product — face enrolment,
 * timed permissions, reimbursement, the support inbox, the office-location map
 * and the holiday calendar all have routes behind them.
 */
export const FEATURES = [
  {
    id: "geofence",
    size: "wide" as const,
    eyebrow: "Setup",
    title: "Draw the geofence, don't type coordinates",
    body: "Drop a pin on each site and drag the radius until it covers the building and not the car park across the road. Widen a radius and it applies to the very next check-in, everywhere, with no app update and nothing to redeploy.",
    points: [
      "Unlimited sites, each with its own radius",
      "Per-employee home address for remote staff",
      "Changes take effect on the next check-in",
    ],
  },
  {
    id: "reimbursement",
    size: "wide" as const,
    eyebrow: "Field teams",
    title: "Travel claims that reconcile themselves",
    body: "The distance your field staff actually covered is already in the system — it comes out of the location trail their phone recorded while they were on the clock. Trawos turns it into the reimbursement figure, so nobody is approving a number typed into a form from memory.",
    points: [
      "Distance computed from the day's real trail",
      "Per-kilometre rate you set once",
      "Every claim opens onto the route behind it",
    ],
  },
  {
    id: "face",
    eyebrow: "Verification",
    title: "Face verification",
    body: "Employees enrol a reference face once. After that the presence photo isn't just stored, it's matched — which is the difference between a photo you could audit later and a check-in that was verified at the time.",
  },
  {
    id: "permissions",
    eyebrow: "Flexibility",
    title: "Breaks that aren't absence",
    body: "A bank errand, a school run, a dentist. Timed permissions let an employee step out for an approved window mid-shift, and split shifts are tracked as separate work segments — so real life doesn't show up on the report as missing hours.",
  },
  {
    id: "support",
    eyebrow: "Support",
    title: "Support inbox, not a shared mailbox",
    body: "When something looks wrong, employees raise it from inside the app with a screenshot attached, already tied to their record. Admins reply, resolve and close in the console — no forwarding chains, no 'can you send that again'.",
  },
  {
    id: "holidays",
    eyebrow: "Calendar",
    title: "Holidays and leave types",
    body: "A company holiday calendar that stops a public holiday being flagged as absence, and separate balances for casual, sick, earned and comp-off — each counted down as it's approved, visible to the employee in the app.",
  },
  {
    id: "offline",
    eyebrow: "Connectivity",
    title: "Check-in that survives a dead zone",
    body: "With no signal, the phone saves the check-in or check-out — photo, location and the moment it happened — and sends it when it reconnects. The server still applies leave, the one-record-per-day rule, lateness and face match, and an offline check-in outside the radius is flagged for your review rather than silently accepted. Field visits and the location trail queue the same way.",
  },
  {
    id: "places",
    eyebrow: "Field teams",
    title: "Tell field staff where to go today",
    body: "Assign up to 40 places a day to each field worker by search or by pasting a map link. Their app lists them nearest-first, gives directions to each one, lets them skip a stop with a reason, and marks a place visited once a visit is logged there.",
  },
];

export const PERSONAS = [
  {
    title: "Office teams",
    mode: "Office",
    body: "Fixed location, fixed geofence. Staff check in from their phone as they arrive, and the record is photo-verified and inside the radius you drew — so the register reflects who was actually in the building.",
    detail: "Geofenced to a radius you choose, per location",
  },
  {
    title: "Work-from-home staff",
    mode: "WFH",
    body: "Each remote employee is geofenced to their own registered home coordinates instead of the office, so 'I was working' becomes a record rather than a claim — without tracking them after check-out.",
    detail: "Geofenced to the employee's registered address",
  },
  {
    title: "Field and site teams",
    mode: "Anywhere",
    body: "Sales reps, service engineers, delivery crews, site supervisors. Geofencing is switched off because it makes no sense; instead you get a live trail, per-stop photos, dwell times and travel distance.",
    detail: "No geofence · live pings every 2 minutes",
  },
  {
    title: "Shift and factory floors",
    mode: "Rosters",
    body: "Rotating shifts, night shifts and split shifts, each with its own grace period. Lateness is measured against the shift an employee was actually assigned, not one company-wide start time.",
    detail: "Bulk-assign rosters by department",
  },
  {
    title: "HR and payroll",
    mode: "Console",
    body: "Leave balances, holiday calendar, overtime approvals and a month-end export where leave and overtime are already resolved. The reconciliation work simply isn't there any more.",
    detail: "One export row per employee per day",
  },
  {
    title: "Managers and team leads",
    mode: "Approvals",
    body: "See who is in, who is late and who is on leave before the stand-up. Approve or reject leave and overtime from the same screen, with the request's evidence attached.",
    detail: "Scoped to the people who report to you",
  },
];

export const INDUSTRIES = [
  "Manufacturing",
  "Retail chains",
  "Logistics",
  "Construction",
  "Healthcare",
  "Facility management",
  "IT services",
  "Field sales",
  "Education",
  "Hospitality",
  "Security services",
  "Pharma distribution",
];

/** The admin-console capability grid. `panel` ties a row to a mock screen. */
export const ADMIN_TABS = [
  {
    id: "presence",
    label: "Live presence",
    heading: "Know who is working, right now",
    body: "The dashboard is the first thing an admin sees: who has checked in, who is in the field with live pings, who is on approved leave, and who has passed their shift start without a record. Every row carries the presence photo and the exact distance from the geofence at the moment of check-in.",
    bullets: [
      "Live / Offline derived from each employee's last ping",
      "Today's full activity log, newest first",
      "Open any record to see its photo and coordinates",
      "Edit or annotate a record, with the change logged",
    ],
  },
  {
    id: "leave",
    label: "Leave & holidays",
    heading: "Approvals that land on the timesheet",
    body: "Requests arrive with type, dates and the employee's remaining balance already computed. Approving writes the day onto the timesheet as leave rather than absence, and the employee sees the decision in their app immediately — so the export at month-end needs no manual correction.",
    bullets: [
      "Casual, sick, earned and comp-off, with per-type balances",
      "Company holiday calendar that suppresses absence flags",
      "Timed permissions for short personal breaks mid-shift",
      "Leave register export for audit",
    ],
  },
  {
    id: "shifts",
    label: "Shifts & rosters",
    heading: "Lateness measured against the right shift",
    body: "Build a library of shifts — general, early, night, split — each with its own window and grace period, then assign them to individuals or bulk-assign to an entire department. Someone on a 10 pm shift is not late at 9:15 am, and the system knows that without anyone explaining it.",
    bullets: [
      "Night shifts that cross midnight, handled correctly",
      "Per-shift grace periods before a record counts as late",
      "Bulk-assign a roster to a filtered group of employees",
      "Per-employee schedule overrides for one-off changes",
    ],
  },
  {
    id: "field",
    label: "Field workforce",
    heading: "The day's route, not just its endpoints",
    body: "For Anywhere employees the console keeps the whole trail: every ping while on the clock, each visit with its photo and dwell time, and the distance travelled — which becomes the reimbursement figure, reconciled against the trail that produced it rather than a claim form.",
    bullets: [
      "Visited-places list per employee per day",
      "Per-visit photo evidence and time on site",
      "Distance-based travel reimbursement",
      "Mock-GPS readings rejected before they are stored",
      "Excel export per field worker: daily summary, logged and detected stops",
      "An alert when a field worker's location sharing stops",
    ],
  },
  {
    id: "payroll",
    label: "Overtime & export",
    heading: "A file payroll can actually use",
    body: "Overtime arrives as a request with hours and a reason, photo optional, and is approved or rejected in one click. At month-end the export is one row per employee per day with approved leave and overtime already applied — the reconciliation step disappears.",
    bullets: [
      "Overtime requests with night-hour flagging",
      "CSV export for attendance, leave and overtime",
      "Filter an export by date range, shift or department",
      "REST API and webhooks on Scale and above",
    ],
  },
];

/** Smaller admin capabilities that don't need their own screen. */
export const ADMIN_EXTRAS = [
  {
    title: "Employee register",
    body: "Add, edit, deactivate and restore. Bulk-import a spreadsheet of staff, and regenerate a PIN in one click when someone forgets it — which instantly invalidates the old one.",
  },
  {
    title: "Soft delete, real recovery",
    body: "A removed employee goes to a recoverable list rather than being erased, so an accidental deletion during a bulk edit is a two-click fix, not a restore-from-backup ticket.",
  },
  {
    title: "Office locations",
    body: "Define each site's coordinates and geofence radius on a map. Change a radius and it applies to the next check-in, everywhere, with no app update.",
  },
  {
    title: "Support inbox",
    body: "Employees raise issues from inside the app with a screenshot attached. Admins reply, resolve and close from the console — no shared mailbox to triage.",
  },
  {
    title: "Face enrolment",
    body: "On Scale, employees enrol a reference face so the presence photo is matched, not just stored — the step beyond a photo that a photo alone can't give you.",
  },
  {
    title: "Workspace settings",
    body: "Grace periods, ping intervals, offline thresholds, photo retention and which work modes your organisation allows — all configurable without a deploy.",
  },
  {
    title: "Manual entries",
    body: "An employee who forgot to check in requests the missed day from the app, with a reason, for up to the last seven days. You approve it or add the entry yourself, and it stays marked as manual in the record.",
  },
  {
    title: "Alerts that find you",
    body: "A notification badge for what needs a decision: field workers whose tracking has stopped, employees outside their area for longer than you allow, and check-ins that skipped the face check.",
  },
  {
    title: "A tour, not a training course",
    body: "A ten-step walkthrough of the console, a setup checklist, and a CSV template for importing your whole team. The console also has a dark theme for night-shift desks.",
  },
];

export const SECURITY = [
  {
    title: "The server never trusts the client",
    body: "Geofence distance, the one-record-per-day rule and PIN verification are all recomputed server-side on every attempt. A modified app that skips the client-side checks gets rejected exactly the same way.",
  },
  {
    title: "Fake-GPS readings are refused",
    body: "Android flags locations coming from a mock provider. Trawos blocks the check-in in the app and sends the flag to the server, which rejects it again — and silently drops mocked readings from the background ping stream.",
  },
  {
    title: "Credentials are hashed, never stored",
    body: "PINs and admin passwords are bcrypt-hashed. A PIN is shown exactly once when it is created or regenerated, and cannot be read back out of the system by anyone, including you.",
  },
  {
    title: "Employees see only themselves",
    body: "Role separation is enforced in middleware, not in the UI. An employee session cannot reach another employee's records, and only admins can touch the register — a hand-built request doesn't change that.",
  },
  {
    title: "Photos are access-controlled",
    body: "Presence photos are served through authenticated routes tied to the record they belong to. There is no public URL to guess, and retention is configurable on Enterprise.",
  },
  {
    title: "Your data stays exportable",
    body: "Everything Trawos holds about your organisation comes back out as CSV whenever you ask, including after you stop paying. No lock-in through your own attendance history.",
  },
];

export const METRICS = [
  { value: 8, suffix: "s", label: "Average time to check in" },
  { value: 100, suffix: "%", label: "Records with a presence photo" },
  { value: 2, suffix: " min", label: "Field location ping interval" },
  { value: 0, suffix: "", label: "Proprietary hardware required" },
];

export const FAQ = [
  {
    q: "Do employees need to install anything?",
    a: "One app, on the phone they already carry — about a minute to set up with an employee ID and PIN. Admins install nothing at all; the console runs in any browser. And there is nothing to buy: no biometric scanner, no proprietary terminal, no wiring.",
  },
  {
    q: "How is this different from a fingerprint or face scanner?",
    a: "A scanner proves a finger was present at a box. Trawos proves a specific person was at a specific place at a specific time, with a photo and coordinates attached — and it costs nothing in hardware, works for field staff who are never near the box, and cannot be defeated by a colleague punching in for someone.",
  },
  {
    q: "What stops someone checking in from home for the office?",
    a: "The geofence, recomputed on the server for every attempt, plus the presence photo, plus mock-location rejection. If a location is outside the radius you set, the record is refused — the app cannot override it, because the decision isn't made in the app.",
  },
  {
    q: "Does the app track people after they check out?",
    a: "No. Background location runs only while an employee is on the clock and stops the moment they check out from any device. Employees can also see that tracking is active, and the app tells them when the next ping is due.",
  },
  {
    q: "Can it handle night shifts that cross midnight?",
    a: "Yes. Shifts are defined as windows rather than calendar days, so a 22:00–07:00 shift is measured as one shift with its own grace period, and the day is grouped accordingly on the timesheet and in the export.",
  },
  {
    q: "What if an employee has no phone signal on site?",
    a: "The app saves the check-in or check-out on the phone — photo and location included — and sends it when signal returns, keeping the time it was actually captured. The server then applies the same rules as any other record: approved leave, one record per day, lateness and face match. An offline check-in outside the radius is accepted but flagged for you to review. Three honest limits: it's the mobile app only (the shared kiosk needs a connection), a record older than six hours is refused and has to be added by an admin, and you can switch offline check-in off in settings.",
  },
  {
    q: "How long does rollout take?",
    a: "A single-location team is usually live the same afternoon: import your employee list, draw the geofence on the map, and have staff install the app. Multi-site rollouts with shift rosters and payroll integration typically take one to two weeks with our help.",
  },
  {
    q: "Can we self-host it?",
    a: "On Enterprise, yes — either in your own infrastructure or as a dedicated single-tenant database in a region you choose, with your own retention policy applied to photos and location history.",
  },
];
