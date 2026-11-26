'use client';

/**
 * Landing · Campus — playful and friendly. Lavender paper, Bricolage Grotesque with DM Sans, soft pastel blocks. An
 * isometric campus builds itself in the hero (each building a module), a day on campus plays out hour by hour with a
 * line that fills as you scroll, module cards bounce, role cards flip, a slogan lights up, then plans and questions.
 */
import { useRef, type CSSProperties, type ReactNode } from 'react';
import { Arrow, Button, Footer, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, ROLES, SLOGANS } from '@/components/landing/content';
import { FlipCard, IsoCampus, ScrollSlogan, type Block } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { Avatar } from '@/components/landing/mocks';
import { Reveal, SplitWords, Stagger, useScrollProgress } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const PAPER = '#f6f1ff';
const INK = '#1f1640';
const PURPLE = '#5b3fd0';
const PASTELS = ['#ffe0d2', '#e6dcff', '#d8ecff', '#d6f5e8', '#fff1c7', '#ffd9ec'];

const BLOCKS: Block[] = [
  { x: 24, y: 24, w: 150, d: 116, h: 92, color: '#8f74f0', label: 'Admin block' },
  { x: 214, y: 24, w: 176, d: 92, h: 58, color: '#ff8f6b', label: 'Placement cell' },
  { x: 24, y: 182, w: 112, d: 152, h: 124, color: '#4a90e2', label: 'Library · LMS' },
  { x: 176, y: 152, w: 214, d: 104, h: 44, color: '#a35bd6', label: 'Seminar hall' },
  { x: 176, y: 294, w: 96, d: 96, h: 78, color: '#2bb38a', label: 'Hostel' },
  { x: 302, y: 294, w: 88, d: 96, h: 30, color: '#f5b62e', label: 'Events' },
  { x: 150, y: 360, w: 16, d: 16, h: 30, color: '#3fb56b' },
  { x: 392, y: 130, w: 16, d: 16, h: 26, color: '#3fb56b' },
  { x: 140, y: 140, w: 16, d: 16, h: 22, color: '#3fb56b' },
];

export default function CampusPage() {
  return (
    <div className="font-dmsans" style={{ background: PAPER, color: INK }}>
      <Nav theme="light" accent={PURPLE} font="font-dmsans" />
      <Hero />
      <Day />
      <Modules />
      <ScrollSlogan
        text="Less *chasing.* / More *teaching.* / Set it up *once,* / run it all *year.*"
        className="font-bricolage text-[68px] font-extrabold leading-[1.02] tracking-[-.04em] max-[900px]:text-[46px] max-[600px]:text-[34px]"
        dim="rgba(31,22,64,.12)"
        lit={INK}
        accent={PURPLE}
        vh={220}
      />
      <Roles />
      <Pricing />
      <Questions />
      <Closing />
      <Footer accent={PURPLE} font="font-dmsans" />
      <VariantSwitcher />
    </div>
  );
}

