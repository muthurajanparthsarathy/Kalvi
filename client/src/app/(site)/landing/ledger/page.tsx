'use client';

/**
 * Landing · Ledger — the professional one. White and ink with the brand teal, Manrope headings, a split hero with
 * the product, a sticky walkthrough of how a college runs on Kalvi (frames swap as you scroll), a modules table,
 * roles, a trust strip, a spreadsheets-vs-Kalvi comparison, a pricing table and questions.
 */
import { useRef, type ReactNode } from 'react';
import { Arrow, Button, Eyebrow, Footer, Heading, Lede, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { CORE, DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, ROLES, SLOGANS, STATS } from '@/components/landing/content';
import { ExplodedStack, ScrollSlogan, TiltOnScroll } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, MockOnboarding, MockPipeline, MockSchedule, Window } from '@/components/landing/mocks';
import { Animate, CountUp, Marquee, Reveal, Stagger, useScrollSteps } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const ACCENT = '#1d5d52';

export default function LedgerPage() {
  return (
    <div className="bg-white text-ink">
      <Nav theme="light" accent={ACCENT} font="font-manrope" cta="Sign in" />
      <Hero />
      <Types />
      <Pillars />
      <Architecture />
      <Journey />
      <Showcase />
      <ModulesTable />
      <Roles />
      <Trust />
      <ScrollSlogan
        text="One college. / One core. / *Every* module."
        className="font-manrope text-[88px] font-semibold leading-[1.02] tracking-[-.045em] max-[900px]:text-[60px] max-[600px]:text-[40px]"
        dim="rgba(23,24,27,.09)"
        lit="#17181b"
        accent={ACCENT}
        vh={200}
        eyebrow={<Eyebrow accent={ACCENT} className="mb-6">The principle</Eyebrow>}
      />
      <Compare />
      <Pricing />
      <Questions />
      <Closing />
      <Footer accent={ACCENT} font="font-manrope" />
      <VariantSwitcher />
    </div>
  );
}

