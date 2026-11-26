'use client';

/**
 * Landing · Bloom — the aesthetic one. A warm cream canvas, Fraunces serif headlines that flow with colour, drifting
 * aurora light, a cursor spotlight, a marquee of modules, product scenes that slide in from either side, a counting
 * stats band, tilting quotes, plans and a closing invitation.
 */
import type { CSSProperties, ReactNode } from 'react';
import { Arrow, Button, Eyebrow, Footer, Heading, Lede, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { CORE, DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, QUOTES, SLOGANS, STATS } from '@/components/landing/content';
import { ModuleCube, ScrollSlogan } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, MockPipeline, MockReadiness, MockSchedule, Window } from '@/components/landing/mocks';
import { Animate, CountUp, Marquee, Parallax, Reveal, SplitWords, Spotlight, Stagger, TiltCard } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const ACCENT = '#1d5d52';
const GRADIENT = 'linear-gradient(90deg, #1d5d52 0%, #b5602a 35%, #7a5bb0 70%, #1d5d52 100%)';

export default function BloomPage() {
  return (
    <div className="font-manrope bg-[#fbf8f3] text-ink">
      <Nav theme="light" accent={ACCENT} font="font-manrope" cta="Sign in" />
      <Hero />
      <Chips />
      <Calm />
      <CubeScene />
      <ScrollSlogan
        text="Set it up *once.* / Run it all *year.* / Feel *calm* about it."
        className="font-fraunces text-[84px] font-medium leading-[1.04] tracking-[-.035em] max-[900px]:text-[56px] max-[600px]:text-[38px]"
        dim="rgba(23,24,27,.1)"
        lit="#17181b"
        accent="#b5602a"
        eyebrow={<Eyebrow accent={ACCENT} className="mb-6">Our promise</Eyebrow>}
      />
      <Story />
      <StatsBand />
      <Modules />
      <Quotes />
      <Pricing />
      <Questions />
      <Closing />
      <Footer accent={ACCENT} font="font-manrope" />
      <VariantSwitcher />
    </div>
  );
}

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-16 pt-36 max-[700px]:pt-28">
      <Spotlight color="rgba(29, 93, 82, 0.13)" size={680} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <span className="l-aurora absolute -left-[12%] -top-[14%] h-[560px] w-[560px] rounded-full bg-[#ffd9bf] opacity-80" style={{ '--l-dur': '21s' } as CSSProperties} />
        <span className="l-aurora absolute -right-[10%] top-[6%] h-[500px] w-[500px] rounded-full bg-[#dfd2ff] opacity-80" style={{ '--l-dur': '27s' } as CSSProperties} />
        <span className="l-aurora absolute left-[34%] top-[36%] h-[460px] w-[460px] rounded-full bg-[#cdeee0] opacity-90" style={{ '--l-dur': '24s' } as CSSProperties} />
      </div>
      <div className="relative mx-auto flex w-full max-w-[1200px] flex-col items-center px-6 text-center max-[700px]:px-4">
        <Reveal variant="fade">
          <Eyebrow accent={ACCENT}>For colleges across India</Eyebrow>
        </Reveal>
        <h1 className="font-fraunces mt-6 max-w-[980px] text-[70px] font-medium leading-[1.02] tracking-[-.03em] max-[900px]:text-[50px] max-[600px]:text-[40px]">
          <SplitWords text="One calm place for" as="span" className="block" />
          <SplitWords text="the whole college." as="span" className="block italic" delay={320} gradient={GRADIENT} />
        </h1>
        <Reveal delay={700} className="mt-7 max-w-[640px]">
          <Lede>Placement, hall booking, LMS and more — on a common core your college shapes once. Structure, people and roles live in one place; every module simply reads them.</Lede>
        </Reveal>
        <Reveal delay={850} className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Button href={DEMO_MAIL} accent={ACCENT} size="lg">
            Book a demo
            <Arrow />
          </Button>
          <Button href="/sign-in" variant="outline" size="lg">
            Sign in
          </Button>
        </Reveal>
        <Reveal variant="fade" delay={1000} className="mt-5 text-13 text-ink-4">
          30-day free trial on every plan · onboard in an afternoon
        </Reveal>

        <div className="relative mt-16 w-full max-w-[1020px]">
          <Parallax speed={0.06}>
            <Reveal variant="scale" delay={500} duration={1100}>
              <Animate>
                <Window title="placement/analytics" className="rotate-[-0.4deg]">
                  <MockAnalytics />
                </Window>
              </Animate>
            </Reveal>
          </Parallax>
          <Reveal variant="left" delay={1100} className="absolute -left-24 top-24 w-[250px] max-[1100px]:hidden">
            <div className="l-float" style={{ '--l-dur': '8s' } as CSSProperties}>
              <FloatCard tone="#7a5bb0" title="Hall ready" body="Mini Auditorium · 5 of 5 duties done" tag="9:12 AM" />
            </div>
          </Reveal>
          <Reveal variant="right" delay={1250} className="absolute -right-20 bottom-16 w-[260px] max-[1100px]:hidden">
            <div className="l-float" style={{ '--l-dur': '9.5s' } as CSSProperties}>
              <FloatCard tone="#b5602a" title="New offer" body="Kongu Softworks · Full Stack Developer" tag="₹6.4 L" />
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function FloatCard({ tone, title, body, tag }: { tone: string; title: string; body: string; tag: string }) {
  return (
    <div className="flex items-center gap-3 rounded-14 border border-white/70 bg-white/85 p-3.5 text-left shadow-[0_20px_50px_-28px_rgba(23,24,27,.5)] backdrop-blur-md">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: tone, color: tone }} aria-hidden="true">
        <span className="l-pulse-ring absolute inset-0 rounded-full" />
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
        </svg>
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <b className="text-13 font-semibold">{title}</b>
        <span className="truncate text-12 text-ink-3">{body}</span>
      </span>
      <span className="ml-auto shrink-0 text-12 font-semibold text-ink-2">{tag}</span>
    </div>
  );
}