function Bubble({ children, className, tone, dur }: { children: ReactNode; className?: string; tone: string; dur: string }) {
  return (
    <span className={cx('l-float absolute z-10 flex items-center gap-2 rounded-[16px] rounded-bl-[4px] border border-[#1f1640]/10 bg-white px-3.5 py-2.5 text-13 font-semibold shadow-[0_18px_40px_-20px_rgba(31,22,64,.55)]', className)} style={{ '--l-dur': dur } as CSSProperties}>
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: tone }} />
      {children}
    </span>
  );
}

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-16 pt-32 max-[700px]:pt-24">
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute -left-[8%] top-[8%] h-[420px] w-[420px] rounded-full bg-[#ffd9c9] opacity-80" />
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute right-[-6%] top-[30%] h-[480px] w-[480px] rounded-full bg-[#c9f2e3] opacity-80" style={{ '--l-dur': '24s' } as CSSProperties} />
      <div className="relative mx-auto grid w-full max-w-[1240px] grid-cols-[1fr_1.1fr] items-center gap-8 px-6 max-[1000px]:grid-cols-1 max-[700px]:px-4">
        <div>
          <Reveal variant="fade">
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-13 font-semibold shadow-[0_8px_20px_-12px_rgba(31,22,64,.5)]">
              <span className="flex -space-x-1.5">
                {[0, 3, 5].map((i) => (
                  <Avatar key={i} i={i} size={22} className="ring-2 ring-white" />
                ))}
              </span>
              Loved by staff who used to live in spreadsheets
            </span>
          </Reveal>
          <h1 className="font-bricolage mt-6 text-[76px] font-extrabold leading-[.98] tracking-[-.045em] max-[1200px]:text-[62px] max-[600px]:text-[44px]">
            <SplitWords text="Your campus," as="span" className="block" />
            <span className="block">
              <SplitWords text="happily" as="span" delay={250} className="italic" gradient="linear-gradient(90deg,#5b3fd0,#ff6b8b)" /> <SplitWords text="organised." as="span" delay={350} />
            </span>
          </h1>
          <Reveal delay={600} className="mt-7 max-w-[520px]">
            <p className="text-[19px] leading-[1.6] text-[#1f1640]/75">Every building on campus — placement, halls, the library, hostels, events — runs on the same people and the same departments. Set them up once. Everything else just works.</p>
          </Reveal>
          <Reveal delay={750} className="mt-9 flex flex-wrap gap-3">
            <Button href={DEMO_MAIL} accent={PURPLE} size="lg">
              Book a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="outline" size="lg">
              Sign in
            </Button>
          </Reveal>
        </div>
        <Reveal variant="scale" delay={200} className="relative">
          <IsoCampus blocks={BLOCKS} plot={{ w: 420, d: 420 }} ground="#ebe3ff" scale={1.05} className="max-[600px]:[zoom:.56]" />
          <Bubble className="left-[4%] top-[6%]" tone="#a35bd6" dur="7s">
            Seminar hall booked · Fri AN ✓
          </Bubble>
          <Bubble className="right-[2%] top-[22%]" tone="#ff8f6b" dur="8s">
            Round 2 results are out!
          </Bubble>
          <Bubble className="bottom-[10%] left-[10%]" tone="#2bb38a" dur="9s">
            Hall ready · 5 of 5 duties
          </Bubble>
        </Reveal>
      </div>
    </section>
  );
}

const DAY = [
  { t: '08:30', who: 'Placement Admin', what: 'publishes Round 2 results — every student hears in the same minute.', tone: '#ff8f6b' },
  { t: '09:15', who: 'Hall team', what: 'marks the Mini Auditorium ready: cleaning, mic, projector, chairs.', tone: '#a35bd6' },
  { t: '10:00', who: 'HOD, CSE', what: 'verifies 42 registrations for the Kongu Softworks drive in one sitting.', tone: '#4a90e2' },
  { t: '11:30', who: 'Faculty', what: 'books Seminar Hall A for Friday AN; the in-charge approves from their phone.', tone: '#a35bd6' },
  { t: '14:00', who: 'Students', what: 'check their offers and the next round — no WhatsApp forward needed.', tone: '#2bb38a' },
  { t: '16:30', who: 'College Admin', what: 'opens analytics: 62 placed this season, top package ₹14.6 L.', tone: '#5b3fd0' },
];

