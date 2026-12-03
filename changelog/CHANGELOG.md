# Changelog — org-check-in (backend & admin web)

One file for all changes. Each date has its own section, **oldest at the top, newest at the bottom**.
Use it to answer "did anything change around the time this bug started?". Full details of any commit: `git show <hash>`.

**How to add a new entry:** scroll to the bottom, add a `## YYYY-MM-DD` heading, list the commits (hash, author,
message), what changed in plain words, files touched, migrations, and which `DOCUMENTATION.md` sections you updated.
Never paste secrets (keys, `.env` values, real URLs) here.

---

## 2026-11-23

- `f25b4b6` (manoj24499) — **Admin password change.** Changing or resetting an admin password signs out all of that
  admin's sessions (`User.passwordChangedAt`, `lib/sessionVersion.ts`).
- Migration: `20261121000000_password_changed_at`.
- Docs: `DOCUMENTATION.md` § 8, § 13.2.

## 2026-11-24

- `b3510a9` (manoj24499) — **Kiosk device pairing** (`/admin/kiosk-devices`, `POST /api/kiosk/pair`, `x-kiosk-device`
  header) and **My Page redesign** with check-in from the browser.
- `f9715e4` (manoj24499) — redirect issue fix.
- Migration: `20261123000000_kiosk_devices`.
- Docs: `DOCUMENTATION.md` § 10.8, § 10.9.

## 2026-11-25

- `1f683e0` (manoj24499) — **Multiple check-ins a day** ("Resume work", up to 6 check-ins = 5 resumes).
- `58b8ef4` (sakthi5) — first full `DOCUMENTATION.md`.
- Migrations: `20261125000000_attendance_resume`, `20261126000000_multiple_resumes`.
- Docs: `DOCUMENTATION.md` § 10.7.

## 2026-11-26

Commits (all merged into branch `org-checkin` by `350304c`, 18:28):

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 15:34 | `0324fe7` | manoj24499 | some UI changes made |
| 15:46 | `9fbfed8` | manoj24499 | DOB added |
| 18:19 | `94cd8c2` | manoj24499 | added kiosk checkin sep |
| 18:24 | `93c3586` | sakthi5 | documentation updated (docs only) |
| 18:26 | `ebbb669` | manoj24499 | rate limit and pin error added for kiosk |

⚠ **Two new migrations — run `npx prisma migrate deploy` on every database before deploying this code**:
`20261127000000_user_date_of_birth` (adds `User.dateOfBirth`) and `20261128000000_pin_failures` (new `PinFailure` table).
Without them: **the whole admin console fails to load** — `app/admin/layout.tsx` calls `getAdminNotifications()` (which
now reads `PinFailure`) with no try/catch, and so do `/admin/notifications` and `badge-counts`; the admin employee page and
the DOB save fail (they use `dateOfBirth`), My Page silently loses the birthdays list and DOB prompt (those reads are
wrapped in `safe(...)`), and every wrong PIN logs `[pinFailures] could not record:` (sign-in itself still works).

**1. Date of birth & upcoming birthdays** (`0324fe7`, `9fbfed8`)
- New column `User.dateOfBirth` (`DATE`, date only).
- My Page asks for it once with a popup that **cannot be dismissed** (`components/mypage/DobPrompt.tsx`) — the employee
  can't use My Page until a valid date is saved.
- New route `POST /api/mobile/me/date-of-birth` (mobile bearer or web session): age 14–100, saves only if empty
  (409 "Your date of birth is already saved. Ask your admin to change it."), 10 per hour per employee.
- Admin sets / corrects / clears it on the employee page (`components/EmployeeDobEditor.tsx`) →
  `PATCH /api/admin/employees/[id]` action `set-date-of-birth` (`dateOfBirth: "YYYY-MM-DD"` or `null`).
- My Page shows "Upcoming birthdays" (next 3 in the org, day and month only, "Today" / "Tomorrow" / "in N days", own row
  "You"; 29 Feb falls on 28 Feb in other years) — `components/mypage/UpcomingBirthdays.tsx`.

