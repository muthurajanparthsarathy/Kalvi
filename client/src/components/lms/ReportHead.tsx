'use client';

/**
 * The head of a report page further in (an exercise's students, one student's questions, one student's exercises):
 * Back and the title on one line — with what it belongs to on the right — one short line under it, then its figures
 * in a single even strip across the card, each a label over its value, divided by hairlines.
 */
import type { CSSProperties, ReactNode } from 'react';
import { Button, Segmented } from '@/components/ui';
import { Icon } from '@/lib/icons';
import { cx, fmt } from '@/lib/format';

export type HeadFigure = { label: string; value: ReactNode; tone?: string; /** Two cells wide (a date range). */ wide?: boolean };

export function ReportHead({ back, onBack, title, aside, sub, figures }: { back: string; onBack: () => void; title: ReactNode; aside?: ReactNode; sub?: ReactNode; figures: HeadFigure[] }) {
  const cols = figures.reduce((n, f) => n + (f.wide ? 2 : 1), 0);
  return (
    <div className="overflow-hidden rounded-10 border border-card bg-white">
      <div className="flex items-center gap-3 px-4 py-3">
        <Button size="icon" icon="arrowLeft" onClick={onBack} aria-label={back} title={back} />
        <div className="min-w-0 flex-1">
          <h2 className="flex min-w-0 items-baseline gap-1.5 text-15 font-semibold leading-snug text-ink">{title}</h2>
          {sub && <p className="num mt-0.5 truncate text-12 text-ink-3">{sub}</p>}
        </div>
        {aside && <div className="flex min-w-0 max-w-[45%] shrink-0 items-center justify-end gap-2">{aside}</div>}
      </div>
      <dl className="grid grid-cols-2 border-t border-line-soft sm:grid-cols-4 lg:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]" style={{ '--cols': cols } as CSSProperties}>
        {figures.map((f) => (
          <div key={f.label} className={cx('min-w-0 px-4 py-2.5 lg:border-l lg:border-line-soft lg:first:border-l-0', f.wide && 'col-span-2')}>
            <dt className="lbl truncate">{f.label}</dt>
            <dd className={cx('num mt-0.5 truncate text-15 font-semibold', f.tone ?? 'text-ink')}>{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A date range said once: "12 – 19 Nov 2026", "10 Nov – 22 Dec 2026", or one date when only one is set. */
export function dateSpan(from: string | null | undefined, to: string | null | undefined) {
  if (!from && !to) return '—';
  if (!from || !to) return fmt.date((from ?? to)!);
  // As fmt.date writes them ("12 Nov 2026", the college's time zone), so both ends are read the same way.
  const [ad, am, ay] = fmt.date(from).split(' ');
  const [bd, bm, by] = fmt.date(to).split(' ');
  if (ad === bd && am === bm && ay === by) return fmt.date(to);
  if (ay === by) return am === bm ? `${ad} – ${bd} ${bm} ${by}` : `${ad} ${am} – ${bd} ${bm} ${by}`;
  return `${fmt.date(from)} – ${fmt.date(to)}`;
}

/**
 * How a report's rows read, beside its count: List — every row with its own values — or By … (class, activity,
 * section): sorted by it, each one written once and merged down its rows. The printout follows it.
 */
export function RowsSwitch({ grouped, onChange, by }: { grouped: boolean; onChange: (grouped: boolean) => void; by: string }) {
  return (
    <Segmented<'list' | 'group'>
      label="Show rows"
      size="sm"
      value={grouped ? 'group' : 'list'}
      onChange={(v) => onChange(v === 'group')}
      options={[
        { value: 'list', label: <span className="inline-flex items-center gap-1.5"><Icon name="density" size={13} />List</span> },
        { value: 'group', label: <span className="inline-flex items-center gap-1.5"><Icon name="layers" size={13} />By {by}</span> },
      ]}
    />
  );
}
