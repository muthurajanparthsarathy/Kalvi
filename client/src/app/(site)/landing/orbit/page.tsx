'use client';

/**
 * Landing · Orbit — the modern one, in the spirit of Linear, Vercel and Stripe. A dark canvas with grid and glow,
 * Space Grotesk headlines and mono eyebrows, a product window with a travelling conic border, a bento of tilting
 * tiles with a cursor spotlight, a scroll-driven module switcher, double marquees, gradient metrics and dark plans.
 */
import { useRef, type CSSProperties, type ReactNode } from 'react';
import { Arrow, Button, Eyebrow, Footer, Heading, Lede, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, ROLES, SLOGANS, STATS } from '@/components/landing/content';
import { Carousel3D, ParticleGlobe, ScrollSlogan } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, MockOnboarding, MockPipeline, MockReadiness, MockSchedule, Window } from '@/components/landing/mocks';
import { Animate, CountUp, Marquee, Parallax, Reveal, ScrollProgressBar, SplitWords, Spotlight, Stagger, TiltCard, useScrollSteps } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const A = '#7c9cff';
const B = '#22d3ee';
const GRADIENT = `linear-gradient(90deg, ${A}, ${B}, #a78bfa, ${A})`;
const BG = '#0b0c10';

export default function OrbitPage() {
  return (
    <div className="font-grotesk text-white" style={{ background: BG }}>
      <ScrollProgressBar color={`linear-gradient(90deg, ${A}, ${B})`} />
      <Nav theme="dark" accent={A} font="font-grotesk" cta="Sign in" />
      <Hero />
      <Bar />
      <Bento />
      <World />
      <Switcher />
      <Tape />
      <Ring />
      <ScrollSlogan
        text="Less *chasing.* / More *teaching.* / Zero *spreadsheets.*"
        className="text-[80px] font-semibold leading-[1.02] tracking-[-.045em] max-[900px]:text-[56px] max-[600px]:text-[38px]"
        dim="rgba(255,255,255,.1)"
        lit="#ffffff"
        accent={B}
        vh={200}
        eyebrow={<Eyebrow dark accent={A} mono className="mb-6">Why we built it</Eyebrow>}
      />
      <Metrics />
      <Pricing />
      <Questions />
      <Closing />
      <Footer theme="dark" accent={A} font="font-grotesk" />
      <VariantSwitcher dark />
    </div>
  );
}

function Glow({ className, color, dur = '24s' }: { className?: string; color: string; dur?: string }) {
  return <span aria-hidden="true" className={cx('l-aurora absolute rounded-full', className)} style={{ background: color, '--l-dur': dur } as CSSProperties} />;
}

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-24 pt-40 max-[700px]:pt-30">
      <div aria-hidden="true" className="l-grid-dark l-fade-b pointer-events-none absolute inset-0" />
      <Glow className="-top-[20%] left-[10%] h-[640px] w-[640px] opacity-[.32]" color={A} dur="26s" />
      <Glow className="-right-[10%] top-[0%] h-[560px] w-[560px] opacity-[.22]" color={B} dur="30s" />
      <Glow className="bottom-[-10%] left-[40%] h-[520px] w-[520px] opacity-[.18]" color="#a78bfa" dur="22s" />
      <div className="relative mx-auto flex w-full max-w-[1200px] flex-col items-center px-6 text-center max-[700px]:px-4">
        <Reveal variant="fade">
          <a href="#how" className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 py-1.5 pl-1.5 pr-3.5 text-13 text-white/75 backdrop-blur transition-colors hover:border-white/25 hover:text-white">
            <span className="rounded-full px-2 py-0.5 text-11 font-semibold text-[#0b0c10]" style={{ background: `linear-gradient(90deg, ${A}, ${B})` }}>
              New
            </span>
            Plans, feature switches and 3-step onboarding
            <Arrow className="opacity-70" />
          </a>
        </Reveal>
        <h1 className="mt-7 max-w-[980px] text-[72px] font-semibold leading-[1.02] tracking-[-.035em] max-[900px]:text-[52px] max-[600px]:text-[40px]">
          <SplitWords text="The operating system" as="span" className="block" />
          <SplitWords text="for your college." as="span" className="block" delay={300} gradient={GRADIENT} />
        </h1>
        <Reveal delay={650} className="mt-7 max-w-[640px]">
          <Lede dark>One core — structure, people, roles — and modules that plug in: Placement, Hall booking, LMS and more. A person exists once. Every module reads the same college.</Lede>
        </Reveal>
        <Reveal delay={800} className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Button href={DEMO_MAIL} dark size="lg">
            Book a demo
            <Arrow />
          </Button>
          <Button href="/sign-in" variant="outline" dark size="lg">
            Sign in
          </Button>
        </Reveal>
        <Reveal variant="fade" delay={950} className="font-jet mt-5 text-12 text-white/40">
          30-day trial · per-student pricing · modules switch on and off
        </Reveal>
        <div className="relative mt-16 w-full max-w-[1040px]">
          <Parallax speed={0.05}>
            <Reveal variant="scale" delay={500} duration={1100}>
              <Animate>
                <div className="l-conic relative rounded-14" style={{ '--l-conic-a': A, '--l-conic-b': B } as CSSProperties}>
                  <Window dark title="placement/analytics" className="relative overflow-hidden">
                    <MockAnalytics dark />
                    <span aria-hidden="true" className="l-scan pointer-events-none absolute inset-x-0 top-0 h-24" style={{ background: `linear-gradient(180deg, transparent, ${A}14, transparent)` }} />
                  </Window>
                </div>
              </Animate>
            </Reveal>
          </Parallax>
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-[10%] -bottom-10 h-24 rounded-full opacity-60 blur-3xl" style={{ background: `linear-gradient(90deg, ${A}, ${B})` }} />
        </div>
      </div>
    </section>
  );
}