**2. My Page redesign** (`0324fe7`)
- The check-in card shows a **live map** (and the office circle for OFFICE / HYBRID, or WFH picking Office). When a photo
  is needed the card **flips** to the camera ("Take photo & check in / check out"); "Back to map" flips it back.
  Map: `components/mypage/LiveMap.tsx` (react-leaflet + OpenStreetMap, GPS only while visible).
- **Request Overtime** button next to Request Leave / Request Permission (`components/mypage/RequestButtons.tsx`) →
  `POST /api/mobile/me/overtime`, which (GET and POST) now also accepts the web My Page session (`requireEmployee`).
- Request buttons and the birthdays list moved inside the check-in card.
- Sidebar (`components/mypage/MyPageSidebar.tsx`): Today, Hours & overtime, Calendar & activity, Leave balances (short
  labels when collapsed); sign-out → `/login/employee`. Styling in `app/my-page/mypage.css`.

**3. Separate admin / employee sign-in + sign-in preloader** (`94cd8c2`)
- `middleware.ts`: non-admins on `/admin/*` → `/login/admin`; non-employees on `/my-page/*` → `/login/employee` (was
  `/login`). Admin sign-out → `/login/admin`; `TabSecurity` signs out to the login page of the current area.
- "Back" links removed from `/login/admin` and `/login/employee` (the `/login` picker still exists).
- Full-screen preloader after a successful sign-in ("Signing you in" / "Opening admin console"):
  `components/SignInPreloaderHost.tsx` (in `app/layout.tsx`), switched on by `lib/signInPreloader.ts`. Stays at least
  **5 s**, fades once `/admin…` or `/my-page` is open, force-hidden after 30 s. Files: `AdminPreloader.tsx`,
  `EmployeePreloader.tsx`, `admin-preloader.css`, `employee-preloader.css`.

**4. Wrong-PIN alerts for admins** (`ebbb669`)
- New table `PinFailure` (org, user, code, `source` WEB / MOBILE / KIOSK, `outcome` WRONG_PIN / LOCKED, IP), written by
  `lib/pinFailures.ts` `recordPinFailure()` — fire-and-forget; rows older than 14 days deleted on ~1 in 50 writes.
- Recorded only for a real, active employee: wrong PIN at `/api/kiosk/scan`, `/api/mobile/login`, web `employee-login`
  (`lib/auth.ts`); `LOCKED` when the PIN-guess limit already blocks the attempt.
- New admin notification `PIN_FAILURES` ("Repeated wrong PIN attempts", red "Wrong PINs"): **≥ 5 wrong PINs in 30 min**
  for one employee; dismiss key `pin:<userId>:<hour>` (`lib/adminNotifications.ts`, `components/NotificationsList.tsx`).

**5. Per-employee request rate limits** (`ebbb669`)
- `lib/actionLimit.ts` `limitEmployeeAction()` → 429 "Too many requests in a short time. Please wait a few minutes and
  try again." (bucket `emp-action:<action>:<userId>`).
- POST `me/leave-requests` 10 / h, `me/overtime` 10 / h, `me/timed-permission` 15 / h, `me/date-of-birth` 10 / h.
  Affects the mobile app and My Page.

**6. Small things**
- `lib/webEmployee.ts`: `SESSION_CHANGED_MESSAGE` ("Your sign-in has changed or expired … Reload this page and sign in
  again."); `requireWebEmployee` logs `[webEmployee] refused: …` — look for it when My Page actions return 401.

**Quirks noticed**
- The `PinFailure` model was inserted between the `CheckInAttempt` comment and the `CheckInAttempt` model in `schema.prisma`.
- The `pin_failures` migration comment says "web and phone" but kiosk failures are recorded too.
- Migration folders are dated 27 / 28 Nov although committed on 26 Nov (harmless).
- The preloader adds a fixed 5 s minimum to every web sign-in.
- The mobile app has no date-of-birth screen.

## 2026-11-28

- No code changes. `DOCUMENTATION.md` brought up to date with the 26 Nov commits (up to merge `350304c`), and this
  changelog created.
- Docs sections updated: header, § 4 (changelog folder), § 8 (login redirects, preloader, wrong-PIN recording),
  § 10.5 + new § 10.11 date of birth, § 10.12 wrong-PIN alert, § 10.13 request limits, § 11.3 (`me/date-of-birth`,
  overtime web session, 429s), § 12 (`set-date-of-birth`, `PIN_FAILURES`), § 14 (My Page, login pages), § 15 (new
  components), § 16 (`dateOfBirth`, `PinFailure`, 48 migrations), § 17 (`actionLimit`, `pinFailures`,
  `signInPreloader`, `webEmployee`), § 19–22 (constants, diagnostics, troubleshooting, quirks).
- Mobile-app docs updated too — see `../checkin-native/changelog/CHANGELOG.md`.

**Code change (later the same day, committed in `7b8aec3` "doc updated", sakthi5): field workers switch Office / Field automatically on My Page**
- File: `components/EmployeeCheckIn.tsx` only. No API, schema or migration change.
- Before check-in, a FIELD employee's Office / Field toggle is picked from the browser location (inside the office
  radius → Office, outside → Field). Tapping the toggle overrides it. The office circle is always shown on their map.
