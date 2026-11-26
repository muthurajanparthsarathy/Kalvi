'use client';

/**
 * Landing · Monolith — editorial and premium. Near-black and ivory with a muted gold, Instrument Serif at enormous
 * sizes over Inter Tight. A floating stack of product screens leans toward the cursor in 3D, an index of the core
 * opens line by line, the modules slide past in a pinned horizontal gallery, a slogan lights up, the product rises
 * as a captioned figure, quotes, a ruled price list, questions and an extruded closing word.
 */
import type { ReactNode } from 'react';
import { Arrow, Button, Footer, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { CORE, DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, QUOTES, SLOGANS } from '@/components/landing/content';
import { Depth, Extrude, HorizontalScroll, Scene3D, ScrollSlogan, TiltOnScroll } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, MockPipeline, MockReadiness, MockSchedule, Window } from '@/components/landing/mocks';
import { Animate, Reveal, SplitWords, Stagger } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const NOIR = '#0e0e0c';
const IVORY = '#f2efe8';
const GOLD = '#c8a96a';

export default function MonolithPage() {
  return (
    <div className="font-intertight" style={{ background: NOIR, color: IVORY }}>
      <Nav theme="dark" accent={GOLD} font="font-intertight" />
      <Hero />
      <Index />
      <Gallery />
      <div style={{ background: IVORY }}>
        <ScrollSlogan
          text="Set it up *once.* / Run it all *year.* / Quietly."
          className="font-iserif text-[120px] leading-[.98] tracking-[-.03em] max-[1100px]:text-[88px] max-[600px]:text-[54px]"
          dim="rgba(14,14,12,.1)"
          lit={NOIR}
          accent="#9a7b3c"
          vh={220}
          eyebrow={<Label dark>— A principle</Label>}
        />
      </div>
      <Figure />
      <Words />
      <Pricing />
      <Questions />
      <Closing />
      <Footer theme="dark" accent={GOLD} font="font-intertight" />
      <VariantSwitcher dark />
    </div>
  );
}

function Label({ children, dark, className }: { children: ReactNode; dark?: boolean; className?: string }) {
  return <span className={cx('mb-6 block text-12 font-medium uppercase tracking-[.24em]', dark ? 'text-[#0e0e0c]/55' : 'text-[#f2efe8]/50', className)}>{children}</span>;
}

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-20 pt-36 max-[700px]:pt-28">
      <div className="mx-auto grid w-full max-w-[1320px] grid-cols-[1.05fr_1fr] items-center gap-6 px-8 max-[1100px]:grid-cols-1 max-[700px]:px-4">
        <div>
          <Reveal variant="fade">
            <Label>Kalvi — the college platform · Est. 2026</Label>
          </Reveal>
          <h1 className="font-iserif text-[132px] leading-[.9] tracking-[-.035em] max-[1300px]:text-[110px] max-[600px]:text-[64px]">
            <SplitWords text="Quietly," as="span" className="block" step={110} />
            <SplitWords text="everything" as="span" className="block italic" delay={280} gradient={`linear-gradient(90deg, ${GOLD}, #f2e2b8, ${GOLD})`} />
            <SplitWords text="works." as="span" className="block" delay={520} />
          </h1>
          <Reveal delay={800} className="mt-10 grid max-w-[560px] grid-cols-[auto_1fr] gap-6 border-t border-[#f2efe8]/15 pt-6">
            <span className="text-12 uppercase tracking-[.2em] text-[#f2efe8]/45">01</span>
            <p className="text-[17px] leading-[1.65] text-[#f2efe8]/70">Placement, hall booking, learning and more on one common core — structure, people and roles your college sets once, and every module reads.</p>
          </Reveal>
          <Reveal delay={950} className="mt-9 flex flex-wrap gap-3">
            <Button href={DEMO_MAIL} dark size="lg">
              Request a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="ghost" dark size="lg">
              Sign in
            </Button>
          </Reveal>
        </div>
        <Reveal variant="fade" delay={400} duration={1400}>
          <Scene3D className="relative h-[620px] w-full max-[1100px]:h-[520px] max-[600px]:h-[380px]" max={12}>
            <Depth z={-160} className="left-[2%] top-[4%] w-[78%] opacity-70">
              <Animate>
                <Window dark title="hall/schedule">
                  <MockSchedule dark />
                </Window>
              </Animate>
            </Depth>
            <Depth z={0} className="left-[14%] top-[26%] w-[80%]">
              <Animate>
                <Window dark title="placement/drives">
                  <MockPipeline dark />
                </Window>
              </Animate>
            </Depth>
            <Depth z={170} className="left-[34%] top-[56%] w-[62%] shadow-[0_40px_80px_-30px_rgba(0,0,0,.9)]">
              <Animate>
                <Window dark title="hall/bookings">
                  <MockReadiness dark />
                </Window>
              </Animate>
            </Depth>
            <Depth z={240} className="right-[4%] top-[8%]">
              <span className="font-iserif block rounded-full border border-[#c8a96a]/50 bg-[#0e0e0c]/80 px-5 py-3 text-[22px] italic text-[#c8a96a] backdrop-blur">Move your cursor</span>
            </Depth>
          </Scene3D>
        </Reveal>
      </div>
    </section>
  );
}

