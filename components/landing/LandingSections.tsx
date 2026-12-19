import Link from "next/link";
import { Check, Minus, Plus } from "lucide-react";
import {
  ADMIN_EXTRAS,
  ADMIN_TABS,
  FAQ,
  FEATURES,
  PERSONAS,
  SECURITY,
} from "./content";
import { ANNUAL_SAVING_PCT, CURRENCY, PLANS, PRICING_FAQ } from "./pricing";

/* Content sections of the home page, reached from the navbar tabs (no separate pages). Server component, no JS:
   the FAQ uses <details>, the tabs are anchor links and smooth scrolling is a CSS rule in app/globals.css.
   Fonts come from the CSS variables set on <main> in app/page.tsx. */

const MONO = "font-[family-name:var(--font-lp-mono)]";
const DISPLAY = "font-[family-name:var(--font-display)]";

export const NAV_TABS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Who it's for", href: "#who-its-for" },
  { label: "Admin console", href: "#admin" },
  { label: "Security", href: "#security" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
];

function Heading({ eyebrow, title, lede, center }: { eyebrow: string; title: string; lede?: string; center?: boolean }) {
  return (
    <div className={center ? "mx-auto max-w-[680px] text-center" : "max-w-[680px]"}>
      <p className={`${MONO} flex items-center gap-3 text-[11.5px] font-medium uppercase tracking-[0.22em] text-primary-dark ${center ? "justify-center" : ""}`}>
        <span className="h-px w-8 bg-primary" />
        {eyebrow}
      </p>
      <h2 className={`${DISPLAY} mt-5 text-[clamp(28px,4vw,44px)] font-semibold leading-[1.05] tracking-[-0.04em] text-[#111214]`}>
        {title}
      </h2>
      {lede && <p className="mt-5 text-[16px] leading-[1.65] text-[#5d616d]">{lede}</p>}
    </div>
  );
}

const SECTION = "relative z-10 scroll-mt-20 border-t border-[#111214]/[0.07] py-20 md:py-28";
const WRAP = "mx-auto w-full max-w-[1240px] px-6 sm:px-10";