- After check-in, a badge shows "Office mode" / "Field mode" from `GET /api/kiosk/status` → `segment.mode`, refreshed
  every 30 s. The switch is made by the existing server logic (`evaluateWorkSegment`, 3 pings in a row).
- Checked: `tsc` and `eslint` pass. Not yet tried in a browser with a real field employee.
- Docs: `DOCUMENTATION.md` § 10.9 (new "Field workers: automatic Office / Field"), § 15 (`EmployeeCheckIn.tsx` row).

## 2026-11-30

**Bug report:** field worker EMP035 checked in at the office but My Page showed "FIELD".

**What the data showed (read-only DB check):** the server switch worked — the session went FIELD → OFFICE (auto, 06:10
IST), then "Check in again" reopened it as FIELD, then back to OFFICE (auto) ~40 min later. Two real problems:
1. The header chip showed the profile work mode ("FIELD"), which never changes.
2. A resume (and a check-in where Field was selected) always started as FIELD even inside the office, then waited for
   3 pings in a row; pings came 5–9 min apart, so ~40 min.

**Fixes (`c00d7b3` "Field workers: show Office or Field based on location.", sakthi5, 12:47; docs `fe9206c`):**
- `app/my-page/page.tsx` — header chip shows the live segment (Office / Field) for a checked-in FIELD employee.
- `components/EmployeeCheckIn.tsx` — `router.refresh()` when the polled segment changes, so the header updates.
- `app/api/kiosk/scan/route.ts` — `fieldStartsAtOffice`: a FIELD check-in / resume inside the office radius starts
  its segment as OFFICE. `checkInMode` unchanged.
- Checked: eslint passes; no new `tsc` errors in these files. Not tried in a browser yet.
- Noticed: `tsc` reports many errors from a **stale Prisma client** (`meeting`, `home2Latitude`, `boundDeviceId`,
  `pinFailure` … missing) — newer schema than the generated client. Run `npx prisma generate` (stop the dev server
  first on Windows).
- Docs: `DOCUMENTATION.md` § 10.9.

**Other commits this day (manoj24499)**

| Time (IST) | Commit | Message |
|---|---|---|
| 11:52 | `8352a1f` | notification for leave cancelled |
| 12:56 | `5a8efe1` | Emp check-out after leaving the office area |

*`8352a1f` — leave-cancelled alert, "Resumed" tag, "Tracking stopped" warning*
- New column `TimeOffRequest.cancelledAt` — migration **`20261201000000_leave_cancelled_at`** (run `npx prisma migrate deploy`).
  Set by `PATCH /api/mobile/me/leave-requests/[id]` when an employee cancels.
- New admin notification **`LEAVE_CANCELLED`** "Approved leave cancelled" (amber "Leave cancelled" chip): an employee
  cancelled an **approved** leave in the last 7 days → "… The days are back in their balance, and they are expected to
  work." Dismiss key `leavecancel:<requestId>`. Leave cancelled before this change has no `cancelledAt` → no alert.
- Admin dashboard: indigo **"Resumed"** / "Resumed ×N" pill under the check-in time when the employee used "Check in
  again" today (counts `AttendancePause.isBreak` rows). Recent activity gets a similar badge.
