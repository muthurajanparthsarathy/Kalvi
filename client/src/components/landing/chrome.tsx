'use client';

/**
 * The landing pages' shared chrome: the Kalvi mark, a sticky nav that blurs once you scroll, the footer, buttons,
 * eyebrows and section headings — each in a light or dark theme — and the floating switcher between the variants.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { DEMO_MAIL, NAV_LINKS, VARIANTS } from './content';

export type Theme = 'light' | 'dark';

export function Logo({ dark, className, accent = '#1d5d52' }: { dark?: boolean; className?: string; accent?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-9 text-[15px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.2)]" style={{ background: accent }} aria-hidden="true">
        K
      </span>
      <span className={cx('text-[17px] font-semibold tracking-[-.01em]', dark ? 'text-white' : 'text-ink')}>Kalvi</span>
    </span>
  );
}

export function Button({ href, children, variant = 'primary', dark, className, accent = '#1d5d52', size = 'md' }: { href: string; children: ReactNode; variant?: 'primary' | 'ghost' | 'outline'; dark?: boolean; className?: string; accent?: string; size?: 'md' | 'lg' }) {
  const base = cx('inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-300 will-change-transform hover:-translate-y-0.5 active:translate-y-0', size === 'lg' ? 'h-12 px-6 text-15' : 'h-10 px-5 text-14');
  const look =
    variant === 'primary'
      ? dark
        ? 'bg-white text-[#0b0c10] shadow-[0_10px_30px_-12px_rgba(255,255,255,.5)] hover:shadow-[0_14px_36px_-12px_rgba(255,255,255,.6)]'
        : 'text-white shadow-[0_10px_30px_-12px_rgba(23,24,27,.6)] hover:brightness-110'
      : variant === 'outline'
        ? dark
          ? 'border border-white/20 text-white hover:border-white/40 hover:bg-white/5'
          : 'border border-ink/15 text-ink hover:border-ink/35 hover:bg-ink/5'
        : dark
          ? 'text-white/85 hover:bg-white/8 hover:text-white'
          : 'text-ink-2 hover:bg-ink/5 hover:text-ink';
  const external = href.startsWith('mailto:') || href.startsWith('http');
  const style = variant === 'primary' && !dark ? { background: accent } : undefined;
  return external ? (
    <a href={href} className={cx(base, look, className)} style={style}>
      {children}
    </a>
  ) : (
    <Link href={href} className={cx(base, look, className)} style={style}>
      {children}
    </Link>
  );
}

export function Arrow({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  );
}

/** Sticky nav: transparent at the top, frosted once the page scrolls. */
export function Nav({ theme = 'light', accent = '#1d5d52', links = NAV_LINKS, cta = 'Sign in', ctaHref = '/sign-in', font }: { theme?: Theme; accent?: string; links?: Array<{ label: string; href: string }>; cta?: string; ctaHref?: string; font?: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const dark = theme === 'dark';
  return (
    <header className={cx('fixed inset-x-0 top-0 z-[60] transition-all duration-300', font, scrolled ? (dark ? 'border-b border-white/10 bg-[#0b0c10]/70 backdrop-blur-xl' : 'border-b border-ink/8 bg-white/70 backdrop-blur-xl') : 'border-b border-transparent')}>
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-6 px-6 max-[900px]:px-4">
        <Link href="/landing" aria-label="Kalvi — all landing pages">
          <Logo dark={dark} accent={accent} />
        </Link>
        <nav className="ml-auto flex items-center gap-1 max-[900px]:hidden" aria-label="Sections">
          {links.map((l) => (
            <a key={l.href} href={l.href} className={cx('rounded-full px-3.5 py-2 text-14 font-medium transition-colors', dark ? 'text-white/70 hover:bg-white/8 hover:text-white' : 'text-ink-2 hover:bg-ink/5 hover:text-ink')}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2 max-[900px]:ml-auto">
          <Button href={DEMO_MAIL} variant="ghost" dark={dark} className="max-[900px]:hidden">
            Book a demo
          </Button>
          <Button href={ctaHref} dark={dark} accent={accent}>
            {cta}
            <Arrow />
          </Button>
          <button type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cx('hidden h-10 w-10 items-center justify-center rounded-full max-[900px]:inline-flex', dark ? 'text-white hover:bg-white/8' : 'text-ink hover:bg-ink/5')}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className={cx('hidden flex-col gap-1 border-t px-4 py-3 max-[900px]:flex', dark ? 'border-white/10 bg-[#0b0c10]/95' : 'border-ink/8 bg-white/95')} aria-label="Sections">
          {links.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)} className={cx('rounded-10 px-3 py-2.5 text-15 font-medium', dark ? 'text-white/80 hover:bg-white/8' : 'text-ink-2 hover:bg-ink/5')}>
              {l.label}
            </a>
          ))}
          <a href={DEMO_MAIL} className={cx('rounded-10 px-3 py-2.5 text-15 font-medium', dark ? 'text-white/80' : 'text-ink-2')}>
            Book a demo
          </a>
        </nav>
      )}
    </header>
  );
}

