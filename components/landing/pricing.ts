/**
 * PRICING CONFIG — the only file to edit when prices or plan contents change.
 * Everything in the pricing section renders from here.
 *
 * Prices are INR per active employee per month, exclusive of GST.
 * `annual` is the effective per-month price when billed yearly (a flat 20% off
 * the monthly rate). Change the numbers and the whole section follows,
 * including the savings badge, which is computed, not hard-coded.
 */

export type Plan = {
  id: string;
  name: string;
  tagline: string;
  monthly: number | null; // null renders as "Custom"
  annual: number | null;
  minSeats: number | null;
  featured?: boolean;
  cta: string;
  /** What this plan adds on top of the previous one. */
  inheritsFrom?: string;
  features: string[];
  /** Deliberately called out as *not* included, so the ladder is honest. */
  absent?: string[];
};

export const CURRENCY = "₹";

// Bump whenever a price or minSeats value below changes — checkin-app's
// lib/billing/plans.ts (the server-side pricing mirror that actually
// computes what a checkout charges) carries the same constant, and a
// mismatch is how /signup knows to show "prices were updated" instead of
// silently trusting a stale link. The two files can't literally share code
// across repos, so this is kept in sync by hand — see checkin-app's file
// for the other half of this pair.
export const PRICING_VERSION = "v1";

// Matches checkin-app's lib/billing/plans.ts MAX_SELF_SERVE_SEATS — beyond
// this the pricing calculator below points people at "Talk to sales"
// instead of a self-serve total.
export const MAX_SELF_SERVE_SEATS = 500;

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    tagline: "One location, one shift pattern, no paperwork.",
    monthly: 50,
    annual: 40,
    minSeats: 10,
    cta: "Get started",
    features: [
      "Mobile check-in on iOS and Android",
      "Push notifications for shift and check-out reminders",
      "Photo-verified check-in and check-out",
      "One geofenced office location",
      "Employee ID + PIN sign-in, bcrypt-hashed",
      "Self-service timesheet for every employee",
      "Live 'who's in right now' dashboard",
      "Attendance CSV export",
      "Up to 3 admin accounts",
    ],
    absent: ["Shift rosters", "Leave workflow", "Field tracking"],
  },
  {
    id: "growth",
    name: "Growth",
    tagline: "The full HR loop — shifts, leave, overtime, approvals.",
    monthly: 100,
    annual: 80,
    minSeats: 20,
    featured: true,
    cta: "Get started",
    inheritsFrom: "Starter",
    features: [
      "Unlimited office locations and geofences",
      "Shift library with grace periods and night shifts",
      "Bulk-assign rosters to whole departments",
      "Leave requests, balances and holiday calendar",
      "Overtime requests with photo evidence",
      "Work-from-home mode against a registered address",
      "Timed permissions for short personal breaks",
      "In-app support inbox with screenshots",
      "Bulk employee import and soft-delete restore",
      "Unlimited admin accounts with role scoping",
    ],
    absent: ["Live field tracking", "Face enrolment"],
  },
  {
    id: "scale",
    name: "Scale",
    tagline: "For teams whose work happens away from a building.",
    monthly: 175,
    annual: 140,
    minSeats: 25,
    cta: "Get started",
    inheritsFrom: "Growth",
    features: [
      "Anywhere work mode with geofencing switched off",
      "Live location pings every 2 minutes while on the clock",
      "Field visit trail with per-stop photos and dwell time",
      "Distance-based travel reimbursement figures",
      "Face enrolment on top of the presence photo",
      "Mock-GPS detection enforced server-side",
      "Biometric app unlock and background tracking",
      "REST API and webhooks for payroll handoff",
      "Priority support with a named engineer",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Your infrastructure, your retention policy, our software.",
    monthly: null,
    annual: null,
    minSeats: null,
    cta: "Talk to sales",
    inheritsFrom: "Scale",
    features: [
      "Self-hosted or dedicated single-tenant database",
      "SSO via SAML or OIDC, SCIM user provisioning",
      "Custom data-retention and photo-purge schedules",
      "Signed DPA, audit log export, security review",
      "Uptime SLA and migration from your current system",
      "Onboarding and admin training for your HR team",
    ],
  },
];

export type PlanTotal = {
  effectiveSeats: number;
  perMonth: number;
  billedNow: number;
};

/**
 * Live seat-count pricing for the calculator on the pricing section — pure,
 * so it can be called straight from the render loop. Returns `null` for a
 * plan with no self-serve price (Enterprise). Below a plan's `minSeats`,
 * `effectiveSeats` clamps up to that minimum rather than pricing a seat
 * count the plan doesn't actually support — the caller decides how to
 * surface that ("priced at minimum N seats"). Seats above
 * MAX_SELF_SERVE_SEATS are the caller's responsibility to redirect to
 * "Talk to sales"; this function doesn't refuse them, it just prices them.
 */
export function computeTotal(plan: Plan, annual: boolean, seats: number): PlanTotal | null {
  const price = annual ? plan.annual : plan.monthly;
  if (price === null) return null;
  const effectiveSeats = Math.max(seats, plan.minSeats ?? 1);
  const perMonth = price * effectiveSeats;
  const billedNow = perMonth * (annual ? 12 : 1);
  return { effectiveSeats, perMonth, billedNow };
}

/** Rounded, for the "save N%" badge on the billing toggle. */
export const ANNUAL_SAVING_PCT = (() => {
  const paid = PLANS.filter((p) => p.monthly && p.annual);
  if (!paid.length) return 0;
  const avg =
    paid.reduce((acc, p) => acc + 1 - p.annual! / p.monthly!, 0) / paid.length;
  return Math.round(avg * 100);
})();

export const PRICING_FAQ = [
  {
    q: "What counts as a billable employee?",
    a: "Any employee who is active in the console during the billing month. Someone you deactivate stops being billed from the next cycle, and their historical records stay readable and exportable at no cost.",
  },
  {
    q: "Is there a setup or hardware fee?",
    a: "No. Trawos runs on the phones your team already carries and a browser for the admin console — there is no proprietary terminal to buy, no biometric scanner to wire in, and no per-location charge. The app is free on both stores.",
  },
  {
    q: "What happens after the 7-day trial?",
    a: "The trial runs for 7 days from the moment you activate your account, with no card on file and up to 5 employees. We email you two days before it ends. When it ends the account is paused — you and your employees can't sign in or check in — until you choose a plan, and choosing one switches it straight back on.",
  },
  {
    q: "Can we change plans mid-term?",
    a: "Upgrade at any time and the difference is pro-rated onto your next invoice. Downgrades take effect at the end of the current term so you are never cut off mid-month.",
  },
  {
    q: "Do you bill in currencies other than INR?",
    a: "Yes — USD, AED and GBP are available on annual contracts. The listed INR prices are exclusive of GST, which is added for Indian customers.",
  },
];
