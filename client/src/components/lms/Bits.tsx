'use client';

/** LMS — small shared pieces: the page frame, status pills, phase tags, section headings, the tab strip, the shapes
 * that stand in while a page or a list is on its way. */
import { createContext, Fragment, useContext, useId } from 'react';
import type { ReactNode } from 'react';
import { PageBar } from '@/components/shell/PageBar';
import { Skeleton, Status } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ACTIVITY_STATE, activityOn, activityState, COURSE_STATUS, PHASE, SUB_STATUS, TODO_STATE, type ActivityStatus, type CourseStatus, type Phase, type SubmissionStatus, stageWords, type CourseLayout } from '@/lib/lms';

/** A course's picture when none is uploaded: its initials on a colour taken from its code (the same course, the same
 * colour everywhere). */
const THUMB_TONES = [
  ['#2F5D8A', '#5B97D1'],
  ['#246B4C', '#4FAE80'],
  ['#6E3B8A', '#A86CC9'],
  ['#9A4A0C', '#E2873F'],
  ['#8C2F43', '#D0607A'],
  ['#245E66', '#4CA3AD'],
  ['#4F4596', '#8B7FD6'],
  ['#6A5617', '#B89A3B'],
] as const;
const MINOR = /^(and|of|the|for|in|on|to|a|an|with|i|ii|iii|iv|v)$/i;
/** "Engineering Physics" → "EP", "Problem Solving and Python Programming" → "PSP", "AIML" → "AIML", "Maths" → "MA". */
/**
 * While a page is on its way — another topic picked in the sidebar, another tab opened — its shape stands in for it:
 * lines of text, a block, more lines. The page doesn't jump about when it lands, and nobody reads the word "Loading".
 */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cx('flex max-w-[860px] flex-col gap-5', className)} aria-busy="true" aria-label="Loading">
      <div className="flex flex-col gap-2.5">
        <Skeleton w="94%" h={12} />
        <Skeleton w="88%" h={12} />
        <Skeleton w="61%" h={12} />
      </div>
      <Skeleton w="100%" h={168} className="rounded-12!" />
      <div className="flex flex-col gap-2.5">
        <Skeleton w="90%" h={12} />
        <Skeleton w="76%" h={12} />
        <Skeleton w="48%" h={12} />
      </div>
    </div>
  );
}

/** The same, where rows are coming: cards the width of the list, each with its mark, its two lines and its button. */
export function RowsSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-2', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-10 border border-card bg-white px-3.5 py-3">
          <Skeleton w={32} h={32} className="shrink-0 rounded-8!" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton w={`${58 - i * 9}%`} h={12} />
            <Skeleton w={`${38 - i * 6}%`} h={10} />
          </div>
          <Skeleton w={62} h={26} className="shrink-0 rounded-7!" />
        </div>
      ))}
    </div>
  );
}

