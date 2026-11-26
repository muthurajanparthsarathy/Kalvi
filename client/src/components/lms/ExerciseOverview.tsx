'use client';

/**
 * The exercise wizard's right-hand panel: what the assignment (or assessment) looks like so far, redrawn on every
 * keystroke — its name and where it sits, its type, difficulty and whether it's graded, the three figures that matter
 * (duration, questions, marks), how the questions and marks break down, what's still unfinished (each item jumps to the
 * step that fixes it), its skills, description and instructions, its dates and the rest of its configuration.
 * Everything not filled in yet shows in red, so an unfinished exercise is obvious at a glance.
 */
import type { ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { isBlankHtml } from '@/lib/richText';
import { RichTextView } from './RichText';

export type OverviewIssue = { step: string; text: string };
export type OverviewRow = { label: string; value: string };
export type OverviewBreak = { label: string; value: string; note?: string };

export type OverviewData = {
  /** 'assignment' (We Do) or 'assessment' (You Do) — it names everything on the panel. */
  noun: string;
  code: string | null;
  title: string;
  /** Assessment 1, 2 … in the course — shown after its name; null for an assignment. */
  seq?: string | null;
  /** Where it sits in the course — the outline item, or the course itself. */
  location: string;
  typeLabel: string;
  levelLabel: string | null;
  graded: boolean;
  /** Whether it has a time limit at all — off, the minutes aren't asked for and nothing is missing. */
  timed: boolean;
  /** Minutes; null when it isn't timed. */
  duration: number | null;
  questions: number;
  marks: number;
  /** Marks the question configuration has handed out so far. */
  allocated: number;
  breakdown: OverviewBreak[];
  skills: string[];
  /** Written HTML — shown as it was written. */
  description: string;
  dates: OverviewRow[];
  rows: OverviewRow[];
  issues: OverviewIssue[];
  /** When it was made / last saved — shown under the panel's title, in place of a strapline. */
  stamp?: ReactNode;
};

/** Anything the teacher hasn't given yet — red, so it stands out in the panel. */
const Missing = ({ children }: { children: ReactNode }) => <span className="font-semibold text-danger">{children}</span>;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function ExerciseOverview({ d, onIssue }: { d: OverviewData; onIssue: (step: string) => void }) {
  const Noun = d.noun[0]!.toUpperCase() + d.noun.slice(1);
  const left = round2(d.marks - d.allocated);
  const stats: Array<{ icon: IconName; value: ReactNode; label: string }> = [
    { icon: 'clock', value: d.timed ? d.duration || <Missing>—</Missing> : '—', label: d.timed ? 'minutes' : 'no time limit' },
    { icon: 'quiz', value: d.questions || <Missing>—</Missing>, label: 'questions' },
    { icon: 'trophy', value: d.graded ? d.marks || <Missing>—</Missing> : '—', label: d.graded ? 'marks' : 'ungraded' },
  ];
  return (
    <aside aria-label={`Live ${d.noun} overview`} className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain border-l border-hairline bg-wash px-5 py-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col">
          <strong className="text-15 font-semibold text-ink">{Noun} overview</strong>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-12 text-ink-4">{d.stamp}</span>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-wash px-2.5 py-1 text-11 font-medium text-accent-ink">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          Live
        </span>
      </div>

      <article className="rounded-14 border border-card bg-white p-5 shadow-sheet">
        <div className="num text-105 font-semibold uppercase tracking-[.08em] text-ink-4">
          {d.noun}
          {d.code && <span> · {d.code}</span>}
        </div>
        <h2 className="mt-2 text-18 font-semibold leading-snug text-ink">
          {d.title || <Missing>Untitled {d.noun}</Missing>} {d.seq ? <span className="font-normal text-ink-4">({d.seq})</span> : null}
        </h2>
        {d.location && <p className="mt-1 text-12 text-ink-4">{d.location}</p>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="rounded-6 bg-accent-row px-2 py-0.5 text-11 text-accent-ink">{d.typeLabel}</span>
          {d.levelLabel ? (
            <span className="rounded-6 bg-shell px-2 py-0.5 text-11 text-ink-2">{d.levelLabel}</span>
          ) : (
            <span className="rounded-6 bg-danger-wash px-2 py-0.5 text-11 font-medium text-danger">No difficulty</span>
          )}
          <span className="rounded-6 bg-shell px-2 py-0.5 text-11 text-ink-2">{d.graded ? 'Graded' : 'Not graded'}</span>
        </div>

        <div className="mt-4 grid grid-cols-3 border-y border-line-soft py-4">
          {stats.map((s, i) => (
            <div key={s.label + i} className={cx('flex flex-col items-center gap-1 px-1 text-center text-ink-3', i > 0 && 'border-l border-line-soft')}>
              <Icon name={s.icon} size={16} className="text-ink-4" />
              <strong className="num text-20 font-semibold text-ink">{s.value}</strong>
              <span className="text-11 leading-tight">{s.label}</span>
            </div>
          ))}
        </div>

        <section aria-label="Question and marks breakdown" className="mt-4 rounded-10 border border-line-soft bg-subtle p-3.5">
          <h3 className="mb-2.5 text-125 font-semibold text-ink">Question &amp; marks breakdown</h3>
          {d.breakdown.length === 0 && <p className="text-12 text-ink-4">Set the question configuration to see the breakdown.</p>}
          {d.breakdown.map((b) => (
            <div key={b.label} className="flex items-start justify-between gap-2 py-1 text-12 text-ink-3">
              <span>{b.label}</span>
              <strong className="num text-right font-semibold text-ink-2">
                {b.value}
                {b.note && <small className="mt-0.5 block text-11 font-normal text-ink-4">{b.note}</small>}
              </strong>
            </div>
          ))}
          {d.graded && (
            <>
              <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-2 text-12 text-ink-3">
                <span>Allocated marks</span>
                <strong className="num font-semibold text-ink-2">{round2(d.allocated)}</strong>
              </div>
              <div className="flex items-center justify-between gap-2 py-1 text-12 text-ink-3">
                <span>{Noun} total</span>
                <strong className="num font-semibold text-ink-2">{round2(d.marks)}</strong>
              </div>
              <p className={cx('mt-2 flex items-start gap-1.5 text-12 leading-relaxed', left === 0 && d.marks > 0 ? 'text-ok' : 'text-warn-text')}>
                <Icon name={left === 0 && d.marks > 0 ? 'circleCheck' : 'warn'} size={14} className="mt-px shrink-0" />
                {left === 0 && d.marks > 0
                  ? `The marks match the ${d.noun} total.`
                  : d.marks > 0
                    ? `${round2(Math.abs(left))} marks ${left > 0 ? 'still to hand out' : `over the ${d.noun} total`} — change the question counts or their marks.`
                    : 'Give a total and hand its marks out to the questions.'}
              </p>
            </>
          )}
          {!d.graded && <p className="mt-1 text-12 text-ink-4">Marks aren’t needed — this {d.noun} is practice.</p>}
        </section>

        <section
          aria-label="Setup readiness"
          aria-live="polite"
          className={cx('mt-3 rounded-10 border p-3.5', d.issues.length ? 'border-[#f0d7a8] bg-warn-wash' : 'border-accent-soft bg-accent-wash')}
        >
          <h3 className={cx('flex items-center gap-1.5 text-125 font-semibold', d.issues.length ? 'text-warn-text' : 'text-accent-ink')}>
            <Icon name={d.issues.length ? 'warn' : 'circleCheck'} size={15} />
            {d.issues.length ? 'Unfinished setup' : 'Ready to save'}
          </h3>
          <p className={cx('mt-1.5 text-12 leading-relaxed', d.issues.length ? 'text-warn-text' : 'text-accent-ink')}>
            {d.issues.length ? 'Look at these before saving — click one to go straight to it.' : `Everything needed is filled in. Save the ${d.noun} to finish.`}
          </p>
          {d.issues.length > 0 && (
            <ul className="mt-2.5 flex flex-col gap-1.5">
              {d.issues.map((it) => (
                <li key={it.step + it.text} className="flex items-start gap-2">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-danger" />
                  <button type="button" onClick={() => onIssue(it.step)} className="text-left text-12 font-medium leading-relaxed text-danger hover:underline">
                    {it.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {d.skills.length > 0 && (
          <section className="pt-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-125 font-semibold text-ink">
              <Icon name="tag" size={14} /> Skills
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {d.skills.map((s) => (
                <span key={s} className="rounded-6 bg-accent-row px-2 py-0.5 text-11 font-medium text-accent-ink">
                  {s}
                </span>
              ))}
            </div>
          </section>
        )}

        {!isBlankHtml(d.description) && (
          <section className="pt-4">
            <h3 className="mb-2 text-125 font-semibold text-ink">Description</h3>
            <RichTextView html={d.description} className="text-12 leading-relaxed text-ink-2" />
          </section>
        )}

        {d.dates.length > 0 && (
          <section className="pt-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-125 font-semibold text-ink">
              <Icon name="calendar" size={14} /> Availability
            </h3>
            <Rows rows={d.dates} />
          </section>
        )}
        {d.rows.length > 0 && (
          <section className="pt-4">
            <h3 className="mb-2 text-125 font-semibold text-ink">Configuration</h3>
            <Rows rows={d.rows} />
          </section>
        )}
      </article>
      <p className="text-11 leading-relaxed text-ink-4">An overview only — save to write these settings to the {d.noun}.</p>
    </aside>
  );
}

function Rows({ rows }: { rows: OverviewRow[] }) {
  return (
    <dl className="grid gap-2.5 text-12 leading-snug">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(88px,.8fr)_minmax(0,1.2fr)] gap-3">
          <dt className="text-ink-4">{r.label}</dt>
          <dd className="m-0 text-right text-ink-2">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