function Bar() {
  const items = ['6 modules', '1 core', '0 duplicate people', '3 steps to onboard', '30-day trial', 'audit on everything'];
  return (
    <section className="border-y border-white/8">
      <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-center gap-x-8 gap-y-2 px-6 py-5 max-[700px]:px-4">
        {items.map((x, i) => (
          <Reveal key={x} variant="fade" delay={i * 80} className="font-jet flex items-center gap-3 text-13 text-white/55">
            <span className="h-1 w-1 rounded-full" style={{ background: i % 2 ? B : A }} aria-hidden="true" />
            {x}
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/** One bento tile: the reveal wrapper is the grid item, so `span` (column span) must sit on it, not on the card. */
function Tile({ title, body, children, span, delay = 0 }: { title: string; body: string; children?: ReactNode; span?: string; delay?: number }) {
  return (
    <Reveal variant="scale" delay={delay} className={cx('min-w-0', span)}>
      <TiltCard max={5} className="relative flex h-full flex-col overflow-hidden rounded-16 border border-white/10 bg-[#111217]">
        <Spotlight color="rgba(124, 156, 255, 0.14)" size={420} />
        <div className="relative flex flex-col gap-1.5 p-6 pb-3">
          <b className="text-[18px] font-semibold tracking-[-.015em]">{title}</b>
          <p className="text-14 leading-[1.55] text-white/55">{body}</p>
        </div>
        {children && <div className="relative mt-auto px-4 pb-4">{children}</div>}
      </TiltCard>
    </Reveal>
  );
}

function Bento() {
  const log = [
    ['09:12:04', 'hall.booking.decide', 'Senthil P. approved HB-7KQ2M · Mini Auditorium'],
    ['09:14:31', 'placement.drive.publish', 'Round 2 results published · Kongu Softworks'],
    ['09:15:08', 'hall.duty.ready', 'Lakshmi S. marked Cleaning ready'],
    ['09:20:55', 'placement.offer.create', 'Offer · Dhanush M. · ₹6.4 L'],
    ['09:22:17', 'core.role.assign', 'Arvind J. → Hall Coordinator'],
  ];
  return (
    <section id="modules" className="mx-auto w-full max-w-[1200px] px-6 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal className="max-w-[760px]">
        <Eyebrow dark accent={B} mono>
          Everything, in one place
        </Eyebrow>
        <Heading dark className="mt-4">
          Built like one product, <span className="l-text-gradient" style={{ backgroundImage: GRADIENT }}>not six.</span>
        </Heading>
        <Lede dark className="mt-5">Each module is its own world for its admin — and the same college underneath for everyone.</Lede>
      </Reveal>
      <div className="mt-12 grid grid-cols-6 gap-4 max-[1000px]:grid-cols-2 max-[600px]:grid-cols-1">
        <Tile span="col-span-4 max-[1000px]:col-span-2 max-[600px]:col-span-1" delay={0} title="Placement analytics" body="The whole season, one drive or one student — pies, funnels, trends, dot plots and benchmarks.">
          <Animate>
            <div className="overflow-hidden rounded-10 border border-white/8">
              <MockAnalytics dark compact />
            </div>
          </Animate>
        </Tile>
        <Tile span="col-span-2 max-[1000px]:col-span-1 max-[600px]:col-span-1" delay={100} title="Audit on everything" body="Who did what, when — in every module.">
          <Animate as="ul" className="font-jet flex flex-col gap-1.5 rounded-10 border border-white/8 bg-[#0b0c10] p-3 text-[10.5px] leading-[1.5]">
            {log.map(([t, k, m], i) => (
              <li key={t} className="l-pop flex gap-2 whitespace-nowrap" style={{ transitionDelay: `${i * 140}ms` }}>
                <span className="text-white/35">{t}</span>
                <span style={{ color: i % 2 ? B : A }}>{k}</span>
                <span className="truncate text-white/60">{m}</span>
              </li>
            ))}
            <li className="flex gap-2">
              <span className="text-white/35">09:23:40</span>
              <span className="l-blink inline-block h-3 w-1.5 bg-white/70" aria-hidden="true" />
            </li>
          </Animate>
        </Tile>
        <Tile span="col-span-3 max-[1000px]:col-span-2 max-[600px]:col-span-1" delay={200} title="Hall schedule" body="Free, yours, others, ended. Tap a free slot to book; special-request a taken one.">
          <Animate>
            <div className="overflow-hidden rounded-10 border border-white/8">
              <MockSchedule dark />
            </div>
          </Animate>
        </Tile>
        <Tile span="col-span-3 max-[1000px]:col-span-2 max-[600px]:col-span-1" delay={300} title="The hall gets ready" body="Duties per booking; only the assigned person marks theirs; the booker sends notes.">
          <Animate>
            <div className="overflow-hidden rounded-10 border border-white/8">
              <MockReadiness dark />
            </div>
          </Animate>
        </Tile>
        <Tile span="col-span-2 max-[1000px]:col-span-1 max-[600px]:col-span-1" delay={400} title="Roles that fit" body="Admins per module. Departments for HODs. Students see only their own journey.">
          <Animate as="ul" className="flex flex-col gap-1.5">
            {ROLES.map((r, i) => (
              <li key={r.name} className="l-pop flex items-center justify-between gap-3 rounded-8 border border-white/8 bg-white/4 px-3 py-2 text-12" style={{ transitionDelay: `${i * 90}ms` }}>
                <span className="font-medium text-white/85">{r.name}</span>
                <span className="font-jet text-[10.5px] text-white/45">{r.sees}</span>
              </li>
            ))}
          </Animate>
        </Tile>
        <Tile span="col-span-4 max-[1000px]:col-span-2 max-[600px]:col-span-1" delay={500} title="Onboard in three steps" body="College details → plan, modules & features → admin login. Activate, and they sign in that minute.">
          <Animate>
            <div className="overflow-hidden rounded-10 border border-white/8">
              <MockOnboarding dark />
            </div>
          </Animate>
        </Tile>
      </div>
    </section>
  );
}

const SCENES = [
  { key: 'placement', name: 'Placement', color: '#b5602a', title: 'A season, drive by drive.', body: 'Companies, drives with rounds, eligibility from your rules, verified registrations, results and offers.', url: 'placement/drives', frame: <MockPipeline dark /> },
  { key: 'hall', name: 'Hall booking', color: '#7a5bb0', title: 'Halls by session, approved in steps.', body: 'FN, AN, full day or custom; each hall’s own approval chain; a schedule that shows free, yours and taken.', url: 'hall/schedule', frame: <MockSchedule dark /> },
  { key: 'ready', name: 'Readiness', color: '#2f7a4d', title: 'Every booking tells its team.', body: 'Cleaning, projector, mic, chairs, security — assigned, ticked by the person on it, with notes from the booker.', url: 'hall/bookings', frame: <MockReadiness dark /> },
  { key: 'analytics', name: 'Analytics', color: A, title: 'Reports that write themselves.', body: 'Placement rate, the funnel, offers over the season, departments, packages and CGPA against result.', url: 'placement/analytics', frame: <MockAnalytics dark /> },
];

/** Sticky module switcher: the list on the left fills as you scroll; the frame on the right swaps. */
function Switcher() {
  const ref = useRef<HTMLDivElement>(null);
  const { active, within } = useScrollSteps(ref, SCENES.length);
  return (
    <section id="how" className="relative">
      <Glow className="left-[-10%] top-[30%] h-[600px] w-[600px] opacity-[.14]" color={A} dur="28s" />
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-20 max-[700px]:px-4 max-[700px]:pt-12">
        <Reveal className="max-w-[760px]">
          <Eyebrow dark accent={A} mono>
            How it works
          </Eyebrow>
          <Heading dark className="mt-4">
            Scroll through a college’s day.
          </Heading>
        </Reveal>
      </div>
      <div ref={ref} className="relative max-[900px]:hidden" style={{ height: `${SCENES.length * 100}vh` }}>
        <div className="sticky top-0 flex h-screen items-center">
          <div className="mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1.3fr] items-center gap-14 px-6">
            <ol className="flex flex-col gap-3">
              {SCENES.map((s, i) => {
                const on = i === active;
                return (
                  <li key={s.key} className={cx('rounded-14 border p-5 transition-all duration-500', on ? 'border-white/15 bg-white/5' : 'border-transparent opacity-40')}>
                    <span className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                      <span className="font-jet text-12 uppercase tracking-[.1em] text-white/55">{s.name}</span>
                    </span>
                    <h3 className="mt-2 text-[24px] font-semibold leading-[1.15] tracking-[-.02em]">{s.title}</h3>
                    <div className="l-acc" data-open={on}>
                      <div>
                        <p className="mt-2 text-14 leading-[1.6] text-white/60">{s.body}</p>
                        <span className="mt-3 block h-[3px] w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                          <span className="block h-full rounded-full" style={{ width: `${within * 100}%`, background: `linear-gradient(90deg, ${A}, ${B})` }} />
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="relative aspect-[4/3] w-full">
              {SCENES.map((s, i) => (
                <div key={s.key} className="absolute inset-0 transition-all duration-700" style={{ opacity: i === active ? 1 : 0, transform: i === active ? 'none' : i < active ? 'translateY(-28px) scale(.96)' : 'translateY(28px) scale(.96)', pointerEvents: i === active ? 'auto' : 'none' }} aria-hidden={i !== active}>
                  <Animate threshold={0.1}>
                    <div className="l-conic rounded-14" style={{ '--l-conic-a': s.color, '--l-conic-b': B } as CSSProperties}>
                      <Window dark title={s.url}>
                        {s.frame}
                      </Window>
                    </div>
                  </Animate>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mx-auto hidden w-full max-w-[1200px] flex-col gap-10 px-4 py-12 max-[900px]:flex">
        {SCENES.map((s) => (
          <Reveal key={s.key} className="flex flex-col gap-3">
            <span className="font-jet text-12 uppercase tracking-[.1em] text-white/55">{s.name}</span>
            <h3 className="text-[24px] font-semibold leading-[1.15] tracking-[-.02em]">{s.title}</h3>
            <p className="text-14 leading-[1.6] text-white/60">{s.body}</p>
            <Animate>
              <Window dark title={s.url}>
                {s.frame}
              </Window>
            </Animate>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Tape() {
  const a = ['Drives', 'Eligibility rules', 'DPC · PC reviews', 'Offers', 'Analytics', 'Compare students', 'Sessions FN · AN', 'Approval chains', 'Special requests', 'Team duties', 'Notes to the team', 'Schedule'];
  const b = [...MODULES.map((m) => m.name), 'Academic structure', 'People', 'Roles & access', 'Terminology', 'Notifications', 'Audit log', 'Plans & pricing', 'Feature switches'];
  const chip = (x: string, i: number) => (
    <span key={x} className="font-jet inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/4 px-4 py-2 text-12 text-white/70">
      <i className="h-1.5 w-1.5 rounded-full" style={{ background: i % 2 ? B : A }} aria-hidden="true" />
      {x}
    </span>
  );
  return (
    <section className="flex flex-col gap-3 border-y border-white/8 py-8">
      <Marquee seconds={44} gap={10}>
        {a.map(chip)}
      </Marquee>
      <Marquee seconds={52} gap={10} reverse>
        {b.map(chip)}
      </Marquee>
    </section>
  );
}

function Metrics() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <div className="grid grid-cols-4 gap-8 max-[900px]:grid-cols-2">
        {STATS.map((s, i) => (
          <Reveal key={s.label} delay={i * 110} className="flex flex-col gap-2 border-l border-white/10 pl-6">
            <span className="l-text-gradient whitespace-nowrap text-[64px] font-semibold leading-none tracking-[-.04em] max-[700px]:text-[36px]" style={{ backgroundImage: GRADIENT }}>
              <CountUp to={s.value} suffix={s.suffix} />
            </span>
            <span className="text-14 text-white/55">{s.label}</span>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="relative mx-auto w-full max-w-[1200px] px-6 pb-28 max-[700px]:px-4 max-[700px]:pb-20">
      <Reveal className="mx-auto max-w-[680px] text-center">
        <Eyebrow dark accent={B} mono className="justify-center">
          Pricing
        </Eyebrow>
        <Heading dark className="mt-4">
          Per student. Per year. <span className="l-text-gradient" style={{ backgroundImage: GRADIENT }}>That’s it.</span>
        </Heading>
        <Lede dark className="mt-5">Pick a plan, switch features on or off for your college, start the 30-day trial.</Lede>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 items-stretch gap-5 max-[900px]:grid-cols-1" step={130} variant="scale">
        {PLANS.map((p) => (
          <div key={p.name} className={cx('relative flex h-full flex-col gap-5 rounded-16 border p-8', p.featured ? 'l-conic border-white/15 bg-[#111217]' : 'border-white/10 bg-[#0f1014]')} style={p.featured ? ({ '--l-conic-a': A, '--l-conic-b': B } as CSSProperties) : undefined}>
            {p.featured && (
              <span className="absolute -top-3 left-8 rounded-full px-3 py-1 text-11 font-semibold uppercase tracking-[.1em] text-[#0b0c10]" style={{ background: `linear-gradient(90deg, ${A}, ${B})` }}>
                Most chosen
              </span>
            )}
            <b className="text-[22px] font-semibold tracking-[-.015em]">{p.name}</b>
            <p className="text-14 text-white/55">{p.tagline}</p>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[56px] font-semibold leading-none tracking-[-.04em]">₹{p.price}</span>
              <span className="font-jet text-12 text-white/45">{p.unit}</span>
            </div>
            {p.extra && <span className="font-jet -mt-3 text-11 text-white/45">{p.extra}</span>}
            <ul className="flex flex-col gap-2.5 text-14 text-white/80">
              {p.includes.map((x) => (
                <li key={x} className="flex items-start gap-2.5">
                  <span className="mt-[2px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-white/10" aria-hidden="true">
                    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke={B} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.5 6.5 5 9l4.5-6" />
                    </svg>
                  </span>
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-3">
              <Button href={DEMO_MAIL} dark variant={p.featured ? 'primary' : 'outline'} className="w-full">
                Start the free trial
                <Arrow />
              </Button>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="font-jet mt-6 text-center text-12 text-white/40">
        {PLATFORM_FEE}
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="border-t border-white/8 py-24 max-[700px]:py-16">
      <div className="mx-auto grid w-full max-w-[1100px] grid-cols-[1fr_1.6fr] gap-16 px-6 max-[900px]:grid-cols-1 max-[900px]:gap-8 max-[700px]:px-4">
        <Reveal>
          <Eyebrow dark accent={A} mono>
            FAQ
          </Eyebrow>
          <Heading dark className="mt-4" size="md">
            Questions, answered.
          </Heading>
          <Lede dark className="mt-4">Anything else — book a demo and ask it live.</Lede>
        </Reveal>
        <Reveal delay={150}>
          <Faq items={FAQS} dark />
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative overflow-hidden py-36 max-[700px]:py-24">
      <div aria-hidden="true" className="l-grid-dark pointer-events-none absolute inset-0 opacity-60" />
      <Glow className="left-[20%] top-[-30%] h-[560px] w-[560px] opacity-[.28]" color={A} dur="22s" />
      <Glow className="right-[10%] bottom-[-40%] h-[520px] w-[520px] opacity-[.22]" color={B} dur="27s" />
      <div className="relative mx-auto flex w-full max-w-[900px] flex-col items-center px-6 text-center">
        <h2 className="text-[64px] font-semibold leading-[1.02] tracking-[-.04em] max-[900px]:text-[46px] max-[600px]:text-[36px]">
          <SplitWords text="Give your college" as="span" className="block" />
          <SplitWords text="an operating system." as="span" className="block" delay={300} gradient={GRADIENT} />
        </h2>
        <Reveal delay={600} className="mt-7 max-w-[560px]">
          <Lede dark>A 30-minute demo: we onboard a sample college in front of you, and you keep the trial.</Lede>
        </Reveal>
        <Reveal delay={750} className="mt-9 flex flex-wrap justify-center gap-3">
          <Button href={DEMO_MAIL} dark size="lg">
            Book a demo
            <Arrow />
          </Button>
          <Button href="/sign-in" variant="outline" dark size="lg">
            Sign in
          </Button>
        </Reveal>
      </div>
    </section>
  );
}

/** A turning globe: every college its own world on one platform, with flights between them. */
function World() {
  const points = [
    ['Tenant isolation', 'Every record carries its college; the boundary is enforced on every request.'],
    ['One person, once', 'Students and staff exist once per college — every module reads them.'],
    ['Feature switches', 'Each college switches modules and features on or off for itself.'],
  ];
  return (
    <section className="relative overflow-hidden border-t border-white/8 py-24 max-[700px]:py-16">
      <Glow className="right-[0%] top-[10%] h-[560px] w-[560px] opacity-[.16]" color={B} dur="30s" />
      <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1.1fr] items-center gap-12 px-6 max-[900px]:grid-cols-1 max-[700px]:px-4">
        <div>
          <Reveal>
            <Eyebrow dark accent={B} mono>
              Multi-college
            </Eyebrow>
            <Heading dark className="mt-4">
              Every college, <span className="l-text-gradient" style={{ backgroundImage: GRADIENT }}>its own world.</span>
            </Heading>
            <Lede dark className="mt-5">{SLOGANS.made} One platform runs many colleges — each with its own structure, people, plan and switches, and nothing shared that shouldn’t be.</Lede>
          </Reveal>
          <Stagger className="mt-8 flex flex-col gap-4" step={110}>
            {points.map(([t, b]) => (
              <div key={t} className="flex gap-4 rounded-14 border border-white/8 bg-white/[.03] p-4">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: B, boxShadow: `0 0 12px ${B}` }} aria-hidden="true" />
                <span className="flex flex-col gap-1">
                  <b className="text-15 font-semibold">{t}</b>
                  <span className="text-14 leading-[1.5] text-white/55">{b}</span>
                </span>
              </div>
            ))}
          </Stagger>
        </div>
        <Reveal variant="scale" duration={1300} className="mx-auto w-full max-w-[560px]">
          <ParticleGlobe size={560} color={[124, 156, 255]} accent={[34, 211, 238]} />
        </Reveal>
      </div>
    </section>
  );
}

/** The six modules on a 3D ring that turns as you scroll. */
function Ring() {
  const cards = MODULES.map((m) => (
    <div key={m.key} className="flex h-full flex-col gap-3 rounded-16 border border-white/12 bg-[#111217]/90 p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)]">
      <span className="h-1.5 w-12 rounded-full" style={{ background: m.color }} aria-hidden="true" />
      <b className="text-[24px] font-semibold tracking-[-.02em]">{m.name}</b>
      <p className="text-13 leading-[1.5] text-white/60">{m.blurb}</p>
      <span className="font-jet mt-auto text-11 text-white/45">{m.price}</span>
      <span className={cx('font-jet w-fit rounded-full px-2 py-0.5 text-[10px] uppercase', m.status === 'Live' ? 'text-[#0b0c10]' : 'bg-white/10 text-white/60')} style={m.status === 'Live' ? { background: `linear-gradient(90deg, ${A}, ${B})` } : undefined}>
        {m.status}
      </span>
    </div>
  ));
  return (
    <section className="relative overflow-hidden py-24 max-[700px]:py-16">
      <Reveal className="mx-auto max-w-[760px] px-6 text-center">
        <Eyebrow dark accent={A} mono className="justify-center">
          Modules
        </Eyebrow>
        <Heading dark className="mt-4">
          Six modules, <span className="l-text-gradient" style={{ backgroundImage: GRADIENT }}>in orbit.</span>
        </Heading>
      </Reveal>
      <Carousel3D items={cards} radius={430} card={{ w: 250, h: 310 }} className="mt-4" />
    </section>
  );
}