export function courseInitials(title: string) {
  const words = title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !MINOR.test(w));
  const use = main.length ? main : words;
  if (!use.length) return '?';
  if (use.length === 1) {
    const w = use[0]!;
    return w.length <= 4 && w === w.toUpperCase() ? w : w.slice(0, 2).toUpperCase();
  }
  return use
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/** A course's picture — or, with none uploaded, one made from its name (initials; the code too when `large`). */
export function CourseThumb({ course, className, large }: { course: { image?: string | null; title: string; code?: string | null }; className?: string; large?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (course.image) return <img src={course.image} alt="" className={cx('shrink-0 border border-card object-cover', className)} />;
  const key = course.code || course.title;
  const [a, b] = THUMB_TONES[Array.from(key).reduce((n, ch) => n + ch.charCodeAt(0), 0) % THUMB_TONES.length]!;
  const initials = courseInitials(course.title || course.code || '?');
  return (
    <span aria-hidden="true" title={course.title} className={cx('relative flex shrink-0 select-none flex-col items-center justify-center overflow-hidden text-white', className)} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>
      <span aria-hidden="true" className="pointer-events-none absolute -right-3 -top-3 h-2/3 w-2/3 rounded-full bg-white/10" />
      <span className={cx('relative font-semibold leading-none tracking-[.02em]', large ? 'text-[22px]' : initials.length > 3 ? 'text-[9.5px]' : 'text-11')}>{initials}</span>
      {large && course.code && <span className="num relative mt-1 text-[10px] font-medium text-white/80">{course.code}</span>}
    </span>
  );
}

/** Page frame: breadcrumb bar, then a centred column with a heading. */
/** An LMS page: its crumbs and actions, then the page — `wide` for tables, `full` for a workspace that uses the whole
 * width with tight spacing (Resources). */
export function LmsFrame({ crumbs, actions, title, intro, children, wide, full }: { crumbs: Array<string | { label: string; href: string }>; actions?: ReactNode; title?: ReactNode; intro?: ReactNode; children: ReactNode; wide?: boolean; full?: boolean }) {
  return (
    <>
      {/* LMS leads to LMS → Overview: course pages have no side menu, so the crumbs are the way back. */}
      <PageBar crumbs={[{ label: 'LMS', href: '/lms' }, ...crumbs]} actions={actions} />
      <div className={cx('mx-auto flex w-full flex-col', full ? 'max-w-none gap-3 px-5 pb-6 pt-3 max-[900px]:px-3' : cx('gap-5 px-7 pb-16 pt-5 max-[900px]:px-4', wide ? 'max-w-[1280px]' : 'max-w-[1100px]'))}>
        {(title || intro) && (
          <header className="flex flex-col gap-1">
            {title && <h1 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{title}</h1>}
            {intro && <p className="max-w-[760px] text-13 text-ink-3">{intro}</p>}
          </header>
        )}
        {children}
      </div>
    </>
  );
}

/**
 * Where something sits — Course › Module › Topic › Tab — a breadcrumb on one line, with the lesson page's chevrons, each
 * part cut short when it's long. `keep`: in a narrow @container (a phone), only the last `keep` parts.
 *
 * Cut short is only how it's drawn: the whole path is on the line itself, so hovering anywhere along it — a part, a
 * chevron, the space between — reads it out in full. The tooltip is the browser's own, which nothing can clip: these
 * trails sit inside tables and panels that scroll, where a drawn one would be cut off at their edge.
 */
export function Trail({ items, className, keep }: { items: Array<string | null | undefined | false>; className?: string; keep?: number }) {
  const list = items.filter((x): x is string => typeof x === 'string' && !!x.trim());
  if (!list.length) return null;
  const far = (i: number) => keep !== undefined && i < list.length - keep && '@max-[620px]:hidden';
  const whole = list.join(' › ');
  return (
    <nav aria-label={`Where this is: ${whole}`} title={whole} className={cx('flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-12 text-ink-3', className)}>
      {list.map((t, i) => (
        <Fragment key={i}>
          {i > 0 && <Icon name="chevRight" size={12} strokeWidth={2} className={cx('shrink-0 text-ink-4', far(i - 1))} />}
          <span className={cx('truncate', i === list.length - 1 ? 'min-w-0 font-medium text-ink-2' : 'min-w-[3ch] max-w-[32%] shrink', far(i))}>
            {t}
          </span>
        </Fragment>
      ))}
    </nav>
  );
}

export const CourseStatusPill = ({ status }: { status: CourseStatus }) => <Status tone={COURSE_STATUS[status].tone}>{COURSE_STATUS[status].label}</Status>;
type Timed = { status: ActivityStatus; opensAt: string | null; dueAt: string | null; allowLate: boolean };
/**
 * An exercise now (staff): Draft · Inactive · Scheduled · Active · Late answers · Closed.
 * `simple` — a course's own lists, where it is only on or off: Active · Inactive, with the exact state on hover.
 */
export function ActivityStatusPill({ a, simple }: { a: Timed; simple?: boolean }) {
  const s = ACTIVITY_STATE[activityState(a)];
  if (simple) {
    const on = activityOn(a);
    return (
      <Status tone={on ? 'ok' : 'neutral'} title={`${s.label} — ${s.hint}`}>
        {on ? 'Active' : 'Inactive'}
      </Status>
    );
  }
  return (
    <Status tone={s.tone} title={s.hint}>
      {s.label}
    </Status>
  );
}
/** Where a student stands: In progress (an attempt started, not handed in), their hand-in — or, without one, Upcoming · To do · Overdue · Missed. */
export function StudentStatePill({ a, mine, answering }: { a: Timed; mine: { status: SubmissionStatus } | null | undefined; answering?: { endsAt: string | null } | null }) {
  if (answering) return <Status tone="warn" title={answering.endsAt ? 'Started — not handed in yet; the time keeps running' : 'Started — not handed in yet'}>In progress</Status>;
  if (mine) return <SubmissionPill status={mine.status} />;
  const state = activityState(a);
  const s = TODO_STATE[state === 'SCHEDULED' || state === 'LATE' || state === 'CLOSED' ? state : 'ACTIVE'];
  return <Status tone={s.tone}>{s.label}</Status>;
}
const at = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
/** "Starts 5 Nov, 9:00 am" over "Ends 7 Nov, 5:00 pm". */
export function WindowLabel({ a, className }: { a: { opensAt: string | null; dueAt: string | null }; className?: string }) {
  return (
    <span className={cx('num flex flex-col text-12 leading-snug text-ink-3', className)}>
      {a.opensAt && <span>Starts {at(a.opensAt)}</span>}
      <span>{a.dueAt ? `Ends ${at(a.dueAt)}` : 'No end time'}</span>
    </span>
  );
}
export const SubmissionPill = ({ status, late }: { status: SubmissionStatus | null; late?: boolean }) =>
  status ? (
    <span className="inline-flex items-center gap-1.5">
      <Status tone={SUB_STATUS[status].tone}>{SUB_STATUS[status].label}</Status>
      {late && <span className="rounded-full bg-warn-wash px-1.5 text-115 font-medium text-warn-text">Late</span>}
    </span>
  ) : (
    <Status tone="neutral">Not handed in</Status>
  );

/** The course a page is showing: a structure-grid course files its resources and exercises under teaching elements; Tree and Learning tabs courses don't. */
export const LayoutContext = createContext<CourseLayout>('GRID');
export const useWords = () => stageWords(useContext(LayoutContext));

export function PhaseTag({ phase, layout, className }: { phase: Phase; layout?: CourseLayout; className?: string }) {
  const here = useContext(LayoutContext);
  const word = stageWords(layout ?? here)[phase];
  return (
    <span className={cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-115 font-medium', phase === 'WE_DO' ? 'bg-accent-row text-accent-ink' : 'bg-ask-wash text-ask', className)}>{word}</span>
  );
}

export function SectionHead({ title, hint, right }: { title: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-14 font-semibold text-ink">{title}</h2>
        {hint && <p className="text-12 text-ink-3">{hint}</p>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  );
}

/** Underlined tabs with counts (as in Hall booking). */
export function LmsTabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: ReactNode; count?: number | null; tone?: 'warn' }> }) {
  return (
    <div className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line" role="tablist">
      {items.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx('relative -mb-px inline-flex h-10 shrink-0 items-center gap-1.5 px-3 text-13 first:pl-0', value === t.value ? 'font-medium text-ink' : 'text-ink-3 hover:text-ink')}
        >
          {t.label}
          {t.count != null && <span className={cx('num rounded-full px-1.5 text-115', t.tone === 'warn' && t.count ? 'bg-warn-wash font-medium text-warn-text' : 'text-ink-4')}>{t.count}</span>}
          <span aria-hidden="true" className={cx('absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-ink transition-transform duration-300', value === t.value ? 'scale-x-100' : 'scale-x-0')} />
        </button>
      ))}
    </div>
  );
}