function Day() {
  const ref = useRef<HTMLDivElement>(null);
  const p = useScrollProgress(ref);
  return (
    <section id="how" className="bg-white py-24 max-[700px]:py-16">
      <div className="mx-auto w-full max-w-[1000px] px-6 max-[700px]:px-4">
        <Reveal className="text-center">
          <span className="font-bricolage text-15 font-bold text-[#5b3fd0]">A day at RVS College</span>
          <h2 className="font-bricolage mt-3 text-[54px] font-extrabold leading-[1.02] tracking-[-.04em] max-[700px]:text-[36px]">Nobody chased anybody today.</h2>
        </Reveal>
        <div ref={ref} className="relative mt-16" style={{ minHeight: '120vh' }}>
          <span aria-hidden="true" className="absolute left-1/2 top-0 h-full w-[4px] -translate-x-1/2 rounded-full bg-[#ebe3ff] max-[700px]:left-[18px]" />
          <span aria-hidden="true" className="absolute left-1/2 top-0 w-[4px] -translate-x-1/2 rounded-full bg-gradient-to-b from-[#5b3fd0] to-[#ff6b8b] max-[700px]:left-[18px]" style={{ height: `${Math.min(100, p * 130)}%` }} />
          <ol className="relative flex flex-col gap-10">
            {DAY.map((d, i) => {
              const left = i % 2 === 0;
              return (
                <li key={d.t} className={cx('relative flex max-[700px]:pl-12', left ? 'justify-start' : 'justify-end')}>
                  <span aria-hidden="true" className="absolute left-1/2 top-6 h-5 w-5 -translate-x-1/2 rounded-full border-4 border-white shadow-[0_0_0_2px_#ebe3ff] transition-transform duration-500 max-[700px]:left-[20px]" style={{ background: d.tone, transform: `translateX(-50%) scale(${p * 130 > ((i + 0.5) / DAY.length) * 100 ? 1.3 : 0.8})` }} />
                  <Reveal variant={left ? 'left' : 'right'} className="w-[calc(50%-40px)] max-[700px]:w-full">
                    <div className="rounded-20 p-6 transition-transform duration-300 hover:-translate-y-1" style={{ background: PASTELS[i % PASTELS.length] }}>
                      <span className="font-bricolage text-[32px] font-extrabold tracking-[-.03em]">{d.t}</span>
                      <p className="mt-2 text-16 leading-[1.55]">
                        <b className="font-bold">{d.who}</b> {d.what}
                      </p>
                    </div>
                  </Reveal>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Modules() {
  return (
    <section id="modules" className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="max-w-[720px]">
        <span className="font-bricolage text-15 font-bold text-[#5b3fd0]">The buildings</span>
        <h2 className="font-bricolage mt-3 text-[54px] font-extrabold leading-[1.02] tracking-[-.04em] max-[700px]:text-[36px]">Six modules on one campus.</h2>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 gap-5 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1" step={90} variant="scale">
        {MODULES.map((m, i) => (
          <div key={m.key} className="group flex h-full flex-col gap-4 rounded-[26px] p-7 transition-all duration-300 hover:-translate-y-2 hover:rotate-[-1deg] hover:shadow-[0_30px_50px_-30px_rgba(31,22,64,.5)]" style={{ background: PASTELS[i] }}>
            <div className="flex items-center justify-between">
              <span className="relative h-14 w-14 [transform-style:preserve-3d] [perspective:300px]" aria-hidden="true">
                <span className="absolute inset-0 rounded-[16px] transition-transform duration-500 group-hover:[transform:rotateY(180deg)]" style={{ background: m.color, boxShadow: `inset 0 -6px 0 rgba(0,0,0,.18)` }} />
              </span>
              <span className={cx('rounded-full px-3 py-1 text-12 font-bold', m.status === 'Live' ? 'bg-[#1f1640] text-white' : 'bg-white/70')}>{m.status === 'Live' ? 'Open now' : 'Opening soon'}</span>
            </div>
            <h3 className="font-bricolage text-[28px] font-extrabold tracking-[-.03em]">{m.name}</h3>
            <p className="text-15 leading-[1.55] text-[#1f1640]/75">{m.blurb}</p>
            <span className="mt-auto text-13 font-bold">{m.price}</span>
          </div>
        ))}
      </Stagger>
    </section>
  );
}

function Roles() {
  return (
    <section className="bg-white py-24 max-[700px]:py-16">
      <div className="mx-auto w-full max-w-[1240px] px-6 max-[700px]:px-4">
        <Reveal className="text-center">
          <span className="font-bricolage text-15 font-bold text-[#5b3fd0]">Who sees what · hover a card</span>
          <h2 className="font-bricolage mt-3 text-[54px] font-extrabold leading-[1.02] tracking-[-.04em] max-[700px]:text-[36px]">Everyone gets their own door.</h2>
        </Reveal>
        <Stagger className="mt-12 grid grid-cols-5 gap-4 max-[1100px]:grid-cols-3 max-[640px]:grid-cols-1" step={90}>
          {ROLES.map((r, i) => (
            <FlipCard
              key={r.name}
              height={230}
              front={
                <span className="flex h-full flex-col items-center justify-center gap-3 rounded-[24px] p-5 text-center" style={{ background: PASTELS[i] }}>
                  <Avatar i={i * 2} size={64} className="ring-4 ring-white" />
                  <b className="font-bricolage text-[22px] font-extrabold leading-tight tracking-[-.02em]">{r.name}</b>
                </span>
              }
              back={
                <span className="flex h-full flex-col justify-center gap-3 rounded-[24px] p-6 text-white" style={{ background: PURPLE }}>
                  <span className="w-fit rounded-full bg-white/20 px-3 py-1 text-12 font-bold">{r.sees}</span>
                  <span className="text-15 leading-[1.5]">{r.blurb}</span>
                </span>
              }
            />
          ))}
        </Stagger>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="text-center">
        <span className="font-bricolage text-15 font-bold text-[#5b3fd0]">Pricing</span>
        <h2 className="font-bricolage mt-3 text-[54px] font-extrabold leading-[1.02] tracking-[-.04em] max-[700px]:text-[36px]">Fair, per student, per year.</h2>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 items-stretch gap-5 max-[900px]:grid-cols-1" step={120} variant="up">
        {PLANS.map((p, i) => (
          <div key={p.name} className={cx('relative flex h-full flex-col gap-5 rounded-[28px] p-8', p.featured ? 'text-white shadow-[0_40px_70px_-40px_rgba(91,63,208,.9)] min-[900px]:-translate-y-3' : 'bg-white')} style={p.featured ? { background: `linear-gradient(160deg, ${PURPLE}, #8f5bd6)` } : undefined}>
            {p.featured && <span className="l-wobble absolute -top-4 right-6 rounded-full bg-[#ffd166] px-3 py-1.5 text-12 font-extrabold text-[#1f1640] shadow-[0_8px_20px_-8px_rgba(0,0,0,.4)]">Most loved ♥</span>}
            <span className="font-bricolage text-[28px] font-extrabold tracking-[-.03em]">{p.name}</span>
            <p className={cx('text-15', p.featured ? 'text-white/80' : 'text-[#1f1640]/70')}>{p.tagline}</p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-bricolage text-[60px] font-extrabold leading-none tracking-[-.05em]">₹{p.price}</span>
              <span className={cx('text-13', p.featured ? 'text-white/70' : 'text-[#1f1640]/55')}>{p.unit}</span>
            </div>
            {p.extra && <span className={cx('-mt-3 text-12', p.featured ? 'text-white/70' : 'text-[#1f1640]/55')}>{p.extra}</span>}
            <ul className="flex flex-col gap-2.5 text-15">
              {p.includes.map((x) => (
                <li key={x} className="flex items-start gap-2.5">
                  <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-11 font-bold" style={{ background: p.featured ? 'rgba(255,255,255,.2)' : PASTELS[i + 2] }}>
                    ✓
                  </span>
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-3">
              <Button href={DEMO_MAIL} dark={p.featured} accent={PURPLE} className="w-full">
                Start the free trial
              </Button>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="mt-6 text-center text-13 text-[#1f1640]/55">
        {PLATFORM_FEE}
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="bg-white py-24 max-[700px]:py-16">
      <div className="mx-auto w-full max-w-[860px] px-6 max-[700px]:px-4">
        <Reveal className="text-center">
          <h2 className="font-bricolage text-[46px] font-extrabold leading-[1.05] tracking-[-.04em] max-[700px]:text-[32px]">Good questions.</h2>
        </Reveal>
        <Reveal delay={150} className="mt-10">
          <Faq items={FAQS} />
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal variant="scale" className="relative overflow-hidden rounded-[36px] px-12 py-20 text-center text-white max-[700px]:px-6 max-[700px]:py-14" style={{ background: `linear-gradient(135deg, ${PURPLE} 0%, #8f5bd6 50%, #ff6b8b 100%)` }}>
        <span aria-hidden="true" className="l-float absolute left-[6%] top-[14%] h-16 w-16 rounded-[18px] bg-[#ffd166] opacity-90 [transform:rotate(12deg)]" />
        <span aria-hidden="true" className="l-float absolute bottom-[12%] right-[8%] h-20 w-20 rounded-full bg-[#7cf0c5] opacity-80" style={{ '--l-dur': '9s' } as CSSProperties} />
        <span aria-hidden="true" className="l-float absolute right-[22%] top-[10%] h-10 w-10 rounded-[10px] bg-white/30" style={{ '--l-dur': '6s' } as CSSProperties} />
        <h2 className="font-bricolage relative text-[64px] font-extrabold leading-[1] tracking-[-.045em] max-[700px]:text-[38px]">
          <SplitWords text="Let's build your campus." as="span" />
        </h2>
        <p className="relative mx-auto mt-5 max-w-[540px] text-[18px] leading-[1.55] text-white/85">{SLOGANS.made} A 30-minute demo, and you keep the trial.</p>
        <div className="relative mt-9 flex flex-wrap justify-center gap-3">
          <Button href={DEMO_MAIL} dark size="lg">
            Book a demo
            <Arrow />
          </Button>
          <Button href="/sign-in" variant="outline" dark size="lg">
            Sign in
          </Button>
        </div>
      </Reveal>
    </section>
  );
}