- My Page: yellow **"Tracking stopped."** box on the check-in card with a **Restart** button, and the same item in the
  bell ("Restart tracking"). Reasons: location permission off, no location, server unreachable, or nothing sent for
  `TRACKING_STALE_MS` (4 min here; raised to 6 min on 1 Dec). Browser-only — admins see nothing new.
  New `lib/trackingHealth.ts`; `lib/locationTracker.ts` exports `subscribeTrackingHealth`, `getTrackingHealth`,
  `restartTrackingNow`.
- Bell dropdown: orange scrollbar + edge shadow (`.mp-scroll` in `app/my-page/mypage.css`).

*`5a8efe1` — OFFICE employees are checked out when they leave the office*
- OFFICE work mode: **3 reliable pings in a row outside the office → automatic CHECK-OUT** (method AUTO, time = first of
  the 3 pings) instead of warn-then-pause. Not done if a timed permission (PENDING or APPROVED) covers that moment.
  Push "You were checked out"; My Page shows a red notice; "Check in again" records the gap as a break.
  Code: `lib/autoCheckout.ts` `checkOutForLeavingOffice()`; `/api/kiosk/location` returns
  `{ tracking: false, reason: "LEFT_AREA" }`; event `AUTO_CHECKOUT` trigger `LEFT_AREA`.
- **Grace period outside the area 10 → 5 min** (`GRACE_PERIOD_MS`, `lib/pauseReplay.ts`) — push texts now say 5 minutes.
- **Kiosk scan accuracy tolerance 300 → 100 m** (`IMPRECISE_LOCATION_M`): readings rougher than 100 m that might be
  inside get the "could only locate you to within about N m…" 409. Stricter for laptops.
- `GET /api/mobile/me` adds `needsDateOfBirth`.
- ⚠ Mobile app: it does not know `reason: "LEFT_AREA"` — the employee only learns from the push.

## 2026-12-01

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 12:46 | `17a4bc1` | manoj24499 | birthday date added and multiple checkins |
| 18:24 | `aba4121` | sakthi5 | Add employee detail editing, web browser binding, and name/email normalisation |

*`17a4bc1` — night shifts after midnight, more reliable location (no birthday code despite the message)*
- Night shift (e.g. 22:00–06:30) checked out after midnight: until the shift ends, that session still counts as
  "today's" — "Check in again" reopens it, `GET /api/kiosk/status` shows it, the admin dashboard shows yesterday's
  check-in instead of "Not in yet". New `lib/activeSession.ts` `findClosedOvernightSession()`.
- My Page location at check-in/out: map's last reading (≤ 30 s old) → precise 8 s → rough 15 s (≤ 60 s old) → rough
  15 s (≤ 120 s old). New timeout text "Your device is taking too long to find your location. Wait a few seconds, then
  try again." New `lib/liveFix.ts` (`setLiveFix`, `getRecentFix`) shares the map's reading; tracking pings reuse it (≤ 45 s).
- "Tracking stopped" is less jumpy: `TRACKING_STALE_MS` 4 → **6 min**, new `TRACKING_PROBLEM_GRACE_MS` = **3 min**
  before a problem is shown (permission refused shows at once; hidden tab never flags).
- Not sure the mobile API routes use the overnight-session rule (only kiosk scan/status do).

*`aba4121` — edit employee details, one browser per employee, tidy names/emails*
- Admin employee page: **"Edit details"** (name, email; code and PIN unchanged) →
  `PATCH /api/admin/employees/[id]` action **`update-details`** (`name` 1–120, `email` ≤ 254, lowercased;
  409 "Email already in use." across all orgs; 400 "Nothing to update.").
- **Web browser binding** for the employee web login (mobile app unaffected):
  - The login page keeps a random id in localStorage **`checkin_browser_id`** and sends it as `browserId`.
  - Checked only after a correct PIN. First browser is registered (`User.boundBrowserId/Label/At`). Another browser
    is refused and stored as pending (`pendingBrowser*`); the employee sees "This account is registered to a
    different browser. Your admin has been told you tried to sign in here. Once they approve this browser, sign in again."
  - Admin: "Registered browser" card → **Approve** (`approve-browser`) / **Reset** (`reset-browser`). The old browser's
    session ends within ~30 s (`CACHE_MS`, checked in the NextAuth `jwt` callback).
  - New admin notification **`NEW_BROWSER`** "Web sign-in from a different browser" (pending in last 14 days; dismiss
    key `browser:<userId>:<minute>`).
  - Gaps: no id (localStorage blocked / old session) → let through; private window or cleared site data = new browser.
  - Migration **`20261202000000_browser_binding`** (6 columns on `User`). Code: `lib/browserBinding.ts`.
