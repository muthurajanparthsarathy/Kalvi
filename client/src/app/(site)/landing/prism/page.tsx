'use client';

/**
 * Landing · Prism — bold and neo-brutalist. Cream paper, thick black outlines, hard offset shadows, loud colour;
 * Unbounded display type with DM Sans and Space Mono. A 3D cube of modules spins in the hero with stickers around
 * it, two tapes cross the page, module cards press in, a slogan lights up word by word, role cards flip over, the
 * product screen rises out of the page, then plans, questions and a giant call to action.
 */
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { Footer, VariantSwitcher } from '@/components/landing/chrome';
import { DEMO_MAIL, FAQS, MODULES, NAV_LINKS, PLANS, PLATFORM_FEE, ROLES, SLOGANS, STEPS } from '@/components/landing/content';
import { FlipCard, ModuleCube, ScrollSlogan, TiltOnScroll } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, Window } from '@/components/landing/mocks';
import { Animate, Marquee, Reveal, SplitWords, Stagger } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const Y = '#ffd23f';
const P = '#ff5fa2';
const B = '#3a86ff';
const G = '#06d6a0';
const O = '#ff8c42';
const V = '#8b5cf6';
const PAPER = '#fffbea';
const HUES = [O, V, B, G, P, Y];

const box = 'border-[3px] border-[#111] shadow-[6px_6px_0_#111]';

export default function PrismPage() {
  return (
    <div className="font-dmsans text-[#111]" style={{ background: PAPER }}>
      <PrismNav />
      <Hero />
      <Tapes />
      <Inside />
      <ScrollSlogan
        text="Less *chasing.* / More *teaching.* / One college, / one *calm* system."
        className="font-unbounded text-[64px] font-black uppercase leading-[1.05] tracking-[-.03em] max-[900px]:text-[44px] max-[600px]:text-[30px]"
        dim="rgba(17,17,17,.12)"
        lit="#111"
        accent={P}
        eyebrow={<Tag color={Y}>Read it slowly ↓</Tag>}
      />
      <Roles />
      <Steps />
      <Product />
      <Pricing />
      <Questions />
      <Closing />
      <Footer accent="#111" font="font-dmsans" />
      <VariantSwitcher />
    </div>
  );
}

function Tag({ children, color, className }: { children: ReactNode; color: string; className?: string }) {
  return <span className={cx('font-spacemono inline-block border-[2.5px] border-[#111] px-3 py-1 text-12 font-bold uppercase tracking-[.08em] shadow-[3px_3px_0_#111]', className)} style={{ background: color }}>{children}</span>;
}

function Btn({ href, children, color = '#111', ink = '#fff', className }: { href: string; children: ReactNode; color?: string; ink?: string; className?: string }) {
  const cls = cx('l-press font-spacemono inline-flex h-12 items-center gap-2 border-[3px] border-[#111] px-6 text-14 font-bold uppercase tracking-[.04em] shadow-[6px_6px_0_#111]', className);
  const style = { background: color, color: ink };
  return href.startsWith('mailto:') ? (
    <a href={href} className={cls} style={style}>
      {children}
    </a>
  ) : (
    <Link href={href} className={cls} style={style}>
      {children}
    </Link>
  );
}

function PrismNav() {
  return (
    <header className="sticky top-0 z-[60] border-b-[3px] border-[#111]" style={{ background: PAPER }}>
      <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center gap-6 px-6 max-[700px]:px-4">
        <Link href="/landing" className="flex items-center gap-2.5" aria-label="Kalvi — all landing pages">
          <span className="font-unbounded flex h-9 w-9 items-center justify-center border-[3px] border-[#111] text-[16px] font-black shadow-[3px_3px_0_#111]" style={{ background: Y }}>
            K
          </span>
          <span className="font-unbounded text-[18px] font-black uppercase tracking-[-.02em]">Kalvi</span>
        </Link>
        <nav className="font-spacemono ml-auto flex items-center gap-1 text-13 font-bold uppercase max-[900px]:hidden">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="border-[2px] border-transparent px-3 py-1.5 hover:border-[#111] hover:bg-white">
              {l.label}
            </a>
          ))}
        </nav>
        <Btn href="/sign-in" color={P} ink="#111" className="h-10 px-4 text-12 max-[900px]:ml-auto">
          Sign in →
        </Btn>
      </div>
    </header>
  );
}

function Sticker({ children, color, r, className, dur }: { children: ReactNode; color: string; r: number; className?: string; dur?: string }) {
  return (
    <span className={cx('l-wobble font-spacemono absolute z-10 rounded-full border-[3px] border-[#111] px-4 py-2 text-12 font-bold uppercase shadow-[4px_4px_0_#111]', className)} style={{ background: color, '--l-r': `${r}deg`, '--l-dur': dur ?? '5s' } as CSSProperties}>
      {children}
    </span>
  );
}

