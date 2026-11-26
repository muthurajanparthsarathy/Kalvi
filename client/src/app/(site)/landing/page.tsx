'use client';

/** /landing — every landing-page variant side by side, to compare and pick from. */
import Link from 'next/link';
import { Logo } from '@/components/landing/chrome';
import { VARIANTS } from '@/components/landing/content';
import { Reveal, Stagger } from '@/components/landing/motion';

export default function LandingIndex() {
  return (
    <div className="font-manrope min-h-screen bg-[#f4f3ef] text-ink">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-10 px-6 py-16 max-[700px]:px-4 max-[700px]:py-10">
        <Reveal variant="fade" className="flex flex-col items-start gap-5">
          <Logo />
          <h1 className="font-fraunces text-[44px] font-medium leading-[1.05] tracking-[-.02em] max-[700px]:text-[34px]">
            {VARIANTS.length} landing pages for Kalvi.
            <br />
            <span className="italic text-ink-3">Scroll each one — pick the feel.</span>
          </h1>
          <p className="max-w-[680px] text-[17px] leading-[1.6] text-ink-3">All of them tell the same story — the common core, the modules, three-step onboarding, plans and pricing — in different voices, type and motion: 3D cubes and rings, a turning globe, an isometric campus, screens that rise, slogans that light up as you scroll. Every page respects reduced-motion settings.</p>
        </Reveal>
        <Stagger className="grid grid-cols-3 gap-5 max-[1000px]:grid-cols-2 max-[640px]:grid-cols-1" step={90} variant="up">
          {VARIANTS.map((v, i) => (
            <Link key={v.slug} href={`/landing/${v.slug}`} className="group flex h-full flex-col overflow-hidden rounded-16 border border-ink/10 bg-white transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-30px_rgba(23,24,27,.45)]">
              <div className="relative h-[190px] overflow-hidden" style={{ background: v.swatch }}>
                <span className="absolute left-5 top-5 rounded-full bg-white/85 px-2.5 py-1 text-11 font-semibold uppercase tracking-[.12em] text-ink backdrop-blur">{v.kind}</span>
                <span className="absolute right-5 top-5 text-12 font-semibold" style={{ color: v.ink, opacity: 0.6 }}>
                  0{i + 1}
                </span>
                <span className="font-fraunces absolute bottom-4 left-5 text-[40px] font-medium leading-none tracking-[-.02em] transition-transform duration-500 group-hover:-translate-y-1" style={{ color: v.ink }}>
                  {v.name}
                </span>
                <span className="absolute bottom-5 right-5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-ink opacity-0 transition-all duration-300 group-hover:opacity-100" aria-hidden="true">
                  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 8h10M9 4l4 4-4 4" />
                  </svg>
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-5">
                <p className="text-14 leading-[1.55] text-ink-2">{v.blurb}</p>
                <span className="mt-auto pt-1 text-12 text-ink-4">{v.fonts}</span>
              </div>
            </Link>
          ))}
        </Stagger>
        <Reveal variant="fade" delay={300} className="text-13 text-ink-4">
          The stats, quotes and college names on the pages are illustrative placeholders — swap them for real ones before publishing. Sign-in and demo buttons already point to the app.
        </Reveal>
      </div>
    </div>
  );
}