- **Names and emails tidied:** `lib/textFormat.ts` — `formatPersonName` ("mary-jane o'brien" → "Mary-Jane O'Brien"),
  `normalizeEmail` (trim + lowercase). Applied on create (single, bulk, admins), `update-details`, signup, and My
  Page display. Email lookups now ignore case (login, password reset, activation resend, duplicates).
- Script to fix existing rows: `npx tsx --env-file=.env scripts/normalize-names-emails.ts` (dry run) — add
  `--apply` to write. Lists emails it can't lowercase because another account already has that form.
- My Page labels changed to Title Case ("Check In", "Check Out", "Tracking On", "Sign Out", …) — not everywhere, so wording is mixed.

## 2026-12-02

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 18:28 | `42a4818` | sakthi5 | month calendar with day details, geofence-focused map, drop Activity tab |

- My Page tabs **Calendar / Activity / Requests → Calendar / Requests** (Activity list removed). Sidebar link
  "Calendar & Activity" → **"Calendar & Requests"**.
- Calendar: **‹ / ›** month buttons (back to the first attendance month, up to 12 months ahead), "Today" link,
  clickable days showing "09:05 – 18:10".
- New **Day Details** panel: badge (On Time / Late Xm / Half Day / Leave / Holiday / Weekend / Absent …), Check In,
  Check Out ("In Progress"), Late By, Total Worked / Worked So Far, **Where You Worked** (Office / Field / WFH bar, FIELD
  and HYBRID only), Sessions (when more than one). Leave Balances moved full width below.
- Bell: late-arrival item button "See History" → **"See This Day"** (opens that day).
- Live map opens framed on the office area (radius × 2.6, min 60 m); within 3 km shows you + the area.
- Employee login: non-PIN failures now say "Something went wrong on our side. Please try again in a moment."
- **Next.js 16.4.1 → 16.4.6** (security fix) and `eslint-config-next` 16.4.6. Run `npm install` after pulling.
  On this Windows PC, Smart App Control blocks the new SWC binary → a freshly started `next dev` fails (see § 21).
- Not committed (local only, 3 Dec): `components/mypage/MyPageSidebar.tsx` — the highlighted sidebar section now
  follows scrolling (section whose top passed 35 % of the screen).

## 2026-12-03

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 10:07 | `084c9d5` | manoj24499 | calander update (merged by `5dd0dfa`) |

The message says "calendar" but nothing is about the calendar:
- **Browser tab titles:** `app/layout.tsx` title template "%s | Inzivo" (default "Inzivo", was "Employee Check-In");
  26 pages got `export const metadata = { title: "…" }` (Dashboard, Employees, My Page, Kiosk, Sign in …). New pass-
  through layouts `app/login/employee/layout.tsx` ("Employee sign in") and `app/register/layout.tsx` ("Register").
- **Tab security relaxed** (`components/TabSecurity.tsx`): a tab without `sessionStorage.tab_auth` is now trusted if
  this browser had a signed-in tab in the last **12 h** (localStorage `tab_auth_at`, `TRUST_WINDOW_MS`, sliding).
  New tabs / duplicated tabs no longer sign you out. `tab_auth_at` is never cleared on sign-out (session cookie is).

**Docs update (this day):** `DOCUMENTATION.md` brought up to date with all commits from 30 Nov to 3 Dec (sections
listed at each item above: § 8, § 10.2, § 10.7, § 10.9, § 10.10, § 12, § 14, § 15, § 16, § 17, § 19, § 21, § 22).
Mobile app: no code changes; its docs note the `LEFT_AREA` stop reason — see `../checkin-native/changelog/CHANGELOG.md`.