function Hero() {
  const faces = MODULES.map((m, i) => ({ label: m.name, sub: m.status === 'Live' ? 'Live now' : 'Coming soon', color: HUES[i]!, ink: '#111' }));
  return (
    <section id="product" className="relative overflow-hidden border-b-[3px] border-[#111]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.5]" style={{ backgroundImage: 'radial-gradient(#111 1.2px, transparent 1.2px)', backgroundSize: '22px 22px' }} />
      <div className="relative mx-auto grid w-full max-w-[1240px] grid-cols-[1.15fr_1fr] items-center gap-10 px-6 py-24 max-[1000px]:grid-cols-1 max-[700px]:px-4 max-[700px]:py-16">
        <div>
          <Reveal variant="left">
            <Tag color={G}>New · onboard a college in 3 steps</Tag>
          </Reveal>
          <h1 className="font-unbounded mt-7 text-[86px] font-black uppercase leading-[.95] tracking-[-.04em] max-[1200px]:text-[70px] max-[600px]:text-[46px]">
            <SplitWords text="College," as="span" className="block" />
            <span className="relative inline-block">
              <span aria-hidden="true" className="absolute -inset-x-3 inset-y-1 -z-0 -rotate-2 border-[3px] border-[#111] shadow-[6px_6px_0_#111]" style={{ background: Y }} />
              <SplitWords text="sorted." as="span" className="relative" delay={250} />
            </span>
          </h1>
          <Reveal delay={500} className="mt-8 max-w-[540px]">
            <p className="text-[19px] leading-[1.55] text-[#111]/80">
              Placement, hall booking, LMS and more — on <b className="bg-white px-1 font-bold">one core</b> your college sets up once. No spreadsheets. No WhatsApp chains. No copying people between systems.
            </p>
          </Reveal>
          <Reveal delay={650} className="mt-9 flex flex-wrap gap-4">
            <Btn href={DEMO_MAIL}>Book a demo →</Btn>
            <Btn href="/sign-in" color="#fff" ink="#111">
              Sign in
            </Btn>
          </Reveal>
          <Reveal delay={800} className="font-spacemono mt-6 text-13 font-bold uppercase text-[#111]/60">
            ★ 30-day free trial · ★ per-student pricing · ★ made in Tamil Nadu
          </Reveal>
        </div>
        <Reveal variant="scale" delay={300} className="relative flex items-center justify-center py-10">
          <ModuleCube faces={faces} size={260} faceClass="border-[3px] border-[#111]" />
          <Sticker color={P} r={-10} className="left-2 top-2">
            ₹60 / student
          </Sticker>
          <Sticker color={B} r={8} className="right-0 top-16 text-white" dur="6s">
            6 modules
          </Sticker>
          <Sticker color={Y} r={-6} className="bottom-4 left-10" dur="4.5s">
            0 spreadsheets
          </Sticker>
          <Sticker color={G} r={10} className="bottom-10 right-4" dur="5.5s">
            1 login each
          </Sticker>
        </Reveal>
      </div>
    </section>
  );
}

function Tapes() {
  const words = ['Set it up once', 'Run it all year', ...MODULES.map((m) => m.name), 'One core', 'Zero spreadsheets'];
  const strip = (dark: boolean) =>
    words.map((w, i) => (
      <span key={`${w}-${i}`} className={cx('font-unbounded flex items-center gap-6 whitespace-nowrap text-[26px] font-black uppercase tracking-[-.02em] max-[700px]:text-[18px]', dark ? 'text-white' : 'text-[#111]')}>
        {w}
        <span style={{ color: dark ? Y : P }}>✦</span>
      </span>
    ));
  return (
    <section className="relative h-[230px] overflow-hidden max-[700px]:h-[170px]" aria-label={SLOGANS.once}>
      <div className="absolute inset-x-[-5%] top-12 -rotate-[3deg] border-y-[3px] border-[#111] py-4 max-[700px]:top-8" style={{ background: Y }}>
        <Marquee seconds={36} gap={24}>
          {strip(false)}
        </Marquee>
      </div>
      <div className="absolute inset-x-[-5%] top-[118px] rotate-[2deg] border-y-[3px] border-[#111] bg-[#111] py-4 max-[700px]:top-[88px]">
        <Marquee seconds={42} gap={24} reverse>
          {strip(true)}
        </Marquee>
      </div>
    </section>
  );
}