function Chips() {
  const items = [...MODULES.map((m) => ({ label: m.name, color: m.color })), ...CORE.map((c) => ({ label: c.title, color: ACCENT }))];
  return (
    <section className="border-y border-ink/8 bg-white/60 py-5">
      <Marquee seconds={46} gap={14}>
        {items.map((x) => (
          <span key={x.label} className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-white px-4 py-2 text-14 font-medium text-ink-2">
            <i className="h-2 w-2 rounded-full" style={{ background: x.color }} aria-hidden="true" />
            {x.label}
          </span>
        ))}
      </Marquee>
    </section>
  );
}

function Calm() {
  const items = [
    { n: 'I', title: 'A person exists once.', body: 'Students and staff are added to the college, not to a module. Placement, Hall booking and LMS all read the same people — nobody is copied, nothing drifts.' },
    { n: 'II', title: 'Every module, the same shape.', body: 'Degrees, departments, batches and sections are set once. A drive’s eligibility, a hall’s approvals and a course’s mapping all use that one structure.' },
    { n: 'III', title: 'Each admin sees their own world.', body: 'A Placement Admin sees Placement. A Hall Admin sees Hall booking. The College Admin sees everything — and nobody else is in the way.' },
  ];
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal className="mx-auto max-w-[720px] text-center">
        <Eyebrow accent={ACCENT}>Why it feels calm</Eyebrow>
        <h2 className="font-fraunces mt-4 text-[48px] font-medium leading-[1.06] tracking-[-.025em] max-[700px]:text-[34px]">
          Built on one quiet idea:
          <br />
          <span className="italic text-ink-3">set it up once.</span>
        </h2>
      </Reveal>
      <Stagger className="mt-14 grid grid-cols-3 gap-5 max-[900px]:grid-cols-1" step={140}>
        {items.map((it) => (
          <div key={it.n} className="group relative flex h-full flex-col gap-5 overflow-hidden rounded-20 border border-ink/8 bg-white p-8 transition-shadow duration-500 hover:shadow-[0_30px_60px_-40px_rgba(23,24,27,.45)]">
            <span className="font-fraunces text-[40px] italic leading-none text-ink/20 transition-colors duration-500 group-hover:text-[#1d5d52]">{it.n}</span>
            <h3 className="font-fraunces text-[26px] font-medium leading-[1.15] tracking-[-.02em]">{it.title}</h3>
            <p className="text-15 leading-[1.6] text-ink-3">{it.body}</p>
          </div>
        ))}
      </Stagger>
    </section>
  );
}