function Index() {
  return (
    <section id="how" className="mx-auto w-full max-w-[1320px] px-8 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <div className="grid grid-cols-[1fr_2fr] gap-16 max-[900px]:grid-cols-1 max-[900px]:gap-8">
        <Reveal>
          <Label>Index — the common core</Label>
          <h2 className="font-iserif text-[64px] leading-[1] tracking-[-.025em] max-[700px]:text-[44px]">
            Six things, <em className="text-[#c8a96a]">set once.</em>
          </h2>
        </Reveal>
        <ol className="border-t border-[#f2efe8]/15">
          {CORE.map((c, i) => (
            <Reveal as="li" key={c.title} variant="fade" delay={i * 90} className="group grid cursor-default grid-cols-[70px_1fr] items-baseline gap-4 border-b border-[#f2efe8]/15 py-6 transition-colors hover:bg-[#f2efe8]/[.03]">
              <span className="text-12 tracking-[.2em] text-[#f2efe8]/40">N° 0{i + 1}</span>
              <div>
                <span className="font-iserif block text-[36px] leading-none tracking-[-.02em] transition-transform duration-500 group-hover:translate-x-3 max-[700px]:text-[28px]">{c.title}</span>
                <span className="mt-3 block max-h-0 overflow-hidden text-15 leading-[1.6] text-[#f2efe8]/60 transition-[max-height] duration-700 group-hover:max-h-24 max-[900px]:max-h-24">{c.body}</span>
              </div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Gallery() {
  const mock = (key: string) => (key === 'placement' ? <MockPipeline /> : key === 'hall' ? <MockSchedule /> : null);
  return (
    <section id="modules" className="border-t border-[#f2efe8]/10">
      <div className="mx-auto w-full max-w-[1320px] px-8 pt-24 max-[700px]:px-4">
        <Reveal>
          <Label>The collection — scroll →</Label>
          <h2 className="font-iserif text-[64px] leading-[1] tracking-[-.025em] max-[700px]:text-[44px]">
            Six modules, <em className="text-[#c8a96a]">one house.</em>
          </h2>
        </Reveal>
      </div>
      <HorizontalScroll className="py-10">
        {MODULES.map((m, i) => {
          const shot = mock(m.key);
          return (
            <article key={m.key} className="relative flex h-[68vh] min-h-[460px] w-[min(72vw,920px)] shrink-0 overflow-hidden rounded-[6px] max-[900px]:h-auto max-[900px]:w-full" style={{ background: i % 2 ? '#1a1a17' : IVORY, color: i % 2 ? IVORY : NOIR }}>
              <div className={cx('flex flex-col justify-between gap-6 p-10 max-[700px]:p-6', shot ? 'w-[46%] max-[900px]:w-full' : 'w-full')}>
                <div className="flex items-start justify-between">
                  <span className="font-iserif text-[110px] leading-[.8] tracking-[-.04em] max-[700px]:text-[72px]" style={{ color: m.color }}>
                    0{i + 1}
                  </span>
                  <span className="text-11 uppercase tracking-[.22em] opacity-60">{m.status}</span>
                </div>
                <div>
                  <h3 className="font-iserif text-[52px] leading-[1] tracking-[-.025em] max-[700px]:text-[38px]">{m.name}</h3>
                  <p className="mt-4 max-w-[440px] text-15 leading-[1.6] opacity-70">{m.blurb}</p>
                  <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-12 uppercase tracking-[.14em] opacity-55">
                    {m.points.slice(0, 3).map((p) => (
                      <li key={p}>· {p}</li>
                    ))}
                  </ul>
                </div>
                <span className="text-13 tracking-[.04em]">{m.price}</span>
              </div>
              {shot && (
                <div className="flex w-[54%] items-center p-8 pl-0 max-[900px]:hidden">
                  <Animate className="w-full">
                    <Window title={m.key === 'placement' ? 'placement/drives' : 'hall/schedule'}>{shot}</Window>
                  </Animate>
                </div>
              )}
            </article>
          );
        })}
      </HorizontalScroll>
    </section>
  );
}

function Figure() {
  return (
    <section className="mx-auto w-full max-w-[1160px] px-8 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal className="mb-12 text-center">
        <Label>Fig. 1</Label>
        <h2 className="font-iserif text-[64px] leading-[1] tracking-[-.025em] max-[700px]:text-[40px]">{SLOGANS.placement}</h2>
      </Reveal>
      <TiltOnScroll from={34}>
        <Animate>
          <Window dark title="placement/analytics">
            <MockAnalytics dark />
          </Window>
        </Animate>
      </TiltOnScroll>
      <Reveal variant="fade" className="mt-5 flex justify-between border-t border-[#f2efe8]/15 pt-4 text-12 uppercase tracking-[.18em] text-[#f2efe8]/45">
        <span>Placement analytics, season 2026–27</span>
        <span>RVS College</span>
      </Reveal>
    </section>
  );
}

function Words() {
  return (
    <section className="border-y border-[#f2efe8]/10 py-28 max-[700px]:py-20">
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-20 px-8 max-[700px]:gap-14 max-[700px]:px-4">
        {QUOTES.map((q, i) => (
          <Reveal key={q.name} variant={i % 2 ? 'right' : 'left'} className={cx('max-w-[860px]', i % 2 === 1 && 'self-end text-right')}>
            <p className="font-iserif text-[42px] leading-[1.15] tracking-[-.015em] max-[700px]:text-[28px]">
              <span className="text-[#c8a96a]">“</span>
              {q.quote}
              <span className="text-[#c8a96a]">”</span>
            </p>
            <span className="mt-5 block text-12 uppercase tracking-[.2em] text-[#f2efe8]/50">
              {q.name} — {q.role}, {q.org}
            </span>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="mx-auto w-full max-w-[1320px] px-8 py-28 max-[700px]:px-4 max-[700px]:py-20">
      <Reveal>
        <Label>Price list</Label>
        <h2 className="font-iserif text-[64px] leading-[1] tracking-[-.025em] max-[700px]:text-[44px]">
          Three plans. <em className="text-[#c8a96a]">No surprises.</em>
        </h2>
      </Reveal>
      <Stagger className="mt-14 border-t border-[#f2efe8]/20" step={120} variant="fade">
        {PLANS.map((p) => (
          <div key={p.name} className="group grid grid-cols-[1.1fr_1.6fr_auto] items-center gap-8 border-b border-[#f2efe8]/20 py-9 max-[900px]:grid-cols-1 max-[900px]:gap-4">
            <div>
              <span className="font-iserif text-[52px] leading-none tracking-[-.025em]">
                {p.name}
                {p.featured && <em className="ml-3 align-middle text-[18px] text-[#c8a96a]">— most chosen</em>}
              </span>
              <p className="mt-2 text-14 text-[#f2efe8]/55">{p.tagline}</p>
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-13 text-[#f2efe8]/70">
              {p.includes.map((x) => (
                <li key={x}>· {x}</li>
              ))}
            </ul>
            <div className="flex items-center gap-6 max-[900px]:justify-between">
              <span className="text-right">
                <span className="font-iserif block text-[56px] leading-none">₹{p.price}</span>
                <span className="text-11 uppercase tracking-[.18em] text-[#f2efe8]/45">{p.unit}</span>
              </span>
              <a href={DEMO_MAIL} className="flex h-14 w-14 items-center justify-center rounded-full border border-[#f2efe8]/25 transition-all duration-300 group-hover:border-[#c8a96a] group-hover:bg-[#c8a96a] group-hover:text-[#0e0e0c]" aria-label={`Start ${p.name}`}>
                <Arrow />
              </a>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="mt-6 text-12 uppercase tracking-[.18em] text-[#f2efe8]/40">
        {PLATFORM_FEE} · 30-day trial on every plan
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="py-24 max-[700px]:py-16" style={{ background: IVORY, color: NOIR }}>
      <div className="mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1.6fr] gap-16 px-8 max-[900px]:grid-cols-1 max-[900px]:gap-8 max-[700px]:px-4">
        <Reveal>
          <Label dark>Correspondence</Label>
          <h2 className="font-iserif text-[56px] leading-[1] tracking-[-.025em] max-[700px]:text-[40px]">
            Frequently <em>asked.</em>
          </h2>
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
      <div className="mx-auto flex w-full max-w-[1320px] flex-col items-center px-8 text-center max-[700px]:px-4">
        <Reveal variant="blur" duration={1400}>
          <h2 className="font-iserif text-[220px] italic leading-[.85] tracking-[-.05em] max-[1100px]:text-[160px] max-[600px]:text-[96px]">
            <Extrude color="rgba(200,169,106,.16)" layers={14} step={1.4}>
              Begin.
            </Extrude>
          </h2>
        </Reveal>
        <Reveal delay={300} className="mt-14 max-w-[520px]">
          <p className="text-[17px] leading-[1.65] text-[#f2efe8]/65">{SLOGANS.main} A thirty-minute demonstration; the trial is yours to keep.</p>
        </Reveal>
        <Reveal delay={450} className="mt-10 flex flex-wrap justify-center gap-3">
          <Button href={DEMO_MAIL} dark size="lg">
            Request a demo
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