function Inside() {
  return (
    <section id="modules" className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <Tag color={B} className="text-white">
            What&apos;s inside
          </Tag>
          <h2 className="font-unbounded mt-5 max-w-[760px] text-[52px] font-black uppercase leading-[1] tracking-[-.035em] max-[700px]:text-[34px]">Six modules. One brain.</h2>
        </div>
        <p className="max-w-[380px] text-16 leading-[1.55] text-[#111]/75">Every module reads the same people, departments and roles. Switch on what you need — switch off any feature you don&apos;t.</p>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 gap-6 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1" step={90} variant="flip">
        {MODULES.map((m, i) => (
          <article key={m.key} className={cx('l-press flex h-full flex-col gap-4 p-6', box)} style={{ background: i % 2 ? '#fff' : HUES[i] }}>
            <div className="flex items-start justify-between gap-3">
              <span className="font-unbounded text-[46px] font-black leading-none tracking-[-.04em]">0{i + 1}</span>
              <Tag color={m.status === 'Live' ? G : '#fff'}>{m.status}</Tag>
            </div>
            <h3 className="font-unbounded text-[24px] font-black uppercase tracking-[-.02em]">{m.name}</h3>
            <p className="text-15 leading-[1.5] text-[#111]/80">{m.blurb}</p>
            <ul className="font-spacemono mt-auto flex flex-col gap-1 border-t-[2.5px] border-[#111] pt-3 text-12 font-bold uppercase">
              {m.points.slice(0, 3).map((p) => (
                <li key={p}>→ {p}</li>
              ))}
            </ul>
            <span className="font-spacemono text-13 font-bold">{m.price}</span>
          </article>
        ))}
      </Stagger>
    </section>
  );
}

function Roles() {
  return (
    <section className="border-y-[3px] border-[#111] py-24 max-[700px]:py-16" style={{ background: B }}>
      <div className="mx-auto w-full max-w-[1240px] px-6 max-[700px]:px-4">
        <Reveal>
          <Tag color={Y}>Hover or tap to flip ↻</Tag>
          <h2 className="font-unbounded mt-5 text-[52px] font-black uppercase leading-[1] tracking-[-.035em] text-white max-[700px]:text-[34px]">Everyone sees their part.</h2>
        </Reveal>
        <Stagger className="mt-12 grid grid-cols-5 gap-5 max-[1100px]:grid-cols-3 max-[640px]:grid-cols-1" step={90}>
          {ROLES.map((r, i) => (
            <FlipCard
              key={r.name}
              height={250}
              front={
                <span className={cx('flex h-full flex-col justify-between p-5', box)} style={{ background: [Y, P, G, O, '#fff'][i] }}>
                  <span className="font-spacemono text-12 font-bold uppercase">Role 0{i + 1}</span>
                  <span className="font-unbounded text-[24px] font-black uppercase leading-[1.05] tracking-[-.02em]">{r.name}</span>
                  <span className="font-spacemono text-12 font-bold uppercase">Flip ↻</span>
                </span>
              }
              back={
                <span className={cx('flex h-full flex-col gap-3 bg-[#111] p-5 text-white', box)}>
                  <span className="font-spacemono w-fit border-[2px] border-white px-2 py-0.5 text-11 font-bold uppercase">{r.sees}</span>
                  <span className="text-15 leading-[1.5] text-white/85">{r.blurb}</span>
                </span>
              }
            />
          ))}
        </Stagger>
      </div>
    </section>
  );
}