function Scene({ eyebrow, title, body, points, mock, url, flip, tone }: { eyebrow: string; title: ReactNode; body: string; points: string[]; mock: ReactNode; url: string; flip?: boolean; tone: string }) {
  return (
    <div className="grid grid-cols-2 items-center gap-16 max-[900px]:grid-cols-1 max-[900px]:gap-8">
      <Reveal variant={flip ? 'right' : 'left'} className={cx(flip ? 'order-2 max-[900px]:order-1' : 'order-1')}>
        <Eyebrow accent={tone}>{eyebrow}</Eyebrow>
        <h3 className="font-fraunces mt-4 text-[40px] font-medium leading-[1.08] tracking-[-.025em] max-[700px]:text-[30px]">{title}</h3>
        <p className="mt-5 text-[17px] leading-[1.6] text-ink-3">{body}</p>
        <ul className="mt-6 flex flex-col gap-2.5">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-3 text-15 text-ink-2">
              <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white" style={{ background: tone }} aria-hidden="true">
                <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2.5 6.5 5 9l4.5-6" />
                </svg>
              </span>
              {p}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal variant={flip ? 'left' : 'right'} duration={1000} className={cx(flip ? 'order-1 max-[900px]:order-2' : 'order-2')}>
        <Animate>
          <Window title={url} className="l-view-in">
            {mock}
          </Window>
        </Animate>
      </Reveal>
    </div>
  );
}

function Story() {
  return (
    <section id="modules" className="relative overflow-hidden bg-white py-28 max-[700px]:py-20">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="l-aurora absolute -right-[14%] top-[20%] h-[600px] w-[600px] rounded-full bg-[#ffe3cf] opacity-60" style={{ '--l-dur': '30s' } as CSSProperties} />
        <span className="l-aurora absolute -left-[12%] top-[60%] h-[520px] w-[520px] rounded-full bg-[#e6ddff] opacity-60" style={{ '--l-dur': '26s' } as CSSProperties} />
      </div>
      <div className="relative mx-auto flex w-full max-w-[1200px] flex-col gap-32 px-6 max-[700px]:gap-20 max-[700px]:px-4">
        <Scene
          eyebrow="Placement"
          tone="#b5602a"
          title={
            <>
              A placement season, <span className="italic">without the spreadsheets.</span>
            </>
          }
          body="Companies, drives with rounds, eligibility checked automatically, registrations verified by the department and confirmed by the placement cell — then results and offers, round by round."
          points={['Eligibility from your own rules: CGPA, arrears, department, batch', 'DPC verifies, PC confirms — every step recorded', 'Rounds with results, absentees and offers in one place']}
          mock={<MockPipeline />}
          url="placement/drives"
        />
        <Scene
          flip
          eyebrow="Analytics"
          tone={ACCENT}
          title={
            <>
              See the whole season, <span className="italic">or one student.</span>
            </>
          }
          body="Placement rate, where every student stands, the funnel, offers over the season, packages, departments and CGPA against result — for everyone, one drive, or one student’s whole journey."
          points={['Overall, one drive, one student, and side-by-side compare', 'Pies, funnels, trend lines, dot plots and benchmarks', 'Click any drive or student to open it']}
          mock={<MockAnalytics compact />}
          url="placement/analytics"
        />
        <Scene
          eyebrow="Hall booking"
          tone="#7a5bb0"
          title={
            <>
              Halls booked by session, <span className="italic">approved in steps.</span>
            </>
          }
          body="Pick FN, AN, the full day or custom sessions. Each hall has its own approval chain — in-charge, HOD, principal — and a schedule that shows what’s free, yours or taken."
          points={['FN / AN / Full day / Custom sessions', 'Approval steps per hall; special requests to move a booking', 'Schedule and calendar for every hall and day']}
          mock={<MockSchedule />}
          url="hall/schedule"
        />
        <Scene
          flip
          eyebrow="Readiness"
          tone="#2f7a4d"
          title={
            <>
              The hall is simply <span className="italic">ready.</span>
            </>
          }
          body="Every booking tells its team — cleaning, projector, mic, chairs, security — what to do and by when. Each person marks their own job ready; the booker can send the team a note."
          points={['Duties per booking, from the hall’s team', 'Only the assigned person marks their job', 'Notes from the booker straight to the people on it']}
          mock={<MockReadiness />}
          url="hall/bookings"
        />
      </div>
    </section>
  );
}

