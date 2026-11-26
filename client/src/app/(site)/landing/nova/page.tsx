'use client';

/**
 * Landing · Nova — 3D and immersive. Deep space, Sora headlines with Outfit body. A dotted globe turns in the hero
 * with flights between colleges (it follows the pointer), the product screen rises out of the page, a ring of module
 * cards turns as you scroll, the core and its modules pull apart in an exploded view, a slogan lights up, glowing
 * stats count, glass plans, and the globe returns for the close.
 */
import type { CSSProperties } from 'react';
import { Arrow, Button, Eyebrow, Footer, Lede, Nav, VariantSwitcher } from '@/components/landing/chrome';
import { DEMO_MAIL, FAQS, MODULES, PLANS, PLATFORM_FEE, SLOGANS, STATS } from '@/components/landing/content';
import { Carousel3D, ExplodedStack, ParticleGlobe, ScrollSlogan, TiltOnScroll } from '@/components/landing/depth';
import { Faq } from '@/components/landing/faq';
import { MockAnalytics, Window } from '@/components/landing/mocks';
import { Animate, CountUp, Reveal, SplitWords, Stagger, TiltCard } from '@/components/landing/motion';
import { cx } from '@/lib/format';

const BG = '#05060f';
const A = '#8b7bff';
const C = '#38e1ff';
const GRAD = `linear-gradient(90deg, ${A}, ${C}, #f472b6, ${A})`;
const STARS = 'radial-gradient(1px 1px at 20% 30%, #fff8, transparent), radial-gradient(1px 1px at 70% 80%, #fff6, transparent), radial-gradient(1.5px 1.5px at 40% 60%, #fff9, transparent), radial-gradient(1px 1px at 85% 20%, #fff7, transparent), radial-gradient(1px 1px at 10% 85%, #fff5, transparent)';

export default function NovaPage() {
  return (
    <div className="font-outfit text-white" style={{ background: BG }}>
      <Nav theme="dark" accent={A} font="font-outfit" />
      <Hero />
      <Rise />
      <Ring />
      <section className="relative">
        <div className="mx-auto w-full max-w-[1200px] px-6 pt-24 max-[700px]:px-4">
          <Reveal className="max-w-[720px]">
            <Eyebrow dark accent={C}>
              Under the hood
            </Eyebrow>
            <h2 className="font-sora mt-4 text-[48px] font-semibold leading-[1.05] tracking-[-.035em] max-[700px]:text-[32px]">
              One core at the bottom. <span className="text-white/45">Every module stacks on top.</span>
            </h2>
          </Reveal>
        </div>
        <ExplodedStack
          dark
          layers={[
            { label: 'Common core', sub: 'Structure, people, roles, audit', color: '#1f2347' },
            { label: 'Placement', sub: 'Drives, rounds, offers', color: '#b5602a' },
            { label: 'Hall booking', sub: 'Sessions, approvals, readiness', color: '#7a5bb0' },
            { label: 'LMS', sub: 'Courses, coding practice', color: '#4a58b8' },
            { label: 'Leave · Events · Hostel', sub: 'Shipping next', color: '#0e7490' },
          ]}
        />
      </section>
      <ScrollSlogan
        text="Every *college* its own world. / Every *module* the same people. / *One* calm system."
        className="font-sora text-[60px] font-semibold leading-[1.1] tracking-[-.035em] max-[900px]:text-[42px] max-[600px]:text-[30px]"
        dim="rgba(255,255,255,.12)"
        lit="#ffffff"
        accent={C}
      />
      <Stats />
      <Pricing />
      <Questions />
      <Closing />
      <Footer theme="dark" accent={A} font="font-outfit" />
      <VariantSwitcher dark />
    </div>
  );
}