function Steps() {
  return (
    <section id="how" className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal>
        <Tag color={P}>How it works</Tag>
        <h2 className="font-unbounded mt-5 text-[52px] font-black uppercase leading-[1] tracking-[-.035em] max-[700px]:text-[34px]">Live by this afternoon.</h2>
      </Reveal>
      <div className="mt-14 grid grid-cols-3 gap-8 max-[900px]:grid-cols-1">
        {STEPS.map((s, i) => (
          <Reveal key={s.n} variant="flip" delay={i * 140}>
            <div className={cx('flex h-full flex-col gap-4 p-7 transition-transform duration-300 hover:rotate-0', box)} style={{ background: [Y, G, '#fff'][i], transform: `rotate(${[-2, 1.5, -1][i]}deg)` }}>
              <span className="font-unbounded text-[64px] font-black leading-none tracking-[-.05em]">{s.n}</span>
              <h3 className="font-unbounded text-[22px] font-black uppercase leading-[1.1] tracking-[-.02em]">{s.title}</h3>
              <p className="text-15 leading-[1.55] text-[#111]/80">{s.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Product() {
  return (
    <section className="border-y-[3px] border-[#111] py-24 max-[700px]:py-16" style={{ background: G }}>
      <div className="mx-auto w-full max-w-[1100px] px-6 max-[700px]:px-4">
        <Reveal className="text-center">
          <Tag color="#fff">The real thing</Tag>
          <h2 className="font-unbounded mx-auto mt-5 max-w-[820px] text-[48px] font-black uppercase leading-[1] tracking-[-.035em] max-[700px]:text-[30px]">{SLOGANS.placement}</h2>
        </Reveal>
        <TiltOnScroll className="mt-14">
          <Animate>
            <div className="border-[3px] border-[#111] shadow-[12px_12px_0_#111]">
              <Window title="placement/analytics" className="rounded-none!">
                <MockAnalytics />
              </Window>
            </div>
          </Animate>
        </TiltOnScroll>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="mx-auto w-full max-w-[1240px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Reveal className="text-center">
        <Tag color={O}>Pricing</Tag>
        <h2 className="font-unbounded mt-5 text-[52px] font-black uppercase leading-[1] tracking-[-.035em] max-[700px]:text-[34px]">Per student. No drama.</h2>
      </Reveal>
      <Stagger className="mt-14 grid grid-cols-3 items-stretch gap-7 max-[900px]:grid-cols-1" step={120} variant="scale">
        {PLANS.map((p) => (
          <div key={p.name} className={cx('relative flex h-full flex-col gap-5 p-7', box, p.featured && '-rotate-1')} style={{ background: p.featured ? Y : '#fff' }}>
            {p.featured && (
              <Sticker color={P} r={8} className="-right-4 -top-5">
                Most chosen
              </Sticker>
            )}
            <span className="font-unbounded text-[26px] font-black uppercase tracking-[-.02em]">{p.name}</span>
            <p className="text-15 text-[#111]/75">{p.tagline}</p>
            <div className="flex items-baseline gap-2">
              <span className="font-unbounded text-[60px] font-black leading-none tracking-[-.05em]">₹{p.price}</span>
              <span className="font-spacemono text-12 font-bold uppercase">{p.unit}</span>
            </div>
            {p.extra && <span className="font-spacemono -mt-2 text-12 font-bold">{p.extra}</span>}
            <ul className="flex flex-col gap-2 border-t-[2.5px] border-[#111] pt-4 text-15">
              {p.includes.map((x) => (
                <li key={x} className="flex gap-2">
                  <b>✓</b>
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-2">
              <Btn href={DEMO_MAIL} color={p.featured ? '#111' : P} ink={p.featured ? '#fff' : '#111'} className="w-full justify-center">
                Start free trial
              </Btn>
            </div>
          </div>
        ))}
      </Stagger>
      <Reveal variant="fade" className="font-spacemono mt-8 text-center text-13 font-bold uppercase text-[#111]/60">
        {PLATFORM_FEE}
      </Reveal>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" className="mx-auto w-full max-w-[1000px] px-6 pb-24 max-[700px]:px-4 max-[700px]:pb-16">
      <Reveal>
        <Tag color={V} className="text-white">
          FAQ
        </Tag>
        <h2 className="font-unbounded mt-5 text-[44px] font-black uppercase leading-[1] tracking-[-.035em] max-[700px]:text-[30px]">Asked a lot.</h2>
        <div className={cx('mt-10 bg-white px-7 py-2', box)}>
          <Faq items={FAQS} />
        </div>
      </Reveal>
    </section>
  );
}

function Closing() {
  return (
    <section className="border-t-[3px] border-[#111] bg-[#111] py-28 text-white max-[700px]:py-20">
      <div className="mx-auto flex w-full max-w-[1240px] flex-col items-start gap-10 px-6 max-[700px]:px-4">
        <h2 className="font-unbounded text-[96px] font-black uppercase leading-[.92] tracking-[-.05em] max-[1100px]:text-[70px] max-[600px]:text-[42px]">
          <SplitWords text="Let's sort" as="span" className="block" />
          <span className="block" style={{ color: Y }}>
            <SplitWords text="your college." as="span" delay={250} />
          </span>
        </h2>
        <Reveal delay={400} className="flex flex-wrap gap-4">
          <Btn href={DEMO_MAIL} color={Y} ink="#111" className="shadow-[6px_6px_0_#fff]">
            Book a demo →
          </Btn>
          <Btn href="/sign-in" color="#111" ink="#fff" className="border-white shadow-[6px_6px_0_#fff]">
            Sign in
          </Btn>
        </Reveal>
        <span className="font-spacemono text-13 font-bold uppercase text-white/50">{SLOGANS.made}</span>
      </div>
    </section>
  );
}