export default function LandingSections() {
  return (
    <>
      {/* Features */}
      <section id="features" className={SECTION}>
        <div className={WRAP}>
          <Heading
            eyebrow="More in the box"
            title="The parts you only discover you needed in month two"
            lede="Attendance software gets bought on check-in and lived with on everything else: the half-day someone took, the claim nobody can verify, the radius that was drawn slightly wrong."
          />
          <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-[#111214]/[0.08] bg-[#111214]/[0.08] sm:grid-cols-2">
            {FEATURES.map((f) => (
              <article key={f.id} className="bg-white/80 p-6 md:p-8">
                <span className={`${MONO} text-[11px] font-medium uppercase tracking-[0.18em] text-primary-dark`}>{f.eyebrow}</span>
                <h3 className={`${DISPLAY} mt-3 text-[20px] font-semibold tracking-[-0.025em] text-[#111214]`}>{f.title}</h3>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#5d616d]">{f.body}</p>
                {"points" in f && f.points && (
                  <ul className="mt-5 space-y-2">
                    {f.points.map((p) => (
                      <li key={p} className="flex gap-2.5 text-[13.5px] text-[#3f434d]">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
                        {p}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Who it's for */}
      <section id="who-its-for" className={`${SECTION} bg-white/60`}>
        <div className={WRAP}>
          <Heading
            eyebrow="Who it's for"
            title="Three work modes, one register"
            lede="Every employee is set to Office, Work-from-home or Anywhere, and that single setting decides how they're verified. You don't run three systems to cover three kinds of worker."
          />
          <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {PERSONAS.map((p) => (
              <article
                key={p.title}
                className="flex flex-col rounded-2xl border border-[#111214]/[0.08] bg-white p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[#111214]/20 hover:shadow-[0_22px_44px_-24px_rgba(17,18,20,0.35)]"
              >
                <span className={`${MONO} w-fit rounded-full bg-primary/10 px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.12em] text-primary-dark`}>
                  {p.mode}
                </span>
                <h3 className={`${DISPLAY} mt-5 text-[19px] font-semibold tracking-[-0.025em] text-[#111214]`}>{p.title}</h3>
                <p className="mt-3 flex-1 text-[14.5px] leading-[1.65] text-[#5d616d]">{p.body}</p>
                <p className={`${MONO} mt-5 border-t border-[#111214]/[0.08] pt-4 text-[11.5px] text-[#8a8e99]`}>{p.detail}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Admin console */}
      <section id="admin" className={SECTION}>
        <div className={WRAP}>
          <Heading
            eyebrow="Admin console"
            title="Everything an admin touches, in one place"
            lede="Attendance is the easy half. The console is where the rest of it lives: the register, the rosters, the approvals, the field trails, and the export that ends your month-end."
          />
          <div className="mt-14 grid gap-4 lg:grid-cols-2">
            {ADMIN_TABS.map((t) => (
              <article key={t.id} className="rounded-2xl border border-[#111214]/[0.08] bg-white/80 p-6 md:p-8">
                <span className={`${MONO} text-[11px] font-medium uppercase tracking-[0.18em] text-primary-dark`}>{t.label}</span>
                <h3 className={`${DISPLAY} mt-3 text-[21px] font-semibold tracking-[-0.025em] text-[#111214]`}>{t.heading}</h3>
                <p className="mt-3 text-[14.5px] leading-[1.65] text-[#5d616d]">{t.body}</p>
                <ul className="mt-5 space-y-2">
                  {t.bullets.map((b) => (
                    <li key={b} className="flex gap-2.5 text-[13.5px] text-[#3f434d]">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
                      {b}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <div className="mt-4 grid gap-px overflow-hidden rounded-2xl border border-[#111214]/[0.08] bg-[#111214]/[0.08] sm:grid-cols-2 lg:grid-cols-3">
            {ADMIN_EXTRAS.map((x) => (
              <div key={x.title} className="bg-white/80 p-6">
                <h4 className={`${DISPLAY} text-[16px] font-semibold tracking-[-0.02em] text-[#111214]`}>{x.title}</h4>
                <p className="mt-2.5 text-[14px] leading-[1.6] text-[#5d616d]">{x.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className={`${SECTION} bg-[#111214] text-white`}>
        <div className={WRAP}>
          <div className="max-w-[680px]">
            <p className={`${MONO} flex items-center gap-3 text-[11.5px] font-medium uppercase tracking-[0.22em] text-primary`}>
              <span className="h-px w-8 bg-primary" />
              Trust
            </p>
            <h2 className={`${DISPLAY} mt-5 text-[clamp(28px,4vw,44px)] font-semibold leading-[1.05] tracking-[-0.04em]`}>
              An attendance record is only worth the hardest thing it resists
            </h2>
            <p className="mt-5 text-[16px] leading-[1.65] text-white/60">
              Which is why none of the checks that matter happen on the phone. The app mirrors them for instant feedback; the server decides.
            </p>
          </div>
          <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-3">
            {SECURITY.map((s) => (
              <div key={s.title} className="bg-[#17181c] p-6">
                <h3 className={`${DISPLAY} text-[17px] font-semibold tracking-[-0.02em]`}>{s.title}</h3>
                <p className="mt-3 text-[14px] leading-[1.65] text-white/60">{s.body}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 max-w-[720px] text-[13.5px] leading-[1.65] text-white/50">
            One caveat, stated plainly: mock-location blocking stops the common fake-GPS app, not a fully rooted and instrumented device. If that
            threat model matters to you, pair Anywhere mode with face enrolment and the visit trail.
          </p>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className={SECTION}>
        <div className={WRAP}>
          <Heading
            center
            eyebrow="Pricing"
            title="Per employee, per month. Nothing else."
            lede={`No setup fee, no hardware, no per-location charge, no charge for admin seats. Billed annually saves about ${ANNUAL_SAVING_PCT}%. Prices exclude GST.`}
          />
          <div className="mt-14 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((p) => (
              <article
                key={p.id}
                className={`flex flex-col rounded-2xl border p-6 ${
                  p.featured ? "border-primary bg-white shadow-[0_30px_60px_-30px_rgba(240,100,0,0.45)]" : "border-[#111214]/[0.1] bg-white/80"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h3 className={`${DISPLAY} text-[20px] font-semibold tracking-[-0.025em] text-[#111214]`}>{p.name}</h3>
                  {p.featured && (
                    <span className={`${MONO} rounded-full bg-primary px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-white`}>
                      Most chosen
                    </span>
                  )}
                </div>
                <p className="mt-2 min-h-[40px] text-[13.5px] leading-snug text-[#5d616d]">{p.tagline}</p>
                <div className="mt-5">
                  {p.monthly === null ? (
                    <p className={`${DISPLAY} text-[34px] font-semibold tracking-[-0.04em] text-[#111214]`}>Custom</p>
                  ) : (
                    <>
                      <p className={`${DISPLAY} text-[34px] font-semibold tracking-[-0.04em] text-[#111214]`}>
                        {CURRENCY}
                        {p.monthly}
                        <span className="text-[14px] font-medium tracking-normal text-[#8a8e99]"> / employee / month</span>
                      </p>
                      <p className={`${MONO} mt-1 text-[12px] text-[#6b6f7b]`}>
                        {CURRENCY}
                        {p.annual} / month billed annually · min {p.minSeats} employees
                      </p>
                    </>
                  )}
                </div>
                {p.id !== "enterprise" && (
                  <Link
                    href="/register"
                    className={`mt-6 inline-flex h-11 items-center justify-center rounded-xl text-[14px] font-medium transition-colors ${
                      p.featured ? "bg-primary text-white hover:bg-[#ff7a1a]" : "bg-[#111214] text-white hover:bg-[#2a2c33]"
                    }`}
                  >
                    Start free trial
                  </Link>
                )}
                {p.inheritsFrom && <p className={`${MONO} mt-6 text-[11.5px] uppercase tracking-[0.1em] text-[#8a8e99]`}>Everything in {p.inheritsFrom}, plus</p>}
                <ul className={`${p.inheritsFrom ? "mt-3" : "mt-6"} space-y-2.5`}>
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5 text-[13.5px] leading-snug text-[#3f434d]">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={2.5} />
                      {f}
                    </li>
                  ))}
                  {p.absent?.map((f) => (
                    <li key={f} className="flex gap-2.5 text-[13.5px] leading-snug text-[#9a9ea9]">
                      <Minus className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} />
                      {f}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <p className="mt-8 text-center text-[13.5px] text-[#6b6f7b]">
            7-day free trial for up to 5 employees, no card required.{" "}
            <Link href="/register" className="font-medium text-primary-dark underline underline-offset-2">
              Start your trial
            </Link>
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className={`${SECTION} bg-white/60`}>
        <div className={`${WRAP} grid gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16`}>
          <div className="lg:sticky lg:top-28 lg:h-fit">
            <Heading
              eyebrow="Questions"
              title="The things buyers actually ask"
              lede="Including the two answers that aren't flattering. We'd rather you hear them now than in month two."
            />
          </div>
          <div className="border-t border-[#111214]/[0.1]">
            {[...FAQ, ...PRICING_FAQ].map((item, i) => (
              <details key={item.q} open={i === 0} className="group border-b border-[#111214]/[0.1]">
                <summary className="flex cursor-pointer list-none items-start gap-4 py-5 text-left [&::-webkit-details-marker]:hidden">
                  <span className="flex-1 text-[16.5px] font-semibold leading-snug tracking-[-0.015em] text-[#111214] transition-colors group-open:text-primary-dark">
                    {item.q}
                  </span>
                  <Plus className="mt-1 h-4 w-4 shrink-0 text-[#8a8e99] transition-transform duration-300 group-open:rotate-45 group-open:text-primary" strokeWidth={2.5} />
                </summary>
                <p className="pb-5 pr-8 text-[14.5px] leading-[1.7] text-[#5d616d]">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
