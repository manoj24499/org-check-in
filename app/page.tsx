import Link from "next/link";
import { Geist_Mono, Inter_Tight } from "next/font/google";
import {
  ArrowRight,
  Camera,
  CircleCheck,
  KeyRound,
  MapPin,
  Radar,
  ShieldCheck,
  User,
} from "lucide-react";
import { Wordmark } from "@/components/Logo";
import LandingSections, { NAV_TABS } from "@/components/landing/LandingSections";

/* Home page (trawos.com). Visual redesign of 17 Dec 2026: the text, the two sign-in routes and the sections are the
   same as before; only the presentation changed. Server component, CSS-only motion (lp-* in app/globals.css). */

const display = Inter_Tight({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-display" });
const mono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-lp-mono" });

const FEATURES = [
  { icon: Camera, label: "Presence photo" },
  { icon: MapPin, label: "Geofence check" },
  { icon: Radar, label: "Live location" },
];

const STEPS = [
  {
    icon: KeyRound,
    title: "Sign in",
    body: "Employees sign in with their organization code, employee ID and PIN.",
  },
  {
    icon: Camera,
    title: "Photo and place verified",
    body: "A quick presence photo and a geofence check confirm you are on site.",
  },
  {
    icon: CircleCheck,
    title: "You're checked in",
    body: "Your time is logged straight away and shows up for your admin.",
  },
];

/* The three checks shown inside the product picture (same labels as the old floating chips). */
const CHECKS = [
  { icon: MapPin, label: "Inside geofence" },
  { icon: Radar, label: "Live location on" },
  { icon: ShieldCheck, label: "Photo verified" },
];

const CORNERS = [
  "left-3 top-3 border-l-[1.5px] border-t-[1.5px] rounded-tl-md",
  "right-3 top-3 border-r-[1.5px] border-t-[1.5px] rounded-tr-md",
  "bottom-3 left-3 border-b-[1.5px] border-l-[1.5px] rounded-bl-md",
  "bottom-3 right-3 border-b-[1.5px] border-r-[1.5px] rounded-br-md",
];

const MONO = "font-[family-name:var(--font-lp-mono)]";

export default function HomePage() {
  return (
    <main
      id="top"
      className={`${display.variable} ${mono.variable} relative flex min-h-dvh flex-col overflow-x-clip bg-[#fbfaf8] text-[#111214]`}
    >
      {/* Backdrop: page frame lines and a dot field fading out from the product picture */}
      <div className="lp-dots pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-full max-w-[1240px] -translate-x-1/2 border-x border-[#111214]/[0.06] lg:block" aria-hidden />

      {/* Header: sticky, with the content tabs (they scroll to sections below, no separate pages) */}
      <header className="sticky top-0 z-30 border-b border-[#111214]/[0.07] bg-[#fbfaf8]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center gap-6 px-6 sm:px-10">
          <a href="#top" aria-label="Trawos home" className="shrink-0">
            <Wordmark variant="animated" height={26} className="text-[#111214]" />
          </a>
          <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Sections">
            {NAV_TABS.map((t) => (
              <a key={t.href} href={t.href} className="rounded-md px-3 py-2 text-[13.5px] font-medium text-[#5d616d] transition-colors hover:text-[#111214]">
                {t.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link href="/login/employee" className="rounded-md px-3 py-2 text-[13.5px] font-medium text-[#111214] transition-colors hover:text-primary-dark">
              Employee login
            </Link>
            <Link href="/login/admin" className="hidden rounded-lg bg-[#111214] px-4 py-2 text-[13.5px] font-medium text-white transition-colors hover:bg-[#2a2c33] sm:inline-flex">
              Admin login
            </Link>
          </div>
        </div>
        {/* Phones and tablets: the tabs scroll sideways under the logo row */}
        <nav className="flex gap-1 overflow-x-auto border-t border-[#111214]/[0.05] px-4 py-1.5 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden" aria-label="Sections">
          {NAV_TABS.map((t) => (
            <a key={t.href} href={t.href} className="shrink-0 rounded-md px-3 py-1.5 text-[13px] font-medium text-[#5d616d] hover:text-[#111214]">
              {t.label}
            </a>
          ))}
        </nav>
      </header>

      {/* Hero */}
      <section className="relative z-10 mx-auto grid w-full max-w-[1240px] flex-1 grid-cols-1 items-center gap-14 px-6 pb-16 pt-12 sm:px-10 md:pt-16 lg:grid-cols-[1.12fr_0.88fr] lg:gap-10 lg:pb-16 lg:pt-14">
        <div className="flex flex-col">
          <p className={`${MONO} lp-rise flex items-center gap-3 text-[11.5px] font-medium uppercase tracking-[0.22em] text-primary-dark`}>
            <span className="h-px w-8 bg-primary" />
            Attendance portal
          </p>

          <h1
            className="lp-rise mt-7 font-[family-name:var(--font-display)] text-[clamp(52px,min(8.6vw,12.5vh),108px)] font-semibold leading-[0.9] tracking-[-0.055em]"
            style={{ animationDelay: "80ms" }}
          >
            Check in.
            <br />
            <span className="text-[#111214]/35">Check out.</span>
            <br />
            <span className="relative inline-block text-primary">
              That&apos;s it.
              <span className="lp-underline absolute -bottom-1 left-[0.04em] h-[0.07em] w-[calc(100%-0.12em)] origin-left rounded-full bg-primary/25" aria-hidden />
            </span>
          </h1>

          <p
            className="lp-rise mt-8 max-w-[44ch] text-[16px] leading-[1.65] text-[#5d616d] sm:text-[18px]"
            style={{ animationDelay: "160ms" }}
          >
            Presence photo, geofence and live location for the whole
            organisation. Sign in to check in and out.
          </p>

          <div className="lp-rise mt-10 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "240ms" }}>
            {/* Employees check in and out from My Page after signing in. Shared office kiosks are opened from their
                own bookmark (/kiosk/<org-slug>, see Admin → Kiosk devices), so the home page doesn't link the kiosk. */}
            <Link
              href="/login/employee"
              className="group relative inline-flex h-14 items-center gap-3 rounded-[14px] bg-[#111214] pl-5 pr-2 text-[15px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_36px_-18px_rgba(17,18,20,0.75)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_24px_44px_-18px_rgba(240,100,0,0.55)] active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[#fbfaf8]"
            >
              <User className="h-[18px] w-[18px] text-white/70" strokeWidth={1.8} />
              Employee login
              <span className="ml-3 grid h-10 w-10 place-items-center rounded-[10px] bg-primary transition-colors duration-300 group-hover:bg-[#ff7a1a]">
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
              </span>
            </Link>
            <Link
              href="/login/admin"
              className="group inline-flex h-14 items-center gap-3 rounded-[14px] border border-[#111214]/12 bg-white/70 px-5 text-[15px] font-medium text-[#111214] backdrop-blur transition-all duration-300 hover:-translate-y-0.5 hover:border-[#111214]/30 hover:bg-white active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-[#fbfaf8]"
            >
              <ShieldCheck className="h-[18px] w-[18px] text-[#6b6f7b] transition-colors duration-300 group-hover:text-primary" strokeWidth={1.8} />
              Admin login
            </Link>
          </div>

          <ul
            className="lp-rise mt-12 grid max-w-[520px] grid-cols-1 border-t border-[#111214]/[0.08] pt-5 sm:grid-cols-3"
            style={{ animationDelay: "320ms" }}
          >
            {FEATURES.map(({ icon: Icon, label }, i) => (
              <li
                key={label}
                className={`${MONO} group flex items-center gap-2.5 py-1.5 text-[12.5px] text-[#5d616d] sm:py-0 ${i > 0 ? "sm:border-l sm:border-[#111214]/[0.08] sm:pl-5" : ""}`}
              >
                <Icon className="h-4 w-4 text-primary transition-transform duration-300 group-hover:-translate-y-0.5" strokeWidth={1.8} />
                <span className="transition-colors duration-300 group-hover:text-[#111214]">{label}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Decorative product picture (sample data, not live) */}
        <div className="lp-rise relative mx-auto w-full max-w-[440px]" style={{ animationDelay: "200ms" }} aria-hidden>
          <div className="pointer-events-none absolute left-1/2 top-[42%] h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(240,100,0,0.16),transparent_62%)]" />
          <svg className="pointer-events-none absolute left-1/2 top-[42%] h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 text-[#111214]/[0.07]" viewBox="0 0 600 600" fill="none">
            <circle cx="300" cy="300" r="170" stroke="currentColor" />
            <circle cx="300" cy="300" r="230" stroke="currentColor" strokeDasharray="2 6" />
            <circle cx="300" cy="300" r="292" stroke="currentColor" />
          </svg>

          <div className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[#111214] p-4 text-white shadow-[0_50px_100px_-40px_rgba(17,18,20,0.7),0_0_0_1px_rgba(17,18,20,0.9)] sm:p-5">
            <div className="flex items-center justify-between px-1 pb-4 text-[12.5px]">
              <span className="font-medium text-white/90">Check-in</span>
              <span className={`${MONO} inline-flex items-center gap-2 text-[11.5px] text-emerald-300`}>
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/70" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                Ready
              </span>
            </div>

            <div className="lp-viewfinder relative flex h-[clamp(170px,25vh,220px)] items-center justify-center overflow-hidden rounded-[14px] border border-white/[0.06] bg-[#17181c]">
              {CORNERS.map((c) => (
                <span key={c} className={`absolute h-5 w-5 border-primary/80 ${c}`} />
              ))}
              <div className="relative grid h-[118px] w-[118px] place-items-center">
                <span className="lp-spin absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,rgba(240,100,0,0.95)_90deg,transparent_160deg)] [mask:radial-gradient(farthest-side,transparent_calc(100%-2px),#000_calc(100%-2px))]" />
                <span className="absolute inset-[10px] rounded-full border border-white/10" />
                <User className="h-11 w-11 text-white/80" strokeWidth={1.4} />
              </div>
              <div className="lp-scan absolute left-6 right-6 h-px bg-gradient-to-r from-transparent via-primary to-transparent shadow-[0_0_16px_2px_rgba(240,100,0,0.45)]" />
            </div>

            <div className="flex justify-center gap-3 py-4">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="lp-dot h-2.5 w-2.5 rounded-full border-[1.5px] border-white/25" />
              ))}
            </div>

            <ul className="divide-y divide-white/[0.06] rounded-[14px] border border-white/[0.06] bg-white/[0.02]">
              {CHECKS.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px] text-white/80">
                  <Icon className="h-4 w-4 text-primary" strokeWidth={1.8} />
                  {label}
                  <CircleCheck className="ml-auto h-4 w-4 text-emerald-400/90" strokeWidth={1.8} />
                </li>
              ))}
            </ul>

            <div className="lp-result mt-3 flex items-center gap-3 rounded-[14px] bg-emerald-400/10 px-3.5 py-3 text-emerald-300">
              <CircleCheck className="h-6 w-6 shrink-0" strokeWidth={1.8} />
              <div className="leading-tight">
                <p className="text-[14px] font-semibold text-emerald-200">Checked in</p>
                <p className={`${MONO} mt-0.5 text-[11.5px] text-emerald-300/80`}>9:02 AM · Inside office</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Steps: one connected timeline */}
      <section id="how-it-works" className="relative z-10 scroll-mt-20 border-t border-[#111214]/[0.07] bg-white/60 backdrop-blur-[2px]">
        <ol
          className="lp-rise relative mx-auto grid w-full max-w-[1240px] grid-cols-1 px-6 sm:px-10 md:grid-cols-3"
          style={{ animationDelay: "380ms" }}
        >
          {/* Track across the top of the three steps (desktop) / down their left side (phone) */}
          <span className="pointer-events-none absolute left-[35px] top-10 bottom-10 w-px bg-[#111214]/[0.08] sm:left-[51px] md:bottom-auto md:left-[52px] md:right-10 md:top-[51px] md:h-px md:w-auto" aria-hidden>
            <span className="lp-track absolute inset-0 origin-top bg-primary md:origin-left" />
          </span>
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="group relative flex gap-5 py-7 md:flex-col md:gap-0 md:py-10 md:pr-10">
              <span className="relative z-10 grid h-6 w-6 shrink-0 place-items-center md:mb-7">
                <span className="absolute inset-0 rounded-full bg-[#fbfaf8] ring-1 ring-[#111214]/10 transition-all duration-300 group-hover:ring-primary/60" />
                <span className="relative h-2 w-2 rounded-full bg-primary" />
              </span>
              <div>
                <p className={`${MONO} flex items-center gap-2 text-[11.5px] font-medium uppercase tracking-[0.2em] text-primary-dark`}>
                  Step {i + 1}
                  <Icon className="h-3.5 w-3.5 text-[#111214]/35 transition-colors duration-300 group-hover:text-primary" strokeWidth={1.8} />
                </p>
                <p className="mt-3 font-[family-name:var(--font-display)] text-[21px] font-semibold tracking-[-0.025em] text-[#111214]">
                  {title}
                </p>
                <p className="mt-2 max-w-[34ch] text-[14.5px] leading-[1.65] text-[#5d616d]">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <LandingSections />

      <footer className="relative z-10 border-t border-[#111214]/[0.07]">
        <p className={`${MONO} mx-auto w-full max-w-[1240px] px-6 py-6 text-center text-[11.5px] tracking-[0.04em] text-[#8a8e99] sm:px-10`}>
          Trawos &middot; Employee Portal
        </p>
      </footer>
    </main>
  );
}
