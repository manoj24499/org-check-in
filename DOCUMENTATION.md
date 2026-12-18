# Trawos Check-In — Backend & Admin Web (org-check-in) — Full Documentation

> Purpose of this file: anyone opening this folder should know **what this project does, what it is built with,
> how every part works, and where to look when something breaks**.
>
> Last updated: 7 Dec 2026 (covers commits up to `98bf609`, 5 Dec 2026 — My Page dark theme and redesign — and the 4 Dec job-title data load). Companion mobile app docs: [`../checkin-native/DOCUMENTATION.md`](../checkin-native/DOCUMENTATION.md).
> **What changed and when:** see [`changelog/CHANGELOG.md`](changelog/CHANGELOG.md) — one file, a section per date (newest at the bottom), with the commits and the sections updated here.
> Read [§ 1](#1-note-on-older-docs) first.

---

## Table of contents

1. [Note on older docs](#1-note-on-older-docs)
2. [What this project is](#2-what-this-project-is)
3. [Tech stack](#3-tech-stack)
4. [Folder structure](#4-folder-structure)
5. [Setup, running, deploying](#5-setup-running-deploying)
6. [Environment variables](#6-environment-variables)
7. [Background jobs (cron + startup interval)](#7-background-jobs-cron--startup-interval)
8. [Authentication (5 different mechanisms)](#8-authentication-5-different-mechanisms)
9. [Multi-tenancy (organizations)](#9-multi-tenancy-organizations)
10. [Core business logic](#10-core-business-logic)
11. [API reference — kiosk & mobile](#11-api-reference--kiosk--mobile)
12. [API reference — admin](#12-api-reference--admin)
13. [API reference — signup, billing, partner, misc](#13-api-reference--signup-billing-partner-misc)
14. [Web pages](#14-web-pages)
15. [Components](#15-components)
16. [Database (Prisma schema)](#16-database-prisma-schema)
17. [lib/ reference](#17-lib-reference)
18. [External services](#18-external-services)
19. [Important constants](#19-important-constants)
20. [Logging & diagnostics tables](#20-logging--diagnostics-tables)
21. [Troubleshooting — where to find the issue](#21-troubleshooting--where-to-find-the-issue)
22. [Known quirks / gaps](#22-known-quirks--gaps)

---

## 1. Note on older docs

| File | Status |
|---|---|
| `README.md` | Good for basic setup & multi-tenancy, but **outdated**: says "five small mobile routes" (now ~30), says rate-limiter is in-memory (now Postgres-backed), mobile app path is old (`D:\projects\Native\checkin-app` → now `..\checkin-native`), and refers to `.env.example` which **does not exist** in this folder. |
| `HYBRID_API_CONTRACT.md` | Current. Exact contract for the HYBRID work mode (enums, segment shape, scan/status/location/work-segment fields, push payloads). Read it when touching Hybrid. |
| `design-system/` | Brand rules and tokens — summarised in [§ 17b](#17b-design-system-design-system). |
| `reports/` | Business documents — listed in [§ 17c](#17c-reports-reports--business-documents-not-used-by-code). Not used by the code. |
| `Claude outputs/` | Screenshots from earlier AI sessions. Not used by the code. |
| `eas.json` | Leftover Expo config — not used by this Next.js project. |
| `.dev-server.log` | Old dev server output (Prisma query logs). |

---

## 2. What this project is

**Trawos** — a multi-tenant employee attendance system. This one Next.js project is **both**:

1. **The backend API** for:
   - the **mobile app** (`../checkin-native`, Expo) — `/api/mobile/**` + `/api/kiosk/**`
   - the **web kiosk** (shared tablet at office) — `/kiosk/<orgCode>` + `/api/kiosk/**`
   - **partners/integrations** (payroll/HR systems) — `/api/v1/**` with API keys
   - a **cron caller** — `/api/cron/tracking-watch`
2. **The admin web dashboard** (`/admin/**`) — employees, live map, attendance, leave, shifts, field workers, settings.
3. **Employee web "My Page"** (`/my-page`) — own attendance.
4. **Signup / billing / activation** pages (`/register`, `/plans`, `/activate`, …).

Main features: PIN + selfie + geofence check-in, face verification (external service), live location tracking with
auto-pause outside the work area, auto check-out, offline check-ins, work modes OFFICE / WFH / FIELD / HYBRID,
field worker routes/visits/assigned places/reimbursement, leave/permissions/overtime/meetings/manual entries,
shifts & lateness, push notifications, email (activation, reset, trial), CSV/Excel exports, partner API.

---

## 3. Tech stack

| Area | Technology |
|---|---|
| Framework | **Next.js 16.4.6** (security update from 16.4.1 on 2 Dec; App Router) + **React 19.2** + TypeScript |
| Styling | Tailwind CSS 4, `lucide-react` icons, `react-confetti` |
| Database | **PostgreSQL** (Supabase pooler per code comments) via **Prisma 7.9** + `@prisma/adapter-pg` + `pg` |
| Auth (web) | **NextAuth v5 beta** (Credentials providers `admin-login`, `employee-login`), JWT sessions |
| Auth (mobile) | **jose** HS256 JWTs (`lib/mobileAuth.ts`) |
| Passwords/PINs | `bcrypt` (native, PIN scan) + `bcryptjs`, HMAC `pinLookupHash` |
| Validation | **zod 4** |
| Images | **sharp** (resize to 640 px JPEG q75) |
| Maps (web) | **Leaflet** + `react-leaflet`, OpenStreetMap tiles, ArcGIS satellite |
| Excel | **exceljs** |
| Push | **expo-server-sdk** (Expo push → FCM) |
| Email | **Resend** HTTP API (no SDK) |
| Face verification | External Python/InsightFace service (`FACE_VERIFY_URL`, over Tailscale) |
| Routing / geocoding | openrouteservice (`ORS_API_KEY`), Nominatim, Overpass |
| Hosting | Vercel (`@vercel/functions`, `VERCEL_ENV`) — see quirk about the startup interval in § 7 |
| Lint | ESLint 9 + `eslint-config-next` |

---

## 4. Folder structure

```
org-check-in/
├─ app/
│  ├─ api/
│  │  ├─ kiosk/         scan, status, location, office-location   (used by kiosk AND mobile app)
│  │  ├─ mobile/        login, refresh, logout, PIN flows, me/**, field-visits, support, holidays
│  │  ├─ admin/         all admin dashboard APIs
│  │  ├─ v1/            partner API (API key)
│  │  ├─ cron/          tracking-watch (every ~5 min)
│  │  ├─ activate, register, signup, plan-change, password-reset, billing/webhook, my-page, attendance, health, loadtest
│  ├─ admin/            admin pages
│  ├─ kiosk/            web kiosk (KioskClient.tsx) + status page
│  ├─ my-page/          employee web page
│  ├─ login, signin, auth/continue, activate, forgot-password, reset-password, register, plans, signup/dev-pay
│  ├─ layout.tsx, page.tsx, error.tsx, global-error.tsx, globals.css
├─ components/          React components for admin/kiosk/my-page (see § 15)
├─ lib/                 ALL business logic & helpers (see § 17)
│  ├─ billing/          plans, quote, gateway, fake adapter, provision, plan change, cleanup
│  └─ partnerApi/       API keys, auth, responses, attendance records
├─ prisma/              schema.prisma, migrations/, seed.ts
├─ scripts/             find-face-duplicate.mjs, fix-overnight-checkout-daykeys.sql, normalize-names-emails.ts, set-seed-admin-password.cjs
├─ types/next-auth.d.ts Session/JWT type extensions
├─ middleware.ts        Redirects non-admins from /admin, non-employees from /my-page
├─ instrumentation.ts   Boot env check + daily cleanup interval
├─ next.config.ts       Security headers (CSP etc.), bcrypt external
├─ prisma.config.ts     Prisma 7 config (DATABASE_URL, seed command)
├─ HYBRID_API_CONTRACT.md, README.md, design-system/, reports/
├─ changelog/CHANGELOG.md  All changes in one file, a section per date (newest at the bottom) — check it first when something "suddenly" broke
├─ .claude/launch.json  Claude Code preview config only: runs `npm run dev` on port 3000 (name "checkin-app-dev")
└─ Claude outputs/      11 PNG screenshots of marketing/landing-page previews (preview-desktop-*.png, preview-features-*.png,
                        preview-geofence-map.png, fixed-who-its-for.png …). Saved by Claude Code sessions. Not used by the app;
                        both folders are committed to git and are safe to ignore when debugging
```

---

## 5. Setup, running, deploying

### Prerequisites
- Node.js 20+
- PostgreSQL database (Supabase / Neon / Railway)
- Optional for full features: face-verify service, Resend account, openrouteservice key

### Local setup
```powershell
cd C:\checkin-web-native-backend\org-check-in
```
```powershell
npm install
```
(`postinstall` runs `prisma generate`.) Create `.env` with the variables in § 6 (there is **no `.env.example`** — copy key names from § 6).

```powershell
npx prisma migrate deploy
```
```powershell
npx prisma db seed
```
(Seed = **local dev only**: creates org `default` + first admin from `SEED_ADMIN_*`; it prints the admin password to the console. Never run on production.)

```powershell
npm run dev
```
- Landing http://localhost:3000 · Register `/register` · Admin login `/login` · Kiosk `/kiosk` or `/kiosk/<orgCode>` · My Page `/my-page`

### Scripts (`package.json`)
| Script | Does |
|---|---|
| `dev` | `next dev` |
| `build` | `prisma generate && next build` |
| `start` | `next start` |
| `lint` | `eslint` |
| `postinstall` | `prisma generate` |

### Changing the database schema
```powershell
npx prisma migrate dev --name short-description
```
Commit the new folder under `prisma/migrations/`. On production: `npx prisma migrate deploy` with the production `DATABASE_URL`.

### Using with the mobile app locally
The phone must reach this server: use your PC LAN IP (`http://192.168.x.x:3000`) or an **ngrok** tunnel, and put it in
the mobile app's `.env` (`EXPO_PUBLIC_API_URL`). Production backend is hosted on Vercel.

### Deploy (Vercel)
1. Set all env variables in Vercel project settings (`NEXTAUTH_URL` = production URL).
2. Run migrations against the production DB.
3. **Set up an external scheduler** to call `/api/cron/tracking-watch` every ~5 min with header `x-cron-secret` (see § 7) — there is no `vercel.json` cron in this repo.

---

## 6. Environment variables

> Values are secret — never commit `.env`. Only names are listed here.

| Variable | Required? | Purpose | Used in |
|---|---|---|---|
| `DATABASE_URL` | **Yes (boot fails without it)** | Postgres connection | `lib/prisma.ts`, `prisma.config.ts`, seed, scripts |
| `MOBILE_JWT_SECRET` | **Yes (boot fails without it)** | Signs mobile access/refresh tokens + PIN-reset tokens | `lib/mobileAuth.ts`, `lib/pinReset.ts` |
| `AUTH_SECRET` | Yes | NextAuth web session secret (read by next-auth internally) | next-auth |
| `NEXTAUTH_URL` | Yes | App base URL (email links, NextAuth) | `lib/appUrl.ts` |
| `PIN_LOOKUP_SECRET` | Strongly recommended (≥16 chars) | HMAC for fast PIN lookup/uniqueness. Missing → slow bcrypt scan (8 s budget) | `lib/credentials.ts` |
| `DB_POOL_MAX` | Optional (default 5) | Pool size per process (Supabase session pooler allows 15 total) | `lib/prisma.ts` |
| `DATABASE_POOL_URL` | Optional, recommended in production | Supabase **transaction-mode** pooler URL (port 6543). Used by the app at runtime instead of `DATABASE_URL`, so the 15-client session limit stops mattering. Migrations & scripts still use `DATABASE_URL` | `lib/prisma.ts` |
| `TRUSTED_PROXY_HOPS` | Optional (default 1) | Client IP parsing for rate limits | `lib/rateLimit.ts` |
| `RESEND_API_KEY`, `EMAIL_FROM` | For email | Resend email sending. Missing → prod throws, dev logs email to console | `lib/email.ts` |
| `FACE_VERIFY_URL` | For face check | Face service base URL | `lib/faceVerify.ts` |
| `FACE_VERIFY_TIMEOUT_MS` | Optional (10000) | Face call timeout | `lib/faceVerify.ts` |
| `FACE_VERIFY_API_KEY` | For face delete | `x-api-key` for deleting enrollments | `lib/faceVerify.ts` |
| `ORS_API_KEY` | For roads routing | openrouteservice directions/matrix/geocode | `lib/routing.ts`, `lib/placeSearch.ts` |
| `ROUTE_PREFERENCE` | Optional | `shortest` (default) / `recommended` / `fastest` | `lib/routing.ts` |
| `CRON_SECRET` | For cron | Auth header for `/api/cron/tracking-watch`. Missing → every call 401 | cron route |
| `MARKETING_SITE_URL` | Optional (default localhost:3001) | CORS origin + marketing links | `lib/cors.ts`, `lib/marketingSiteUrl.ts` |
| `BILLING_PROVIDER` | Optional (default `fake`) | Payment gateway. **`fake` throws in production** | `lib/billing/gateway.ts` |
| `FAKE_WEBHOOK_SECRET` | Dev billing | HMAC for fake webhooks | `lib/billing/adapters/fake.ts` |
| `LOADTEST_SECRET`, `LOADTEST_MAX_INFLIGHT` | Optional | Enables `/api/loadtest/*` probes (≥16 chars) | `lib/loadtestGuard.ts` |
| `SEED_ADMIN_EMAIL/PASSWORD/NAME` | Seed only | First admin for `db seed` | `prisma/seed.ts` |
| `NODE_ENV`, `VERCEL_ENV`, `NEXT_RUNTIME` | Set by platform | Production detection, dev logging | various |

Current local `.env` contains: DATABASE_URL, AUTH_SECRET, MOBILE_JWT_SECRET, NEXTAUTH_URL, BILLING_PROVIDER,
FAKE_WEBHOOK_SECRET, MARKETING_SITE_URL, SEED_ADMIN_*, FACE_VERIFY_*, RESEND_API_KEY, EMAIL_FROM, CRON_SECRET, ORS_API_KEY.
**Not set locally:** `PIN_LOOKUP_SECRET`, `DB_POOL_MAX`, `TRUSTED_PROXY_HOPS`, `ROUTE_PREFERENCE`, `LOADTEST_*`.

---

## 7. Background jobs (cron + startup interval)

### A. Cron endpoint — `app/api/cron/tracking-watch/route.ts` (call every ~5 min)
Header `x-cron-secret: <CRON_SECRET>`. Runs in order:
1. **Silent workers** (`lib/trackingWatch.ts`): FIELD check-ins + all HYBRID sessions with no ping for ≥ 10 min
   (re-alert every 30 min, give up after 6 h) → push "Location sharing has stopped", sets `trackingAlertSentAt`.
2. **Auto check-out** (`lib/autoCheckout.ts`): target = overtime end or shift end (+ meetings). Target + 10 min → warning push;
   warning + 5 min → AUTO CHECK_OUT recorded **at the target time**, closes pauses/segments/overtime, estimates end odometer.
3. **Shift start reminders** (`lib/shiftReminders.ts`): push 10 min before shift; "Time to check in" 5–60 min after start.
4. **Trial watch** (`lib/trialWatch.ts`): trial reminder / trial-ended emails; suspends expired trial orgs.

Returns `{ silent, alerted, autoCheckout{checked,warned,checkedOut}, shiftReminders, trials }`.
⚠ If step 1–3 throws, later steps don't run that cycle (bare 500).
⚠ **No scheduler is configured in this repo.** If nobody calls this URL, there are no auto check-outs, reminders or trial emails.

### B. Startup interval — `instrumentation.ts`
On server boot: checks `DATABASE_URL` + `MOBILE_JWT_SECRET` (throws if missing). Then once at start and every 24 h:
- `runDeactivatedEmployeeCleanup` — hard-deletes employees deactivated ≥ 7 days ago (CSV archive kept, face enrollment deleted)
- `pruneExpiredRefreshTokens` — refresh tokens 7 days past expiry
- `pruneBillingRecords` — old checkouts/tokens (30 d), payment events (180 d)

⚠ The comment assumes a **long-running Node process**. On Vercel serverless, this only runs when an instance boots —
cleanup timing is not guaranteed.

### C. Done inside requests
- **Photo retention (45 days)**: `expireOldPhotos()` runs inside every `/api/kiosk/scan` call (no separate cron).
- **Stale check-in closing**: on CHECK_IN, earlier-day sessions without check-out are auto-closed at that day's shift end.
- **Admin notifications** are **computed live** on page load (`lib/adminNotifications.ts`), not sent/stored.

---

## 8. Authentication (5 different mechanisms)

| Who | Mechanism | Where |
|---|---|---|
| **Admin (web)** | NextAuth Credentials `admin-login` (email + password, bcryptjs), JWT in the default cookie `authjs.session-token` (`__Secure-` on HTTPS). `auth()` / `signIn` / `signOut` / `handlers` from `lib/auth.ts`, served at `/api/auth` | `lib/auth.ts`, `lib/auth.config.ts` (`authConfig`), `lib/requireAdmin.ts` |
| **Employee (web My Page)** | NextAuth Credentials `employee-login` (org code + employee code + PIN), a **second Auth.js instance** with its **own cookie `authjs.employee-session-token`** (since 10 Dec). `employeeAuth()` from `lib/auth.ts`; sign-in/out only through the server actions in `lib/employeeSession.ts` (`signInEmployee`, `signOutEmployee`), never `next-auth/react`. The same session can also **check in/out from My Page without typing the PIN again** | `lib/auth.ts`, `lib/auth.config.ts` (`employeeAuthConfig`), `lib/employeeSession.ts`, `lib/webEmployee.ts` (`requireWebEmployee`, `requireEmployee` = mobile bearer OR web session) |
| **Paired kiosk PC** | `x-kiosk-device` header = long-lived device token from pairing (SHA-256 stored in `KioskDevice.tokenHash`) | `lib/kioskDevice.ts` (see § 10.8) |
| **Employee (mobile app)** | Bearer JWT: access 15 min / refresh 30 days (rotating, `RefreshToken` table, `jti`), `tokenVersion` revocation | `lib/mobileAuth.ts` → `requireMobileUser(req)` |
| **Check-in itself** | **PIN in body** of `/api/kiosk/scan` (kiosk and mobile) | `lib/credentials.ts` `verifyPin` |
| **Location pings** | `X-Tracking-Token` per session (SHA-256 stored on Attendance), fallback Bearer | `lib/trackingToken.ts` |
| **Partner API** | `Authorization: Bearer pk_live_…` (SHA-256 stored) | `lib/partnerApi/*` |
| **Cron / loadtest** | `x-cron-secret` / `x-loadtest-secret` | routes |

Important details:
- `middleware.ts` (Node runtime) only protects **pages** `/admin/*` (ADMIN, admin cookie) and `/my-page/*` (EMPLOYEE, employee cookie). **API routes check auth themselves.**
- **Admin and employee sign-ins are separate** (since 10 Dec): before, both used one cookie, so signing in to My Page
  replaced the admin sign-in in that browser and vice versa (admin bounced to `/login/admin`, My Page to
  `/login/employee?expired=1`). Each instance's `jwt` callback now drops a token of the other role, so a leftover
  employee token in the admin cookie reads as signed out. Code that serves both (e.g. `/api/attendance/[id]/photo`)
  reads both `auth()` and `employeeAuth()`.
- Admin APIs return **401** for any auth failure (never 403); records from another org return **404**.
- **Tab security** (`components/TabSecurity.tsx`, relaxed on 3 Dec in `084c9d5`): a tab without `sessionStorage.tab_auth`
  is still trusted if this browser had a signed-in tab in the last **12 hours** (localStorage **`tab_auth_at`**,
  `TRUST_WINDOW_MS`, renewed on every page load). Only after 12 h of no use does a new tab sign you out. `tab_auth_at`
  is not cleared on sign-out (the session cookie is, so that is harmless).
- **Web browser binding for employees** (since 1 Dec, `aba4121`, `lib/browserBinding.ts`): the employee login page keeps
  a random id in localStorage **`checkin_browser_id`** and sends it as `browserId`. After a correct PIN, the first
  browser is registered (`User.boundBrowserId/Label/At`); a different browser is refused with code
  `browser_not_approved` and saved as pending (`pendingBrowser*`). Employee sees: "This account is registered to a
  different browser. Your admin has been told you tried to sign in here. Once they approve this browser, sign in
  again." Admin gets a `NEW_BROWSER` alert and approves / resets on the employee page; the NextAuth `jwt` callback then
  drops the old browser's session within ~30 s (`CACHE_MS`). No id (localStorage blocked, old session) → let through.
  Private window / other profile / cleared site data = a new browser. Mobile app not affected (it has device binding).
  **Skipped on a development server** (since 4 Dec, `4c75aad`, `lib/auth.ts`): when `NODE_ENV` is not `production`
  (`next dev`), sign-in sends no browser id, so localhost testing against the same database never asks for approval or
  signs the live browser out. Decided by `NODE_ENV`, not the Host header, so a live request can't turn it off.
- **Emails are matched ignoring case** (since 1 Dec): admin login, password reset, activation resend and duplicate checks.
  New names are stored as "Mary-Jane O'Brien" style and emails lowercased (`lib/textFormat.ts`).
- **Employee login messages** (since 2 Dec): wrong code / ID / PIN → "Invalid organization code, employee ID, or PIN.";
  anything else → "Something went wrong on our side. Please try again in a moment."
- **Device binding** (`lib/deviceBinding.ts`): first phone (`X-App-Device-Id`) an employee signs in on is bound; other phones get `DEVICE_MISMATCH` (403 on login, **401 on refresh**). Admin approves/resets on the employee page (also bumps `tokenVersion` → signs the employee out).
- **`tokenVersion` bump** (PIN change, device approve/reset, PIN reset) = all mobile tokens of that user invalid.
- **Admin password change / reset signs out every admin session** of that user: `User.passwordChangedAt` is set, and the
  NextAuth `jwt` callback (`lib/auth.config.ts`) drops any session whose `signedInAt` is older (`lib/sessionVersion.ts`,
  cached 30 s per user per server → other browsers are signed out within ~30 s). If that DB lookup fails the session is
  **kept** (logged `[auth] session version check failed`). Sessions created before this feature have no `signedInAt` → treated as old.
- **PIN rules**: min 6 digits (`MIN_PIN_LENGTH`), max 10, unique per org (`pinLookupHash`), bcrypt cost 12. New employees get `pinMustChange: true` → mobile login returns `PIN_CHANGE_REQUIRED` → app uses `set-initial-pin`.
- **PIN reset**: admin generates a 6-digit code (24 h, 5 tries) → employee verifies in app → 10 min reset token → new PIN.
- **Rate limits** (Postgres `RateLimitBucket`): PIN guesses 10 / 5 min and 30 / hour per org+employee code (shared kiosk/mobile/web); per-IP limits per route; per-employee request limits (§ 10.13).
- **Wrong PINs are recorded** (since 26 Nov) in `PinFailure` for real, active employees — web sign-in, mobile login, kiosk/phone check-in — and alert the admin after 5 in 30 min (§ 10.12).
- **Login pages per area** (since 26 Nov, `94cd8c2`): `middleware.ts` sends non-admins on `/admin/*` to **`/login/admin`** and
  non-employees on `/my-page/*` to **`/login/employee`**. Sign-out and `TabSecurity` also return to the login page of that area.
  `/login` (the "Who's signing in?" picker) still exists.
- **Sign-in preloader**: after the password/PIN is accepted, a full-screen "Signing you in" / "Opening admin console"
  screen covers the page for **at least 5 s** and until `/my-page` or `/admin…` has opened (hard stop 30 s).
  `lib/signInPreloader.ts` (switch), `components/SignInPreloaderHost.tsx` (in `app/layout.tsx`), `AdminPreloader.tsx`, `EmployeePreloader.tsx`.
- **My Page 401s**: `requireWebEmployee` logs `[webEmployee] refused: …` with the reason (no session, wrong role, missing
  id/org/code); routes reply with `SESSION_CHANGED_MESSAGE` ("Your sign-in has changed or expired … Reload this page and sign in again.").

---

## 9. Multi-tenancy (organizations)

- `Organization.slug` = **organization code** (used in kiosk URL `/kiosk/<slug>`, mobile login, My Page login).
- All data is scoped by `organizationId` (directly or through `User`).
- `Organization.status = SUSPENDED` blocks all logins (set manually in DB, or automatically when a trial ends).
- Plain `/kiosk` = org with slug `default` (legacy / seeded org).
- Trials: 7 days, max 5 employees (`lib/trial.ts`); employee creation/reactivation over the limit → **403**.
- Plans/billing: `lib/billing/*` — **only a fake gateway exists** (dev). Real payment provider not integrated.

---

## 10. Core business logic

### 10.1 Check-in / check-out — `app/api/kiosk/scan/route.ts`
Order of checks (first failure wins):
1. IP rate limit (20/min) → 2. body ≤ 6 MB + zod → 3. resolve org (bearer token's org, else `orgSlug`), suspended?
→ 4. PIN-guess limit → 5. photo retention sweep → 6. photo present (check-in; check-out if setting on)
→ 7. **verify PIN** (active EMPLOYEE) → 8. offline rules (`OFFLINE_AUTH`, `OFFLINE_DISABLED`, idempotent `clientId`, `OFFLINE_FUTURE` > 2 min, `OFFLINE_TOO_OLD` > 6 h)
→ 9. decode photo (sharp) → 10. **face verify** (if enabled; mismatch = 401; service down = allowed with `UNAVAILABLE`)
→ 11. close stale earlier-day check-ins → 12. approved leave today = 409
→ 13. HYBRID gate (office then home) / geofence for OFFICE & WFH (mock location = 409, outside = 409, offline outside = accepted & flagged)
→ 14. one check-in & one check-out per IST day → 15. odometer check → 16. lateness (`computeLateness`)
→ 17. transaction: create Attendance (+ first WorkSegment for FIELD/HYBRID, `trackingTokenHash`) → 18. check-out closes pauses/segments/overtime summary.
Every attempt (success or failure) is logged to **`CheckInAttempt`** with a `reasonCode`.

Full error table: § 11.1.

### 10.2 Location pings & auto-pause — `app/api/kiosk/location/route.ts`
- Auth by `X-Tracking-Token` (or bearer of same user). Rate 120/min per IP.
- `backfill: true` → stores trail only and replays pauses (`lib/pauseReplay.ts`).
- Session already checked out → `{tracking:false}` (app stops).
- **Timed permission**: **since 16 Dec every permission the employee asks for pauses work, whatever the admin decides**
  (pending, approved or declined; the decision is the record, and a mistake is fixed with a manual entry). The first
  ping at/after the start opens the pause (closing any away pause still open at the start); at the end it resumes
  (or auto-checks-out if past shift end). Before 16 Dec only approved ones paused. A request can be cancelled until it
  starts, whatever the decision. **Missed pauses are added afterwards** (`lib/permissionBackfill.ts`): a permission
  that got no pause (no location update during it, or pending before 16 Dec) gets a closed pause over its part inside
  the session — at check-out (scan, auto check-out), on the admin's decision, and when a day is shown (status, My
  Page, employee page, attendance APIs). Event `PERMISSION_PAUSE_ADDED`. Past data for everyone:
  `npx tsx --env-file=.env scripts/backfill-permission-pauses.ts [--apply] [--days=N]`. Overlapping pauses (away + permission) are counted once everywhere
  (`pausedMsWithin` in `lib/attendanceHours.ts`, mirrored in the app's `attendanceGrouping.ts`).
  Since 16 Dec the employee can end it early with **"I'm back"** (My Page check-in card, phone Home "Timed permission"
  row): `POST me/timed-permission/{id}/end` checks the position against the same area as the automatic resume
  (`lib/sessionTarget.ts`: OFFICE office, WFH home or office if checked in there, HYBRID current place; FIELD and
  HYBRID in transit no check) and closes the pause now. **After the end time**, while the pause is still open (no ping
  confirmed them back, e.g. My Page closed), the button stays: a tap within **15 min** of the end counts from the end
  time, later from the tap (`lib/permissionEnd.ts`, `PERMISSION_END_GRACE_MS`). Not offered / refused after the end of
  a permission that ran through the shift end (pings check them out). The permission keeps its requested times; `pause.resumedAt`
  earlier than `endTime` means ended early ("Back early at …" in Admin → Permissions and My Page requests). After that
  it no longer excuses an OFFICE employee from the 20-minute leaving check-out. Logged as `AttendanceEvent`
  `PERMISSION_ENDED_BY_EMPLOYEE` (actor `EMPLOYEE`).
- **End-of-work reminder** push 10 min before shift/overtime end (if `shiftRemindersEnabled`).
- **Accuracy gate**: pings with accuracy > 150 m are stored but **ignored for decisions**.
- **FIELD**: 3-ping streak switches FIELD ↔ OFFICE segment automatically.
- **HYBRID**: arrival switches segment; departure only sends a "Heading home?" push; transit > 45 min sends a prompt.
- **Auto-pause**: confirmed outside geofence → `pauseWarningAt` + push "You've left your work area"; after **5 min**
  (`GRACE_PERIOD_MS` in `lib/pauseReplay.ts`, was 10 min until 30 Nov) → `AttendancePause`; back inside → resume.
- **OFFICE work mode: automatic check-out on leaving** (since 30 Nov, `5a8efe1`; **20-minute wait since 4 Dec**,
  `53bedb3`): once the employee has been **continuously outside the office for 20 min**
  (`LEFT_OFFICE_CHECKOUT_AFTER_MS` in `lib/autoCheckout.ts`) → CHECK_OUT (method AUTO, time = the moment they left),
  unless a timed permission (PENDING or APPROVED) covers that moment. Until then the normal 5-minute warning and pause
  run; for OFFICE the warning adds "After 20 minutes away you'll be checked out." The time outside is counted back
  through recent precise pings (`continuousOutsideSince` in `app/api/kiosk/location/route.ts`); a gap wider than the
  streak gap breaks the run. (30 Nov – 4 Dec: checked out right after 3 pings in a row outside.) `lib/autoCheckout.ts` `checkOutForLeavingOffice()` closes pauses,
  segments and overtime in one transaction, logs `AttendanceEvent` `AUTO_CHECKOUT` with trigger **`LEFT_AREA`**, and
  sends the push "You were checked out" ("You were away from the office area for 20 minutes without a permission…").
  The ping reply is `{ tracking: false, reason: "LEFT_AREA" }`; My Page shows "You were checked out automatically
  because you left the office area without a permission…". The employee can use "Check in again" (gap = break). If the
  check-out fails, the old warn-then-pause flow is used silently. The phone app shows a "Checked out automatically"
  card on `reason: "LEFT_AREA"` (since 4 Dec, app commit `0978869`). Other modes still warn-then-pause.
- Admin "Live" = ping within **3 minutes** (`LIVE_THRESHOLD_MS` in `components/DashboardWorkspace.tsx`).

### 10.3 Work modes
| Mode | Geofence | Notes |
|---|---|---|
| OFFICE | office (`OfficeLocation`) | lateness enforced; since 30 Nov **checked out automatically** on leaving the office without a permission (§ 10.2) |
| WFH | home (or 2nd home, nearer); office if `checkInMode=OFFICE` | |
| FIELD | none (office only when choosing Office) | segments FIELD/OFFICE, distance, visits, assigned places, reimbursement, odometer |
| HYBRID | office or home (server decides) | segments OFFICE/HOME/TRANSIT, transit not counted as work; see `HYBRID_API_CONTRACT.md` |
Logic: `lib/geofenceTarget.ts`, `lib/geofence.ts`, `lib/hybridSegments.ts`, `lib/attendanceHours.ts`.

### 10.4 Time & days
- **Everything is IST (+5:30, fixed)** — `lib/istTime.ts`. `Attendance.dayKey` = IST `YYYY-MM-DD`, unique per (user, type, dayKey).
- Shifts: `HH:mm` IST, per weekday (`ShiftAssignment`), overnight if end ≤ start (`lib/shiftTime.ts`, `lib/shiftAssignment.ts`, `lib/activeSession.ts`).
- **6 AM rule** (since 12 Dec): work up to 6:00 AM IST belongs to the previous day. `findActiveCheckIn` keeps
  yesterday's open check-in active until 6 AM for every shift (not only overnight ones), so overtime past midnight
  can be checked out; a new CHECK_IN before 6 AM while it is still open gets 409. Hours count on the check-in's day.
  Approved meetings starting before 6 AM count on the day before (`lib/meetings.ts` `workDayKey`).
- Lateness: ≤ 0 min NONE, ≤ threshold (default 60) PERMISSION, more HALF_DAY.
- Worked hours = span − pauses − transit (`lib/attendanceHours.ts`, mirrored in mobile app).

### 10.5 Requests (employee → admin)
| Request | Created by | Effect |
|---|---|---|
| Leave (`TimeOffRequest`) | mobile `me/leave-requests` | APPROVED blocks check-in; balances from `AppSettings` quotas |
| Timed permission | mobile `me/timed-permission` | **Pauses work during the window whatever the decision** (since 16 Dec; before, only once APPROVED) |
| Overtime | mobile `me/overtime`, and My Page "Request Overtime" (since 26 Nov) | **Takes effect immediately** (extends reminder/auto-checkout target); status is record-only |
| Meeting | mobile `me/meetings`, **My Page "Meeting" button** (since 11 Dec, web session accepted) | Outside shift only, no check-in needed. **Admin approves on `/admin/meetings` (since 12 Dec)**; once APPROVED, its time (minus any part already inside a check-in session) is added to its work day = IST start date, or the day before if it starts before 6:00 AM (`lib/meetings.ts` `workDayKey`, `loadMeetingCredits`). Shown on My Page, the admin employee calendar and the CSV (`MEETING` rows). A meeting that is not declined extends the auto-checkout target only if it starts within 30 min (`MEETING_JOIN_GAP_MS`) of the shift/overtime end |
| Manual entry | mobile `me/manual-entry-requests` (last 7 days) | APPROVED creates MANUAL attendance |
| Support ticket | mobile `support` | Admin resolves → push |
Admin decisions send a **push** to the employee.

### 10.6 Offline check-ins
Mobile app queues; server accepts with `offline {clientId, capturedAt, timeVerified}` if `AppSettings.offlineCheckInEnabled`.
`clientId` makes it idempotent; outside-area offline check-ins are accepted but flagged `offlineOutsideArea` for admin review.

### 10.7 "Resume work" — several check-ins a day (`action: "RESUME"`)
Added in commit `1f683e0`. An employee who already checked out today can reopen the same day.
- Sent to `POST /api/kiosk/scan` with `action: "RESUME"`. Needs the **same photo, face check and geofence as a check-in**
  (geofence uses the mode the day started with; HYBRID may resume from office or home).
- Rules (all 409 unless noted): not offline (400 "Resume work isn't available offline."), must have checked in today,
  must be checked out, at most **6 check-ins per day = 5 resumes** (`lib/resumeLimit.ts`: `MAX_CHECKINS_PER_DAY`,
  `MAX_RESUMES_PER_DAY`), and **not after the shift end** ("Your shift has ended, so you can't resume…").
- What happens (one transaction):
  1. An `AttendanceResume` row keeps everything about the check-out being undone (time, photo, odometer, face status) plus the resume's photo/face/location.
  2. An `AttendancePause` with `isBreak: true` covers the gap (check-out → resume) so it is **not counted as work**.
  3. The CHECK_OUT row is **deleted** (a day can still only have one CHECK_OUT).
  4. The CHECK_IN gets a **new tracking token** (old one stops working), `pauseWarningAt` / `autoCheckoutWarnedAt` cleared.
  5. FIELD/HYBRID: a new work segment starts.
  6. `AttendanceEvent` kind **`WORK_RESUMED`** is logged. Response `{ id, type:"CHECK_IN", resumed:true, trackingToken, … }`.
- `GET /api/kiosk/status` now returns **`canResume`** and **`resumeUsed`** (limit reached). If the `AttendanceResume`
  table is missing (migration not applied) it logs `[status] resume lookup failed` and simply doesn't offer resume.
- `CheckInAttempt.reasonCode` for rejected resumes = `RESUME_REJECTED`. Race: "Your check-out changed. Reload the page…" (409).
- **Where it's used:** web My Page (`components/EmployeeCheckIn.tsx`, "Check in again" button). **The mobile app does not
  support RESUME yet** (it ignores `canResume`).
- **Night shifts after midnight** (since 1 Dec, `17a4bc1`): a night shift (e.g. 22:00–06:30) checked out after midnight
  still counts as "today's" session until the shift ends — "Check in again" reopens it and `GET /api/kiosk/status`
  shows it (`lib/activeSession.ts` `findClosedOvernightSession()`). The admin dashboard also shows yesterday's
  check-in for such employees instead of "Not in yet". Only kiosk scan / status use this rule.
- **Admin dashboard "Resumed" tag** (since 30 Nov, `8352a1f`): indigo "Resumed" / "Resumed ×N" pill under the check-in
  time (counts today's `AttendancePause` rows with `isBreak: true`).

### 10.8 Kiosk devices (pairing a fixed office PC)
Added in commit `b3510a9`. Problem it solves: a desktop PC without GPS reports a location from its IP/Wi-Fi (often far off),
so geofenced check-ins failed on office kiosks.
1. Admin → **`/admin/kiosk-devices`** → create a device (name) → gets a one-time **8-character pairing code**
   (alphabet without look-alike characters, valid **15 min**, max **20 devices per org**). `POST /api/admin/kiosk-devices`.
2. On the kiosk PC, the code is entered → `POST /api/kiosk/pair` → returns a long-lived device token, stored in the
   browser's localStorage key **`kiosk_device_token`** (`app/kiosk/KioskClient.tsx`). Pair is rate-limited 10 / 15 min per IP.
3. The kiosk sends it as header **`x-kiosk-device`** on every request.
4. Effect on `/api/kiosk/scan` (CHECK_IN only, not signed-in callers): the **office coordinates are used instead of the
   browser location**, accuracy 0, `mocked=false`; WFH/HYBRID employees are treated as checking in at the **office**.
   PIN and face checks still apply. `/api/kiosk/status` skips the location requirement for a paired kiosk.
5. `/api/kiosk/office-location` returns `deviceValid: false` if the token is no longer valid, so the kiosk drops it.
6. Removing a device (`DELETE /api/admin/kiosk-devices/[id]`) revokes the token immediately. `lastUsedAt` updates at most every 10 min.

**Kiosk page side (`app/kiosk/KioskClient.tsx`)**
| What | Where | Behaviour |
|---|---|---|
| Constants | lines 68–69 | `DEVICE_TOKEN_KEY = "kiosk_device_token"`, `DEVICE_HEADER = "X-Kiosk-Device"` |
| Token load | ~line 182 | Read from localStorage after mount. `undefined` = not read yet, `null` = not paired (also if localStorage throws) |
| Header chip | ~lines 676–690 | Paired → green **"Paired kiosk"** chip. Not paired → **"Pair this kiosk"** button that opens the pairing form. Nothing shown while still loading |
| Pairing form | ~lines 700–725 | Text field (auto upper-case, placeholder "PAIRING CODE") + **Pair** button. Hint text tells the user to get the code from Admin → Kiosk devices |
| `handlePair()` | ~lines 545–575 | `POST /api/kiosk/pair` with `{orgSlug, code}`. Errors shown under the form: server `error` text, or "Could not pair this kiosk. Please try again.", "This browser blocked saving the pairing. Allow site data for this page and try again." (localStorage blocked), "Network error. Please try again." |
| Header sent | lines 194, 291, 355 | `X-Kiosk-Device` on `office-location`, the pre-PIN status lookup and the scan |
| Auto-unpair | ~lines 200–206 | If `office-location` answers `deviceValid: false` (admin removed it), the token is deleted from localStorage and the page goes back to "Pair this kiosk" |
| No browser location | lines 224–225, 484–489 | A paired kiosk never asks for or sends browser location; it submits straight away |

If a paired kiosk suddenly asks for location again: the token was removed (admin deleted the device, or the browser's site
data was cleared, or a private/incognito window is used). Pair it again.

### 10.9 Web check-in from My Page
Added in commit `b3510a9`. A signed-in employee on `/my-page` can check in / out / resume from the browser
(`components/EmployeeCheckIn.tsx`). `/api/kiosk/scan` accepts the web session instead of the PIN (`requireWebEmployee`),
but **only for the employee's own code** (another code → 400). Attempts are logged with `source: "WEB"`.
`mobile/me/leave-requests` and `mobile/me/timed-permission` also accept the web session (`requireEmployee`), so My Page can create requests.

**Field workers: automatic Office / Field (added 28 Nov 2026, `EmployeeCheckIn.tsx`, client only).**
- **Before check-in:** the card watches the browser location (`watchPosition`) and picks **Office** when the reading
  is inside the office radius (`distance ≤ radiusMeters`, strict — the accuracy tolerance of § 10.10 is *not*
  used here) and **Field** otherwise. A line under the toggle says why ("You're at the office, so Office is picked."
  / "You're away from the office, so Field is picked."). Tapping the toggle by hand stops the automatic pick for that
  page load ("You picked this yourself."). The office circle is now always drawn on the map for FIELD employees.
- **After check-in:** a badge shows **Office mode** / **Field mode** from `status.segment.mode`
  (`GET /api/kiosk/status`), refreshed every 30 s. The switch itself is done by the server from the tab's tracking
  pings: `evaluateWorkSegment` in `/api/kiosk/location` needs **3 readings in a row** inside / outside the office,
  so the badge changes ~1–3 min after arriving / leaving (ping interval + 30 s refresh).
- **Header label (added 30 Nov 2026, `app/my-page/page.tsx`):** the chip under the greeting ("… · EMP035 · FIELD")
  used to show the *profile* work mode, so a field worker at the office always saw "FIELD". For a checked-in FIELD
  employee it now shows the open work segment: **Office** or **Field**. The card calls `router.refresh()` when the
  segment changes, so the header follows within ~30 s.
- **Starts as Office when checked in at the office (added 30 Nov 2026, `/api/kiosk/scan`):** a FIELD check-in or
  "Check in again" whose reading is inside the office radius (strict) opens its first segment as **OFFICE**
  (`fieldStartsAtOffice`), instead of FIELD followed by a wait for 3 pings. `checkInMode` stays FIELD (no check-in
  geofence). Before this, a resume always reopened the day's original mode — EMP035 on 30 Nov stayed "Field" ~40 min
  at the office after "Check in again" because pings came 5–9 min apart.
- **If it doesn't switch:** tracking must be on (tab open, screen awake, location allowed); an office location must be
  set for the org (`/admin/office-location`); with no office set nothing is auto-picked and the toggle works as
  before. A laptop's rough Wi-Fi location can land outside a small radius → Field is picked; checking in as Field
  still works and the server moves the session to Office once pings are inside.

**Getting the location on My Page** (since 1 Dec, `17a4bc1`): check-in / check-out first reuses the live map's last
reading if ≤ 30 s old (`lib/liveFix.ts` `getRecentFix`), else precise (8 s) → rough (15 s, ≤ 60 s old) → rough (15 s,
≤ 120 s old). Only a refused permission stops at once. Timeout text: "Your device is taking too long to find your
location. Wait a few seconds, then try again." Tracking pings reuse the map's reading if ≤ 45 s old.

**"Tracking stopped" warning** (since 30 Nov, `8352a1f`; tuned 1 Dec): while checked in, a yellow box on the check-in
card ("Tracking stopped." + reason + **Restart**) and a bell item ("Restart tracking"). Reasons (`TRACKING_STOP_TEXT`
in `lib/trackingHealth.ts`): permission off, no location, server unreachable, or nothing sent for **6 min**
(`TRACKING_STALE_MS`). A problem must last **3 min** (`TRACKING_PROBLEM_GRACE_MS`) before it shows, except a refused
permission; a hidden tab never flags. Worked out in the browser only (`lib/locationTracker.ts` `subscribeTrackingHealth`,
`getTrackingHealth`, `restartTrackingNow`) — admins see nothing new from it. When the server ends tracking
(`tracking:false`), the tracker fires a `tracking-ended` browser event and the card refreshes and explains why.

**Live map framing** (since 2 Dec, `42a4818`): the map opens on the office area (radius × 2.6, min 60 m), within
3 km shows you + the area (max zoom 17), farther away centres on you. WFH staff also open on the org's office area (`focus` prop).

### 10.10 Location accuracy tolerance (browser check-ins)
`/api/kiosk/scan` now accepts an optional `accuracy` (metres). If accuracy ≤ **100 m** (`IMPRECISE_LOCATION_M`; was
300 m until 30 Nov, `5a8efe1`), a reading that *could* be inside (distance − accuracy ≤ radius) is accepted. If
accuracy > 100 m and it might be inside,
the user gets 409 "Your device could only locate you to within about N m… Turn on Wi-Fi and location services…"
(`reasonCode` `LOCATION_IMPRECISE`). Old clients that don't send accuracy are held to the exact reading. The same
kind of tolerance applies to anonymous `/api/kiosk/status` lookups (`?accuracy=`) — **but that route still uses 300 m**
(hard-coded), so the status hint and the real check-in can disagree for readings between 100 and 300 m.

### 10.11 Date of birth & upcoming birthdays (added 26 Nov, `0324fe7` / `9fbfed8`)
- Column `User.dateOfBirth` (`DATE`). Shown to colleagues as **day and month only** — the year never leaves the server.
- **My Page blocks until it is given:** `components/mypage/DobPrompt.tsx` is a popup with no close button (date input
  1940-01-01 … today). It disappears for good once saved.
- Save: `POST /api/mobile/me/date-of-birth` — mobile bearer or web session; age **14–100** (else 400 "That date of birth
  doesn't look right. Please check it."); **only fills an empty value** (else 409 "Your date of birth is already saved.
  Ask your admin to change it."); 10 per hour per employee. The mobile app does not call it.
- Admin edits / clears it on `/admin/employees/[id]` ("Date of birth" card, `EmployeeDobEditor.tsx`) →
  `PATCH /api/admin/employees/[id]` `{action: "set-date-of-birth", dateOfBirth: "YYYY-MM-DD" | null}` (age 14–100, else
  400 "Enter a valid date of birth.").
- "Upcoming birthdays" on My Page (`UpcomingBirthdays.tsx`, computed in `app/my-page/page.tsx`): active employees of the
  org, next **3**, "Today" / "Tomorrow" / "in N days", own row = "You", 29 Feb shown on 28 Feb in non-leap years.

### 10.12 Repeated wrong PIN alert (added 26 Nov, `ebbb669`)
- `lib/pinFailures.ts` `recordPinFailure()` writes a `PinFailure` row (source `WEB` / `MOBILE` / `KIOSK`, outcome
  `WRONG_PIN` or `LOCKED`, IP). It is **fire-and-forget**: never delays or changes the sign-in answer; a write error only
  logs `[pinFailures] could not record:`. Rows older than **14 days** are deleted on about 1 in 50 writes.
- Recorded only when the code belongs to a **real, active employee with a PIN** (unknown codes and deactivated accounts
  are ignored). Places: `app/api/kiosk/scan` (not for web-session check-ins), `app/api/mobile/login`, `lib/auth.ts`
  `employee-login`; `LOCKED` when the PIN-guess limit already refuses the attempt (login and web).
- `lib/adminNotifications.ts` reads the last **30 min**; an employee with **≥ 5** failures gets one `PIN_FAILURES`
  notification: "Repeated wrong PIN attempts — N wrong PIN attempts in the last 30 minutes (x on the website, y on the
  phone app, z at a kiosk, from K different networks). Their sign-in is temporarily locked. If this wasn't <name>,
  regenerate their PIN from their profile." Dismiss key `pin:<userId>:<UTC hour>` → guessing in a new hour alerts again.
- Constants: `PIN_ALERT_MIN = 5`, `PIN_ALERT_WINDOW_MS = 30 min`.

### 10.13 Per-employee request limits (added 26 Nov, `ebbb669`)
`lib/actionLimit.ts` `limitEmployeeAction(userId, action, max, window = 1 h)` — bucket `emp-action:<action>:<userId>` in
`RateLimitBucket`. Over the limit → **429 "Too many requests in a short time. Please wait a few minutes and try again."**
| Route (POST) | Limit |
|---|---|
| `me/leave-requests` | 10 / hour |
| `me/overtime` | 10 / hour |
| `me/timed-permission` | 15 / hour |
| `me/date-of-birth` | 10 / hour |
Applies to the mobile app and My Page alike. To unblock someone, delete their `emp-action:*` rows.

### 10.14 Employee role (job title) (added 3 Dec `2d4b096`, admin-only since 4 Dec `508c681` / `315fb3c`)
- Column `User.jobTitle` (TEXT, nullable), from migration `20261203000000_user_work_profile`. The same migration added
  `User.department`, which is **no longer used anywhere** since 4 Dec (column kept; 3 employees entered on 3 Dec still hold "Development" there, never shown).
- **Only an admin sets it.** Nothing asks the employee (the 3 Dec My Page popup `WorkProfilePrompt` and
  `POST /api/mobile/me/work-profile` were removed on 4 Dec). Where:
  - Employee page → **Role** card (`EmployeeWorkProfileEditor.tsx`): Save / Clear →
    `PATCH /api/admin/employees/[id]` `{action: "set-work-profile", jobTitle: string | null}`.
  - Add Employee form (optional "Role" field) → `POST /api/admin/employees` `jobTitle`.
  - Bulk CSV: optional **Role** column (7th column, ≤ 80 characters; `lib/bulkEmployeeCsv.ts`) → `employees/bulk`.
- Cleaned by `lib/workProfile.ts` `cleanWorkField()`: trims, collapses spaces, capitalises words that are all lower case
  ("backend developer" → "Backend Developer"; "QA", ".NET" left alone); must be 2–80 characters, else
  400 "Enter a role of 2 to 80 characters." (in Add/bulk an invalid value is just dropped).
- Shown read-only under the name on **My Page** (`roleLine` in `app/my-page/page.tsx`) and in the phone app
  (`jobTitle` in `GET /api/mobile/me`; Dashboard and Profile).
- **4 Dec data load:** the roles of 30 employees of the Default Organization were written straight into `User.jobTitle`
  from the role list the user supplied (names untouched; see changelog 2026-12-04).

---

## 11. API reference — kiosk & mobile

### 11.1 Kiosk routes (`app/api/kiosk/`)
| Route | Auth | Purpose |
|---|---|---|
| `POST /api/kiosk/scan` | PIN in body, or mobile bearer / web My Page session (own code only); optional `x-kiosk-device` | Check in / out / **RESUME** (§ 10.1, § 10.7–10.10) |
| `POST /api/kiosk/pair` | one-time pairing code | Pair a kiosk PC → device token (§ 10.8). 429 (10 / 15 min per IP), 400 "Enter the pairing code." / "That code isn't valid or has expired…" |
| `GET /api/kiosk/status` | optional bearer or web My Page session (bad bearer → 401) | Today's status (incl. `canResume`, `resumeUsed`). Anonymous kiosk call must be inside geofence and gets limited info. 429 at 60/min per IP (+30/min per IP for anonymous). Unknown code/org, inactive user, someone else's code, or anonymous caller outside the geofence → **200 `{exists:false}`**, never a 4xx |
| `POST /api/kiosk/location` | X-Tracking-Token / bearer | Location ping (§ 10.2) |
| `GET /api/kiosk/office-location` | public; if a bearer or My Page session is present, that caller's org is used instead of `orgSlug` (then `organizationName: null`) | Office geofence for an org. Unknown/inactive org → **200 `{officeLocation:null}`**. With `x-kiosk-device` also returns `deviceValid` |
| `/api/auth/[...nextauth]` | — | NextAuth's own handler (sign-in/out, session) for the `admin-login` / `employee-login` providers (§ 8) |
| `GET /api/cron/tracking-watch` | `x-cron-secret` | Background job, see § 7A |

**`/api/kiosk/scan` errors**
| Status | Code / message | Cause |
|---|---|---|
| 429 | Too many attempts | IP > 20/min, or PIN-guess limit |
| 413 | Request/Photo too large | body > 6 MB / photo > 4 MB |
| 400 | Invalid request | bad JSON/zod, HYBRID with FIELD mode, clientId of another user |
| 401 | kiosk isn't linked to an organization | bad org slug |
| 403 | organization disabled | SUSPENDED |
| 400 | A photo is required | missing photo |
| 401 | Not recognized… | wrong code/PIN, inactive, not employee |
| 403 | `OFFLINE_AUTH` / `OFFLINE_DISABLED` | offline rules |
| 400 / 422 | `OFFLINE_FUTURE` / `OFFLINE_TOO_OLD` | capturedAt clock checks |
| 400 | Invalid photo data | sharp couldn't decode |
| 401 | face service message | face mismatch |
| 409 | approved leave today | leave |
| 409 | Mock location detected | `mocked: true` |
| 400 | Location permission is required | no coords while geofence configured |
| 409 | outside the permitted office area / home / both | geofence |
| 409 | already checked in / check in first / already checked out | day rules or race |
| 400 | End km can't be less than start km | odometer |
| 409 | Your device could only locate you to within about N m… | browser accuracy > 100 m (`LOCATION_IMPRECISE`; 300 m before 30 Nov) |
| 400 | Resume work isn't available offline. | RESUME sent offline |
| 409 | haven't checked in today / still checked in / limit of 6 check-ins / shift has ended / check-out changed | RESUME rules (`RESUME_REJECTED`) |
| 400 | Invalid request. | web session tried another employee's code |
| 500 | Internal server error | unhandled (check server logs `[POST /api/kiosk/scan]`) |

**More `/api/kiosk/scan` behaviour worth knowing**
- Same offline `clientId` sent again → **200 with `idempotentReplay: true`** (no duplicate row). A unique-key race returns the
  winning record, otherwise 409 "already checked in/out".
- `OFFLINE_AUTH`: an offline item must come with the mobile **bearer token of that same employee** (a web session is not enough).
- Face mismatch → the refused photo is kept on the `CheckInAttempt` row (cleared later by retention cleanup).
- The CHECK_IN response carries `trackingToken` **once** — the phone must save it then.
- CHECK_OUT closes an open overtime request using `overtimeSummary` / `overtimeSummaryPhoto`.

**`/api/kiosk/location` errors**: 429 (120/min), 400 zod, 404 session not found (also when the id exists but is not a
CHECK_IN), 403 token mismatch, 200 `{tracking:false}` (user inactive / already checked out), bare 500 on DB error (no try/catch).
Backfilled (offline-buffered) samples return `{tracking, stored}` and are accepted even after the session ended, up to
check-out time + 60 s.

**`/api/kiosk/pair`** success → `{token, name}`. A code can be claimed only once (conditional update).

### 11.2 Mobile auth (`app/api/mobile/`)
| Route | Purpose | Key errors |
|---|---|---|
| `POST login` | org code + employee code + PIN → tokens | 400 "Invalid request.", 401 invalid org / code-PIN, 403 suspended, 403 `DEVICE_MISMATCH`, 403 `PIN_CHANGE_REQUIRED`, 429 (10/min per IP, or the shared PIN-guess limit) |
| `POST refresh` | rotate refresh token (**no rate limit**) | 400 "Invalid request.", 401 "Invalid or expired session. Please log in again." (invalid/expired/reused), 401 "Account is no longer active.", 401 `DEVICE_MISMATCH` |
| `POST logout` | revoke refresh token | 400 "Invalid request." if the body is missing/invalid; otherwise always `{success:true}` (even for a bad token) |
| `POST change-pin` | Bearer; new PIN + new tokens, other devices signed out | 400 "New PIN must be different", 403 current PIN wrong, 409 PIN taken, 429 (5/min per user — **shared bucket `change-pin:<userId>` with `/api/my-page/change-pin`**) |
| `POST set-initial-pin` | temp PIN → own PIN | 400 invalid org / invalid temporary PIN / already set up / must be different, 403 suspended org, 409 taken, 429 (10/min per IP or PIN-guess limit) |
| `POST pin-reset/verify` | admin code → reset token | 400 "Wrong reset code. N tries left." / expired, 403 suspended org or too many wrong codes, 429 (10/min per IP or PIN-guess limit) |
| `POST pin-reset/complete` | reset token + new PIN | 400 expired, 409 taken, 429 (10/min per IP) |

### 11.3 Mobile data (Bearer; missing/bad → 401)
| Route | Methods | Purpose |
|---|---|---|
| `me` | GET, PATCH | profile; PATCH `shiftRemindersEnabled` |
| `me/push-token` | POST | save Expo push token |
| `me/tracking-token` | POST | new tracking token for open session (6/min; old token stops working) |
| `me/attendance`, `me/attendance/[id]/photo` | GET | history (paged) / check-in photo |
| `me/face-enroll` | POST | selfie enrollment (`embedFace`); returns enrolled/failed/unavailable |
| `me/profile-photo` | GET, POST | profile photo |
| `me/field-summary` | GET | field distance/route/visits for active FIELD session |
| `me/reimbursements` | GET | monthly FIELD reimbursement |
| `me/late-arrivals` | GET | own late check-ins |
| `me/leave-requests`, `me/leave-requests/[id]` | GET, POST, PATCH | leave (PATCH = cancel) |
| `me/manual-entry-requests` | GET, POST | missed-day request |
| `me/meetings`, `me/meetings/[id]` | GET, POST, DELETE | meetings outside shift |
| `me/overtime` | GET, POST | overtime (since 26 Nov also accepts the web My Page session) |
| `me/date-of-birth` | POST | save own date of birth once (bearer or web session; § 10.11) — My Page, and the phone app since 1 Dec |
| `me/birthdays` | GET | (since 4 Dec, `a39807a`) next **5** birthdays in the org: `{id, name, initials, dateLabel "12 Dec", inDays, isYou}` — day and month only; 29 Feb → 28 Feb in other years. Phone app dashboard |
| `me/timed-permission` | GET, POST | permission (today only) |
| `me/day-breakdown` | GET | Own permissions (real paused time, decision, manual) and overtime requests (time worked past shift end) per work day, `?days=N` (1–400, default 60). Web session accepted. `lib/dayBreakdown.ts` |
| `me/timed-permission/[id]/end` | POST | "I'm back": end own approved permission whose pause is still open (before its end: now; after: end time if within 15 min, else now); body `{latitude, longitude, accuracy}` (not needed for FIELD / HYBRID in transit). 409 not approved / not started / already resumed / ran through the shift end / not checked in / outside the area ("about N m outside"); 400 no location or accuracy > 150 m. Web session accepted. 30 / hour |
| `me/timed-permission/[id]`, `me/overtime/[id]` | DELETE | withdraw own permission (not declined, not started) / overtime (not declined, not closed out at check-out). Used by the phone app's cancel buttons since 4 Dec |
| `me/work-segment` | GET, POST | FIELD/HYBRID segment switch (409 if a ping changed it simultaneously). Since 12 Dec also accepts the web My Page sign-in (`requireEmployee`), for My Page's Switch buttons |
| `me/assigned-places`, `.../[id]/skip` | GET, POST | admin-assigned places / skip with reason |
| `me/route-plan`, `me/route-leg` | POST | road routing (ORS) with straight-line fallback (`roads:false`) |
| `field-visits`, `field-visits/[id]/photo` | GET, POST | log visit (idempotent `clientId`, 422 if > 3 days old, 409 if not on a Field check-in) |
| `holidays` | GET | public holidays |
| `support` | POST | issue report |

**Limits and errors per mobile data route** (checked against the code)
| Route | Detail |
|---|---|
| `me/attendance`, `me/late-arrivals` | `take` default 30, max 100. `manual-entry-requests` and `meetings` GET return at most 50 |
| `me/face-enroll` | 5/min per user; body > 6 MB or photo > 4 MB → 413 |
| `me/profile-photo` POST | 10/min per user, same 413 limits; responses `Cache-Control: private, no-store` |
| `me/attendance/[id]/photo`, `field-visits/[id]/photo` | cached privately 3600 s; 403 someone else's photo, 404 missing |
| `me/meetings` POST | max 12 h long, start ≤ 7 days in the past, ≤ 14 days ahead; 400 inside the shift; 409 overlaps another meeting that is not declined. Created PENDING. DELETE: while PENDING, or APPROVED and not finished. GET: last 7 days + ahead (50); `?days=N` (1-400) goes further back (500); APPROVED ones carry `creditMs` |
| `me/overtime`, `me/timed-permission` POST | 409 not checked in; 409 a request is already active; 429 after 10 / 15 per hour (§ 10.13) |
| `me/date-of-birth` POST | 401 `SESSION_CHANGED_MESSAGE`; 400 invalid date or age outside 14–100; 409 already saved; 429 after 10 / hour |
| `me/leave-requests` POST | 409 already checked in on that day / overlapping request; 400 past date, all-holiday range, not enough balance; 429 after 10 / hour. GET is bearer-only; POST also accepts the web My Page session (same split for `timed-permission`) |
| `me/leave-requests/[id]` PATCH | Pending leave, or approved leave up to and including its first day (IST). 409 "This leave was marked by your admin. Ask them to change it." / "This leave has already started, so it can't be cancelled here. Ask your admin." / "This request can no longer be cancelled." / "This request just changed…". `me/leave-requests` GET includes `markedByAdmin` since 4 Dec (admin-entered leave can't be cancelled from the phone) |
| `me/timed-permission/[id]`, `me/overtime/[id]` DELETE | 404 "Not found."; 409 "This request was declined, so there is nothing to cancel." / "This permission has already started…" / "This overtime was already worked and closed out at check-out…" / "This request just changed… Reload and check it." |
| `field-visits` POST | 413 size limits; 422 if > 3 days old or > 2 min in the future; visit must be within 24 h of its check-in; 409 not on a Field check-in / assigned place no longer available |
| `me/tracking-token` | 409 "You're not checked in right now." |
| `me/route-plan` | max 60 `placeIds` |

---

## 12. API reference — admin

All under `app/api/admin/`, auth `requireAdmin()` → 401 if not admin; other-org records → 404.

| Area | Routes |
|---|---|
| Own account | `account/password` (POST `{currentPassword, newPassword ≥ 8}`; 429 after 5 tries / 15 min; 400 "Your current password is not correct." / "Choose a password different…"). Sets `passwordChangedAt` → **signs out all this admin's sessions, including the current one** |
| Kiosk devices | `kiosk-devices` (POST `{name}` → `{id, code, expiresInMinutes:15}`; 400 at 20 devices), `kiosk-devices/[id]` (DELETE → token revoked; 404) — see § 10.8 |
| Admins / keys / settings | `admins` (GET/POST), `api-keys` (GET/POST), `api-keys/[id]` (DELETE = revoke), `billing-email` (PUT), `settings` (GET/PUT), `office-location` (GET/PUT) |
| Sidebar & alerts | `badge-counts` (GET, cached 5 s / face health 15 s per instance, `?fresh` skips), `notifications` (DELETE = dismiss for **all admins**) |
| Employees | `employees` (GET paged/search, POST create → returns PIN once), `employees/bulk` (POST ≤ 50, all-or-nothing), `employees/[id]` (GET, PATCH actions: `regenerate-pin`, `generate-reset-code`, `set-active`, `set-date-of-birth` (since 26 Nov; `dateOfBirth` "YYYY-MM-DD" or null), `update-wfh-location`, `update-hybrid-location`, `clear-wfh-location`, `set-field-mode`, `set-face-verification`, `set-face-verification-exempt`, `approve-device`, `reset-device`, and since 1 Dec: **`update-details`** (`name` 1–120 / `email` ≤ 254, lowercased; 400 "Nothing to update.", 409 "Email already in use." across all orgs), **`approve-browser`** (400 "No browser is waiting for approval."), **`reset-browser`**, and since 3 Dec **`set-work-profile`** (`jobTitle` string or null; 400 "Enter a role of 2 to 80 characters."; § 10.14)), `employees/deleted/[id]/[kind]` (CSV archive). Create / bulk / admins now format names and lowercase emails; duplicate checks ignore case. Create and bulk accept an optional `jobTitle` (since 3 Dec) |
| Employee detail | `[id]/attendance`, `[id]/assigned-places` (FIELD only; GET/PUT ≤ 40/day, push on new places), `[id]/field-visit-days`, `[id]/leave-today` (POST/DELETE, push), `[id]/manual-entry`, `[id]/profile-photo`, `[id]/reimbursement`, `[id]/shift-schedule`, `[id]/visited-places` (route, stops, geocoding) |
| Attendance & exports | `attendance/[id]` (PATCH time only, same IST day), `attendance/export` (CSV), `leave-requests/export` (CSV), `field-workers/export` (Excel, ≤ 31 days, geocoding only ≤ 3 days) |
| Request queues (push on decision) | `leave-requests` (+`[id]`), `overtime-requests/[id]` (+photo), `timed-permissions` (+`[id]`), `manual-entry-requests/[id]`, `support` (+`[id]`, +photo), `field-visits/[id]/photo` |
| Shifts & holidays | `shifts`, `shifts/[id]`, `shifts/[id]/assignments`, `shifts/[id]/bulk-assign`, `holidays`, `holidays/[id]` |
| Map helpers | `locations/latest` (dashboard polls every 5 s), `places-nearby` (Overpass), `places-search` (ORS/Nominatim), `places-parse-link` (Google Maps links, SSRF-safe) |

Notes: no API deletes an employee — deactivate → auto-deleted after 7 days. Admin-created employee + shift = assigned Mon–Sat
(the comment at `app/api/admin/employees/route.ts:16` says "all 7 weekdays" — the comment is outdated, the code at line 213 does Mon–Sat).
Errors: 400 zod, 403 trial limit, 409 duplicates/already-reviewed, 413 large photo, 422 unreadable Google Maps link
(`places-parse-link`), 502 external place APIs.

| Route | Extra detail (checked against the code) |
|---|---|
| `kiosk-devices` | POST only — there is **no list (GET) route**; the page reads devices server-side |
| `employees` GET | `pageSize` max 100 |
| `employees/bulk` | transaction timeout 30 s; on failure 500 and **nothing is saved** |
| `[id]/assigned-places` PUT | the 40/day limit counts already-visited + new places; only today or a future date (else 400) |
| `attendance/[id]` PATCH | 400 "Only the time can be changed, not the day.", plus check-in/check-out order errors |
| `field-workers/export` | 404 "No matching field workers."; 400 range > 31 days or start after end |
| `places-nearby` | 400 when the map window is too large |
| `notifications` DELETE | body `{key}` or `{keys}` (≤ 200); 400 for permission requests (they must be approved/rejected instead). Dismissible key prefixes: `tracking`, `face`, `facesvc`, `outside`, `still`, `phone`, **`pin`** (since 26 Nov), **`leavecancel`** (30 Nov), **`browser`** (1 Dec), `meeting`, `support` |
| Notification kinds (`lib/adminNotifications.ts`) | Order: PERMISSION_REQUEST, PIN_FAILURES, **LEAVE_CANCELLED** (30 Nov), SUPPORT, OUTSIDE_AREA, TRACKING_STOPPED, NEW_PHONE, **NEW_BROWSER** (1 Dec, same rank as NEW_PHONE), PHONE_STILL, MEETING, FACE_SERVICE, FACE_MISSED |
| `LEAVE_CANCELLED` | "Approved leave cancelled" (amber "Leave cancelled" chip): status CANCELLED, was reviewed, not marked by admin, `cancelledAt` within 7 days, user active; max 100. Key `leavecancel:<requestId>`. Only `PATCH /api/mobile/me/leave-requests/[id]` sets `cancelledAt` — older cancellations never alert |
| `NEW_BROWSER` | "Web sign-in from a different browser" (Monitor icon): active employee with a pending browser in the last 14 days. Key `browser:<userId>:<minute>`. Approve on the employee page |

---

## 13. API reference — signup, billing, partner, misc

### 13.1 Free-trial signup & account activation

**Flow:** `/register` form → `POST /api/register` → org + owner admin created (no password) → activation email (72 h link)
→ `/activate?token=…` → `POST /api/activate` sets password → **trial clock starts** (7 days) → admin signs in.

| Route | Auth | What it does | Errors |
|---|---|---|---|
| `GET /api/register/check-slug?slug=` | public, CORS (marketing site) | Live org-code availability. Slugs held by an in-progress paid checkout count as taken | 429 (30/min per IP). Otherwise `{available, reason: empty / invalid / taken / null}` |
| `POST /api/register` | public | Body: `organizationName`, `slug`, `adminName`, `adminEmail`, `phone` (6–20, digits/+()-), `teamSize` (1-5 / 6-20 / 21-50 / 51-200 / 200+), `industry?`, `extraEmail?` (→ `billingEmail`). One transaction: Organization (`isTrial`), AppSettings, admin `ADM001` (`isOwner`, no password), activation token (72 h). Then sends `trialActivationEmail`. Returns `emailSent` (false if Resend failed — account still exists) | 429 (5/min per IP), 400 "Invalid input." / org-code format, 409 "That organization code is already taken." / "That email is already in use.", 500 (`[POST /api/register]`) |
| `POST /api/activate` | token in body | `{token, password ≥ 8}`. Consumes the `ACCOUNT_ACTIVATION` token, sets password only if none exists, sets `trialEndsAt = now + 7 days` (once) | 429 (10/min per IP), 400 "Invalid input.", 400 `invalid_or_expired` (bad/used/expired token, or password already set — token is still consumed) |
| `POST /api/activate/resend` | public, CORS | `{email}` → new activation link, only for an **owner admin with no password yet**. Trial or normal activation email | **Always 200 `{ok:true}`** (no account enumeration). Silent limits: 5 / 10 min per IP, 3 / hour per email. Failures only in logs `[POST /api/activate/resend]` |

### 13.2 Admin password reset & change

| Route | Auth | What it does | Errors |
|---|---|---|---|
| `POST /api/password-reset/request` | public | `{email}` → emails a reset link (**60 min**) to an **activated, active admin** only (employees use PIN; not-yet-activated admins use activation) | **Always 200 `{ok:true}`**. Silent limits 5 / 10 min per IP, 3 / hour per email. Errors only in logs `[POST /api/password-reset/request]` |
| `POST /api/password-reset/confirm` | token in body | `{token, password ≥ 8}` → consumes `PASSWORD_RESET` token, sets password + `passwordChangedAt` (signs out all sessions, § 8) | 429 (10/min per IP), 400 "Invalid input.", 400 `invalid_or_expired` (bad/used/expired, not admin, inactive), 500 |
| `POST /api/admin/account/password` | admin session | Change own password (see § 12) | 429, 400 |
| Page `/reset-password` | — | Link target; after success goes to `/signin?reset=1` (no auto sign-in) | |

Script to set the seed admin's password from `.env`: `node scripts/set-seed-admin-password.cjs` (see § 17a).

### 13.3 Paid signup & plan change (billing)

⚠ Only the **fake** gateway exists (`BILLING_PROVIDER=fake`); it throws in production. New-org paid signup is now driven
from the **marketing site** (success/cancel URLs point to `MARKETING_SITE_URL/signup/complete`); this app mainly uses the
plan-change flow.

**Paid signup flow:** marketing site → `POST /api/signup/checkout` → `SignupCheckout` row (holds slug + email **45 min**)
→ gateway checkout → payment → `POST /api/billing/webhook` (or polling `GET /api/signup/status`) → `provisionPaidSignup`
creates org + admin + activation email.

**Plan change flow:** `/plans` (admin) → `POST /api/plan-change/checkout` → gateway (dev: `/signup/dev-pay`) →
webhook / `GET /api/plan-change/status` polling (`/plans/complete`, every 2.5 s) → `applyPlanChange` updates `planTier` / `seatLimit`.

| Route | Auth | What it does | Errors |
|---|---|---|---|
| `POST /api/signup/checkout` | public, CORS | Body: `plan` (starter/growth/scale), `cycle` (monthly/annual), `seats`, org name, slug, admin name/email, `acceptTerms: true`. **Price is recomputed on the server** (`computeQuote`), never trusted from the client. Creates `SignupCheckout`, starts gateway checkout. Returns `{ref, amountPaise, currency, quote, handoff}` | 429 (5/min per IP, 5/hour per email), 400 "Invalid input." / slug format / quote error (with `field`), 409 slug taken or held / "That email already has a workspace. Sign in instead.", **502 "Could not start checkout."** (gateway failed — checkout set CANCELLED, hold freed), 500 |
| `GET /api/signup/status?ref=` | public (ref = capability), CORS | Polling backup for the webhook. After 10 s asks the gateway directly and provisions if paid. Returns `{status: pending/provisioned/failed/needs_attention, activated, emailMasked ("j***@acme.com"), lastPaymentError}` | 429 (60/min per IP), 400 "Missing ref.", 404, 500 |
| `POST /api/plan-change/checkout` | admin session | `{plan, cycle, seats}` → `createPlanChangeCheckout` | 401, 429 (5/min per org, 10/min per IP), 400 invalid / quote error, 500 |
| `GET /api/plan-change/status?ref=` | admin session, **own org only** | Same polling logic → `applyPlanChange`. Returns `{status: pending/applied/failed/needs_attention, planId, seats, lastPaymentError}` | 401, 429, 400, 404 (also for another org's ref), 500 |
| `POST /api/billing/webhook` | gateway signature (fake: `x-fake-signature` HMAC with `FAKE_WEBHOOK_SECRET`) | Reads raw body, verifies signature, **dedupes on `PaymentEvent (provider, eventId)`** (duplicate → `{ok, duplicate:true}`). Finds the checkout in `SignupCheckout` or `PlanChangeCheckout`. `payment_failed` → stores `lastPaymentError` (checkout stays open for a retry). `payment_succeeded` → provision / apply plan; records `outcome` on the PaymentEvent. **No rate limit** (gateway IPs are shared) | 400 "Invalid signature.", **500 on unexpected errors on purpose** (so the gateway retries). Unknown checkout / missing fields → logged and 200 |
| `POST /api/signup/dev-pay` | dev only (404 in production) | Backs the "Simulate success/failure" buttons on `/signup/dev-pay`: signs a fake event and forwards it to `/api/billing/webhook`, then redirects (same-origin only) | 404 in production |

**Statuses:** `SignupCheckout` PENDING → PROVISIONED / CANCELLED / NEEDS_ATTENTION (amount or currency mismatch — needs a human).
`PlanChangeCheckout` PENDING → APPLIED / CANCELLED / NEEDS_ATTENTION. Cleanup after 30 days (`lib/billing/cleanup.ts`).

**Where to look when billing breaks:** logs `[POST /api/signup/checkout] Gateway error`, `[POST /api/billing/webhook] …`
(signature failed / no checkout / missing fields), tables `SignupCheckout`, `PlanChangeCheckout`, `PaymentEvent` (`outcome`),
`lib/billing/provision.ts`, `lib/billing/planChange.ts`.

### 13.4 Other routes

| Route | Purpose |
|---|---|
| `POST /api/my-page/change-pin` | Web employee PIN change (signs out all mobile sessions) |
| `GET /api/attendance/[id]/photo` | Check-in photo for web session (owner or admin) |
| `GET /api/health` | `{status, checks{database, faceVerification}}` — 503 if DB down |
| `GET /api/loadtest/[probe]` | Load-test probes (`ping`, `db`, `cpu`, `face`), only if `LOADTEST_SECRET` set; unknown probe → 404 |
| `/api/v1/*` (partner) | `health`, `attendance`, `employees`, `calendar`, `locations`, `leave-types`, `attendance-statuses`. API key, 120 req/min per org. Errors `{error:{code,message,requestId}}` codes `VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `RATE_LIMITED` 429, `INTERNAL_ERROR` 500 |

---

## 14. Web pages

| Path | What |
|---|---|
| `/` | Landing: "Employee login" → `/login/employee`, "Admin login" → `/login/admin`. No kiosk link since 15 Dec: employees check in from My Page; shared kiosks open their own bookmark `/kiosk/<org-slug>` |
| `/login`, `/login/admin`, `/signin`, `/login/employee` | Login picker ("Who's signing in?") & forms. Since 26 Nov middleware/sign-out go straight to `/login/admin` or `/login/employee`, and those two pages no longer have a "Back" link. After sign-in a full-screen preloader shows for ≥ 5 s (§ 8) |
| `/auth/continue` | Continue after sign-in on marketing site (must be fresh, < 2 min) |
| `/register` | Org signup |
| `/activate`, `/forgot-password`, `/reset-password` | Account email flows |
| `/plans`, `/plans/complete`, `/signup/dev-pay` | Plans & billing (dev-pay = fake checkout) |
| `/kiosk`, `/kiosk/[orgSlug]`, `/kiosk/status/[id]` | Web kiosk (`KioskClient.tsx`): employee code → status lookup → camera selfie → PIN → scan. **Kiosk tracks location (60 s pings) only for WFH employees checking in from home.** Form auto-clears after 30 s idle. **Since 4 Dec (`a39807a`):** an employee who checked out earlier today and may resume (`canResume`) gets a single **Check in again** button (status "· Checked out", note that the time away counts as a break) → `action: "RESUME"` with photo + location |
| `/my-page` | Employee portal (redesigned in `b3510a9`, styles in `app/my-page/mypage.css`): **check in / out / "Check in again" (resume) from the browser** (`EmployeeCheckIn`), attendance calendar & stats, leave/permission request buttons, sidebar & tabs (`components/mypage/*`). **Since 26 Nov:** the check-in card shows a **live map** and flips to the camera when a photo is needed; **Request Overtime** button; request buttons and **Upcoming birthdays** sit inside the check-in card; a blocking **date-of-birth popup** until DOB is saved (§ 10.11). **Since 30 Nov:** "Tracking stopped" box + Restart (§ 10.9); header chip shows Office / Field for a checked-in field worker. **Since 1 Dec:** labels in Title Case ("Check In", "Check Out", "Tracking On", "Sign Out"…), names formatted. **Since 2 Dec:** tabs **Calendar / Requests** (Activity tab removed); calendar has ‹ / › months (back to first attendance, 12 months ahead), "Today" link, clickable days with times; **Day Details** panel (badge, Check In, Check Out / "In Progress", Late By, Total Worked / Worked So Far, **Where You Worked** Office / Field / WFH bar for FIELD & HYBRID, Sessions when > 1); Leave Balances full width below; sidebar links Today / Hours & overtime / **Calendar & Requests** / Leave balances; bell late item → "See This Day". **Since 3/4 Dec:** the employee's **role** (job title, set by the admin) shows under their name (§ 10.14). **Since 4 Dec (`4c75aad`):** while checked in, the check-in card re-reads the status every 30 s and when the tab comes back into view, so an auto check-out or a check-out elsewhere shows without a refresh; a Check Out on a stale page updates it ("You were already checked out (the session ended earlier), so this page has been updated."). **Since 5 Dec (`1367809`, `98bf609`):** **dark theme** via the sidebar "Light theme / Dark theme" row (remembered in localStorage `mp_theme`, otherwise follows the computer's setting); redesign — taller day timeline with shaded shift window, "Now h:mm AM/PM" tag and striped breaks; notifications open as a **right-side drawer**; Pending / Approved / Declined tiles on the Requests tab **filter the list** (Show All resets); **themed holiday tiles** in the calendar picked from the holiday name (Christmas, New Year, Diwali, national days, Holi, harvest festivals, Eid…, else 🎉); new map markers, request-button icons, coloured birthday avatars. **Since 12 Dec:** a checked-in **HYBRID** employee gets a "where you are working" box on the check-in card: Working at the Office / Working from Home / Travelling to … with **Switch to Home / Switch to Office** (starts TRANSIT), **I've arrived** and, after 45 min, **Still travelling** (same `POST me/work-segment` calls as the phone app). The page sends every worked day of the employee's history to the browser (could get large for long-serving staff) |
| `/admin/account` | Change own admin password (`ChangeAdminPasswordForm`) |
| `/admin/kiosk-devices` | Create / remove paired kiosk PCs, shows the pairing code once (`KioskDevicesPanel`) |
| `/admin/dashboard` | `DashboardWorkspace` tabs: **status** (current status table, mark leave, badges for face skipped / offline / outside, CSV export), **map** (everyone live), **calendar** (pick an employee). Since commit `f25b4b6` the separate "pending permissions", "missed face checks" and "silent field workers" cards and the face-service banner are **no longer shown** — those alerts are only in `/admin/notifications` |
| `/admin/employees`, `/admin/employees/[id]`, `/admin/employees/deleted` | Employee management (employee page has a "Date of birth" card since 26 Nov; **"Edit details"** button and **"Registered browser"** card with Approve / Reset since 1 Dec) |
| `/admin/field-workers`, `/admin/location-history` | Field routes/visits/assign places; Hybrid/WFH route history |
| `/admin/leave`, `/admin/leave-balances`, `/admin/permissions`, `/admin/overtime`, `/admin/meetings`, `/admin/manual-entries` | Requests |
| `/admin/shifts`, `/admin/office-location`, `/admin/settings`, `/admin/notifications`, `/admin/support` | Config & inbox |
**Browser tab titles** (since 3 Dec, `084c9d5`): `app/layout.tsx` uses the template **"%s | Trawos"** (default "Trawos",
was "Employee Check-In"); every page sets `export const metadata = { title: "…" }` (e.g. "Dashboard | Trawos",
"My Page | Trawos"). Client-component pages get their title from a small `layout.tsx` (`app/login/employee/layout.tsx`
"Employee sign in", `app/register/layout.tsx` "Register"). New page = add a `metadata` title too.

Errors in pages: `app/error.tsx` (logs `[app/error.tsx]`; in production shows **"Reference: <digest>"** — search that digest in the server log to find the real error), `app/global-error.tsx`.

---

## 15. Components

All in `components/` (88 files as of 26 Nov). Paths below are relative to that folder.

### 15.0 Patterns used everywhere (read first when debugging UI)
- **Saving:** forms send JSON, then call `router.refresh()` (re-renders the server page with new data). Errors show the
  server's `error` text in a red box inside the component; a non-JSON reply shows "Unexpected server response.".
- **"Saved"** messages stay 3 s; **"Copied"** 2 s.
- **Request queues** use `useSyncedState` (local edits are overwritten by the next server data — if a list "reverts", the
  server's data won) and call `refreshAdminCounts()` (event `admin-counts-refresh`) so sidebar badges update at once.
- **Leaflet maps** are always loaded with `next/dynamic(..., { ssr: false })`. Tiles: OpenStreetMap; satellite: Esri ArcGIS.
  Blocked tile hosts = grey map. Leaflet only re-measures on a window `resize`, so several components fire one artificially.
- **Silent failures** (code ignores the HTTP result — check the browser **Network tab**, not the UI):
  `EmployeeActions` (all actions), `HolidayManager` delete, `ShiftTable` delete, `WfhLocationTable` / `FieldLocationTable`
  remove, `ApiKeysPanel` revoke, dashboard calendar fetch, `AdminShell` badge polling, `VisitDatePicker`.
- **Unused (no importers):** `FaceVerifyStatusBanner`, `LocationMap` / `LocationMapModal`, `SignOutButton`,
  `PendingPermissionsPanel`, `MyPageWorkspace` (replaced by `mypage/*`).

### 15.1 Shell, auth, plumbing
| Component | What / where | API & timing | Gotchas |
|---|---|---|---|
| `AdminShell.tsx` | Admin frame: sidebar rail (desktop, widens on hover) or top bar + drawer (mobile); theme toggle, tour, user card, change password, sign-out. `app/admin/layout.tsx` | `GET /api/admin/badge-counts` on mount, page change, focus/visible, every **15 s**; `?fresh=1` on `admin-counts-refresh` | If `signature` changes → `router.refresh()` (open page reloads data). Errors swallowed (badges stay stale). Fires `resize` 340 ms after the rail toggles |
| `adminCountsEvent.ts` | `refreshAdminCounts()` window event | – | call after approve/decline/delete |
| `useSyncedState.ts` | state that resets when server props change | – | see 15.0 |
| `AdminTour.tsx` | First-run guided tour of the sidebar | – | localStorage **`admin_tour_done`**; auto-starts 900 ms after first dashboard visit; Esc / → / ← keys; targets `[data-tour="nav-<href>"]` |
| `AdminSignInForm.tsx` | Admin email/password form (`/signin`, `/login/admin`) | `signIn("admin-login")` | Sets sessionStorage **`tab_auth`**; 20 s safety timeout; one combined error message for bad password / not activated / trial ended — check server for the real cause |
| `TabSecurity.tsx` | Signs out a tab with no `tab_auth` **unless** this browser had a signed-in tab in the last 12 h (localStorage `tab_auth_at`, since 3 Dec) | `signOut()` → `/login/admin` or `/login/employee` (by current path) | Was the main cause of "random logout" (new/duplicated tab, pasted URL); now only after 12 h unused. Every sign-in path must still set `tab_auth` |
| `SignInPreloaderHost.tsx` + `AdminPreloader.tsx` / `EmployeePreloader.tsx` (+ `admin-preloader.css`, `employee-preloader.css`) | Full-screen screen after a successful sign-in (added 26 Nov). Host is in `app/layout.tsx`; turned on by `showSignInPreloader()` from `AdminSignInForm` / employee login page (`lib/signInPreloader.ts`) | min **5 s**, fade 450 ms, hard stop 30 s | If a sign-in "hangs" on this screen for 30 s, the destination page never opened — check the redirect / server log |
| `Providers.tsx` | NextAuth SessionProvider | – | – |
| `AuthFields.tsx`, `AuthSplit.tsx`, `AuthShell.tsx` | Form fields; split sign-in layout; card layout for forgot/reset password | – | presentational |
| `Logo.tsx`, `logoPaths.ts` | `Wordmark` (full Trawos logo) and `Logo` (the T alone, solid at 32px and below), static/animated; the outlines | – | animation keyframes in `app/globals.css` |
| `TrialBanner.tsx` | Trial days left (red near the end) | – | from `lib/trial` |
| `LocationTrackerBoot.tsx` | Resumes browser location tracking after a refresh (root layout) | `lib/locationTracker` | – |
| `ThemeInitScript.tsx` / `ThemeToggle.tsx` | Light/dark theme before first paint / toggle | – | localStorage **`admin_theme`**, `<html data-admin-theme>`, scoped to `.admin-root` |
| `admin/ui.tsx` | Shared Card, buttons, PageHeader, StatCard, Pill, Avatar, EmptyState, Segmented, table classes | – | no API, used by 19 pages |

### 15.2 Dashboard & live map
| Component | What | API & timing | Gotchas |
|---|---|---|---|
| `DashboardWorkspace.tsx` | Tabs: status / map / calendar | `GET /api/admin/locations/latest` every **5 s** + on focus/online/visible; calendar → `GET /api/admin/employees/{id}/attendance`; export link → `attendance/export` | **Live = ping within 3 min** (`LIVE_THRESHOLD_MS`). Poll errors silent; calendar error = empty calendar. SSE was removed on purpose (unreliable on Vercel) |
| `AllEmployeesMap.tsx` | Everyone on a map: green live, amber not sending, red outside, grey off | uses dashboard feed | fits all once, then keeps your pan/zoom |
| `LiveLocationModal.tsx` | One person's route today + live dot | `GET …/{id}/visited-places` on open and every **30 s** | "Couldn't refresh the route. Showing the last known position." |
| `FullscreenMapFrame.tsx` | Fullscreen wrapper for maps | – | iOS Safari falls back to a fixed overlay |
| `MarkLeaveControl.tsx` | Mark today as leave / undo | `POST` / `DELETE …/{id}/leave-today` | – |
| `RecentActivityList.tsx` | Last 3 days of punches with photos | `GET /api/attendance/{id}/photo` | times pinned to IST (server clock is UTC) |

### 15.3 Employees
| Component | What | API | Gotchas |
|---|---|---|---|
| `EmployeeTable.tsx` | Paged, searchable list | `GET /api/admin/employees?page&pageSize&q&mode` | search debounce 300 ms; "Couldn't load employees. Try again." |
| `AddEmployeeForm.tsx` | Create employee (mode, home location, shift, optional face photo) | `POST /api/admin/employees` | **PIN shown once**; copy needs HTTPS/localhost |
| `BulkAddEmployeeForm.tsx` | CSV import | `POST /api/admin/employees/bulk` | CSV only (`.xlsx` rejected with a hint), max **1 MB**; result CSV with PINs matched **by row order** |
| `EditEmployeeDetailsButton.tsx` (1 Dec) | "Edit details" dialog: name + email ("The employee code and PIN stay the same.") | `PATCH …/{id}` `update-details` | client checks "Name is required." / "Enter a valid email address."; 409 duplicate email |
| `EmployeeActions.tsx` | Regenerate PIN, reset code, activate/deactivate, face on/off/exempt, approve/clear device; since 1 Dec **Registered browser** card (Approve / Reset) | `PATCH /api/admin/employees/{id}` `{action}` | **Never checks the result** — a failed action just refreshes |
| `ManualEntryButton.tsx` | Admin manual entry (7 days back) | `POST …/{id}/manual-entry` | – |
| `ManualEntriesWorkspace.tsx` | Employees' manual-entry requests | `PATCH /api/admin/manual-entry-requests/{id}` | – |
| `ShiftScheduleEditor.tsx` | One employee's week (0 = Sunday) | `PUT …/{id}/shift-schedule` | – |
| `EmployeeDobEditor.tsx` | Set / correct / clear date of birth on the employee page (added 26 Nov) | `PATCH …/{id}` `set-date-of-birth` | age 14–100 |
| `EmployeePicker.tsx` / `MultiEmployeePicker.tsx` | Search & pick employees | – | client-side only |
| `WfhLocationTable.tsx` | WFH / Hybrid home locations (+ 2nd home for WFH) | `PATCH …/{id}` actions | remove ignores failures |
| `FieldLocationTable.tsx` | Field ("Anywhere") roster | `PATCH …/{id}` `set-field-mode` / `clear-wfh-location` | remove ignores failures |
| `OfficeLocationForm.tsx` + `OfficeLocationMap.tsx` | Office lat/lng/radius with draggable map; since 7 Dec a top-right **Street map / Satellite + names** switch (Esri imagery + place names, as on the live map). The same map is used for the WFH and Hybrid home pickers (`WfhLocationTable.tsx`) | `PUT /api/admin/office-location` | defaults to Delhi 28.6139, 77.209 / 50 m; tries browser location; marker icons from unpkg CDN |

### 15.4 Field workers & location history
| Component | What | API & timing | Gotchas |
|---|---|---|---|
| `FieldWorkersPanel.tsx` | Roster + Journey / Assign switch | – | – |
| `VisitedPlacesPanel.tsx` | Day's route, stops, odometer vs GPS km, reimbursement | `GET …/{id}/visited-places[?date]`, `PUT …/{id}/reimbursement`, visit photos | jumps to `mostRecentDataDate` if today is empty; reimbursement uses odometer when both readings exist, else GPS |
| `VisitedPlacesMap.tsx` | Route map: gaps > 5 min dashed, direction arrows, km markers, nearby places | `GET /api/admin/places-nearby` at zoom ≥ 15, debounce 600 ms | nearby cache 3000 entries |
| `VisitDatePicker.tsx` | Month calendar with active days | `GET …/{id}/field-visit-days?month=[&any=1]` | errors → empty (silent) |
| `FieldExportDialog.tsx` | Excel export | `GET /api/admin/field-workers/export` | max 31 days |
| `AssignPlacesPanel.tsx` + `AssignPlacesMap.tsx` | Assign a day's places (search, map click, nearby, pasted link) | `GET/PUT …/{id}/assigned-places`, `places-search` (3+ chars, 600 ms), `places-parse-link`, `office-location` | max 40; same spot within ~15 m rejected; unsaved-changes confirm |
| `LocationHistoryPanel.tsx` | Hybrid/WFH route history (7-day chips + calendar) | `GET …/{id}/visited-places?view=route` | stale responses ignored |

### 15.5 Attendance calendar
`AttendanceCalendar.tsx` (dashboard calendar tab, employee page). Groups by the day the **session started** (overnight
check-out stays on its check-in day). Shows segments (TRANSIT not counted), pause reasons (geofence / permission /
**break** from resume), face badges, offline flags, leave/holiday labels. With `editable`, admin edits times →
`PATCH /api/admin/attendance/{id}` with `{ time: "HH:mm" }` (IST, placed on the record's `dayKey`; a check-out
before 6:00 AM that is not after the check-in is the next morning, the 6 AM rule). Photos → `GET /api/attendance/{id}/photo`.
**Day breakdown (since 16 Dec):** the day detail shows Worked, Permission, Away / breaks, Meetings, Overtime (in
worked) and Leave separately, then a Permissions list (real paused time, "asked" window if different, decision or
"Added by admin") and an Overtime list (until, decision, reason, summary, time worked past the shift end). Props
`permissions` / `overtime` from `loadDayExtras` (`lib/dayBreakdown.ts`); the employee page passes them, and the
dashboard calendar tab gets them (plus meetings) from `GET /api/admin/employees/{id}/attendance`. My Page's Day
Details has the same "Hours Breakdown", Permissions and Overtime blocks (`DaySummary.breakdown/permissions/overtime`),
and the phone's History day detail the same rows (`GET me/day-breakdown`).
**Manual permission:** Add manual entry has "Whole day" (check-in/out + optional permission inside it) and
"Permission only" (adds a permission to a day that already has attendance). Saved as an APPROVED TimedPermission
(`reviewedByName` "… (manual entry)") with a closed pause; must lie inside the session and not overlap another
permission (`addManualPermission` in `lib/manualEntry.ts`).

### 15.6 Requests & notifications
| Component | Page | API |
|---|---|---|
| `LeaveRequestsPanel.tsx` | `/admin/leave` | `PATCH /api/admin/leave-requests/{id}` `{decision, note}` |
| `HolidayManager.tsx` | `/admin/leave` | `POST /api/admin/holidays`, `DELETE …/{id}` (result not checked) |
| `LeaveBalancesTable.tsx` | `/admin/leave-balances` | none ("running low" = < 2 days) |
| `OvertimeStatusPanel.tsx` / `OvertimeHistoryList.tsx` | `/admin/overtime` | `PATCH /api/admin/overtime-requests/{id}` (+ photo) |
| `PermissionsWorkspace.tsx` | `/admin/permissions` | `PATCH /api/admin/timed-permissions/{id}` |
| `SupportTicketList.tsx` | `/admin/support` | `PATCH /api/admin/support/{id}` `{status, adminNote}` (resolve pushes to employee), photo |
| `NotificationsList.tsx` | `/admin/notifications` | `DELETE /api/admin/notifications` (hides for **all admins**); permission items approve/decline. Kind `PIN_FAILURES` shows as red "Wrong PINs" (since 26 Nov) |

### 15.7 Shifts
| Component | API | Gotchas |
|---|---|---|
| `ShiftTable.tsx` | `POST/PATCH/DELETE /api/admin/shifts…`, `PATCH …/{id}/assignments` | roster edits optimistic, roll back on failure ("Couldn't save the change."); delete result not checked; equal start/end rejected; end ≤ start = overnight |
| `BulkAssignModal.tsx` | `POST /api/admin/shifts/{id}/bulk-assign` | warns about conflicting shifts, doesn't block |

### 15.8 Settings & account
| Component | API | Notes |
|---|---|---|
| `AppSettingsForm.tsx` | `PUT /api/admin/settings` | check-out photo, offline check-in; toggle reverted on error |
| `LatenessThresholdForm.tsx` / `OutsideAlertForm.tsx` / `LeaveQuotaForm.tsx` / `ReimbursementRateForm.tsx` | `PUT /api/admin/settings` | 1–480 min / 0–480 (0 = off) / whole numbers / ≥ 0 |
| `AdminsPanel.tsx` | `POST /api/admin/admins` | no remove |
| `ApiKeysPanel.tsx` | `POST` / `DELETE /api/admin/api-keys` | key shown once; revoke failure silent |
| `OrgCodePanel.tsx`, `PlanPanel.tsx`, `BillingEmailForm.tsx` | – / – / `PUT /api/admin/billing-email` | org code copy; plan link to `/plans` |
| `ChangeAdminPasswordForm.tsx` | `POST /api/admin/account/password` | signs out after 2 s (all sessions invalidated) |
| `KioskDevicesPanel.tsx` | `POST` / `DELETE /api/admin/kiosk-devices` | pairing code shown once (15 min) |

### 15.9 Kiosk, camera & My Page
| Component | What | API & timing | Gotchas |
|---|---|---|---|
| `CameraCapture.tsx` | Front camera → JPEG (q 0.7) | `getUserMedia` | **needs HTTPS or localhost**; "This device doesn't support camera access." / "Camera access is required…" |
| `EmployeeCheckIn.tsx` | My Page check in / out / **Check in again** (resume) | `GET /api/kiosk/status`, `GET /api/kiosk/office-location`, `POST /api/kiosk/scan` (`mode:"session"`, no PIN) | geolocation high accuracy 10 s then rough fallback; sends `accuracy`; starts/stops browser tracking (`lib/locationTracker`); keeps a screen **Wake Lock** while working — tracking stops if the tab closes or phone locks. FIELD: auto-picks Office / Field before check-in and shows an Office / Field mode badge after (status polled every 30 s) — § 10.9 |
| `mypage/RequestButtons.tsx` | Leave / permission / **overtime** (since 26 Nov) requests from My Page; rendered inside the check-in card | `POST /api/mobile/me/leave-requests`, `…/timed-permission`, `…/overtime` (web session accepted) | dates in IST; overtime = "Expected finish" time + reason (≤ 300); a time already past today counts as tomorrow (since 11 Dec, past-midnight overtime) and the dialog says "Finishes tomorrow: …"; success "Overtime noted. Check out when you finish and add a short work summary."; 429 after the hourly limit (§ 10.13) |
| `mypage/LiveMap.tsx` | Live map on the check-in card (added 26 Nov): own position + accuracy circle, office circle for OFFICE / HYBRID / WFH-picked-office | browser `watchPosition` (high accuracy, 20 s timeout) **only while the map side is showing**; OSM tiles via react-leaflet | pill texts "Finding your location…", "Live location · accurate to N m", "Allow location for this site to see where you are.", "Can't find your location yet. Turn on location services.", "This browser can't share your location."; no fix and no office → map of India |
| `EmployeeCheckIn.tsx` card flip | When a photo is needed the card turns from map to camera; buttons become "Take photo & check in / check out"; "Back to map" turns it back | – | camera only starts on the camera side |
| `mypage/DobPrompt.tsx` | Blocking "When's your birthday?" popup (added 26 Nov) | `POST /api/mobile/me/date-of-birth` | no close button; errors shown in the popup ("Network error. Please try again." / server message / "Something went wrong (error N)…") |
| `mypage/UpcomingBirthdays.tsx` | Next 3 birthdays in the org (day + month) inside the check-in card | data from `app/my-page/page.tsx` | – |
| `mypage/MyPageSidebar.tsx`, `MyPageTabs.tsx`, `MyPageCards.tsx` | Sidebar (Today / Hours & overtime / Calendar & Requests / Leave balances, short labels when collapsed, change PIN, sign-out → `/login/employee`), **Calendar / Requests** tabs since 2 Dec (weeks start Monday; month navigation; `DayDetail` + `Stat` components; helpers `shiftMonth`, `buildCells`, `dayTitle`; browser event `mp-tab` carries `{ tab, day }`), insight & leave cards | – | styles `app/my-page/mypage.css` (`--mp-*` vars) |
| `ChangePinButton.tsx` | Employee PIN change | `POST /api/my-page/change-pin` | signs out mobile sessions |
| `mypage/MyPageThemeToggle.tsx` (5 Dec) | Sidebar row "Light theme / Dark theme" (`role="switch"`); half-second colour fade (`mp-theme-fade` class) | sets `<html data-mp-theme>`, saves localStorage **`mp_theme`** | storage blocked → still switches, just not remembered |
| `mypage/MyPageThemeScript.tsx` (5 Dec) | Inline script in `app/my-page/layout.tsx` that applies the saved theme (or the system's) before first paint | – | same server/client script trick as `ThemeInitScript.tsx`; dark styles are `html[data-mp-theme="dark"] .mp` in `mypage.css` |

---

## 16. Database (Prisma schema)

`prisma/schema.prisma` (PostgreSQL). Client: `lib/prisma.ts` — pool **max 5** (`DB_POOL_MAX`), and **photo columns are omitted by default**
(`attendance.photo`, `fieldVisit.photo`, `overtimeRequest.photo`, `supportTicket.photo`, `user.profilePhoto`) — add new photo columns there too
(a missed one caused a Supabase egress overage). Use `omit: { photo: false }` to read them.

### Models
| Group | Models |
|---|---|
| Kiosk | `KioskDevice` (org, name, `pairingCodeHash` + `pairingExpiresAt` until paired, `tokenHash` unique once paired, `pairedAt`, `lastUsedAt`; cascades on org delete) |
| Resume | `AttendanceResume` (one row per "Resume work": the undone check-out's time/photo/odometer/face + the resume's photo/face/location; indexed by `attendanceId` and `(userId, resumedAt)`); `AttendancePause.isBreak` = gap between check-out and resume |
| Security | `PinFailure` (added 26 Nov: one wrong PIN for a real employee — org, user, code, `source` WEB/MOBILE/KIOSK, `outcome` WRONG_PIN/LOCKED, IP; no relations, pruned after 14 days; indexed by `(organizationId, createdAt)` and `(userId, createdAt)`) |
| Tenant/users | `Organization` (slug, status, plan, trial), `User` (admins & employees; PIN/password hashes, `passwordChangedAt`, `dateOfBirth` (DATE, since 26 Nov), `jobTitle` (role, since 3 Dec) and `department` (unused since 4 Dec), `tokenVersion`, device binding, **browser binding** (`boundBrowserId/Label/At` plus a second slot `boundBrowser2Id/Label/At` since 15 Dec, `pendingBrowserId/Label/At`, since 1 Dec), work mode, home/home2, face flags, `active`/`deactivatedAt`), `UserToken` (activation/reset) |
| Auth infra | `RateLimitBucket`, `RefreshToken`, `PaymentEvent` |
| Diagnostics | `CheckInAttempt` (every scan attempt), `AttendanceEvent` (auto-checkout, manual entry, push sent) |
| Billing | `SignupCheckout`, `PlanChangeCheckout`, `OrganizationApiKey` |
| Shifts | `Shift`, `ShiftAssignment` (user × weekday), `ShiftReminder` |
| Attendance | `Attendance` (one row per CHECK_IN/CHECK_OUT, unique user+type+dayKey; photo, lateness, face, offline, odometer, tracking token), `AttendancePause`, `TimedPermission`, `OvertimeRequest`, `WorkSegment`, `ManualEntryRequest` |
| Field/location | `LocationPing` (`isTrail`), `FieldVisit` (`clientId` unique), `AssignedPlace`, `PlaceNameCache`, `OfficeLocation` (one per org; none = no geofence) |
| Settings/leave/misc | `AppSettings` (one per org), `PublicHoliday`, `TimeOffRequest` (`cancelledAt` since 30 Nov), `Reimbursement`, `SupportTicket`, `PushToken`, `Meeting`, `DismissedNotification`, `DeletedEmployeeArchive` |

### Enums
`Role` ADMIN/EMPLOYEE · `OrgStatus` ACTIVE/SUSPENDED · `AttendanceType` CHECK_IN/CHECK_OUT · `AttendanceMethod` QR(legacy)/PIN/AUTO/MANUAL ·
`WorkMode` OFFICE/WFH/FIELD/HYBRID · `CheckInMode` OFFICE/FIELD/HOME/TRANSIT · `LeaveType` NONE/PERMISSION/HALF_DAY ·
`FaceVerifyStatus` NOT_CHECKED/MATCHED/MISMATCH/UNAVAILABLE · `TimeOffType` CASUAL/SICK/EARNED · request statuses PENDING/APPROVED/REJECTED(/CANCELLED) ·
`AssignedPlaceStatus` PENDING/VISITED/SKIPPED · `WorkSegmentStartMethod` CHECKIN/AUTO/MANUAL · billing statuses.

### Migrations
51 migrations in `prisma/migrations/` from `20260902_init` to `20261203000000_user_work_profile` (adds `User.department`, `User.jobTitle`; § 10.14) (organizations, billing, partner API,
offline check-in, tracking token, hybrid, check-in attempt log, attendance events, second home, device binding, meetings,
then: `20261121000000_password_changed_at`, `20261123000000_kiosk_devices`, `20261125000000_attendance_resume`,
`20261126000000_multiple_resumes` (drops the one-resume-per-day unique index), `20261127000000_user_date_of_birth`
(adds `User.dateOfBirth`), `20261128000000_pin_failures` (creates `PinFailure`), `20261201000000_leave_cancelled_at`
(adds `TimeOffRequest.cancelledAt`, commit `8352a1f`), `20261202000000_browser_binding` (6 browser columns on `User`,
commit `aba4121`)). History with dates: [`changelog/CHANGELOG.md`](changelog/CHANGELOG.md).
⚠ **Apply new migrations to every database** (`npx prisma migrate deploy`) before deploying code that uses them.
Note: two migrations share timestamp `20261021000000`.

---

## 17. lib/ reference

| File | What it does |
|---|---|
| `prisma.ts` | Prisma client, pg pool, photo omit |
| `auth.ts`, `auth.config.ts`, `requireAdmin.ts`, `freshSignIn.ts`, `safeCallbackUrl.ts` | Web auth |
| `mobileAuth.ts`, `pinReset.ts`, `userToken.ts`, `trackingToken.ts`, `refreshTokenCleanup.ts`, `deviceBinding.ts` | Tokens / device |
| `credentials.ts` | PIN hashing, lookup hash, PIN generation, employee code allocation |
| `rateLimit.ts`, `cors.ts`, `readJsonBody.ts`, `clientInfo.ts`, `loadtestGuard.ts` | Request helpers |
| `organization.ts`, `orgSlug.ts`, `settings.ts`, `trial.ts`, `trialWatch.ts`, `isProduction.ts`, `appUrl.ts`, `marketingSiteUrl.ts` | Org & config |
| `email.ts`, `emailTemplates.ts`, `emailAssets.ts` (generated) | Email |
| `faceVerify.ts` | Face service client (verify, embed, delete, health) — fails open |
| `istTime.ts`, `shiftTime.ts`, `shiftAssignment.ts`, `activeSession.ts`, `attendanceHours.ts` | Time, shifts, worked hours. `activeSession.ts` `findClosedOvernightSession()` (1 Dec) = night session checked out after midnight, before shift end |
| `autoCheckout.ts`, `shiftReminders.ts`, `trackingWatch.ts`, `stationaryWatch.ts`, `employeeCleanup.ts` | Background jobs. `autoCheckout.ts` `checkOutForLeavingOffice()` (30 Nov) = OFFICE employee left the area (§ 10.2) |
| `browserBinding.ts` (1 Dec) | Employee web browser binding: `checkBrowser`, `cleanBrowserId` (16–100 chars, letters/digits/hyphens), `browserLabel` ("Chrome on Windows"), `isEmployeeBrowserSessionStale` (30 s cache), `forgetBoundBrowser`, `BROWSER_NOT_APPROVED_CODE` |
| `textFormat.ts` (1 Dec) | `formatPersonName`, `normalizeEmail` |
| `liveFix.ts` (1 Dec) | Shares the live map's latest browser reading (`setLiveFix`, `getRecentFix(maxAgeMs)`) |
| `trackingHealth.ts` (30 Nov) | `trackingStop()`, `TRACKING_STOP_TEXT`, `TRACKING_STALE_MS` 6 min, `TRACKING_PROBLEM_GRACE_MS` 3 min |
| `meetings.ts`, `offlineCheckIn.ts`, `pauseReplay.ts`, `manualEntry.ts`, `timeOff.ts`, `attendanceEvents.ts` | Attendance rules |
| `geofence.ts`, `geofenceTarget.ts`, `hybridSegments.ts`, `locationClustering.ts`, `locationTracker.ts` (browser kiosk & My Page; tracking-health store and `tracking-ended` event since 30 Nov) | Location |
| `adminNotifications.ts`, `adminCounts.ts` | Admin alerts (computed live) & badges. Since 26 Nov includes `PIN_FAILURES` (reads `PinFailure`, last 30 min, up to 2000 rows); `LEAVE_CANCELLED` (30 Nov), `NEW_BROWSER` (1 Dec) — § 12 |
| `pushNotifications.ts` | Expo push (never throws, logs `PUSH_SENT`) |
| `geocoding.ts`, `placeSearch.ts`, `routing.ts`, `nearbyPlaces.ts`, `assignedPlaces.ts`, `placeOrder.ts`, `visitedPlaces.ts`, `mapLinks.ts` | Places & routing |
| `photoUpload.ts`, `csv.ts`, `bulkEmployeeCsv.ts`, `pagination.ts`, `greeting.ts` | Misc |
| `billing/*` | plans (INR, GST 18 %), quote, gateway (fake only), provision, plan change, holds, cleanup |
| `partnerApi/*` | API keys, auth, responses, daily attendance builder |
| `kioskDevice.ts` | Kiosk pairing: 8-char codes (15 min), device tokens, `resolveKioskDevice(req, orgId)` via header `x-kiosk-device` |
| `resumeLimit.ts` | `MAX_CHECKINS_PER_DAY = 6`, `MAX_RESUMES_PER_DAY = 5` |
| `sessionVersion.ts` | `isAdminSessionStale` (password changed after sign-in; 30 s cache), `forgetPasswordChange` |
| `webEmployee.ts` | `requireWebEmployee` (My Page session as employee proof; logs `[webEmployee] refused: …`), `requireEmployee` (mobile bearer or web session), `SESSION_CHANGED_MESSAGE` |
| `actionLimit.ts` | `limitEmployeeAction(userId, action, max, windowMs = 1 h)` → 429 response or null (§ 10.13). Added 26 Nov |
| `pinFailures.ts` | `recordPinFailure()` (fire-and-forget), `PIN_ALERT_MIN = 5`, `PIN_ALERT_WINDOW_MS = 30 min`, keep 14 days (§ 10.12). Added 26 Nov |
| `signInPreloader.ts` | Tiny shared on/off switch for the sign-in preloader (`showSignInPreloader`, `hideSignInPreloader`, subscribe/get). Added 26 Nov |

### 17a. Scripts (`scripts/`)

| Script | When to use |
|---|---|
| `node scripts/find-face-duplicate.mjs <photo.jpg> [EMPxxx]` | Find which enrolled employee a photo matches (suspected duplicate enrollment). Needs `DATABASE_URL` + reachable `FACE_VERIFY_URL`. Read-only |
| `scripts/fix-overnight-checkout-daykeys.sql` | One-time repair for overnight-shift check-outs saved under the wrong `dayKey`. Run step 1 (preview) first; step 2 (update) is commented out |
| `npx tsx --env-file=.env scripts/normalize-names-emails.ts` (1 Dec) | Tidies every user's name ("Mary-Jane O'Brien") and lowercases emails. **Dry run by default**; add `--apply` to write. Skips and lists emails whose lowercase form already belongs to another account (fix those by hand) |
| `node scripts/set-seed-admin-password.cjs` | Sets the password of `SEED_ADMIN_EMAIL` to `SEED_ADMIN_PASSWORD` from `.env` (seed only creates the admin once). Writes directly to the DB in `DATABASE_URL` — careful which DB it points at |

### 17b. Design system (`design-system/`)

The **target brand**, taken from the mobile app's "Trawos Redesign" theme. Start with `design-system/BRAND.md`.
<<<<<<< HEAD
- Files: `BRAND.md` (rules), `tokens.json` / `tokens.css` (`--trawos-*`) / `tokens.ts`, `logo.svg` (the "Z-gate" mark), `components/reference.html` (open in a browser for a live visual sheet).
=======
- Files: `BRAND.md` (rules), `tokens.json` / `tokens.css` (`--trawos-*`) / `tokens.ts`, `logo.svg` (the T), `wordmark.svg` (the full logo), `components/reference.html` (open in a browser for a live visual sheet).
>>>>>>> 9ada87acb60fb98eb32db8f044d47fd837d1c3f5
- Key rules: brand orange `#ef6c00`; background `#FBF9F7`; **primary buttons are outlined, never filled**; solid fill only on dark "presence" panels; semantic colours always with a 10 % tint background; Inter font; spacing 4/8/16/24/32/48; radius 8 default (12/16 larger, 14 for sheets/dialogs, 999 pills); min tap height 50 px.
- ⚠ **Known inconsistency:** the web admin/kiosk (`app/globals.css`) still uses an older palette ("Nocturne": `#e8eaf2` background, `#f06400` orange). Use the tokens in `design-system/` for new UI, not `globals.css`.

**`app/globals.css` (487 lines) — what is actually in it** (this is the CSS the web app really uses):
| Lines | Content |
|---|---|
| 1 | `@import "tailwindcss"` (Tailwind v4, configured in CSS — there is no `tailwind.config` file; only `postcss.config.mjs`) |
| 9–17 | `:root` light tokens: `--background #e8eaf2`, `--foreground #292b31`, `--color-muted`, `--color-muted-2`, `--color-surface`, `--color-surface-2`, `--color-border`, `--color-border-soft` |
| 20–44 | `@theme inline`: maps the tokens to Tailwind classes (`bg-surface`, `text-muted`, `border-border` …), `--color-primary #f06400`, `--color-primary-dark #c05000`, font Inter (`--font-inter`), mono Geist, **custom breakpoints** `sm 500px`, `md 768px`, `lg 1100px`, `xl 1440px` (not Tailwind defaults) |
| 47–137 | `body`, `.fade-rule`, logo animations (`.logo-anim-*`), sign-in page animations (`.auth-grid`, `.auth-blip`, `.auth-chip`, `.auth-sweep`, `.auth-pulse`) |
| 149–~245 | Admin canvas background and **admin dark mode**: `html[data-admin-theme="dark"] .admin-root { … }` redefines the tokens and also **overrides Tailwind colour scales** (`--color-slate-*`, `--color-orange-*`, `--color-red-*`, `--color-amber-*`, `--color-emerald-*`, `--color-indigo-*`, `--color-sky-*` as translucent tints), plus `--admin-card #151821` |
| 249–271 | `.no-scrollbar`, product-tour animations (`.tour-card`, `.tour-pulse`) |
| 298–329 | Leaflet map styles: `.leaflet-container`, tooltip labels `.vp-label`, `.vp-hover`, pulsing marker `.vp-pulse` |
| 338–365 | `.admin-root select` (dark-mode dropdowns), lucide icon stroke width 1.7 |
| 369–421 | Page/list animations: `.page-enter`, `.admin-stagger`, `.lift`, calendar `.cal-swap` / `.cal-day`, loading `.skeleton` |
| 428–487 | Landing/kiosk animations: `.lp-rise`, `.lp-float`, `.lp-ring`, `.lp-scan`, PIN-dot fill `.lp-dot` (`lp-d1`…`lp-d4`), `.lp-result`, `.lp-grid` |

Every animation block has a `@media (prefers-reduced-motion: reduce)` override that turns it off.
**Where to look:** a colour looks wrong only in admin dark mode → the `data-admin-theme="dark"` block (because it re-maps
Tailwind's own `slate/orange/red…` classes, a component that uses e.g. `bg-red-50` looks different in dark mode). A layout
breaks at an odd width → remember the custom breakpoints above. Map label styling → the `.leaflet-*` / `.vp-*` block.

### 17c. Reports (`reports/`) — business documents, not used by code

All files were opened and read. ⚠ Several contain real-looking employee names/emails — don't share them outside the team.

| File | What's inside | Up to date? |
|---|---|---|
| `Trawos_tech_stack.pdf` (2 pp) | Prepared for a security/performance test. Three parts: Android app, backend (admin + kiosk), face service. Backend Next.js 16.4.1, React 19.2, Prisma 7.9 + pg adapter, Postgres on Supabase (Tokyo region), NextAuth v5, Zod 4, sharp, Leaflet; jose HS256 mobile tokens 15 min / 30 days; bcrypt; cron every 5 min. Mobile RN 0.81 / Expo 54 / EAS APK. Face service FastAPI + InsightFace/ArcFace on port 8000 (fails open). Hosting: one AWS EC2 (4 vCPU / 8 GB), nginx, pm2, health check `/api/health` | **Current** — versions match `package.json` |
| `inzivo-architecture-cost.pdf` (3 pp, USD) | System diagram, monthly cost table (**≈ USD 115–142 / month**, EC2 ≈ 80 %), cost per employee at 25/100/250/500, cost drivers, savings. Lists Supabase, MongoDB Atlas (face data), Resend, Expo push, OSM/Esri tiles | Superseded by the INR version |
| `inzivo-architecture-cost-inr.pdf` (4 pp, INR) | Same in rupees (**≈ INR 11,160–13,770 / month**), plus a page on onboarding a new 100-employee org (+≈ INR 2,720 / month) and optional upgrades | Current cost reference |
| `inzivo-architecture-diagrams.pdf` (5 pp) | System overview; Office/WFH/Field rules matrix; check-in flow; ping/geofence/auto-pause flow; field tracking pipeline (10 s GPS, 200 m place merge, 5-min gap rule, odometer accuracy) | ⚠ **Outdated:** no HYBRID mode (added 10 Nov 2026) |
| `inzivo-feature-overview.pdf` (6 pp, "code as of 10 Oct 2026") | Marketing site, admin console, mobile app, backend, reports, hosting; notes payment gateway and verified email domain "on hold" | ⚠ Predates HYBRID |
| `inzivo-development-timeline.pdf` (1 p) | 8-week Nov–Dec grid: security/launch prep, payment gateway, tenant management, privacy → mobile/field testing, load test, pilot + Play Store, release | Plan only |
| `inzivo-launch-plan.pdf` (2 pp, 27 Oct 2026) | Pre-launch checklist (MUST/SHOULD/CONFIRM: HTTPS only, privacy policy, backups, app ID, Play Store listing, offline check-in, payment gateway, tests, shared rate limiter, load test, pilot) and a 9-week plan 2 Nov–31 Dec 2026 (feature freeze 27 Nov, RC 24 Dec, launch ready 31 Dec) | Partly open: the mobile `app.json` still has cleartext traffic, `RECORD_AUDIO` and the `com.anonymous.checkinapp` ID; offline check-in is now built |
| `inzivo-project-portfolio.pdf` (28 pp, Oct 2026) | Full sales/portfolio deck: business case, product figures (98 endpoints, 12 admin screens, 15 app screens, 31 tables), features, architecture, security, GPS accuracy test, roadmap | ⚠ Says "AWS Mumbai / PostgreSQL 17" while the tech-stack doc says Supabase Tokyo. Superseded by v2 |
| `inzivo-project-portfolio-v2.pdf` (10 pp) | Condensed deck + roadmap page | ⚠ **Claims more than the code has:** says payment gateway, verified email domain and a "live-face check" are delivered — the code has only the fake billing adapter (`lib/billing/adapters/fake.ts`) and no liveness check |
| `attendance_EMP111-EMP142_last7days.pdf` (1 p) | 7-day attendance grid 11–17 Nov 2026 for 31 employees: code, name, mode (OFC/HYB/WFH), daily in/out with late / auto / next-day flags, In / Not in / No out counts | Current sample of the attendance export |
| `inzivo-competitor-analysis.xlsx` (5 sheets) | At a Glance (vs Keka, greytHR, Zoho People, Truein, Connecteam, Hubstaff); Prices (₹); What to Improve (priority list); Competitor Details; Trawos Feature Lists | Business doc |
| `field-tracking-accuracy-data-usage.xlsx` (4 sheets, 7 Oct 2026) | Summary (data use per GPS interval, e.g. 10 s ≈ 0.60 MB/day); Accuracy records (odometer vs GPS distance, one 135 km trip 98.4 % accurate); Interval simulation (15–300 s); Data usage findings (recommends 15 s) | Useful background for § 10.2 tuning |
| `bulk-add-employees.csv` | Header `Name,Email,WorkMode,HomeLatitude,HomeLongitude,HomeRadius`; 11 OFFICE rows. Use as a template for the admin bulk import (`employees/bulk`, ≤ 50 rows) | Template |
| `app-screens/*.png` (8) | Login, dashboard, check-in, places, navigation, requests, history, profile. `_illustrative.txt` says they are **drawn designs, not real screenshots** | Design mock-ups |

**Which to trust:** for facts, trust the code and this document first, then `Trawos_tech_stack.pdf` and the INR cost PDF.
The diagrams, feature overview and portfolio decks are older snapshots and may describe things differently.

---

## 18. External services

| Service | Used for | Config | If it's down |
|---|---|---|---|
| PostgreSQL (Supabase) | everything | `DATABASE_URL` | app fails; `/api/health` 503; rate limiter throws too |
| Face verify service (InsightFace, via Tailscale) | `/verify`, `/embed`, delete | `FACE_VERIFY_*` | check-ins **allowed** with `UNAVAILABLE`; `FACE_SERVICE` / `FACE_MISSED` notifications (the banner component is no longer mounted) |
| Expo Push (→ FCM) | all pushes | none (tokens from app) | silently not delivered; see `AttendanceEvent` `PUSH_SENT` |
| Resend | emails | `RESEND_API_KEY`, `EMAIL_FROM` | prod throws on send; dev logs to console |
| openrouteservice | routes, matrix, place search | `ORS_API_KEY` | straight-line fallback; search falls back to Nominatim |
| Nominatim (OSM) | reverse geocode / search | — (1 req/s) | unnamed places |
| Overpass | nearby places on admin map | — | 502 from `places-nearby` |
| OSM / ArcGIS tiles, unpkg | web maps | CSP allows them | blank map tiles |

---

## 19. Important constants

| Constant | Value | File |
|---|---|---|
| Mobile access / refresh token | 15 min / 30 days | `lib/mobileAuth.ts` |
| PIN length | 6–10 digits | `lib/credentials.ts` |
| PIN guess limit | 10 / 5 min, 30 / hour | `lib/rateLimit.ts` |
| Scan / status / location IP limits | 20 / 60 / 120 per min | routes |
| Body limit / photo limit | 6 MB / 4 MB, resized to 640 px | `lib/photoUpload.ts` |
| Photo retention | 45 days | `kiosk/scan` |
| Offline max age / future slack | 6 h / 2 min | `lib/offlineCheckIn.ts` |
| Geofence default radius | 50 m (hybrid home 100 m) | `lib/geofence.ts` |
| Ping accuracy cut-off | 150 m | `pauseReplay.ts`, location route |
| Auto-pause | 3-ping streak, gaps ≤ 5 min, 10 min grace | `lib/pauseReplay.ts` |
| Live threshold | 3 min | `components/DashboardWorkspace.tsx` |
| Hybrid transit window | 45 min | `lib/hybridSegments.ts` |
| Auto-checkout | warn +10 min after target, check out +5 min after warning, 36 h lookback | `lib/autoCheckout.ts` |
| Silent tracking | 10 min, re-alert 30 min, give up 6 h | `lib/trackingWatch.ts` |
| Shift reminders | 10 min before; 5–60 min after | `lib/shiftReminders.ts` |
| Deactivated employee deletion | 7 days | `lib/employeeCleanup.ts` |
| PIN reset code | 24 h, 5 tries; reset token 10 min | `lib/pinReset.ts` |
| Trial | 7 days, 5 employees | `lib/trial.ts` |
| Assigned places | max 40 / day | `lib/assignedPlaces.ts` |
| Manual entry window | 7 days back | `lib/manualEntry.ts` |
| CSV row cap | 50,000 | `lib/csv.ts` |
| Partner API | 120 req/min per org | `lib/partnerApi/withAuth.ts` |
| DB pool | 5 per process | `lib/prisma.ts` |
| Check-ins per day (resume) | 6 (= 5 resumes) | `lib/resumeLimit.ts` |
| Browser location tolerance | accuracy ≤ **100 m** accepted at check-in (`IMPRECISE_LOCATION_M`, was 300 m until 30 Nov); `kiosk/status` still 300 m | `kiosk/scan`, `kiosk/status` |
| Grace outside the work area before pause | **5 min** (was 10 until 30 Nov) | `lib/pauseReplay.ts` `GRACE_PERIOD_MS` |
| OFFICE auto check-out on leaving | 3 reliable pings in a row outside, no permission | `kiosk/location`, `lib/autoCheckout.ts` |
| "Tracking stopped" (My Page) | no ping for 6 min; problem must last 3 min | `lib/trackingHealth.ts` |
| My Page location reuse | map reading ≤ 30 s (check-in) / ≤ 45 s (pings); timeouts 8 s precise, 15 s rough | `components/EmployeeCheckIn.tsx`, `lib/locationTracker.ts`, `lib/liveFix.ts` |
| Browser binding cache | 30 s | `lib/browserBinding.ts` `CACHE_MS` |
| Tab trust window | 12 h (sliding) | `components/TabSecurity.tsx` `TRUST_WINDOW_MS` |
| Leave-cancelled / new-browser alerts | last 7 days / last 14 days | `lib/adminNotifications.ts` |
| My Page calendar range | first attendance month → 12 months ahead | `components/mypage/MyPageTabs.tsx` |
| Kiosk pairing code | 8 chars, 15 min; max 20 devices / org | `lib/kioskDevice.ts`, admin route |
| Activation link / password reset link | 72 h / 60 min | `api/register`, `api/password-reset/request` |
| Paid checkout hold | 45 min | `api/signup/checkout`, `lib/billing/planChange.ts` |
| Admin session version cache | 30 s | `lib/sessionVersion.ts` |
| Wrong-PIN alert | ≥ 5 in 30 min; rows kept 14 days | `lib/pinFailures.ts` |
| Employee request limits | leave 10 / h, overtime 10 / h, permission 15 / h, date of birth 10 / h | `lib/actionLimit.ts` + routes |
| Date of birth age range | 14–100 years | `me/date-of-birth`, admin `set-date-of-birth` |
| Sign-in preloader | min 5 s, fade 450 ms, max 30 s | `components/SignInPreloaderHost.tsx` |
| Upcoming birthdays shown | 3 | `app/my-page/page.tsx` |

---

## 20. Logging & diagnostics tables

Use these first when investigating a user complaint:

| Where | What you learn |
|---|---|
| **`CheckInAttempt`** table | Every check-in/out attempt with `outcome`, `reasonCode` (INVALID_PIN, OUTSIDE_AREA, MOCK_LOCATION, FACE_MISMATCH, OFFLINE_*, ALREADY_CHECKED_IN, …), HTTP status, source (KIOSK/MOBILE), IP, coordinates, app version/device, duration. ⚠ reasonCode is derived from the error **message text** — changing a message can change its code. |
| **`AttendanceEvent`** table | `AUTO_CHECKOUT` (with `detail.trigger`: STALE_PREVIOUS_DAY, PERMISSION_END, SHIFT_END, OVERTIME_END), `AUTO_CHECKOUT_WARNING`, `MANUAL_ENTRY`, `PUSH_SENT` (devices / delivered / errors), `WORK_RESUMED` |
| `AttendanceResume` | every "Resume work": which check-out was undone and when, face status of the resume |
| `KioskDevice` | paired kiosks, `pairedAt`, `lastUsedAt` (is the kiosk still in use?) |
| `CheckInAttempt.source` | `KIOSK`, `MOBILE` or **`WEB`** (My Page); new reason codes `RESUME_REJECTED`, `LOCATION_IMPRECISE` |
| **`PinFailure`** | wrong PINs per employee (source WEB/MOBILE/KIOSK, WRONG_PIN/LOCKED, IP) for the last 14 days — "who is guessing this person's PIN, from where?" |
| `RateLimitBucket` `emp-action:*` | per-employee request limits (§ 10.13) |
| `LocationPing` | raw pings (`isTrail` for field samples) |
| `AttendancePause`, `WorkSegment` | why time was paused / which segment |
| `RateLimitBucket` | key like `scan:<ip>`, `pin-guess:<org>:<code>` — delete a row to unblock |
| `RefreshToken`, `User.tokenVersion`, `User.boundDeviceId/pendingDevice*` | session / device problems |
| Server logs (Vercel / terminal) | lines like `[POST /api/kiosk/scan] Unhandled error`, `[employeeCleanup]`, `[partner-api] Unhandled error`, `[GET /api/health]` |
| `/api/health` | DB and face-service status |
| Prisma query logs | in development (`.dev-server.log`) |

Request headers from the mobile app (`X-App-Version`, `X-App-Device`, `X-App-Platform`, `X-App-Device-Id`) identify which build/phone sent a request.

---

## 21. Troubleshooting — where to find the issue

| Symptom | Likely cause | Look here |
|---|---|---|
| Server won't start: "Missing required environment variable" | `DATABASE_URL` / `MOBILE_JWT_SECRET` | `instrumentation.ts`, `.env` / Vercel env |
| Every mobile request 401 | `MOBILE_JWT_SECRET` changed/missing, token expired & refresh failed | `lib/mobileAuth.ts`, `mobile/refresh` |
| Bare 500 from Prisma on first query | DB URL wrong / DB down / pool exhausted (`EMAXCONNSESSION`) | `lib/prisma.ts` (`DB_POOL_MAX`), DB provider dashboard, `/api/health` |
| Many 429 from one office | all clients share an IP / wrong `TRUSTED_PROXY_HOPS` | `lib/rateLimit.ts`, `RateLimitBucket` |
| Employee "Not recognized" | wrong PIN/code, inactive, wrong org | `CheckInAttempt` (`INVALID_PIN`), `User.active` |
| Employee locked out of PIN | PIN-guess buckets | `RateLimitBucket` `pin-guess:*` |
| "Registered to a different phone" | device binding | admin → employee page → Approve/Reset device; `lib/deviceBinding.ts` |
| Login asks to set PIN | `pinMustChange` (new employee / regenerated PIN) | expected — app uses set-initial-pin |
| "Outside the permitted area" but user is there | wrong office/home coords or radius, GPS accuracy | `/admin/office-location`, employee home location, `lib/geofenceTarget.ts` |
| Check-in passed without face check | face service down → `UNAVAILABLE` | `FACE_VERIFY_URL`, `/api/health`, `/admin/notifications` (FACE_SERVICE / FACE_MISSED), "face skipped" badge on the dashboard status tab |
| Face mismatch for the right person / suspected duplicate | bad enrollment | re-enroll via employee page; `scripts/find-face-duplicate.mjs` |
| Employee shows Offline on dashboard | no ping in 3 min: phone killed app, no network, token 403 | `LocationPing` for user; mobile app tracking; `kiosk/location` 403 (tracking token) |
| Pings arriving but no auto-pause | accuracy > 150 m, gaps > 5 min, approved permission active, HYBRID in transit, FIELD not in OFFICE segment | `kiosk/location`, `lib/pauseReplay.ts` |
| No auto check-out / no shift reminders / no trial emails | cron not called or `CRON_SECRET` mismatch | external scheduler → `/api/cron/tracking-watch` |
| Strange auto check-out | see `AttendanceEvent` AUTO_CHECKOUT `detail.trigger` | `lib/autoCheckout.ts`, `kiosk/scan` stale close, `kiosk/location` permission end |
| Overnight shift check-out blocked | wrong `dayKey` on old rows | `scripts/fix-overnight-checkout-daykeys.sql`, `lib/activeSession.ts` |
| Push not received | no `PushToken`, Expo/FCM issue | `AttendanceEvent` `PUSH_SENT`, `PushToken` table, `lib/pushNotifications.ts` |
| Emails not arriving | Resend key / sender domain | `lib/email.ts`, Resend dashboard |
| Photo returns 404 | older than 45 days (deleted) | `expireOldPhotos` in `kiosk/scan` |
| Offline check-in rejected | `OFFLINE_*` codes | `AppSettings.offlineCheckInEnabled`, `lib/offlineCheckIn.ts` |
| Timed permission had no effect | no location ping during the window (pause opens on the first ping at/after the start); add it by hand (Add manual entry → Permission only) | `/admin/permissions`, `lib/manualEntry.ts` |
| Can't add employee (403) | trial limit (5) | `lib/trial.ts`, `/plans` |
| Admin / employee logged out when opening a new tab | `TabSecurity`: since 3 Dec only if this browser had no signed-in tab for 12 h (or localStorage is blocked / cleared) | `components/TabSecurity.tsx`, localStorage `tab_auth_at` |
| Employee web login: "This account is registered to a different browser…" | browser binding (since 1 Dec) — new browser, private window or cleared site data | admin → employee page → **Registered browsers** (up to two) → Approve (fills the free slot) / Remove; `User.pendingBrowser*`; `NEW_BROWSER` alert |
| Employee signed out of My Page right after admin approved / reset a browser | expected: old browser's session dropped within ~30 s | `lib/browserBinding.ts`, `lib/auth.config.ts` |
| "Something went wrong on our side…" on employee login | not a PIN problem — server error (DB down, missing migration e.g. browser columns) | server log; `npx prisma migrate deploy` |
| OFFICE employee checked out by itself in the middle of the day | was outside the office area for 20 min in a row without a permission (since 4 Dec; 30 Nov – 4 Dec: 3 pings outside) | `AttendanceEvent` `AUTO_CHECKOUT` trigger `LEFT_AREA`; § 10.2; employee uses "Check in again" |
| My Page "Tracking stopped." box | permission off, no GPS fix, server unreachable or nothing sent for 6 min | § 10.9, `lib/trackingHealth.ts`; press Restart; keep tab open & screen awake |
| "Your device is taking too long to find your location…" | no location within the retries (8 s + 15 s + 15 s) | turn on location / Wi-Fi; `components/EmployeeCheckIn.tsx` `getPosition()` |
| Admin got no "Approved leave cancelled" alert | leave cancelled before 30 Nov (no `cancelledAt`), or cancelled some other way than `PATCH me/leave-requests/[id]` | `TimeOffRequest.cancelledAt`, `lib/adminNotifications.ts` |
| Night-shift employee shows "Not in yet" / can't "Check in again" after midnight | fixed 1 Dec for kiosk scan/status + dashboard; mobile API routes not covered | `lib/activeSession.ts` `findClosedOvernightSession()` |
| Edit details → 409 "Email already in use." | email exists in **any** organization (case ignored) | `PATCH …/employees/[id]` `update-details` |
| Fresh `npm run dev` fails on Windows after 2 Dec | Next.js 16.4.6's native SWC file (`@next/swc-win32-x64-msvc`) blocked by Windows **Smart App Control**; falls back to WASM and Turbopack won't run | keep an already-running dev server; wait until Windows trusts the file or ask IT about Smart App Control; check `.next/dev/logs/next-development.log` |
| Badges/notifications not updating instantly | per-instance cache 5–15 s | `badge-counts` route |
| Route planning straight lines | ORS key missing / ORS down | `lib/routing.ts` |
| Admin map blank | tile CDNs blocked by network / CSP | `next.config.ts` CSP `img-src` |
| Partner integration error | API key revoked / rate limit | `requestId` in error, `OrganizationApiKey`, logs `[partner-api]` |
| Signup/payment fails in production | `BILLING_PROVIDER=fake` throws in prod | `lib/billing/gateway.ts` |
| Deleted employee data needed | archive CSV | `/admin/employees/deleted` |
| Office kiosk PC says "outside the office area" | desktop has no GPS; location from IP/Wi-Fi | pair it: `/admin/kiosk-devices` (§ 10.8); check `localStorage.kiosk_device_token` on the kiosk |
| Paired kiosk stopped working as "at office" | device removed by admin / token lost (browser data cleared) | `KioskDevice` row, re-pair with a new code |
| "Your device could only locate you to within about N m" | browser accuracy > 100 m (300 m before 30 Nov) — laptops hit this more now | user turns on Wi-Fi/location; or pair the kiosk |
| "Check in again" / resume refused | offline, limit of 6 check-ins, shift ended, not checked out | § 10.7, `lib/resumeLimit.ts`, `CheckInAttempt` `RESUME_REJECTED` |
| Resume not offered at all | `AttendanceResume` migration not applied | server log `[status] resume lookup failed`; run `prisma migrate deploy` |
| Worked hours lower after a resume | the gap is a break (`AttendancePause.isBreak`) | expected |
| Admin signed out everywhere | password changed or reset (`passwordChangedAt`) | expected; § 8 |
| Admin can't sign in after resetting | reset link expired (60 min) or already used (`invalid_or_expired`) | request a new link; `UserToken` table |
| Activation email never arrived | Resend failure (`emailSent:false`) or link expired (72 h) | `/activate` → resend form; logs `[POST /api/register] Failed to send the activation email` |
| "Organization code already taken" but no such org | slug held by an in-progress paid checkout (45 min) | `SignupCheckout` (status PENDING, `holdExpiresAt`) |
| Payment done but org/plan not created | webhook failed / NEEDS_ATTENTION (amount mismatch) | `PaymentEvent.outcome`, `SignupCheckout`/`PlanChangeCheckout` status, webhook logs |
| Error page shows "Reference: …" | production hides the message | search the digest in server logs |
| "Too many connections" / `EMAXCONNSESSION` | session pooler limit (15) | set `DATABASE_POOL_URL` (transaction pooler) or lower `DB_POOL_MAX` |
| **Whole admin console errors after deploying the 26 Nov code** | `PinFailure` table missing (migration not applied) — `app/admin/layout.tsx` loads notifications without a try/catch | run `npx prisma migrate deploy`; [`changelog/CHANGELOG.md`](changelog/CHANGELOG.md) (2026-11-26) |
| Admin employee page / DOB save errors (column `dateOfBirth` does not exist) | `20261127000000_user_date_of_birth` not applied | `npx prisma migrate deploy` |
| Employee can't use My Page — "When's your birthday?" popup won't close | by design until a DOB is saved | employee saves it, or admin sets it on the employee page (§ 10.11) |
| "Your date of birth is already saved. Ask your admin to change it." | DOB can be given only once by the employee | admin → employee page → Date of birth |
| "Too many requests in a short time. Please wait a few minutes and try again." | per-employee hourly request limit | § 10.13; `RateLimitBucket` `emp-action:<action>:<userId>` (delete to unblock) |
| Admin sees "Repeated wrong PIN attempts" | ≥ 5 wrong PINs in 30 min for that employee | `PinFailure` rows (source, IP); regenerate the PIN if it wasn't them |
| My Page actions return 401 "Your sign-in has changed or expired…" | another account signed in from another tab, or session expired | server log `[webEmployee] refused: …` |
| Sign-in shows the preloader for 30 s, then nothing | destination page never opened (redirect or server error) | browser Network tab, server log; `components/SignInPreloaderHost.tsx` |
| Sign-in "feels slow" (always ≥ 5 s) | the preloader's 5 s minimum | `MIN_MS` in `components/SignInPreloaderHost.tsx` |
| My Page map grey / "Allow location for this site…" | tiles blocked, or location denied | `components/mypage/LiveMap.tsx`, browser site settings |

---

## 22. Known quirks / gaps

- **No `.env.example`** in this folder (README and `lib/appUrl.ts` refer to it).
- **README is partly outdated** (§ 1).
- **No cron schedule configured** in the repo — something external must call `/api/cron/tracking-watch`.
- `instrumentation.ts` daily cleanup assumes a long-lived server; on Vercel it runs only on cold starts.
- **Real payment gateway not implemented** (fake only; throws in production).
- No automated tests; only `npm run lint`.
- Several routes have no top-level try/catch (kiosk/location, kiosk/status, mobile data routes) → unexpected DB errors are bare 500s.
- Admin `support` GET passes `?status` to Prisma unvalidated; `holidays` GET doesn't validate `?year`.
- `UserToken` schema comment says "activation only" but PASSWORD_RESET exists.
- Seed script prints the admin password.
- Duplicate migration timestamp `20261021000000` (works, runs alphabetically).
- `eas.json` here is unused (Expo leftover).
- ⚠ **`AttendanceResume.checkOutPhoto` and `resumePhoto` are not in the default photo `omit` in `lib/prisma.ts`**, so any
  query that loads AttendanceResume rows without a `select` pulls photo bytes (the same kind of mistake once caused a
  Supabase egress overage). Worth adding them to the omit list.
- The schema comment on `AttendanceResume` / `Attendance.resumes` still says "at most one per day", but migration
  `20261126000000_multiple_resumes` removed that limit (now up to 5 resumes, enforced in code).
- The mobile app does not support "Resume work" yet (web My Page only).
- Kiosk pairing codes are 8 characters / 15 min; the kiosk keeps its token in browser localStorage — clearing site data un-pairs it.
- (26 Nov) `app/admin/layout.tsx` calls `getAdminNotifications()` with no try/catch — any failing alert query (e.g. a
  missing table) takes down every admin page, not just the notifications.
- (26 Nov) In `prisma/schema.prisma` the `PinFailure` model was inserted between the `CheckInAttempt` comment and the
  `CheckInAttempt` model, so that comment now sits above `PinFailure`. The `pin_failures` migration comment says "web and
  phone" but kiosk failures are recorded too.
- (26 Nov) The DOB and PIN-failure migrations are dated 27 / 28 Nov although committed on 26 Nov (harmless).
- (26 Nov) Date of birth is asked only on web My Page; the mobile app has no screen for it.
- (26 Nov) The sign-in preloader adds a fixed minimum of 5 s to every web sign-in.
- (30 Nov) ~~The mobile app ignores `reason: "LEFT_AREA"` and has no "Check in again".~~ Fixed in the app: "Check in
  again" since 1 Dec (`4e24e92`), "Checked out automatically" card since 4 Dec (`0978869`). (26 Nov's "mobile app has no
  date-of-birth screen" is also out of date: it has one since 1 Dec.)
- (30 Nov) Just *applying* for a timed permission (still PENDING) protects an OFFICE employee from the leave-area check-out.
- (30 Nov) Accuracy tolerance is 100 m in `kiosk/scan` but still a hard-coded 300 m in `kiosk/status`.
- (30 Nov) Commit `5a8efe1` also changed things its message doesn't mention: 300 → 100 m tolerance, `needsDateOfBirth` in `GET /api/mobile/me`.
- (1 Dec) Commit `17a4bc1` "birthday date added and multiple checkins" contains **no birthday code** (night shifts,
  location retries, tracking-warning timing). The overnight rule is only in kiosk scan/status, not the mobile routes.
- (1 Dec) Browser binding: a browser with no id (localStorage blocked, sessions from before 1 Dec) is let through; a
  private window or cleared site data counts as a new browser (admin must approve again).
- (1 Dec) `User.email` is unique **case-sensitively** in the DB but matched case-insensitively in code — run
  `scripts/normalize-names-emails.ts` (dry run first) to find accounts that differ only by case.
- (1 Dec) Changing an employee's email via "Edit details" doesn't notify them or sign out sessions.
- (1 Dec) My Page Title Case relabelling is partial (e.g. "time outside your area is excluded" stayed lowercase).
- (2 Dec) The Activity tab is gone; its info (punch times, late badges) now lives in the calendar Day Details.
- (2 Dec) My Page sends every worked day of the employee's history to the browser — may get heavy for long-serving staff.
- (2 Dec) After pulling Next.js 16.4.6 run `npm install`; on the Windows dev PC Smart App Control can block the new SWC
  binary, so a freshly started `next dev` fails (§ 21).
- (3 Dec) Commit `084c9d5` "calander update" is about **tab titles and TabSecurity**, not the calendar.
- (4 Dec) `User.department` is still in the database but nothing reads or writes it; 3 employees keep a stale value.
- (4 Dec) The role is free text: the same job can be spelled differently ("Data Processor" vs "Data processor" are both kept as typed when mixed case).
- (4 Dec) The 20-minute OFFICE auto check-out depends on pings arriving; a gap in pings longer than the streak gap
  restarts the count, so a phone that stops sending while away may never be checked out (the "Tracking stopped" rules apply instead).
- (4 Dec) Browser binding is off whenever `NODE_ENV` ≠ `production` — make sure the live server runs a production build.
- (4 Dec) `GET /api/mobile/me/birthdays` returns 5; the phone app shows 2, My Page shows 3.
- (5 Dec) The redesign (`98bf609`) came after the dark theme and put some **fixed light colours back** (e.g. the map's
  status label `rgba(255,255,255,0.92)` / `#1a1512`, the timeline's "Now" tag `#1a1512` and white marker, white text on
  gradient tiles). In dark mode these show as light patches; switch them to `--mp-*` variables if it looks wrong.
- (5 Dec) The holiday tile theme is guessed from the holiday's name with simple word matches (e.g. any name containing
  "national" gets the flag, "tamil" gets the harvest tile); unknown names get 🎉.
- (5 Dec) The theme choice is per browser (localStorage), not saved to the employee's account.
- (3 Dec) `tab_auth_at` (12 h tab trust) is never cleared on sign-out; harmless because the session cookie is cleared.
