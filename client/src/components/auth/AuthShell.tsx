'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

/** Split auth layout: focused form on the left, animated product story on the right. */
export function AuthShell({ children, mark, footerNote }: { children: ReactNode; mark?: { initials: string; color: string; name: string }; footerNote?: ReactNode }) {
  return (
    // On a wide screen the page is exactly the window: nothing scrolls the page. If a very short window can't fit the
    // form, only its own column scrolls; the brand panel trims itself to fit (see BrandPanel).
    <div className="grid min-h-[var(--app-h)] bg-white lg:h-[var(--app-h)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:overflow-hidden">
      <div className="relative flex min-h-[var(--app-h)] flex-col px-6 py-6 sm:px-10 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:px-14">
        {/* soft wash behind the form */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#F2F1EE_0%,transparent_55%)]" />
        <header className="relative flex items-center gap-2.5">
          {mark ? (
            <>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-9 text-12 font-semibold text-white shadow-[0_6px_18px_rgba(23,24,27,.18)]" style={{ background: mark.color }}>
                {mark.initials}
              </span>
              <span className="flex flex-col leading-tight">
                <b className="text-15 font-semibold">{mark.name}</b>
                <span className="text-12 text-ink-3">on Kalvi</span>
              </span>
            </>
          ) : (
            <Logo />
          )}
        </header>

        <main className="relative flex flex-1 items-center justify-center py-6">
          <div className="flex w-full max-w-[400px] animate-rise flex-col gap-6">{children}</div>
        </main>

        <footer className="relative flex flex-wrap items-center gap-x-5 gap-y-2 text-12 text-ink-3">
          <span>© {new Date().getFullYear()} Kalvi</span>
          <Link href="#" className="hover:text-ink">
            Privacy
          </Link>
          <Link href="#" className="hover:text-ink">
            Terms
          </Link>
          <span className="inline-flex items-center gap-1.5">
            <span className="relative inline-flex h-1.5 w-1.5">
              <span className="absolute inset-0 animate-ping-soft rounded-full bg-[#3FB68B]" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-[#3FB68B]" />
            </span>
            All systems normal
          </span>
          {footerNote && <span className="ml-auto">{footerNote}</span>}
        </footer>
      </div>
      <BrandPanel />
    </div>
  );
}

/** The sign-in pages' field (Sign in, Forgot password, Reset password): label, an icon, the input, an optional button. */
export function AuthField({ id, label, error, icon, hint, help, right, children }: { id: string; label: string; error?: string; icon: 'mail' | 'lock'; hint?: ReactNode; help?: ReactNode; right?: ReactNode; children: (cls: string) => ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-13 font-medium text-[#2B2D31]">
          {label}
        </label>
        {hint}
      </div>
      <div className={cx('flex h-11 items-center gap-2 rounded-10 border bg-white pl-3 pr-1.5 transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-focus-soft', error ? 'border-danger' : 'border-control hover:border-control-hover')}>
        <Icon name={icon} size={16} className="text-ink-4" />
        {children('h-full min-w-0 flex-1 border-none bg-transparent text-14 outline-none placeholder:text-ink-5')}
        {right}
      </div>
      {error ? <span className="text-12 text-danger">{error}</span> : help ? <span className="text-12 text-ink-3">{help}</span> : null}
    </div>
  );
}

/** Show / hide a password (the eye at the end of the field). */
export function EyeButton({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-label={shown ? 'Hide password' : 'Show password'} className="inline-flex h-8 w-8 items-center justify-center rounded-7 text-ink-4 hover:bg-shell hover:text-ink">
      <Icon d={shown ? 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22' : 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'} size={16} />
    </button>
  );
}

export function Logo({ dark }: { dark?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className={cx('relative inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-9 text-15 font-bold shadow-[0_6px_18px_rgba(23,24,27,.18)]', dark ? 'bg-white text-ink' : 'bg-ink text-white')}>
        K
        <span aria-hidden className="absolute -bottom-2 -right-2 h-5 w-5 rounded-full bg-accent/70 blur-[6px]" />
      </span>
      <b className={cx('font-semibold tracking-[-.01em]', dark && 'text-white')} style={{ fontSize: 17 }}>
        Kalvi
      </b>
    </span>
  );
}

function useCountUp(target: number, duration = 1600, delay = 300) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setV(target);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, delay]);
  return v.toLocaleString('en-IN');
}

