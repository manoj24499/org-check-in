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
*(Correction, 4 Dec: the phone app did have code changes on 1 Dec and 3 Dec; they were not in its folder yet when this
was written. See the phone app's changelog.)*

Later the same day:

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 16:04 | `9d1c69e` | sakthi5 | Docs updated for changelog and documentation (30 Nov to 3 Dec) — also carried the `MyPageSidebar.tsx` scroll change noted under 2 Dec |
| 18:13 | `2d4b096` | manoj24499 | dept and role added |

- **Department and role (job title) per employee.** Migration **`20261203000000_user_work_profile`** adds nullable
  `User.department` and `User.jobTitle` (TEXT). New `lib/workProfile.ts` → `cleanWorkField()` (trim, collapse spaces,
  capitalise all-lowercase words, 2–80 characters or null).
- First version let the **employee** fill them in (My Page `WorkProfilePrompt` popup, `POST /api/mobile/me/work-profile`)
  and the admin set them on the employee page, the Add Employee form and the bulk CSV. Both were narrowed on 4 Dec (below).

## 2026-12-04

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 11:57 | `4c75aad` | manoj24499 | localhost bypass added |
| 12:59 | `a39807a` | manoj24499 | added cancel buttons in the application |
| 13:06 | `508c681` | manoj24499 | now admon can only set the role and dept |
| 16:49 | `53bedb3` | manoj24499 | auto checkout duration changed to 20min |
| 16:56 | `315fb3c` | manoj24499 | removed the department role only applied |

**Role (job title): admin only, department dropped** (`508c681`, `315fb3c`)
- Employees can no longer enter it: `WorkProfilePrompt.tsx` and `POST /api/mobile/me/work-profile` were deleted.
- Department is gone from every screen and API (Add Employee form, bulk CSV, employee page, My Page, `GET /api/mobile/me`).
  The `User.department` column stays in the database, unused.
- Admin sets the role on the employee page (**Role** card, `EmployeeWorkProfileEditor.tsx`, Save / Clear →
  `PATCH /api/admin/employees/[id]` `{action: "set-work-profile", jobTitle}`; 400 "Enter a role of 2 to 80 characters."),
  in the Add Employee form, or in the bulk CSV's optional **Role** column (7th column, 80 characters at most).
- Shown under the employee's name on My Page and in the phone app (`jobTitle` in `GET /api/mobile/me`), read-only.

**Roles filled in for 30 employees (data change, no code).** On request, the job title of 30 employees of the Default
Organization was set from the role list the user supplied (Deepika Sunilkumar → Azure Data Engineer … Sam Daniel →
Junior Power BI / SSRS Developer). Only `User.jobTitle` was written, in one transaction, matched by employee code **and**
current name; names, departments and everything else were left as they were. Short names on the list were matched to
the full names in the app (e.g. "Himabindu" → Himabindu Marrapu EMP113, "Kalai Selven" → Kalaiselvan EMP138);
"Keerthana" is **EMP142** (confirmed by the user), not Keerthana F (EMP040).

**OFFICE auto check-out now waits 20 minutes** (`53bedb3`)
- Before: checked out as soon as 3 readings in a row were outside the office. Now: only after
  **`LEFT_OFFICE_CHECKOUT_AFTER_MS` = 20 min** continuously outside (`lib/autoCheckout.ts`). The time outside is counted
  back through recent precise pings (`continuousOutsideSince` in `app/api/kiosk/location/route.ts`); a gap wider than
  the streak gap ends the run. The check-out is still recorded at the moment they left.
- Meanwhile the usual 5-minute warning and pause apply. The warning for OFFICE employees now adds "After 20 minutes
  away you'll be checked out."; the push/attendance text says "away from the office area for 20 minutes".
- A permission (pending or approved) covering that time still prevents it.

**Kiosk "Check in again"** (`a39807a`, `app/kiosk/KioskClient.tsx`)
- When the employee checked out earlier today and may resume (`canResume` from `/api/kiosk/status`), the kiosk shows a
  **Check in again** button instead of Check in / Check out, the status reads "· Checked out", and a note explains that
  the time away is recorded as a break. Sends `action: "RESUME"` with photo and location, like a check-in.

**For the phone app** (`a39807a`)
- New **`GET /api/mobile/me/birthdays`**: next 5 birthdays in the organization (active employees with a date of birth),
  day and month only, `inDays`, `isYou`; 29 Feb falls on 28 Feb in other years.
- `GET /api/mobile/me/leave-requests` now includes `markedByAdmin` (leave the admin entered can't be cancelled from the phone).

**My Page check-in card stays in sync** (`4c75aad`, `components/EmployeeCheckIn.tsx`)
- While checked in (any work mode, not only FIELD) the status is re-read every 30 s and whenever the tab comes back into
  view, so an auto check-out, or a check-out from the kiosk or phone, shows up without a manual refresh.
- Pressing Check out on a page that was out of date no longer leaves it stuck: on the 409 "already checked out" answer
  the page updates and says "You were already checked out (the session ended earlier), so this page has been updated."

**Browser binding is skipped on a development server** (`4c75aad`, `lib/auth.ts`)
- When `NODE_ENV` is not `production` (`next dev`), employee sign-in sends no browser id, so testing on localhost against
  the same database no longer asks for browser approval or signs the live browser out. Production is unchanged
  (decided by `NODE_ENV`, not the Host header).

**Docs update (this day):** `DOCUMENTATION.md` updated for all of the above (§ 8, § 10.2, new § 10.14 Role, § 11.3,
§ 12, § 14, § 16, § 21, § 22). Phone app changes of 1, 3 and 4 Dec are in `../checkin-native/changelog/CHANGELOG.md`.

## 2026-12-05

| Time (IST) | Commit | Author | Message |
|---|---|---|---|
| 10:58 | `1367809` | manoj24499 | dark theme added for my page |
| 16:10 | `98bf609` | manoj24499 | my page UI changed |

Both are My Page look-and-feel only: no API, database or check-in rule changed.

**Dark theme for My Page** (`1367809`)
- New sidebar row **Light theme / Dark theme** (`components/mypage/MyPageThemeToggle.tsx`) switches My Page between
  light and dark with a half-second colour fade. The choice is saved in the browser (localStorage **`mp_theme`**);
  with nothing saved, My Page follows the computer's light/dark setting.
- `components/mypage/MyPageThemeScript.tsx` (in `app/my-page/layout.tsx`) sets `data-mp-theme` on `<html>` before the
  page paints, so dark-mode users don't see a white flash.
- Dark colours live in `app/my-page/mypage.css` under `html[data-mp-theme="dark"] .mp`. Hard-coded colours in My Page
  components were swapped for new CSS variables (`--mp-ink`, `--mp-solid`, `--mp-side`, `--mp-seg`, `--mp-scrim`,
  `--mp-warn-text`, …). Only My Page is affected: the admin side keeps its own theme.

**My Page redesign** (`98bf609`)
- **Header:** gradient initials avatar and gradient first name; notification bell moved into its own slot.
- **Check-in card:** rounder card with shadow; status pill; bigger timer. The day timeline is now taller: the shift
  window is shaded, hour ticks sit under the track, a **"Now 3:45 PM"** tag marks the current time, breaks are
  striped, and the shift-end line is labelled. The legend items are pills.
- **Live map:** new "you" marker and an office 🏢 marker; the status label has a live green dot.
- **Notifications:** now a **drawer that slides in from the right** (full height, up to 440 px wide) with a coloured
  header ("N new" / "All caught up"); icons use colour gradients by tone.
- **Cards:** summary tiles regrouped ("On Time", "Leave Used · This year"; Permissions / Overtime tiles with icons);
  casual leave colour changed to blue `#5b6bd6`.
- **Requests tab:** Pending / Approved / Declined tiles now **filter the list** ("Pending Requests · 3", **Show All**
  to reset); hover effects on cards and rows; thin orange scrollbar.
- **Calendar:** today's cell glows; **holidays get a themed tile** chosen from the holiday name (Christmas ❄,
  New Year ✦, Diwali 🪔, Republic/Independence/Gandhi 🇮🇳, Holi 🎨, Pongal/Onam/Vishu… 🌾, Eid/Ramzan… 🌙, otherwise 🎉),
  animated unless the computer asks for reduced motion.
- **Day Details:** Check In / Check Out stats got arrow icons and colours.
- **Request buttons** (Leave / Permission / Overtime) got icons; **Upcoming birthdays** got coloured avatars.
- `package-lock.json`: two unused `@emnapi` entries removed (no dependency versions changed).

**Docs update (7 Dec):** `DOCUMENTATION.md` § 14 (My Page), § 15.9 (new components), § 22 (quirks) and header.

## 2026-12-07

**Code change (not committed yet):** satellite view on the admin **Office location** page.
- `components/OfficeLocationMap.tsx` now has a top-right layer switch: **Street map** (default) or **Satellite + names**
  (Esri World Imagery with the place-names overlay, max zoom 19 — the same layers the live employees map uses). Helps
  place the pin on the right building.
- That one map is used by all three editors on the page, so it applies to the **office location**, the **WFH** home
  picker and the **Hybrid** home picker (`WfhLocationTable.tsx`). Clicking or dragging to set the pin works the same in
  both views. No CSP change needed (`server.arcgisonline.com` was already allowed in `next.config.ts`).
- Docs: `DOCUMENTATION.md` § 15 (OfficeLocationForm row).

## 2026-12-08

**Code change (not committed yet):** My Page dark theme fix on the check-in camera (`components/EmployeeCheckIn.tsx`).
- The **Retake** button and the top-left **"Camera Ready" / "Preparing Camera…"** label had a fixed white background,
  so in dark theme their (light) text was invisible. They now use the theme colours (`--mp-solid` / `--mp-side` with
  `--mp-text`): white with dark text in light theme, dark with light text in dark theme.

## 2026-12-10

- (uncommitted) — **Admin and employee web sign-ins no longer log each other out.** They shared one Auth.js cookie, so
  signing in to My Page replaced the admin sign-in in the same browser and the other way round (My Page then sent
  people to `/login/employee?expired=1`). My Page now has its own Auth.js instance and cookie
  (`authjs.employee-session-token`); employee sign-in/out goes through server actions. Employees signed in before
  this deploy must sign in once more; admin sessions are kept.
- Files: `lib/auth.config.ts`, `lib/auth.ts`, `lib/employeeSession.ts` (new), `middleware.ts`,
  `app/login/employee/page.tsx`, `components/TabSecurity.tsx`, `components/mypage/MyPageSidebar.tsx`,
  `lib/webEmployee.ts`, `app/my-page/layout.tsx`, `app/my-page/page.tsx`, `app/api/my-page/change-pin/route.ts`,
  `app/api/attendance/[id]/photo/route.ts`.
- Docs: `DOCUMENTATION.md` § 8.

## 2026-12-11

- (uncommitted) — **Overtime past midnight from My Page.** The overtime dialog always put the finish time on today, so
  picking 2:00 AM (after a 9:30–6:30 shift) was sent as 2 AM this morning and refused with "Estimated end time must be
  in the future." A finish time that has already passed today now means tomorrow, and the dialog shows "Finishes
  tomorrow: …" so the employee can see which day was understood. Server unchanged (it already stores an absolute time,
  and the reminder and auto check-out use it as is).