function StatsBand() {
  return (
    <section className="relative overflow-hidden bg-[#0f3b33] py-24 text-white max-[700px]:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="l-aurora absolute left-[10%] top-[-30%] h-[420px] w-[420px] rounded-full bg-[#2f8f7a] opacity-50" style={{ '--l-dur': '22s' } as CSSProperties} />
        <span className="l-aurora absolute right-[5%] bottom-[-40%] h-[460px] w-[460px] rounded-full bg-[#b5602a] opacity-30" style={{ '--l-dur': '28s' } as CSSProperties} />
      </div>
      <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-4 gap-8 px-6 max-[900px]:grid-cols-2 max-[700px]:px-4">
        {STATS.map((s, i) => (
          <Reveal key={s.label} delay={i * 120} className="flex flex-col gap-2">
            <span className="font-fraunces whitespace-nowrap text-[72px] font-medium leading-none tracking-[-.03em] max-[700px]:text-[44px]">
              <CountUp to={s.value} suffix={s.suffix} />
            </span>
            <span className="text-15 text-white/70">{s.label}</span>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Modules() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal className="max-w-[720px]">
        <Eyebrow accent={ACCENT}>Modules</Eyebrow>
        <h2 className="font-fraunces mt-4 text-[48px] font-medium leading-[1.06] tracking-[-.025em] max-[700px]:text-[34px]">
          Six modules. <span className="italic text-ink-3">Switch on what you need.</span>
        </h2>
        <Lede className="mt-5">Each module has its own admin, its own roles and its own features you can switch off. All of them read the one college.</Lede>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 gap-5 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1" step={90}>
        {MODULES.map((m) => (
          <div key={m.key} className="group flex h-full flex-col gap-4 rounded-20 border border-ink/8 bg-white p-7 transition-all duration-500 hover:-translate-y-1 hover:shadow-[0_30px_60px_-40px_rgba(23,24,27,.45)]">
            <div className="flex items-center gap-3">
              <span className="h-10 w-10 rounded-12 transition-transform duration-500 group-hover:rotate-6" style={{ background: m.color }} aria-hidden="true" />
              <b className="font-fraunces text-[24px] font-medium tracking-[-.02em]">{m.name}</b>
              <span className={cx('ml-auto rounded-full px-2.5 py-1 text-11 font-semibold', m.status === 'Live' ? 'bg-[#e8f1ee] text-[#154a41]' : 'bg-ink/5 text-ink-3')}>{m.status}</span>
            </div>
            <p className="text-14 leading-[1.6] text-ink-3">{m.blurb}</p>
            <ul className="flex flex-col gap-1.5 text-13 text-ink-2">
              {m.points.map((p) => (
                <li key={p} className="flex items-start gap-2">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: m.color }} aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
            <span className="mt-auto pt-2 text-13 font-semibold text-ink">{m.price}</span>
          </div>
        ))}
      </Stagger>
    </section>
  );
}

function Quotes() {
  return (
    <section className="bg-white py-28 max-[700px]:py-20">
      <div className="mx-auto w-full max-w-[1200px] px-6 max-[700px]:px-4">
        <Reveal className="mx-auto max-w-[680px] text-center">
          <Eyebrow accent={ACCENT}>What colleges say</Eyebrow>
          <h2 className="font-fraunces mt-4 text-[44px] font-medium leading-[1.08] tracking-[-.025em] max-[700px]:text-[32px]">
            “It just feels <span className="italic">handled.</span>”
          </h2>
        </Reveal>
        <Stagger className="mt-12 grid grid-cols-3 gap-5 max-[900px]:grid-cols-1" step={140}>
          {QUOTES.map((q) => (
            <TiltCard key={q.name} className="flex h-full flex-col gap-5 rounded-20 border border-ink/8 bg-[#fbf8f3] p-8" max={6}>
              <span className="font-fraunces text-[64px] italic leading-[.6] text-[#b5602a]" aria-hidden="true">
                “
              </span>
              <p className="font-fraunces text-[20px] leading-[1.45] tracking-[-.01em]">{q.quote}</p>
              <div className="mt-auto flex items-center gap-3 pt-2">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-13 font-semibold text-white" aria-hidden="true">
                  {q.name.replace(/^(Dr|Mr|Ms)\.?\s*/, '')[0]}
                </span>
                <span className="flex flex-col leading-tight">
                  <b className="text-14 font-semibold">{q.name}</b>
                  <span className="text-12 text-ink-3">
                    {q.role} · {q.org}
                  </span>
                </span>
              </div>
            </TiltCard>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="mx-auto w-full max-w-[1200px] px-6 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal className="mx-auto max-w-[680px] text-center">
        <Eyebrow accent={ACCENT}>Plans</Eyebrow>
        <h2 className="font-fraunces mt-4 text-[48px] font-medium leading-[1.06] tracking-[-.025em] max-[700px]:text-[34px]">
          Simple plans, <span className="italic text-ink-3">priced per student.</span>
        </h2>
        <Lede className="mt-5">Start with Placement, add Hall booking, or take everything. Every plan begins with a 30-day free trial.</Lede>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 items-stretch gap-5 max-[900px]:grid-cols-1" step={140} variant="scale">
        {PLANS.map((p) => (
          <div key={p.name} className={cx('relative flex h-full flex-col gap-5 rounded-20 border p-8 transition-transform duration-500', p.featured ? 'border-ink bg-ink text-white shadow-[0_40px_80px_-50px_rgba(23,24,27,.8)] max-[900px]:scale-100 min-[900px]:-translate-y-3' : 'border-ink/8 bg-white')}>
            {p.featured && <span className="absolute -top-3 left-8 rounded-full bg-[#b5602a] px-3 py-1 text-11 font-semibold uppercase tracking-[.1em] text-white">Most chosen</span>}
            <span className="font-fraunces text-[28px] font-medium tracking-[-.02em]">{p.name}</span>
            <p className={cx('text-14', p.featured ? 'text-white/70' : 'text-ink-3')}>{p.tagline}</p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-fraunces text-[56px] font-medium leading-none tracking-[-.03em]">₹{p.price}</span>
              <span className={cx('text-13', p.featured ? 'text-white/60' : 'text-ink-4')}>{p.unit}</span>
            </div>
            {p.extra && <span className={cx('-mt-3 text-12', p.featured ? 'text-white/60' : 'text-ink-4')}>{p.extra}</span>}
            <ul className="flex flex-col gap-2.5 text-14">
              {p.includes.map((x) => (
                <li key={x} className="flex items-start gap-2.5">
                  <span className={cx('mt-[2px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full', p.featured ? 'bg-white/15 text-white' : 'bg-[#e8f1ee] text-[#154a41]')} aria-hidden="true">
                    <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M2.5 6.5 5 9l4.5-6" />
                    </svg>
                  </span>
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-3">
              <Button href={DEMO_MAIL} dark={p.featured} accent={ACCENT} className="w-full">
                Start the free trial
                <Arrow />
              </Button>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="mt-6 text-center text-13 text-ink-4">
        {PLATFORM_FEE}
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="bg-white py-28 max-[700px]:py-20">
      <div className="mx-auto grid w-full max-w-[1100px] grid-cols-[1fr_1.6fr] gap-16 px-6 max-[900px]:grid-cols-1 max-[900px]:gap-8 max-[700px]:px-4">
        <Reveal>
          <Eyebrow accent={ACCENT}>Questions</Eyebrow>
          <h2 className="font-fraunces mt-4 text-[44px] font-medium leading-[1.08] tracking-[-.025em] max-[700px]:text-[32px]">
            The things people <span className="italic text-ink-3">ask first.</span>
          </h2>
          <Lede className="mt-5">Anything else — write to us, or book a demo and ask it live.</Lede>
          <Button href={DEMO_MAIL} variant="outline" className="mt-6">
            Book a demo
          </Button>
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
    <section className="relative overflow-hidden py-36 max-[700px]:py-24">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <span className="l-aurora absolute left-[20%] top-[-20%] h-[520px] w-[520px] rounded-full bg-[#ffd9bf] opacity-80" style={{ '--l-dur': '19s' } as CSSProperties} />
        <span className="l-aurora absolute right-[15%] top-[10%] h-[480px] w-[480px] rounded-full bg-[#dfd2ff] opacity-80" style={{ '--l-dur': '25s' } as CSSProperties} />
        <span className="l-aurora absolute left-[40%] bottom-[-30%] h-[420px] w-[420px] rounded-full bg-[#cdeee0] opacity-90" style={{ '--l-dur': '23s' } as CSSProperties} />
      </div>
      <div className="relative mx-auto flex w-full max-w-[900px] flex-col items-center px-6 text-center">
        <h2 className="font-fraunces text-[64px] font-medium leading-[1.02] tracking-[-.03em] max-[900px]:text-[46px] max-[600px]:text-[36px]">
          <SplitWords text="Ready to feel calm" as="span" className="block" />
          <SplitWords text="about your college?" as="span" className="block italic" delay={300} gradient={GRADIENT} />
        </h2>
        <Reveal delay={600} className="mt-7 max-w-[560px]">
          <Lede>Book a 30-minute demo. We’ll onboard a sample college in front of you — details, plan, admin login — and you keep the trial.</Lede>
        </Reveal>
        <Reveal delay={750} className="mt-9 flex flex-wrap justify-center gap-3">
          <Button href={DEMO_MAIL} accent={ACCENT} size="lg">
            Book a demo
            <Arrow />
          </Button>
          <Button href="/sign-in" variant="outline" size="lg">
            Sign in
          </Button>
        </Reveal>
      </div>
    </section>
  );
}

// Heading is shared across variants; Bloom sets its own serif headings inline, so keep the import referenced.
void Heading;

/** A slowly spinning cube, a module on each face, that scrolling turns further. */
function CubeScene() {
  const faces = MODULES.map((m) => ({ label: m.name, sub: m.price, color: m.color }));
  return (
    <section className="relative overflow-hidden bg-white py-28 max-[700px]:py-20">
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute left-[8%] top-[10%] h-[420px] w-[420px] rounded-full bg-[#ffe3cf] opacity-70" />
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute right-[6%] bottom-[0%] h-[420px] w-[420px] rounded-full bg-[#e6ddff] opacity-70" style={{ '--l-dur': '26s' } as CSSProperties} />
      <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1fr] items-center gap-16 px-6 max-[900px]:grid-cols-1 max-[700px]:px-4">
        <Reveal variant="scale" className="flex justify-center py-12">
          <ModuleCube faces={faces} size={280} faceClass="font-manrope rounded-[18px] shadow-[inset_0_0_0_1px_rgba(255,255,255,.25),inset_0_-40px_60px_-30px_rgba(0,0,0,.25)]" />
        </Reveal>
        <Reveal variant="right">
          <Eyebrow accent={ACCENT}>Turn it over</Eyebrow>
          <h2 className="font-fraunces mt-4 text-[48px] font-medium leading-[1.06] tracking-[-.025em] max-[700px]:text-[34px]">
            Six faces, <span className="italic text-ink-3">one shape.</span>
          </h2>
          <Lede className="mt-5">{SLOGANS.core} However you turn the college — placement, halls, learning, leave, events, hostels — it is the same people, the same departments and the same roles underneath.</Lede>
          <ul className="mt-6 grid grid-cols-2 gap-x-6 gap-y-2.5 text-15 text-ink-2">
            {MODULES.map((m) => (
              <li key={m.key} className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} aria-hidden="true" />
                {m.name}
                {m.status === 'Live' && <span className="rounded-full bg-[#e8f1ee] px-2 py-0.5 text-11 font-semibold text-[#154a41]">Live</span>}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