const Check = ({ className }: { className?: string }) => (
  <span className={cx('mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e8f1ee] text-[#154a41]', className)} aria-hidden="true">
    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 6.5 5 9l4.5-6" />
    </svg>
  </span>
);

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-20 pt-36 max-[700px]:pt-28">
      <div aria-hidden="true" className="l-grid-light l-fade-b pointer-events-none absolute inset-0 opacity-70" />
      <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1.1fr] items-center gap-14 px-6 max-[1000px]:grid-cols-1 max-[700px]:px-4">
        <div className="font-manrope">
          <Reveal variant="fade">
            <Eyebrow accent={ACCENT}>College management · Placement · Hall booking · LMS</Eyebrow>
          </Reveal>
          <Reveal delay={100}>
            <Heading as="h1" className="mt-5 font-manrope text-[54px] leading-[1.04] max-[700px]:text-[36px]">
              Run the college on one platform — not twelve spreadsheets.
            </Heading>
          </Reveal>
          <Reveal delay={220}>
            <Lede className="mt-6 max-w-[560px]">Kalvi is a common core — academic structure, people, roles, terminology, notifications and audit — that every module plugs into. Set the college up once; Placement, Hall booking and the rest read it.</Lede>
          </Reveal>
          <Reveal delay={340}>
            <ul className="mt-7 flex flex-col gap-2.5 text-15 text-ink-2">
              {['Onboard a college in three steps, in an afternoon', 'Each module has its own admin who sees only that module', 'Analytics and reports that write themselves', 'Every change in the audit log'].map((x) => (
                <li key={x} className="flex items-start gap-3">
                  <Check />
                  {x}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={460} className="mt-9 flex flex-wrap items-center gap-3">
            <Button href={DEMO_MAIL} accent={ACCENT} size="lg">
              Book a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="outline" size="lg">
              Sign in
            </Button>
          </Reveal>
          <Reveal variant="fade" delay={600} className="mt-5 text-13 text-ink-4">
            30-day free trial · No long contracts · Made for Indian colleges
          </Reveal>
        </div>
        <Reveal variant="scale" delay={250} duration={1100} className="relative">
          <Animate>
            <Window title="placement/analytics">
              <MockAnalytics />
            </Window>
          </Animate>
          <Reveal variant="up" delay={1100} className="absolute -bottom-6 left-6 rounded-12 border border-ink/10 bg-white px-4 py-3 shadow-[0_20px_50px_-28px_rgba(23,24,27,.5)] max-[700px]:hidden">
            <span className="flex items-center gap-3 text-13">
              <span className="relative flex h-2.5 w-2.5 rounded-full bg-[#2f7a4d] text-[#2f7a4d]">
                <span className="l-pulse-ring absolute inset-0 rounded-full" />
              </span>
              <b className="font-semibold">Season 2026–27 live</b>
              <span className="text-ink-3">250 students · 7 drives · 62 placed so far</span>
            </span>
          </Reveal>
        </Reveal>
      </div>
    </section>
  );
}

function Types() {
  const types = ['Engineering', 'Arts & Science', 'Polytechnic', 'Pharmacy', 'Management', 'Commerce', 'University', 'Medical'];
  return (
    <section className="border-y border-ink/8 py-6">
      <div className="mx-auto flex w-full max-w-[1200px] items-center gap-6 px-6 max-[700px]:flex-col max-[700px]:gap-3 max-[700px]:px-4">
        <span className="shrink-0 text-12 font-semibold uppercase tracking-[.12em] text-ink-4">Built for</span>
        <Marquee seconds={38} gap={10} className="w-full min-w-0 flex-1">
          {types.map((t) => (
            <span key={t} className="font-manrope text-[18px] font-semibold tracking-[-.01em] text-ink-2">
              {t} <span className="mx-3 text-ink/20">·</span>
            </span>
          ))}
        </Marquee>
      </div>
    </section>
  );
}

function Pillars() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="max-w-[720px]">
        <Eyebrow accent={ACCENT}>The common core</Eyebrow>
        <Heading className="mt-4 font-manrope">Six things every college sets once. Every module reads them.</Heading>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 gap-x-8 gap-y-10 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1" step={80}>
        {CORE.map((c, i) => (
          <div key={c.title} className="flex flex-col gap-3 border-t border-ink/10 pt-5">
            <span className="font-jet text-12 text-ink-4">0{i + 1}</span>
            <b className="font-manrope text-[18px] font-semibold tracking-[-.01em]">{c.title}</b>
            <p className="text-14 leading-[1.6] text-ink-3">{c.body}</p>
          </div>
        ))}
      </Stagger>
    </section>
  );
}

type Step = { eyebrow: string; title: string; body: string; url: string; frame: ReactNode };
const JOURNEY: Step[] = [
  { eyebrow: 'Step 1 · Onboard', title: 'Three steps, and the college exists', body: 'College details, then the plan with its modules and features, then the admin’s login with a temporary password. Activate, and the admin signs in that minute.', url: 'platform/onboard', frame: <MockOnboarding /> },
  { eyebrow: 'Step 2 · Placement', title: 'A season, drive by drive', body: 'Companies, drives with rounds, eligibility from your rules, verified registrations, results and offers — the pipeline of every drive, at a glance.', url: 'placement/drives', frame: <MockPipeline /> },
  { eyebrow: 'Step 3 · Hall booking', title: 'Halls by session, approved in steps', body: 'Staff pick FN, AN, the full day or custom sessions; the hall’s approval chain decides; the schedule shows what’s free, yours or taken.', url: 'hall/schedule', frame: <MockSchedule /> },
  { eyebrow: 'Step 4 · Analytics', title: 'Reports that write themselves', body: 'Placement rate, the funnel, offers over the season, departments, packages, CGPA against result — overall, for one drive or one student.', url: 'placement/analytics', frame: <MockAnalytics /> },
];