- Files: `components/mypage/RequestButtons.tsx`.
- Docs: `DOCUMENTATION.md` (My Page components table).
- (uncommitted) — **Meetings from My Page.** New "Meeting" request button (date, start time, end time, reason; an end time at or
  before the start means the next day, and the dialog shows the exact day and hours). `me/meetings` GET/POST and
  `me/meetings/[id]` DELETE now accept the web My Page sign-in (`requireEmployee`) as well as the phone app's.
  Rules unchanged: outside shift only, ≤ 12 h, ≤ 14 days ahead, no overlaps; pushes back the automatic check-out only
  when it starts within 30 min of the shift/overtime end.
- Files: `components/mypage/RequestButtons.tsx`, `app/api/mobile/me/meetings/route.ts`,
  `app/api/mobile/me/meetings/[id]/route.ts`.

## 2026-12-12

- (uncommitted) — **6 AM rule: work up to 6:00 AM counts on the previous day.**
  - An open check-in from yesterday stays active until 6:00 AM for every shift, not only shifts that cross
    midnight (`lib/activeSession.ts` `findActiveCheckIn`). A 9:30–6:30 employee doing overtime until 2 AM can
    now check out at 1 AM, where before they got "Check in before you can check out."
  - A new check-in before 6 AM while yesterday's session is still open is refused with "You're still checked
    in from yesterday. Check out first." Before, the open session was closed at its shift end and the overtime
    was lost.
  - Hours were already counted on the check-in's day.