/** A number tile (Overview). */
/** "(Assessment 2)", "(Practice 3)" after an exercise's name — kept whole while the name beside it truncates. */
export function SeqName({ n, className }: { n: string | null | undefined; className?: string }) {
  if (!n) return null;
  return <span className={cx('shrink-0 whitespace-nowrap font-normal text-ink-4', className)}>({n})</span>;
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-10 border border-card bg-white px-4 py-3">
      <span className="lbl">{label}</span>
      <span className="num text-22 font-semibold leading-7 text-ink">{value}</span>
      {note && <span className="text-12 text-ink-4">{note}</span>}
    </div>
  );
}

/**
 * An ⓘ that explains something in a few words: they show above it on click (the button takes focus) or hover.
 * `className` places it (default: in line); `align`: the edge of the ⓘ the words line up with.
 */
export function InfoTip({ text, label, className, align = 'right' }: { text: ReactNode; label: string; className?: string; align?: 'left' | 'right' }) {
  const id = useId();
  return (
    <span className={cx('group/info inline-flex', className ?? 'relative')}>
      <button type="button" aria-label={label} aria-describedby={id} className="flex h-6 w-6 items-center justify-center rounded-full text-ink-4 transition-colors hover:bg-shell hover:text-ink focus-visible:shadow-focus">
        <Icon name="info" size={14} />
      </button>
      <span id={id} role="tooltip" className={cx('pointer-events-none absolute bottom-full z-20 mb-1.5 w-[260px] rounded-8 bg-ink px-2.5 py-1.5 text-12 font-normal leading-snug text-white opacity-0 shadow-[0_8px_24px_rgba(23,24,27,.22)] transition-opacity duration-150 group-hover/info:opacity-100 group-focus-within/info:opacity-100', align === 'right' ? 'right-0' : 'left-0')}>
        {text}
      </span>
    </span>
  );
}

/** Tick list of options (checkbox rows). */
export function TickRow({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-2.5 rounded-8 px-2 py-1.5 hover:bg-subtle', disabled && 'cursor-not-allowed opacity-50')}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#17181B]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="flex flex-col">
        <span className="text-13 text-ink">{label}</span>
        {hint && <span className="text-12 text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

/** "Due 4 Nov, 5:00 PM" in the college's time. */
export function dueLabel(iso: string | null, now = Date.now()) {
  if (!iso) return 'No due date';
  const d = new Date(iso);
  const s = d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  return d.getTime() < now ? `Was due ${s}` : `Due ${s}`;
}