/** Sticky walkthrough: the step list on the left; the product frame on the right swaps as you scroll. */
function Journey() {
  const ref = useRef<HTMLDivElement>(null);
  const { active, within } = useScrollSteps(ref, JOURNEY.length);
  return (
    <section id="how" className="bg-[#f7f6f3]">
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-24 max-[700px]:px-4 max-[700px]:pt-16">
        <Reveal className="max-w-[720px]">
          <Eyebrow accent={ACCENT}>How it works</Eyebrow>
          <Heading className="mt-4 font-manrope">How a college runs on Kalvi.</Heading>
        </Reveal>
      </div>
      {/* Desktop: sticky scene. */}
      <div ref={ref} className="relative max-[900px]:hidden" style={{ height: `${JOURNEY.length * 100}vh` }}>
        <div className="sticky top-0 flex h-screen items-center">
          <div className="mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1.25fr] items-center gap-14 px-6">
            <ol className="flex flex-col gap-2">
              {JOURNEY.map((s, i) => {
                const on = i === active;
                return (
                  <li key={s.title} className={cx('rounded-14 border-l-2 px-5 py-4 transition-all duration-500', on ? 'border-[#1d5d52] bg-white shadow-[0_16px_40px_-30px_rgba(23,24,27,.4)]' : 'border-transparent opacity-45')}>
                    <span className="font-jet text-12 uppercase tracking-[.08em] text-ink-4">{s.eyebrow}</span>
                    <h3 className="font-manrope mt-1 text-[22px] font-semibold leading-[1.2] tracking-[-.015em]">{s.title}</h3>
                    <div className="l-acc" data-open={on}>
                      <div>
                        <p className="mt-2 text-14 leading-[1.6] text-ink-3">{s.body}</p>
                        <span className="mt-3 block h-1 w-full overflow-hidden rounded-full bg-ink/8" aria-hidden="true">
                          <span className="block h-full rounded-full bg-[#1d5d52]" style={{ width: `${within * 100}%` }} />
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="relative aspect-[4/3] w-full">
              {JOURNEY.map((s, i) => (
                <div key={s.title} className="absolute inset-0 transition-all duration-700" style={{ opacity: i === active ? 1 : 0, transform: i === active ? 'none' : i < active ? 'translateY(-28px) scale(.96)' : 'translateY(28px) scale(.96)', pointerEvents: i === active ? 'auto' : 'none' }} aria-hidden={i !== active}>
                  <Animate threshold={0.1}>
                    <Window title={s.url}>{s.frame}</Window>
                  </Animate>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {/* Mobile: the steps stacked. */}
      <div className="mx-auto hidden w-full max-w-[1200px] flex-col gap-10 px-4 py-12 max-[900px]:flex">
        {JOURNEY.map((s) => (
          <Reveal key={s.title} className="flex flex-col gap-3">
            <span className="font-jet text-12 uppercase tracking-[.08em] text-ink-4">{s.eyebrow}</span>
            <h3 className="font-manrope text-[22px] font-semibold leading-[1.2] tracking-[-.015em]">{s.title}</h3>
            <p className="text-14 leading-[1.6] text-ink-3">{s.body}</p>
            <Animate>
              <Window title={s.url}>{s.frame}</Window>
            </Animate>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function ModulesTable() {
  return (
    <section id="modules" className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="max-w-[720px]">
        <Eyebrow accent={ACCENT}>Modules</Eyebrow>
        <Heading className="mt-4 font-manrope">What each module covers, and what it costs.</Heading>
        <Lede className="mt-5">Placement and Hall booking are live. The others are registered on the platform — their roles and permissions exist — and ship next.</Lede>
      </Reveal>
      <Reveal delay={150} className="mt-10 overflow-hidden rounded-16 border border-ink/10">
        <div className="grid grid-cols-[200px_1fr_120px_170px] gap-4 bg-[#f7f6f3] px-6 py-3 text-12 font-semibold uppercase tracking-[.1em] text-ink-4 max-[800px]:hidden">
          <span>Module</span>
          <span>Covers</span>
          <span>Status</span>
          <span className="text-right">Price</span>
        </div>
        {MODULES.map((m, i) => (
          <Reveal key={m.key} variant="fade" delay={i * 70} className="grid grid-cols-[200px_1fr_120px_170px] items-center gap-4 border-t border-ink/8 bg-white px-6 py-5 max-[800px]:grid-cols-1 max-[800px]:gap-2">
            <span className="flex items-center gap-3">
              <span className="h-8 w-8 rounded-8" style={{ background: m.color }} aria-hidden="true" />
              <b className="font-manrope text-[16px] font-semibold">{m.name}</b>
            </span>
            <span className="text-14 leading-[1.5] text-ink-2">{m.points.join(' · ')}</span>
            <span>
              <span className={cx('rounded-full px-2.5 py-1 text-11 font-semibold', m.status === 'Live' ? 'bg-[#e8f1ee] text-[#154a41]' : 'bg-ink/5 text-ink-3')}>{m.status}</span>
            </span>
            <span className="num text-right text-14 font-semibold max-[800px]:text-left">{m.price}</span>
          </Reveal>
        ))}
      </Reveal>
    </section>
  );
}

function Roles() {
  return (
    <section className="bg-[#f7f6f3] py-24 max-[700px]:py-16">
      <div className="mx-auto w-full max-w-[1200px] px-6 max-[700px]:px-4">
        <Reveal className="max-w-[720px]">
          <Eyebrow accent={ACCENT}>Roles & access</Eyebrow>
          <Heading className="mt-4 font-manrope">Everyone sees exactly their part.</Heading>
          <Lede className="mt-5">Module admins see only their module. HODs and faculty reach their department. Students see their own journey. The College Admin sees it all.</Lede>
        </Reveal>
        <Stagger className="mt-12 grid grid-cols-5 gap-4 max-[1000px]:grid-cols-3 max-[640px]:grid-cols-1" step={90}>
          {ROLES.map((r) => (
            <div key={r.name} className="flex h-full flex-col gap-3 rounded-16 border border-ink/8 bg-white p-6">
              <b className="font-manrope text-[17px] font-semibold tracking-[-.01em]">{r.name}</b>
              <span className="w-fit rounded-full bg-[#e8f1ee] px-2.5 py-1 text-11 font-semibold text-[#154a41]">{r.sees}</span>
              <p className="text-13 leading-[1.55] text-ink-3">{r.blurb}</p>
            </div>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

function Trust() {
  const items = [
    { title: 'Tenant isolation', body: 'Every record carries your college’s id; the platform enforces the boundary on every request.' },
    { title: 'Audit log', body: 'Who did what, when — on every change, in every module.' },
    { title: 'Roles & scopes', body: 'College, department, section or own — permissions reach only as far as they should.' },
    { title: 'Nightly backups', body: 'Scheduled database backups, with every feature switch and setting included.' },
  ];
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <div className="grid grid-cols-[1fr_2fr] gap-14 max-[900px]:grid-cols-1 max-[900px]:gap-8">
        <Reveal>
          <Eyebrow accent={ACCENT}>Trust</Eyebrow>
          <Heading className="mt-4 font-manrope" size="md">
            Built to be trusted with a college’s records.
          </Heading>
        </Reveal>
        <Stagger className="grid grid-cols-2 gap-6 max-[600px]:grid-cols-1" step={100}>
          {items.map((it) => (
            <div key={it.title} className="flex gap-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-10 bg-[#e8f1ee] text-[#154a41]" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 2.5 4 5v4.5c0 3.6 2.6 6.7 6 8 3.4-1.3 6-4.4 6-8V5z" />
                  <path d="M7.5 10 9.2 11.7 12.7 8" />
                </svg>
              </span>
              <span className="flex flex-col gap-1">
                <b className="font-manrope text-[16px] font-semibold">{it.title}</b>
                <span className="text-14 leading-[1.55] text-ink-3">{it.body}</span>
              </span>
            </div>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

function Compare() {
  const rows = [
    ['Student records', 'One sheet per module, drifting apart', 'One person, read by every module'],
    ['Placement eligibility', 'Checked by hand before every drive', 'Checked automatically from your rules'],
    ['Hall booking', 'Phone calls and a register', 'Sessions, approval chains, a live schedule'],
    ['Getting a hall ready', 'Someone remembers to tell housekeeping', 'Every duty assigned, ticked and noted'],
    ['Reports', 'Built the night before the meeting', 'Analytics that are always current'],
    ['Who did what', 'Nobody knows', 'In the audit log'],
  ];
  return (
    <section className="bg-ink py-24 text-white max-[700px]:py-16">
      <div className="mx-auto w-full max-w-[1100px] px-6 max-[700px]:px-4">
        <Reveal className="max-w-[720px]">
          <Eyebrow dark accent="#8fd3be">Before and after</Eyebrow>
          <Heading dark className="mt-4 font-manrope">
            Spreadsheets and WhatsApp, or Kalvi.
          </Heading>
        </Reveal>
        <Reveal delay={150} className="mt-10 overflow-hidden rounded-16 border border-white/10">
          <div className="grid grid-cols-[1fr_1.2fr_1.2fr] gap-4 bg-white/5 px-6 py-3 text-12 font-semibold uppercase tracking-[.1em] text-white/50 max-[700px]:hidden">
            <span />
            <span>Today</span>
            <span className="text-[#8fd3be]">With Kalvi</span>
          </div>
          {rows.map(([what, before, after], i) => (
            <Reveal key={what} variant="fade" delay={i * 70} className="grid grid-cols-[1fr_1.2fr_1.2fr] items-center gap-4 border-t border-white/8 px-6 py-4 max-[700px]:grid-cols-1 max-[700px]:gap-1">
              <b className="font-manrope text-[15px] font-semibold">{what}</b>
              <span className="text-14 text-white/55 line-through decoration-white/30">{before}</span>
              <span className="flex items-start gap-2 text-14 text-white">
                <Check className="bg-[#8fd3be]/20 text-[#8fd3be]" />
                {after}
              </span>
            </Reveal>
          ))}
        </Reveal>
        <div className="mt-14 grid grid-cols-4 gap-6 border-t border-white/10 pt-10 max-[700px]:grid-cols-2">
          {STATS.map((s, i) => (
            <Reveal key={s.label} delay={i * 100} className="flex flex-col gap-1">
              <span className="font-manrope whitespace-nowrap text-[44px] font-semibold leading-none tracking-[-.03em] text-[#8fd3be] max-[700px]:text-[36px]">
                <CountUp to={s.value} suffix={s.suffix} />
              </span>
              <span className="text-13 text-white/60">{s.label}</span>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="max-w-[720px]">
        <Eyebrow accent={ACCENT}>Pricing</Eyebrow>
        <Heading className="mt-4 font-manrope">Priced per student. No surprises.</Heading>
        <Lede className="mt-5">A platform fee covers the common core; modules are priced per student, per person or flat. Every plan starts with a 30-day free trial.</Lede>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 gap-5 max-[900px]:grid-cols-1" step={120}>
        {PLANS.map((p) => (
          <div key={p.name} className={cx('relative flex h-full flex-col gap-5 rounded-16 border p-7', p.featured ? 'border-[#1d5d52] shadow-[0_30px_60px_-40px_rgba(29,93,82,.6)]' : 'border-ink/10')}>
            {p.featured && <span className="absolute -top-3 left-7 rounded-full bg-[#1d5d52] px-3 py-1 text-11 font-semibold uppercase tracking-[.1em] text-white">Most chosen</span>}
            <b className="font-manrope text-[22px] font-semibold tracking-[-.01em]">{p.name}</b>
            <p className="text-14 text-ink-3">{p.tagline}</p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-manrope text-[48px] font-semibold leading-none tracking-[-.03em]">₹{p.price}</span>
              <span className="text-13 text-ink-4">{p.unit}</span>
            </div>
            {p.extra && <span className="-mt-3 text-12 text-ink-4">{p.extra}</span>}
            <ul className="flex flex-col gap-2.5 text-14 text-ink-2">
              {p.includes.map((x) => (
                <li key={x} className="flex items-start gap-2.5">
                  <Check />
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-2">
              <Button href={DEMO_MAIL} variant={p.featured ? 'primary' : 'outline'} accent={ACCENT} className="w-full">
                Start the free trial
              </Button>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="mt-6 text-13 text-ink-4">
        {PLATFORM_FEE}. Discounts for multi-year terms and groups of colleges.
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="bg-[#f7f6f3] py-24 max-[700px]:py-16">
      <div className="mx-auto grid w-full max-w-[1100px] grid-cols-[1fr_1.6fr] gap-16 px-6 max-[900px]:grid-cols-1 max-[900px]:gap-8 max-[700px]:px-4">
        <Reveal>
          <Eyebrow accent={ACCENT}>FAQ</Eyebrow>
          <Heading className="mt-4 font-manrope" size="md">
            Common questions.
          </Heading>
          <Lede className="mt-4">Anything else — book a demo and ask it live.</Lede>
        </Reveal>
        <Reveal delay={150}>
          <Faq items={FAQS} />
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal variant="scale" className="relative overflow-hidden rounded-20 bg-[#1d5d52] px-12 py-16 text-white max-[700px]:px-6 max-[700px]:py-12">
        <div aria-hidden="true" className="l-grid-dark pointer-events-none absolute inset-0 opacity-50" />
        <div className="relative flex flex-wrap items-center justify-between gap-8">
          <div className="max-w-[620px]">
            <Heading dark className="font-manrope">
              See your college on Kalvi in 30 minutes.
            </Heading>
            <p className="mt-4 text-[17px] leading-[1.6] text-white/75">We onboard a sample college in front of you — details, plan, admin login — and you keep the trial.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button href={DEMO_MAIL} dark size="lg">
              Book a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="outline" dark size="lg">
              Sign in
            </Button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

/** The architecture, exploded: the common core at the bottom and the modules stacked on it, pulling apart on scroll. */
function Architecture() {
  return (
    <section className="border-t border-ink/8 bg-[#f7f6f3]">
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-24 max-[700px]:px-4 max-[700px]:pt-16">
        <Reveal className="max-w-[720px]">
          <Eyebrow accent={ACCENT}>Architecture</Eyebrow>
          <Heading className="mt-4 font-manrope">Scroll to pull it apart.</Heading>
          <Lede className="mt-5">At the bottom, the core every college sets once. On top, each module — reading the same people and structure, never copying them.</Lede>
        </Reveal>
      </div>
      <ExplodedStack
        vh={200}
        layers={[
          { label: 'Common core', sub: 'Structure · people · roles · terminology · audit', color: '#1d5d52' },
          { label: 'Placement', sub: 'Companies, drives, rounds, offers', color: '#b5602a' },
          { label: 'Hall booking', sub: 'Sessions, approvals, readiness', color: '#7a5bb0' },
          { label: 'LMS', sub: 'Courses and coding practice', color: '#4a58b8' },
          { label: 'Leave · Events · Hostel', sub: 'Registered, shipping next', color: '#8a8f98' },
        ]}
      />
    </section>
  );
}

/** The product screen lying back in the page, rising flat as it scrolls into view. */
function Showcase() {
  return (
    <section className="overflow-hidden bg-[#f7f6f3] pb-24 pt-8 max-[700px]:pb-16">
      <div className="mx-auto w-full max-w-[1100px] px-6 max-[700px]:px-4">
        <Reveal className="mx-auto max-w-[720px] text-center">
          <Eyebrow accent={ACCENT}>In the product</Eyebrow>
          <Heading className="mt-4 font-manrope">{SLOGANS.placement}</Heading>
        </Reveal>
        <TiltOnScroll className="mt-12" from={32}>
          <Animate>
            <Window title="placement/analytics" className="shadow-[0_60px_120px_-60px_rgba(23,24,27,.6)]">
              <MockAnalytics />
            </Window>
          </Animate>
        </TiltOnScroll>
      </div>
    </section>
  );
}
