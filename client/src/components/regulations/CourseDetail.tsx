'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Drawer } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { fmtCredits, roman, typeLabel, type Course, type Syllabus, type SyllabusOutcome } from '@/lib/regulations';

/**
 * Everything about one course: where it sits, its hours and credits, then its syllabus as the university prints it —
 * objectives, units (topics and activities), practical exercises, weightage and assessment, outcomes with their
 * PO / PSO mapping, and books. The contents rail on the left follows the reading; ‹ › walk through the curriculum.
 */
export function CourseDetail({
  courses,
  order,
  at,
  onAt,
  onClose,
  empty,
}: {
  courses: Course[];
  /** Course indexes in the order the curriculum shows them. */
  order: number[];
  at: number;
  onAt: (i: number) => void;
  onClose: () => void;
  /** Under "No syllabus yet" — e.g. a "Read the syllabus" action. */
  empty?: ReactNode;
}) {
  const c = courses[at];
  const s = c?.syllabus ?? null;
  const pos = order.indexOf(at);
  const prev = pos > 0 ? order[pos - 1] : undefined;
  const next = pos >= 0 && pos < order.length - 1 ? order[pos + 1] : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  const lock = useRef<{ top: number; until: number } | null>(null);
  const [active, setActive] = useState('overview');
  const parts = s ? partsOf(s) : [];
  const all = [{ id: 'overview', label: 'Overview' }, ...parts];

  // A new course starts at the top.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    setActive('overview');
  }, [at]);

  if (!c) return null;

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    // Jumping from the contents: keep the clicked part lit until the scroll arrives.
    const l = lock.current;
    if (l) {
      if (Math.abs(el.scrollTop - l.top) <= 2 || Date.now() > l.until) lock.current = null;
      return;
    }
    let cur = all[0]!.id;
    for (const p of all) {
      const sec = el.querySelector<HTMLElement>(`[data-part="${p.id}"]`);
      if (sec && sec.offsetTop <= el.scrollTop + 40) cur = p.id;
    }
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) cur = all[all.length - 1]!.id;
    setActive(cur);
  };
  const jump = (id: string) => {
    const el = scroller.current;
    const sec = el?.querySelector<HTMLElement>(`[data-part="${id}"]`);
    if (!el || !sec) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = Math.max(0, Math.min(id === 'overview' ? 0 : sec.offsetTop - 16, el.scrollHeight - el.clientHeight));
    lock.current = { top, until: Date.now() + 1500 };
    el.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
    setActive(id);
  };

  const where = c.semester != null ? `Semester ${roman(c.semester)}${c.groupName ? ` · ${c.groupName}` : ''}` : (c.groupName ?? 'Elective list');
  const hasLtp = c.lectures != null || c.tutorials != null || c.practicals != null;
  const periods = c.periods ?? (hasLtp ? (c.lectures ?? 0) + (c.tutorials ?? 0) + (c.practicals ?? 0) : null);

  return (
    <Drawer
      open
      onClose={onClose}
      width={860}
      title={<span className="line-clamp-2">{c.title || 'Course'}</span>}
      subtitle={
        <span className="num">
          {c.code || 'No code'} · {where}
          {c.optional ? ' · optional' : ''}
        </span>
      }
      headerExtra={
        order.length > 1 && pos >= 0 ? (
          <span className="flex items-center gap-0.5">
            <span className="num mr-1.5 text-12 text-ink-4 max-[560px]:hidden">
              {pos + 1} of {order.length}
            </span>
            <Button size="icon" variant="ghost" aria-label="Previous course" title={prev != null ? courses[prev]?.title : undefined} disabled={prev == null} onClick={() => prev != null && onAt(prev)}>
              <Icon name="chevLeft" size={15} />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Next course" title={next != null ? courses[next]?.title : undefined} disabled={next == null} onClick={() => next != null && onAt(next)}>
              <Icon name="chevRight" size={15} />
            </Button>
            <span className="mx-1.5 h-4 w-px bg-line" aria-hidden="true" />
          </span>
        ) : undefined
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1">
        {/* Contents — follows the reading */}
        <nav aria-label="On this course" className="flex w-[184px] shrink-0 flex-col gap-0.5 border-r border-line px-3 py-4 max-[760px]:hidden">
          <span className="px-2 pb-1.5 text-12 font-medium text-ink-4">On this course</span>
          {all.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => jump(p.id)}
              aria-current={active === p.id ? 'true' : undefined}
              className={cx(
                'flex h-8 items-center justify-between gap-2 rounded-7 px-2 text-left text-13 transition-colors',
                active === p.id ? 'bg-accent-row font-medium text-accent-ink shadow-[inset_2px_0_0_#1D5D52]' : 'text-ink-3 hover:bg-hover hover:text-ink',
              )}
            >
              <span className="truncate">{p.label}</span>
              {p.count != null && <span className={cx('num text-12', active === p.id ? 'text-accent-ink/70' : 'text-ink-5')}>{p.count}</span>}
            </button>
          ))}
          {!s && <span className="px-2 pt-2 text-12 leading-snug text-ink-4">The syllabus isn’t here yet</span>}
        </nav>

        <div ref={scroller} onScroll={onScroll} tabIndex={0} aria-label="Course details" className="relative min-w-0 flex-1 overflow-y-auto outline-none">
          <div key={at} className="mx-auto flex max-w-[660px] animate-up flex-col gap-7 px-7 pb-12 pt-5 max-[760px]:px-4">
            {/* Overview */}
            <section data-part="overview" className="flex flex-col gap-3">
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-x-5 gap-y-3">
                <Fact label="Credits" value={fmtCredits(c.credits)} />
                <Fact label="L · T · P" value={hasLtp ? `${c.lectures ?? 0} · ${c.tutorials ?? 0} · ${c.practicals ?? 0}` : '—'} />
                <Fact label="Periods a week" value={periods != null ? String(periods) : '—'} />
                {s?.totalPeriods != null && <Fact label="Total periods" value={String(s.totalPeriods)} />}
                <Fact label="Category" value={c.category ?? '—'} />
                <Fact label="Type" value={typeLabel(c.type)} small />
              </dl>
              {c.optional && <p className="text-12 text-ink-3">Optional — offered to some students only; not counted in the semester’s credits.</p>}
            </section>

            {!s ? (
              <section className="flex flex-col items-start gap-2 border-t border-line pt-6">
                <span className="flex h-9 w-9 items-center justify-center rounded-9 bg-shell text-ink-3">
                  <Icon name="file" size={16} />
                </span>
                <h3 className="text-14 font-semibold text-ink">No syllabus for this course yet</h3>
                <p className="max-w-[480px] text-13 leading-[1.6] text-ink-3">
                  Its objectives, units, outcomes and books show here once they’re read from the curriculum PDF. Some PDFs carry the syllabus for the first semesters only — the rest comes when the university publishes it.
                </p>
                {empty}
              </section>
            ) : (
              <>
                {s.objectives.length > 0 && (
                  <Part id="objectives" title="Course objectives" count={s.objectives.length}>
                    <Numbered items={s.objectives} />
                  </Part>
                )}

                {s.units.length > 0 && (
                  <Part id="units" title="Units" count={s.units.length} aside={s.totalPeriods != null ? `${s.totalPeriods} periods in all` : undefined}>
                    <ol className="flex flex-col">
                      {s.units.map((u) => (
                        <li key={u.no} className="grid grid-cols-[32px_1fr] gap-x-3.5 border-t border-line-soft py-4 first:border-t-0 first:pt-1">
                          <span className="num flex h-8 w-8 items-center justify-center rounded-8 bg-accent-wash text-12 font-semibold text-accent-ink" aria-hidden="true">
                            {roman(u.no)}
                          </span>
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pt-1">
                              <h4 className="text-135 font-semibold leading-snug text-ink">
                                <span className="sr-only">Unit {u.no}: </span>
                                {u.title}
                              </h4>
                              {u.hours && <span className="num shrink-0 text-12 text-ink-3">{hoursLabel(u.hours)}</span>}
                            </div>
                            {u.topics && <p className="text-13 leading-[1.7] text-ink-2">{u.topics}</p>}
                            {u.activities && (
                              <p className="mt-0.5 border-l-2 border-accent-soft pl-3 text-125 leading-[1.65] text-ink-3">
                                <span className="font-medium text-ink-2">Activities </span>
                                {u.activities}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </Part>
                )}

                {s.practicals.length > 0 && (
                  <Part id="practicals" title="Practical exercises" count={s.practicals.length}>
                    <Numbered items={s.practicals} />
                  </Part>
                )}

                {s.activities.length > 0 && (
                  <Part id="activities" title="Activities" count={s.activities.length}>
                    <Numbered items={s.activities} />
                  </Part>
                )}

                {hasAssessment(s) && (
                  <Part id="assessment" title="Weightage & assessment">
                    <Assessment s={s} />
                  </Part>
                )}

                {s.outcomes.length > 0 && (
                  <Part id="outcomes" title="Course outcomes" count={s.outcomes.length}>
                    <p className="-mt-1 text-12 text-ink-3">At the end of the course, students will be able to:</p>
                    <Outcomes outcomes={s.outcomes} />
                  </Part>
                )}

                {s.textbooks.length + s.references.length + s.eresources.length > 0 && (
                  <Part id="books" title="Books & references" count={s.textbooks.length + s.references.length + s.eresources.length}>
                    <div className="flex flex-col gap-5">
                      {s.textbooks.length > 0 && (
                        <Group label="Text books">
                          <Numbered items={s.textbooks} />
                        </Group>
                      )}
                      {s.references.length > 0 && (
                        <Group label="References">
                          <Numbered items={s.references} />
                        </Group>
                      )}
                      {s.eresources.length > 0 && (
                        <Group label="Online resources">
                          <ul className="flex flex-col gap-1.5">
                            {s.eresources.map((x, i) => (
                              <li key={i} className="min-w-0">
                                <Resource text={x} />
                              </li>
                            ))}
                          </ul>
                        </Group>
                      )}
                    </div>
                  </Part>
                )}

                {s.other.length > 0 && (
                  <Part id="more" title="More" count={s.other.length}>
                    <div className="flex flex-col gap-4">
                      {s.other.map((o, i) => (
                        <Group key={i} label={o.heading}>
                          <p className="text-13 leading-[1.65] text-ink-2">{o.text}</p>
                        </Group>
                      ))}
                    </div>
                  </Part>
                )}

                <p className="border-t border-line pt-4 text-12 text-ink-4">As printed in the curriculum PDF — check it there before quoting it.</p>
              </>
            )}
          </div>
        </div>
      </div>
    </Drawer>
  );
}

// ───────────────────────────── parts ─────────────────────────────

const hasAssessment = (s: Syllabus) => s.weightage.length > 0 || s.assessment.length > 0 || !!s.weightageText || !!s.assessmentText;

function partsOf(s: Syllabus) {
  const out: Array<{ id: string; label: string; count?: number }> = [];
  if (s.objectives.length) out.push({ id: 'objectives', label: 'Objectives', count: s.objectives.length });
  if (s.units.length) out.push({ id: 'units', label: 'Units', count: s.units.length });
  if (s.practicals.length) out.push({ id: 'practicals', label: 'Practicals', count: s.practicals.length });
  if (s.activities.length) out.push({ id: 'activities', label: 'Activities', count: s.activities.length });
  if (hasAssessment(s)) out.push({ id: 'assessment', label: 'Assessment' });
  if (s.outcomes.length) out.push({ id: 'outcomes', label: 'Outcomes', count: s.outcomes.length });
  const books = s.textbooks.length + s.references.length + s.eresources.length;
  if (books) out.push({ id: 'books', label: 'Books & references', count: books });
  if (s.other.length) out.push({ id: 'more', label: 'More', count: s.other.length });
  return out;
}

/** "9+3" → "9 + 3 periods". */
const hoursLabel = (h: string) => `${h.replace(/\s*\+\s*/g, ' + ')} ${/^1$/.test(h) ? 'period' : 'periods'}`;

function Fact({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-12 text-ink-3">{label}</dt>
      <dd className={cx('num truncate font-semibold leading-tight text-ink', small ? 'pt-[3px] text-15' : 'text-20')} title={value}>
        {value}
      </dd>
    </div>
  );
}

function Part({ id, title, count, aside, children }: { id: string; title: string; count?: number; aside?: string; children: ReactNode }) {
  return (
    <section data-part={id} aria-labelledby={`part-${id}`} className="flex flex-col gap-3 border-t border-line pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={`part-${id}`} className="flex items-baseline gap-2 text-15 font-semibold tracking-[-.01em] text-ink">
          {title}
          {count != null && <span className="num text-12 font-normal text-ink-4">{count}</span>}
        </h3>
        {aside && <span className="num text-12 text-ink-3">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-12 font-medium text-ink-3">{label}</span>
      {children}
    </div>
  );
}

/** The PDF's own item marks: "(i)", "ii.", "(A).", "(3)". */
const MARK = /^(\(\s*[ivxIVX]{1,4}\s*\)\.?|[ivx]{1,4}\.(?=\s)|\(\s*[A-Z]\s*\)\.?|\(\s*\d{1,2}\s*\)\.?)\s*/;

function Numbered({ items }: { items: string[] }) {
  // Lists the university numbered itself (sub-headings with (i), (ii) … under them): keep its marks, don't add ours.
  const own = items.flatMap((x) => x.split(/\s+(?=(?:\(\s*[ivx]{1,4}\s*\)|[ivx]{1,4}\.)\s+[A-Z])/));
  if (own.filter((x) => MARK.test(x)).length >= Math.max(2, own.length / 3))
    return (
      <ol className="flex flex-col gap-2">
        {own.map((x, i) => {
          const m = x.match(MARK);
          if (!m) {
            return (
              <li key={i} className="pt-1.5 text-13 font-medium leading-snug text-ink first:pt-0">
                {x.replace(/[·•]\s*$/, '')}
              </li>
            );
          }
          // "(A). Welding Practices" heads a group.
          const head = /^\(\s*[A-Z]\s*\)/.test(m[1]!);
          return (
            <li key={i} className={cx('grid grid-cols-[30px_1fr] gap-x-1.5 text-13 leading-[1.6]', head ? 'pt-1.5 font-medium text-ink first:pt-0' : 'text-ink-2')}>
              <span className="num pt-px text-12 font-medium text-ink-4">{m[1]!.replace(/\s+/g, '')}</span>
              <span className="min-w-0 break-words">{x.slice(m[0].length).replace(/\s*·\s*$/, '')}</span>
            </li>
          );
        })}
      </ol>
    );
  return (
    <ol className="flex flex-col gap-2">
      {items.map((x, i) => (
        <li key={i} className="grid grid-cols-[24px_1fr] gap-x-1.5 text-13 leading-[1.6] text-ink-2">
          <span className="num pt-px text-12 font-medium text-ink-4">{i + 1}.</span>
          <span className="min-w-0 break-words">{x}</span>
        </li>
      ))}
    </ol>
  );
}

const SHADES = ['#1D5D52', '#6E9E93', '#B4CFC7', '#DCE7E3'];

function Assessment({ s }: { s: Syllabus }) {
  const total = s.weightage.reduce((a, w) => a + w.percent, 0) || 100;
  return (
    <div className="flex flex-col gap-5">
      {s.weightage.length > 0 ? (
        <Group label="Weightage">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-shell" role="img" aria-label={s.weightage.map((w) => `${w.label} ${w.percent}%`).join(', ')}>
            {s.weightage.map((w, i) => (
              <span key={i} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(w.percent / total) * 100}%`, background: SHADES[i % SHADES.length], marginLeft: i ? 2 : 0 }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-6 gap-y-1.5">
            {s.weightage.map((w, i) => (
              <li key={i} className="flex items-center gap-2 text-13 text-ink-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: SHADES[i % SHADES.length] }} aria-hidden="true" />
                {w.label}
                <span className="num font-semibold text-ink">{w.percent}%</span>
              </li>
            ))}
          </ul>
        </Group>
      ) : (
        s.weightageText && (
          <Group label="Weightage">
            <p className="text-13 leading-[1.65] text-ink-2">{s.weightageText}</p>
          </Group>
        )
      )}
      {s.assessment.length > 0 ? (
        <Group label="How it’s assessed">
          <ul className="flex flex-col">
            {s.assessment.map((a, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_120px_44px] items-center gap-3 border-t border-line-soft py-2 text-13 first:border-t-0 first:pt-0.5 max-[560px]:grid-cols-[minmax(0,1fr)_44px]">
                <span className="leading-snug text-ink-2">{a.label}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-shell max-[560px]:hidden" aria-hidden="true">
                  {a.percent != null && <span className="block h-full rounded-full bg-accent/75" style={{ width: `${Math.min(100, a.percent)}%` }} />}
                </span>
                <span className="num text-right font-semibold text-ink">{a.percent != null ? `${a.percent}%` : '—'}</span>
              </li>
            ))}
          </ul>
        </Group>
      ) : (
        s.assessmentText && (
          <Group label="How it’s assessed">
            <p className="text-13 leading-[1.65] text-ink-2">{s.assessmentText}</p>
          </Group>
        )
      )}
    </div>
  );
}

const LEVEL: Record<number, string> = { 3: 'bg-accent-soft text-accent-ink', 2: 'bg-accent-row text-accent-ink', 1: 'bg-shell text-ink-2' };
const LEVEL_NAME: Record<number, string> = { 3: 'High', 2: 'Medium', 1: 'Low' };
const markKey = (c: string) => (/^PSO/i.test(c) ? 100 : 0) + (Number(c.replace(/\D/g, '')) || 0);

/** Course outcomes as the curriculum PDF prints them: CO | Description | PO | PSO, each mark as "PO1(3)". */
function Outcomes({ outcomes }: { outcomes: SyllabusOutcome[] }) {
  const mapped = outcomes.some((o) => o.map.length);
  const marks = (o: SyllabusOutcome, pso: boolean) => o.map.filter((m) => /^PSO/i.test(m.to) === pso).sort((a, b) => markKey(a.to) - markKey(b.to));
  const cell = 'border-l border-hairline px-3 py-2.5 first:border-l-0';
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="overflow-x-auto rounded-10 border border-hairline">
        <table className="w-full min-w-[520px] table-fixed border-collapse text-13">
          <colgroup>
            <col className="w-[64px]" />
            <col />
            {mapped && <col className="w-[112px]" />}
            {mapped && <col className="w-[112px]" />}
          </colgroup>
          <thead>
            <tr className="bg-subtle text-left text-12 text-group">
              <th scope="col" className={cx(cell, 'py-2 font-medium')}>
                CO
              </th>
              <th scope="col" className={cx(cell, 'py-2 font-medium')}>
                Description
              </th>
              {mapped && (
                <th scope="col" className={cx(cell, 'py-2 font-medium')} title="Programme outcomes">
                  PO
                </th>
              )}
              {mapped && (
                <th scope="col" className={cx(cell, 'py-2 font-medium')} title="Programme-specific outcomes">
                  PSO
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {outcomes.map((o) => (
              <tr key={o.code} className="border-t border-hairline align-top">
                <th scope="row" className={cx(cell, 'num text-left font-semibold text-ink')}>
                  {o.code}
                </th>
                <td className={cx(cell, 'leading-[1.55]', o.text ? 'text-ink-2' : 'text-ink-4')}>{o.text || 'Not described in the PDF'}</td>
                {mapped &&
                  [false, true].map((pso) => (
                    <td key={String(pso)} className={cell}>
                      <Marks list={marks(o, pso)} code={o.code} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {mapped && <p className="text-12 text-ink-3">The number in brackets is how strongly the outcome supports it: (3) high, (2) medium, (1) low. — means not mapped.</p>}
    </div>
  );
}

function Marks({ list, code }: { list: SyllabusOutcome['map']; code: string }) {
  if (!list.length) return <span className="text-ink-5">—</span>;
  return (
    <span className="flex flex-col items-start gap-1">
      {list.map((m) => (
        <span key={m.to} title={`${code} → ${m.to}: ${LEVEL_NAME[m.level] ?? m.level}`} className={cx('num inline-flex h-[22px] items-center rounded-6 px-1.5 text-12 font-semibold', LEVEL[m.level] ?? 'bg-shell text-ink')}>
          {m.to}({m.level})
        </span>
      ))}
    </span>
  );
}

/** A web address (with its name, when the PDF gives one) as a link that opens in a new tab. */
function Resource({ text }: { text: string }) {
  const m = text.match(/(https?:\/\/[^\s]+|www\.[^\s]+)/i);
  if (!m) return <span className="text-13 leading-[1.6] text-ink-2">{text}</span>;
  const url = m[1]!.replace(/[),.;]+$/, '');
  const href = /^https?:/i.test(url) ? url : `https://${url}`;
  const name = text.replace(m[1]!, '').replace(/^[\s,:–-]+|[\s,:–-]+$/g, '');
  const shown = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" title={href} className="group inline-flex max-w-full items-baseline gap-1.5 text-13 leading-[1.6]">
      {name && <span className="shrink-0 font-medium text-ink-2">{name}</span>}
      <span className="min-w-0 truncate text-link group-hover:underline underline-offset-2">{shown}</span>
      <Icon name="external" size={11} className="shrink-0 self-center text-link" />
    </a>
  );
}