function Hero() {
  return (
    <section id="product" className="relative overflow-hidden pb-16 pt-32 max-[700px]:pt-24">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ backgroundImage: STARS, backgroundSize: '320px 320px' }} />
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute -left-[10%] top-[10%] h-[520px] w-[520px] rounded-full opacity-30" style={{ background: A, '--l-dur': '26s' } as CSSProperties} />
      <span aria-hidden="true" className="l-aurora pointer-events-none absolute -right-[8%] bottom-[0%] h-[460px] w-[460px] rounded-full opacity-20" style={{ background: C, '--l-dur': '30s' } as CSSProperties} />
      <div className="relative mx-auto grid w-full max-w-[1240px] grid-cols-[1fr_1.05fr] items-center gap-8 px-6 max-[1000px]:grid-cols-1 max-[700px]:px-4">
        <div className="max-[1000px]:text-center">
          <Reveal variant="fade">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-3.5 py-1.5 text-13 text-white/75 backdrop-blur">
              <span className="relative flex h-2 w-2 rounded-full" style={{ background: C, color: C }}>
                <span className="l-pulse-ring absolute inset-0 rounded-full" />
              </span>
              Colleges across India, one platform
            </span>
          </Reveal>
          <h1 className="font-sora mt-6 text-[68px] font-semibold leading-[1.02] tracking-[-.045em] max-[1200px]:text-[56px] max-[600px]:text-[40px]">
            <SplitWords text="Your entire campus." as="span" className="block" />
            <SplitWords text="One living system." as="span" className="block" delay={300} gradient={GRAD} />
          </h1>
          <Reveal delay={650} className="mt-7 max-w-[540px] max-[1000px]:mx-auto">
            <Lede dark>Placement, halls, learning, leave, events and hostels — orbiting one core of structure, people and roles that your college sets up once.</Lede>
          </Reveal>
          <Reveal delay={800} className="mt-9 flex flex-wrap gap-3 max-[1000px]:justify-center">
            <Button href={DEMO_MAIL} dark size="lg">
              Book a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="outline" dark size="lg">
              Sign in
            </Button>
          </Reveal>
          <Reveal variant="fade" delay={950} className="mt-5 text-13 text-white/45">
            Move your cursor over the globe ↗
          </Reveal>
        </div>
        <Reveal variant="scale" delay={200} duration={1400} className="relative mx-auto w-full max-w-[600px]">
          <ParticleGlobe size={600} color={[139, 123, 255]} accent={[56, 225, 255]} />
          {[
            { t: 'Placement · 62 placed', c: '#b5602a', s: 'left-[2%] top-[18%]', d: '7s' },
            { t: 'Hall · Mini Auditorium ready', c: '#7a5bb0', s: 'right-[0%] top-[42%]', d: '8.5s' },
            { t: 'Offer · ₹6.4 L', c: '#2f7a4d', s: 'left-[10%] bottom-[12%]', d: '9.5s' },
          ].map((x, i) => (
            <Reveal key={x.t} variant="blur" delay={1100 + i * 200} className={cx('absolute', x.s)}>
              <span className="l-float flex items-center gap-2 rounded-full border border-white/15 bg-[#0d0f22]/80 px-3.5 py-2 text-12 font-medium text-white/90 shadow-[0_10px_40px_-10px_rgba(0,0,0,.8)] backdrop-blur-md" style={{ '--l-dur': x.d } as CSSProperties}>
                <span className="h-2 w-2 rounded-full" style={{ background: x.c }} />
                {x.t}
              </span>
            </Reveal>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

function Rise() {
  return (
    <section className="relative px-6 pb-24 pt-10 max-[700px]:px-4">
      <Reveal className="mx-auto max-w-[760px] text-center">
        <Eyebrow dark accent={A}>
          The product
        </Eyebrow>
        <h2 className="font-sora mt-4 text-[48px] font-semibold leading-[1.05] tracking-[-.035em] max-[700px]:text-[32px]">{SLOGANS.placement}</h2>
      </Reveal>
      <TiltOnScroll className="mx-auto mt-14 max-w-[1080px]" from={36}>
        <div className="relative">
          <span aria-hidden="true" className="absolute -inset-10 rounded-[40px] opacity-50 blur-3xl" style={{ background: `linear-gradient(120deg, ${A}55, ${C}33)` }} />
          <Animate>
            <div className="l-conic relative rounded-14" style={{ '--l-conic-a': A, '--l-conic-b': C } as CSSProperties}>
              <Window dark title="placement/analytics">
                <MockAnalytics dark />
              </Window>
            </div>
          </Animate>
        </div>
      </TiltOnScroll>
    </section>
  );
}

function Ring() {
  const cards = MODULES.map((m) => (
    <div key={m.key} className="flex h-full flex-col gap-3 rounded-20 border border-white/12 p-6 shadow-[0_30px_80px_-30px_rgba(0,0,0,.9)]" style={{ background: `linear-gradient(160deg, ${m.color}cc, #0d0f22ee 70%)` }}>
      <span className={cx('w-fit rounded-full px-2.5 py-1 text-11 font-semibold', m.status === 'Live' ? 'bg-white text-[#05060f]' : 'bg-white/12 text-white/80')}>{m.status}</span>
      <b className="font-sora text-[26px] font-semibold tracking-[-.02em]">{m.name}</b>
      <p className="text-13 leading-[1.5] text-white/75">{m.blurb}</p>
      <span className="mt-auto text-12 font-medium text-white/60">{m.price}</span>
    </div>
  ));
  return (
    <section id="modules" className="relative overflow-hidden py-24 max-[700px]:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-[420px] -translate-y-1/2 opacity-40 blur-3xl" style={{ background: `radial-gradient(ellipse at center, ${A}66, transparent 65%)` }} />
      <Reveal className="relative mx-auto max-w-[760px] px-6 text-center">
        <Eyebrow dark accent={C}>
          Six modules
        </Eyebrow>
        <h2 className="font-sora mt-4 text-[48px] font-semibold leading-[1.05] tracking-[-.035em] max-[700px]:text-[32px]">Scroll, and the ring turns.</h2>
        <Lede dark className="mt-4">
          Each module has its own admin, roles and switchable features — all reading the same college.
        </Lede>
      </Reveal>
      <Carousel3D items={cards} radius={460} card={{ w: 260, h: 330 }} className="relative mt-6" />
    </section>
  );
}

function Stats() {
  return (
    <section className="mx-auto w-full max-w-[1200px] px-6 py-24 max-[700px]:px-4 max-[700px]:py-16">
      <Stagger className="grid grid-cols-4 gap-5 max-[900px]:grid-cols-2" step={110} variant="scale">
        {STATS.map((s) => (
          <TiltCard key={s.label} className="relative flex h-full flex-col gap-2 overflow-hidden rounded-20 border border-white/10 bg-white/[.03] p-7" max={8}>
            <span aria-hidden="true" className="absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-40 blur-2xl" style={{ background: A }} />
            <span className="font-sora l-text-gradient relative whitespace-nowrap text-[58px] font-semibold leading-none tracking-[-.05em] max-[700px]:text-[38px]" style={{ backgroundImage: GRAD }}>
              <CountUp to={s.value} suffix={s.suffix} />
            </span>
            <span className="relative text-14 text-white/60">{s.label}</span>
          </TiltCard>
        ))}
      </Stagger>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="relative mx-auto w-full max-w-[1200px] px-6 pb-24 max-[700px]:px-4 max-[700px]:pb-16">
      <Reveal className="mx-auto max-w-[680px] text-center">
        <Eyebrow dark accent={A}>
          Pricing
        </Eyebrow>
        <h2 className="font-sora mt-4 text-[48px] font-semibold leading-[1.05] tracking-[-.035em] max-[700px]:text-[32px]">Pick an orbit.</h2>
        <Lede dark className="mt-4">
          Per student, per year. Every plan starts with a 30-day free trial.
        </Lede>
      </Reveal>
      <Stagger className="mt-12 grid grid-cols-3 items-stretch gap-5 max-[900px]:grid-cols-1" step={130} variant="flip">
        {PLANS.map((p) => (
          <TiltCard key={p.name} max={5} className={cx('relative flex h-full flex-col gap-5 overflow-hidden rounded-20 border p-8 backdrop-blur-xl', p.featured ? 'border-white/25 bg-white/[.08]' : 'border-white/10 bg-white/[.03]')}>
            {p.featured && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px]" style={{ background: GRAD }} />}
            <b className="font-sora text-[22px] font-semibold">{p.name}</b>
            <p className="text-14 text-white/60">{p.tagline}</p>
            <div className="flex items-baseline gap-1.5">
              <span className="font-sora text-[54px] font-semibold leading-none tracking-[-.05em]">₹{p.price}</span>
              <span className="text-13 text-white/50">{p.unit}</span>
            </div>
            {p.extra && <span className="-mt-3 text-12 text-white/50">{p.extra}</span>}
            <ul className="flex flex-col gap-2.5 text-14 text-white/80">
              {p.includes.map((x) => (
                <li key={x} className="flex items-start gap-2.5">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: C }} />
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-3">
              <Button href={DEMO_MAIL} dark variant={p.featured ? 'primary' : 'outline'} className="w-full">
                Start the free trial
              </Button>
            </div>
          </TiltCard>
        ))}
      </Stagger>
      <Reveal variant="fade" className="mt-6 text-center text-13 text-white/40">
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
          <Eyebrow dark accent={C}>
            FAQ
          </Eyebrow>
          <h2 className="font-sora mt-4 text-[36px] font-semibold leading-[1.1] tracking-[-.03em]">Questions from Earth.</h2>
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
    <section id="how" className="relative overflow-hidden py-24 max-[700px]:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ backgroundImage: STARS, backgroundSize: '280px 280px' }} />
      <div className="relative mx-auto grid w-full max-w-[1200px] grid-cols-[1fr_1fr] items-center gap-10 px-6 max-[900px]:grid-cols-1 max-[700px]:px-4">
        <div>
          <h2 className="font-sora text-[60px] font-semibold leading-[1.02] tracking-[-.045em] max-[900px]:text-[44px] max-[600px]:text-[34px]">
            <SplitWords text="Bring your college" as="span" className="block" />
            <SplitWords text="into orbit." as="span" className="block" delay={250} gradient={GRAD} />
          </h2>
          <Reveal delay={500} className="mt-6 max-w-[480px]">
            <Lede dark>Three steps — college details, plan and modules, admin login — and your admin signs in that minute. A 30-minute demo shows all of it.</Lede>
          </Reveal>
          <Reveal delay={650} className="mt-8 flex flex-wrap gap-3">
            <Button href={DEMO_MAIL} dark size="lg">
              Book a demo
              <Arrow />
            </Button>
            <Button href="/sign-in" variant="outline" dark size="lg">
              Sign in
            </Button>
          </Reveal>
        </div>
        <Reveal variant="scale" duration={1200} className="mx-auto w-full max-w-[460px]">
          <ParticleGlobe size={460} points={800} color={[56, 225, 255]} accent={[244, 114, 182]} arcs={6} />
        </Reveal>
      </div>
    </section>
  );
}