const MODULES = [
  { name: 'Placement', color: '#B5602A', icon: 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' },
  { name: 'LMS', color: '#4A58B8', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z' },
  { name: 'Leave', color: '#2C7A8A', icon: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18' },
  { name: 'Hostel', color: '#5D7A2E', icon: 'M2 20V8M2 14h20v6M22 20v-6a3 3 0 0 0-3-3H10v3' },
];

const COLLEGES = ['Meridian College of Engineering', 'PSR Engineering College', 'Annai College of Arts & Science', 'Hosur Institute of Technology', 'Vellore Institute of Arts', 'Kongu Polytechnic', 'Sri Venkata Arts & Science', 'Nilgiri Polytechnic'];

function BrandPanel() {
  const total = useCountUp(1000);
  const interested = useCountUp(800, 1700, 450);
  const approved = useCountUp(655, 1800, 600);
  return (
    <aside aria-hidden className="relative m-3 hidden overflow-hidden rounded-[22px] bg-platform text-white lg:flex lg:flex-col">
      {/* drifting colour light */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-[15%] -top-[20%] h-[70%] w-[70%] animate-drift-a rounded-full bg-[radial-gradient(circle,#1D5D52_0%,transparent_65%)] opacity-80 blur-2xl" />
        <div className="absolute -bottom-[25%] -right-[10%] h-[75%] w-[70%] animate-drift-b rounded-full bg-[radial-gradient(circle,#B5602A_0%,transparent_62%)] opacity-55 blur-2xl" />
        <div className="absolute left-[30%] top-[35%] h-[45%] w-[45%] animate-drift-c rounded-full bg-[radial-gradient(circle,#4A58B8_0%,transparent_65%)] opacity-40 blur-2xl" />
        {/* fine grid */}
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,.05)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.05)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_80%)]" />
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col gap-6 p-10 xl:p-12 [@media(max-height:760px)]:gap-4 [@media(max-height:760px)]:p-8">
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1.5 pr-3 text-12 text-platform-text backdrop-blur">
          <span className="rounded-full bg-accent px-2 py-0.5 text-11 font-medium text-white">New</span>
          Placement participation — willing, reasons, history
        </span>
        <div className="flex max-w-[520px] flex-col gap-3">
          <h2 className="text-[34px] font-semibold leading-[40px] tracking-[-.02em]">
            One account per person.
            <br />
            <span className="bg-gradient-to-r from-[#8FD3BE] via-white to-[#ECCDB6] bg-clip-text text-transparent">Every module reads it.</span>
          </h2>
          <p className="text-15 leading-relaxed text-platform-text">Shape your college once — structure, people, roles and labels — and switch on Placement, LMS, Leave and more without entering anyone twice.</p>
        </div>

        {/* live product preview */}
        <div className="relative mx-auto mt-12 w-full max-w-[560px] [perspective:1400px] [@media(max-height:760px)]:max-w-[480px]">
          <div className="relative rounded-14 border border-white/10 bg-white text-ink shadow-[0_40px_120px_rgba(0,0,0,.55)] [transform:rotateX(6deg)_rotateY(-8deg)] transition-transform duration-700">
            <div className="flex items-center gap-1.5 border-b border-line px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#F87171]/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#FBBF24]/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#34D399]/80" />
              <span className="ml-3 rounded-6 bg-shell px-2.5 py-0.5 font-mono text-10 text-ink-3">meridian.kalvi.app/placement/participation</span>
            </div>
            <div className="flex">
              <div className="flex w-[118px] shrink-0 flex-col gap-1.5 border-r border-line bg-shell/60 p-3 text-10 text-ink-2">
                <span className="mb-1 flex items-center gap-1.5 font-semibold text-ink">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-4 bg-[#1F3B6E] text-[7px] text-white">MC</span>
                  Meridian
                </span>
                {['Home', 'Structure', 'People', 'Roles'].map((x) => (
                  <span key={x} className="rounded-4 px-1.5 py-0.5">
                    {x}
                  </span>
                ))}
                <span className="mt-1 rounded-4 bg-white px-1.5 py-0.5 font-medium text-ink shadow-[0_0_0_1px_#E4E2DD]">Placement</span>
                <span className="pl-3 text-ink-3">Participation</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
                <span className="text-12 font-semibold">Participation · 2023–2027</span>
                <div className="grid grid-cols-3 overflow-hidden rounded-8 border border-hairline">
                  {[
                    ['Students', total, '#17181B'],
                    ['Interested', interested, '#B5602A'],
                    ['Approved', approved, '#1D5D52'],
                  ].map(([l, v, c], i) => (
                    <div key={l} className={cx('flex flex-col px-2.5 py-2', i > 0 && 'border-l border-hairline')}>
                      <span className="text-[9px] font-medium text-ink-3">{l}</span>
                      <span className="num text-16 font-semibold" style={{ color: c as string }}>
                        {v}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-4">
                  {[
                    [65.5, '#B5602A'],
                    [3.5, '#CC8A5C'],
                    [5.2, '#DEAE8B'],
                    [5.8, '#ECCDB6'],
                    [14, '#9A9893'],
                    [6, '#E4E2DD'],
                  ].map(([w, c], i) => (
                    <span key={i} className="block h-full origin-left animate-grow" style={{ width: `${w}%`, background: c as string, animationDelay: `${0.5 + i * 0.12}s` }} />
                  ))}
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[9px] font-medium text-ink-3">Why students opted out</span>
                  {[
                    ['Higher studies', 100],
                    ['Government exams', 56],
                    ['Going abroad', 38],
                  ].map(([l, w], i) => (
                    <div key={l} className="grid grid-cols-[86px_1fr] items-center gap-2 text-[10px]">
                      <span className="truncate text-ink-2">{l}</span>
                      <span className="flex h-1.5 rounded-full bg-shell">
                        <span className="block origin-left animate-grow rounded-full bg-ink-4" style={{ width: `${w}%`, animationDelay: `${1 + i * 0.15}s` }} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* floating status chip */}
          <div className="absolute -left-8 top-[42%] flex animate-float items-center gap-2 rounded-10 border border-card bg-white px-3 py-2 text-11 text-ink shadow-[0_18px_40px_rgba(0,0,0,.35)]">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent-wash text-accent">
              <Icon name="check" size={11} strokeWidth={2.6} />
            </span>
            <span className="flex flex-col leading-tight">
              <b className="font-medium">Harini P. verified</b>
              <span className="text-[10px] text-ink-3">Dr. Meena K. · HOD</span>
            </span>
          </div>
          {/* toast */}
          <div className="absolute -bottom-6 right-6 flex animate-toast-in items-center gap-2 rounded-10 bg-ink px-3 py-2.5 text-11 text-white shadow-[0_18px_40px_rgba(0,0,0,.45)]">
            <Icon name="check" size={13} className="text-platform-env" />
            412 students imported · 264 invites queued
            <span className="ml-2 text-platform-text">Undo</span>
          </div>
          {/* module chips */}
          <div className="absolute -top-12 right-0 flex flex-wrap justify-end gap-2">
            {MODULES.map((m, i) => (
              <span key={m.name} className="flex animate-float-slow items-center gap-1.5 rounded-full border border-white/10 bg-white/10 py-1 pl-1 pr-2.5 text-11 text-white backdrop-blur-md" style={{ animationDelay: `${i * 0.8}s` }}>
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full" style={{ background: m.color }}>
                  <Icon d={m.icon} size={10} strokeWidth={2} />
                </span>
                {m.name}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-6">
          {/* The quote steps aside on a short window, so the panel fits without scrolling. */}
          <figure className="flex max-w-[520px] flex-col gap-3 [@media(max-height:860px)]:hidden">
            <blockquote className="text-15 leading-relaxed text-white/90">“Setup took a week, not a semester. Every module just knew our people — and students who opted out of Placement kept everything else.”</blockquote>
            <figcaption className="flex items-center gap-2.5 text-13">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-11 font-semibold text-accent">PR</span>
              <span className="flex flex-col leading-tight">
                <b className="font-medium">Priya Raman</b>
                <span className="text-12 text-platform-muted">College Admin · Meridian College of Engineering</span>
              </span>
            </figcaption>
          </figure>
          <div className="flex flex-col gap-2.5">
            <span className="text-11 font-medium uppercase tracking-[.08em] text-platform-muted">Trusted by 47 colleges across Tamil Nadu</span>
            <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
              <div className="flex w-max animate-marquee gap-8 text-13 text-platform-text">
                {[...COLLEGES, ...COLLEGES].map((c, i) => (
                  <span key={i} className="flex items-center gap-2 whitespace-nowrap">
                    <span className="h-1 w-1 rounded-full bg-platform-muted" />
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