- (uncommitted) — **Meetings need admin approval, then count as worked hours.**
  - `Meeting.status` (PENDING / APPROVED / REJECTED), `reviewedAt` and `reviewedByName` added. Existing
    meetings become PENDING.
  - `/admin/meetings` has Approve / Decline (`PATCH /api/admin/meetings/[id]`, which pushes the result to the
    employee). The admin bell shows meetings waiting for approval.
  - An approved meeting's time is added to its work day: the IST start date, or the day before if it starts
    before 6:00 AM (`lib/meetings.ts` `workDayKey`). No check-in is needed. Time already inside a check-in
    session is not counted twice (`meetingCreditMs`, `loadMeetingCredits`).
  - Shown in My Page (weekly bars, last-7-days hours, the calendar's Day Details "Approved Meetings"), in the
    admin employee calendar, and in the attendance CSV as `MEETING` rows. Worked (min) is the added time;
    Method says which day it counts on.
  - My Page form: the date picked is the work day. A start time between 12 AM and 6 AM means that night, after
    midnight. Meetings can be added up to 7 days back (was 12 hours).
  - The employee can cancel a meeting while it is pending, or an approved one that has not finished. Declined
    meetings no longer delay the automatic check-out or block overlaps.
- `GET me/meetings`:
  - takes an optional `?days=N` (1–400, up to 500 meetings) so the phone app's History can look further back
  - each approved meeting now carries `creditMs`, the time it adds to its work day
- Migration: `20261212000000_meeting_approval` (run `npx prisma migrate deploy`).
- Files:
  - `prisma/schema.prisma`, `lib/meetings.ts`, `lib/activeSession.ts`, `lib/autoCheckout.ts`,
    `lib/adminNotifications.ts`
  - `app/api/kiosk/scan/route.ts`, `app/api/mobile/me/meetings/route.ts`,
    `app/api/mobile/me/meetings/[id]/route.ts`, `app/api/admin/meetings/[id]/route.ts` (new),
    `app/api/admin/attendance/export/route.ts`
  - `app/admin/meetings/page.tsx`, `components/admin/MeetingReviewButtons.tsx` (new),
    `app/admin/employees/[id]/page.tsx`, `components/AttendanceCalendar.tsx`
  - `app/my-page/page.tsx`, `components/mypage/MyPageTabs.tsx`, `components/mypage/RequestButtons.tsx`
- Docs: `DOCUMENTATION.md` (attendance rules, meetings rows, API limits).
- (uncommitted) — **Hybrid "Switch" on My Page (web).**
  - A checked-in HYBRID employee now has a box on the check-in card showing where they are: Working at the
    Office, Working from Home, or Travelling to … (minutes so far).
  - At the Office or Home: **Switch to Home / Switch to Office** (tap just before leaving; starts travel time,
    which isn't counted as work).
  - While travelling: **I've arrived**, and after 45 minutes **Still travelling**. Arrival is also detected
    automatically from the page's location updates while it is open.
  - `POST/GET /api/mobile/me/work-segment` now accepts the web My Page sign-in as well as the phone app's.
- Files: `components/EmployeeCheckIn.tsx`, `app/api/mobile/me/work-segment/route.ts`.
- Docs: `DOCUMENTATION.md` (§ API mobile routes, `/my-page` row).

## 2026-12-14

- **Manual entries past midnight.** Admin "Add manual entry" and the employee's manual-entry request
  rejected a night shift such as 4:30 PM → 1:00 AM with "Check-out must be after check-in". Now a check-out
  earlier than the check-in and before 6:00 AM is taken as the next morning, and the day stays the chosen
  date (the 6 AM rule). Files: `lib/manualEntry.ts`, `components/ManualEntryButton.tsx`,
  `components/mypage/RequestButtons.tsx`. No migration.
- **Edit time past midnight.** On the admin employee calendar, editing a check-out to a time after
  midnight (e.g. 1:00 AM for a 4:30 PM shift) was refused with "Only the time can be changed, not the day".
  `PATCH /api/admin/attendance/[id]` now takes `{ time: "HH:mm" }` (IST) and places it on the record's own
  work day (`dayKey`); a check-out before 6:00 AM that is not after the check-in is the next morning. The
  pair is now looked up by `dayKey`, not by calendar date. The edit box also shows the IST time regardless
  of the browser's timezone. Files: `app/api/admin/attendance/[id]/route.ts`, `components/AttendanceCalendar.tsx`,
  `lib/istTime.ts` (new `istHHmmOrNull`).
- **Calendar hours as hours and minutes.** The attendance calendar's day badge showed "8.84 hrs", which read
  like 8 h 84 m. It now shows "8h 50m", and the month's "Total hours" card shows e.g. "176h 30m" (smaller text
  for long values). File: `components/AttendanceCalendar.tsx`.
- **Home page buttons.** The home page had "Check in / out" (the shared kiosk) and "Admin login", which
  opened a picker that also offered Employee. Now it has "Employee login" (`/login/employee`) and
  "Admin login" (`/login/admin`). Employees check in and out from My Page; a shared office kiosk keeps
  working from its own bookmark (`/kiosk/<org-slug>`, Admin → Kiosk devices). `/kiosk` and `/login` still
  work. Copy updated to match. Files: `app/page.tsx`, `DOCUMENTATION.md`.
- **Home page overlap.** The feature chips under the buttons overlapped the Step cards on laptop screens,
  because the page was locked to the window height. The page now grows when it needs to, the description is
  back to two lines, and there is a small gap above the steps. File: `app/page.tsx`.
- **Create organization link back on the admin sign-in.** After the home page's "Admin login" started going
  straight to `/login/admin`, the "New organization? Register here" link (only on the `/login` picker) was no
  longer reachable from the home page. `/login/admin` now shows "Don't have a workspace yet? Get started"
  (→ `/plans` → `/register`). File: `app/login/admin/page.tsx`.

## 2026-12-16

- **"I'm back": end a permission early.** An approved permission (e.g. 3:00 – 5:00) kept work paused until its
  end time even if the employee was back at 4:30. Now, while it runs, My Page's check-in card shows "On permission
  until 5:00 PM" with an **I'm back** button (the phone app has the same on Home). It ends the pause at that moment
  once the employee is inside their work area (same area as the automatic resume; FIELD and HYBRID-in-transit need
  no check). Admin → Permissions and My Page requests show "Back early at 4:30 PM"; "On permission now" drops it.
  After ending, the permission no longer excuses leaving the office.
  - New `POST /api/mobile/me/timed-permission/[id]/end`; `GET /api/kiosk/status` adds `permissionPause`
    (signed-in callers); `GET me/timed-permission` adds `endedEarlyAt`.
  - `resolveSessionTarget` / `resolveHybridCurrentTarget` moved from `app/api/kiosk/location/route.ts` to the new
    `lib/sessionTarget.ts` (unchanged) so both routes share them.
  - `AttendanceEvent` kind `PERMISSION_ENDED_BY_EMPLOYEE`, actor `EMPLOYEE` (both plain strings, no migration).
  - Files: `app/api/mobile/me/timed-permission/[id]/end/route.ts`, `app/api/mobile/me/timed-permission/route.ts`,
    `app/api/kiosk/location/route.ts`, `app/api/kiosk/status/route.ts`, `lib/sessionTarget.ts`,
    `lib/attendanceEvents.ts`, `components/EmployeeCheckIn.tsx`, `app/admin/permissions/page.tsx`,
    `components/PermissionsWorkspace.tsx`, `app/my-page/page.tsx`, `DOCUMENTATION.md` (§10.2, API table).
- **"I'm back" after the permission's end too.** Work restarts by itself from location pings after a permission
  ends, but a laptop with My Page closed sends none, so the pause stayed open until the page was opened again.
  Now the button stays after the end time until work has started again: tapped within **15 minutes** of the end it
  counts from the end time, later it counts from the tap. Not offered for a permission that ran through the shift
  end. Rules in the new `lib/permissionEnd.ts`; `GET /api/kiosk/status`'s `permissionPause` adds `ended` and
  `graceUntil`. The event kind is `PERMISSION_ENDED_BY_EMPLOYEE` (renamed before release from `…_EARLY`).
  Files: `lib/permissionEnd.ts`, `app/api/mobile/me/timed-permission/[id]/end/route.ts`,
  `app/api/kiosk/status/route.ts`, `components/EmployeeCheckIn.tsx`, `DOCUMENTATION.md`.
- **Every permission pauses work; day breakdown everywhere; manual permission.**
  - **Rule:** a permission the employee asks for pauses work during its window whatever the admin decides (pending,
    approved or declined). The decision is the record; a mistake is fixed with a manual entry. Cancel works until
    the start, whatever the decision. This also removes the late-approval problem (a same-day approval after the
    window used to pause until the next location update, not the permission's end).
    Files: `app/api/kiosk/location/route.ts` (no approval filter; closes an open away pause at the start),
    `app/api/kiosk/status/route.ts`, `app/api/mobile/me/timed-permission/route.ts` (+ `pauseOpen`),
    `[id]/route.ts` (cancel), `[id]/end/route.ts`, `app/my-page/page.tsx`, `components/mypage/RequestButtons.tsx`,
    `lib/adminNotifications.ts`.
  - **Overlapping pauses counted once:** new `pausedMsWithin` in `lib/attendanceHours.ts` (merges and clips), used by
    `computeWorkedMs`, `computeSegmentSplit`, the partner API's pause minutes and My Page's live timer. Before, an away
    pause and a permission over the same minutes were both subtracted.
  - **Day breakdown:** Worked / Permission / Away / Meetings / Overtime / Leave shown separately, with permission times
    and decisions and overtime details, on the admin employee page and dashboard calendar tab
    (`components/AttendanceCalendar.tsx`, `components/DashboardWorkspace.tsx`, `app/admin/employees/[id]/page.tsx`,
    `app/api/admin/employees/[id]/attendance/route.ts`), My Page Day Details (`components/mypage/MyPageTabs.tsx`,
    `app/my-page/page.tsx`) and the phone (new `GET /api/mobile/me/day-breakdown`; `me/attendance` pauses gain
    `reason`). Data from the new `lib/dayBreakdown.ts`.
  - **Manual permission:** Add manual entry → "Whole day" (optional permission inside it) or "Permission only" (for a
    day that already has attendance). `lib/manualEntry.ts` (`resolveManualPermissionWindow`, `addManualPermission`;
    the "day already has a check-in" message now points to the pencil edit or Permission only),
    `app/api/admin/employees/[id]/manual-entry/route.ts`, `components/ManualEntryButton.tsx`.
- **Status pauses carry a reason.** `GET /api/kiosk/status` `pauses[]` now include `reason` ("permission" /
  "break" / "geofence"), so the phone's Home can show outside time and permission time apart.
  File: `app/api/kiosk/status/route.ts`.
- **Permissions that never paused are paused afterwards.** A permission with no location update during it (app
  closed, sharing off, or still pending before the 16 Dec rule) had no pause, so its time counted as worked and the
  day showed "Permission 0h · Not started" (e.g. 14 Dec, 8–10 PM, approved next day). New
  `lib/permissionBackfill.ts` adds a closed pause over the part inside the session; it runs at check-out
  (`app/api/kiosk/scan/route.ts`, `lib/autoCheckout.ts`), on the admin's decision
  (`app/api/admin/timed-permissions/[id]/route.ts`) and before a day is shown (`app/api/kiosk/status/route.ts`,
  `app/my-page/page.tsx`, `app/admin/employees/[id]/page.tsx`, `app/api/admin/employees/[id]/attendance/route.ts`,
  `app/api/mobile/me/attendance/route.ts`). Logged as `PERMISSION_PAUSE_ADDED`. One-off for everyone's past days:
  `scripts/backfill-permission-pauses.ts` (dry run by default, `--apply`).
  The "Not started" label now says "Not started yet", "Not paused yet" or "Outside work time" (`notPaused` on
  `DayPermission`; `components/AttendanceCalendar.tsx`, `components/mypage/MyPageTabs.tsx`).
- **Renamed Inzivo → Trawos** ("Track Work Status", trawos.com) across the web app: browser titles and app name
  (`app/layout.tsx`, new description), home/login/admin/My Page headers, preloaders, admin tour, kiosk text, push
  text, payment descriptions, Excel export creator, map User-Agents, email subjects and bodies, design-system docs
  and tokens (`--inzivo-*` → `--trawos-*`, used only inside `design-system/`), DOCUMENTATION. Left as they are on
  purpose: the `reports/` PDF file names, the `inzivo-website` marketing-site folder name, past changelog entries.
  Still to do by hand: the logo is the "Z" of Inzivo, and `lib/emailAssets/hero-*.jpg` show "Inzivo" in the
  picture; the domain (DNS, Vercel, `NEXTAUTH_URL`, `EMAIL_FROM`) is deployment settings, not code.
- **New logo: the Trawos "Slant T"** (top bar + orange stem leaning under it), replacing the Inzivo "Z-gate" in the
  same 16–88 box. `components/Logo.tsx` (static and animated; the bottom bar is gone), `components/AdminPreloader.tsx`,
  `components/EmployeePreloader.tsx`, `app/icon.svg`, `app/favicon.ico` (was still the default Vercel triangle; now
  the T on a dark rounded tile, 16/32/48/256 px), `design-system/logo.svg`, `design-system/components/reference.html`,
  `design-system/BRAND.md`, README, DOCUMENTATION. Email headers `lib/emailAssets/hero-activation.jpg` and
  `hero-reset.jpg`: the orange tile now holds the T and the word reads "Trawos".

## 2026-12-17

- **New Trawos logo**, replacing the "Slant T" of 16 Dec: the T is two pairs of parallel tracks meeting in one stem,
  and the "o" is a circle split in two. The logo now spells the name, so the typed "Trawos" beside it is gone.
  `components/Logo.tsx` (`Wordmark` = full logo, `Logo` = the T alone, solid at 32px and below; build-in is now
  `logo-draw` in `app/globals.css`), new `components/logoPaths.ts` (outlines), `app/page.tsx`, `components/AuthShell.tsx`,
  `components/AuthSplit.tsx`, `components/AdminShell.tsx` (letters fade out when the sidebar collapses),
  `components/mypage/MyPageSidebar.tsx`, `app/my-page/mypage.css`, both preloaders and their CSS, `app/icon.svg`,
  `app/favicon.ico`, email headers (`lib/emailAssets/hero-*.jpg` and `lib/emailAssets.ts`), `design-system/` (new
  `wordmark.svg`). Master files: `../trawos-logo/`. The same logo is in the phone app and the marketing site.
- Docs: `DOCUMENTATION.md` (components table, design-system files), `design-system/BRAND.md`.
- **Home page visual redesign (trawos.com).** Same text, same sections, same two links (`/login/employee`,
  `/login/admin`); only the look changed. Hairline page frame and header, large Inter Tight headline ("Check out."
  muted, "That's it." in orange with a drawn underline), mono labels (Geist Mono), dark Employee login button with an
  orange arrow tile, outline Admin login, feature row split by hairlines instead of pills. The kiosk picture is now one
  dark check-in panel (scanner arc, PIN dots, the three checks as a list, result) instead of a card with floating
  chips. The three steps are one timeline with an animated orange track (vertical on phones). New CSS: `.lp-dots`,
  `.lp-underline`, `.lp-spin`, `.lp-viewfinder`, `.lp-track` (all off under reduced motion); existing `lp-*` kept.
  Files: `app/page.tsx`, `app/globals.css`. Checked from a static render at 1366×768 and 375×812.

## 2026-12-30

- **"Count as worked" for wrong away time.** On the employee page's calendar, each away ("Geofence") entry under
  Paused time has a "Count as worked" button once the day has a check-out. It shows the worked time before and after,
  needs a reason, and removes that pause. For cases like a hybrid employee working from home while the saved home
  location was an old address. Not for permissions or breaks. Logged as `PAUSE_COUNTED_AS_WORKED` (admin, reason, the
  pause's times) in the same transaction, so hours never change without a record.
  Files: new `app/api/admin/attendance/[id]/pauses/[pauseId]/route.ts` (DELETE), `components/AttendanceCalendar.tsx`,
  `app/admin/employees/[id]/page.tsx` (sends the pause id), `lib/attendanceEvents.ts`. No migration.
- Docs: `DOCUMENTATION.md` (admin API table).