export function Eyebrow({ children, dark, accent = '#1d5d52', className, mono }: { children: ReactNode; dark?: boolean; accent?: string; className?: string; mono?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-12 font-semibold uppercase tracking-[.14em]', mono && 'font-jet', dark ? 'text-white/60' : 'text-ink-3', className)}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} aria-hidden="true" />
      {children}
    </span>
  );
}

export function Heading({ children, as = 'h2', dark, className, size = 'lg' }: { children: ReactNode; as?: 'h1' | 'h2' | 'h3'; dark?: boolean; className?: string; size?: 'lg' | 'md' | 'sm' }) {
  const T = as;
  return (
    <T
      className={cx(
        'font-semibold tracking-[-.025em]',
        size === 'lg' ? 'text-[40px] leading-[1.08] max-[700px]:text-[32px]' : size === 'md' ? 'text-[30px] leading-[1.12] max-[700px]:text-[26px]' : 'text-[22px] leading-[1.2]',
        dark ? 'text-white' : 'text-ink',
        className,
      )}
    >
      {children}
    </T>
  );
}

export function Lede({ children, dark, className }: { children: ReactNode; dark?: boolean; className?: string }) {
  return <p className={cx('text-[17px] leading-[1.6] max-[700px]:text-15', dark ? 'text-white/65' : 'text-ink-3', className)}>{children}</p>;
}

export function Footer({ theme = 'light', accent = '#1d5d52', font }: { theme?: Theme; accent?: string; font?: string }) {
  const dark = theme === 'dark';
  const col = (title: string, items: Array<[string, string]>) => (
    <div className="flex flex-col gap-2.5">
      <span className={cx('text-12 font-semibold uppercase tracking-[.12em]', dark ? 'text-white/45' : 'text-ink-4')}>{title}</span>
      {items.map(([label, href]) => (
        <a key={label} href={href} className={cx('text-14 transition-colors', dark ? 'text-white/70 hover:text-white' : 'text-ink-2 hover:text-ink')}>
          {label}
        </a>
      ))}
    </div>
  );
  return (
    <footer className={cx('border-t', font, dark ? 'border-white/10 bg-[#0b0c10] text-white' : 'border-ink/8 bg-white text-ink')}>
      <div className="mx-auto grid w-full max-w-[1200px] grid-cols-[1.4fr_1fr_1fr_1fr] gap-10 px-6 py-14 max-[900px]:grid-cols-2 max-[900px]:px-4 max-[560px]:grid-cols-1">
        <div className="flex flex-col gap-4">
          <Logo dark={dark} accent={accent} />
          <p className={cx('max-w-[320px] text-14 leading-[1.55]', dark ? 'text-white/60' : 'text-ink-3')}>One platform for the whole college — a common core every college shapes once, and modules that plug into it.</p>
          <a href={DEMO_MAIL} className={cx('text-14 font-medium', dark ? 'text-white' : 'text-ink')}>
            hello@kalvi.app
          </a>
        </div>
        {col('Product', [
          ['Placement', '#modules'],
          ['Hall booking', '#modules'],
          ['LMS', '#modules'],
          ['Pricing', '#pricing'],
        ])}
        {col('Company', [
          ['About', DEMO_MAIL],
          ['Book a demo', DEMO_MAIL],
          ['Support', DEMO_MAIL],
          ['Sign in', '/sign-in'],
        ])}
        {col('Landing variants', [...VARIANTS.map((v): [string, string] => [`${v.name} · ${v.kind.split(' ·')[0]!.toLowerCase()}`, `/landing/${v.slug}`]), ['See them all', '/landing']])}
      </div>
      <div className={cx('border-t', dark ? 'border-white/10' : 'border-ink/8')}>
        <div className={cx('mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-5 text-12 max-[900px]:px-4', dark ? 'text-white/45' : 'text-ink-4')}>
          <span>© {new Date().getFullYear()} Kalvi. Made in Tamil Nadu, for Indian colleges.</span>
          <span className="ml-auto flex gap-5">
            <a href="#" className="hover:underline">
              Privacy
            </a>
            <a href="#" className="hover:underline">
              Terms
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}

/** Jump between the landing pages while comparing them; on phones it scrolls sideways. */
export function VariantSwitcher({ dark }: { dark?: boolean }) {
  const pathname = usePathname();
  return (
    <div className={cx('fixed bottom-4 right-4 z-[65] flex max-w-[calc(100vw-5rem)] items-center gap-1 overflow-x-auto rounded-full border p-1 text-12 font-medium shadow-[0_12px_32px_-12px_rgba(0,0,0,.4)] backdrop-blur-xl [scrollbar-width:none] max-[700px]:bottom-3 max-[700px]:right-3', dark ? 'border-white/15 bg-[#121317]/85 text-white/75' : 'border-ink/10 bg-white/85 text-ink-2')} aria-label="Landing page variants">
      {VARIANTS.map((v) => {
        const href = `/landing/${v.slug}`;
        const on = pathname === href;
        return (
          <Link key={href} href={href} className={cx('shrink-0 rounded-full px-3 py-1.5 transition-colors', on ? (dark ? 'bg-white text-[#0b0c10]' : 'bg-ink text-white') : dark ? 'hover:bg-white/10 hover:text-white' : 'hover:bg-ink/5 hover:text-ink')}>
            {v.name}
          </Link>
        );
      })}
    </div>
  );
}
