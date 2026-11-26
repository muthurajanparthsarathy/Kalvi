'use client';

/**
 * A student's My grades, the way LMS 10-5-2026's grade book reads for a student — one page, two levels and a drawer:
 *  1. Their exercises: search, an Activity filter (assignments, assessments) and a Status filter (where their work
 *     stands); # · the exercise · Total Questions · Total Marks · Marks Scored · Grade · View. LMS hid a student's
 *     scores; here they see their marks and grade (their best marked try, as the server counts it).
 *  2. One exercise's questions (View): their overall for it, then search, Status and Difficulty filters;
 *     # · Question · Difficulty · Mark Scored · Attempts · Status · View — of one try, picked when they've made several.
 *  3. A question's "Question & answer" drawer: its marks, their answer (their program, their choices, their text),
 *     its test cases (a hidden one says only whether it passed), the teacher's feedback, and when it was handed in.
 * The exercise open is kept in the address (?exercise=…), so a reload or a link from elsewhere lands on its questions.
 * Data: server grades.ts → myGrades (the list) and myWork (one exercise, each question with its answer in full).
 */
import { useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Button, ButtonLink, Drawer, EmptyState, ErrorState, Pager, SearchInput, Select, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { LANGUAGES, type Language } from '@/lib/coderun';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { DIFFICULTY, type Difficulty } from '@/lib/lms';
import { projectFiles } from './Code';
import type { Cell, Mine, MyWork } from './Grades';

type Row = Mine['exercises'][number];
/** One test of a program: a hidden one comes without its input and outputs. */
type Case = { ok: boolean; hidden: boolean; sample: boolean; ms: number; input?: string; expected?: string; got?: string | null; error: string | null };
/** A question of their try, with their answer in full (server grades.ts → answerOf). */
type MyQuestion = MyWork['questions'][number] & {
  title: string | null;
  language: string | null;
  code: string | null;
  text: string | null;
  options: Array<{ text: string; chosen: boolean; right: boolean | null }>;
  tests: { passed: number; total: number; cases: Case[] } | null;
  feedback: string | null;
  attempts: number;
};
type Work = Omit<MyWork, 'questions'> & { questions: MyQuestion[] };
type Try = NonNullable<Work['attempt']>;

const PAGE = 10;
const num = (n: number) => `${Math.round(n * 100) / 100}`;
const pctOf = (p: number) => `${Math.round(p * 100)}%`;

const TONE = {
  green: 'bg-accent-row text-accent-ink',
  amber: 'bg-warn-wash text-warn-text',
  red: 'bg-danger-wash text-danger',
  violet: 'bg-ask-wash text-ask',
  grey: 'bg-shell text-ink-3',
  plain: 'bg-shell text-ink-2',
};
/** Where their work on an exercise stands, in words — the Status filter, and the overall before it's marked. */
const STANDING: Record<Cell['state'] | 'NONE', { label: string; tone: string }> = {
  MARKED: { label: 'Marked', tone: TONE.green },
  WAITING: { label: 'Waiting to be marked', tone: TONE.amber },
  RETURNED: { label: 'Sent back', tone: TONE.violet },
  NONE: { label: 'Not handed in', tone: TONE.grey },
};
const DIFF_TONE: Record<Difficulty, string> = { EASY: TONE.green, MEDIUM: TONE.amber, HARD: TONE.red };

const TH = 'h-9 px-3 text-11 font-semibold uppercase tracking-[.05em] text-ink-4 whitespace-nowrap';
const TD = 'h-12 px-3 align-middle text-13 text-ink-2';

function Tag({ tone, icon, children }: { tone: string; icon?: IconName; children: ReactNode }) {
  return (
    <span className={cx('inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-115 font-medium', tone)}>
      {icon && <Icon name={icon} size={11} strokeWidth={2.2} />}
      {children}
    </span>
  );
}
/** An exercise's kind: an assignment or an assessment. */
const KindTag = ({ kind }: { kind: string }) => <Tag tone={kind === 'ASSESSMENT' ? TONE.violet : TONE.green}>{kind === 'ASSESSMENT' ? 'Assessment' : 'Assignment'}</Tag>;
const DifficultyTag = ({ d }: { d: string | null }) => (d && d in DIFF_TONE ? <Tag tone={DIFF_TONE[d as Difficulty]}>{DIFFICULTY[d as Difficulty]}</Tag> : <span className="text-ink-4">—</span>);
const Outcome = ({ passed }: { passed: boolean }) => <Tag tone={passed ? TONE.green : TONE.red}>{passed ? 'Passed' : 'Failed'}</Tag>;
const Dash = () => <span className="text-ink-4">—</span>;

/** A page of rows: which page it's on (kept in range as the rows change), and its rows. */
function pageOf<T>(rows: T[], page: number) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages);
  return { pages, at, from: (at - 1) * PAGE + 1, shown: rows.slice((at - 1) * PAGE, at * PAGE) };
}

/** A column: its head, its width (none: the rest of the row) and whether it lines up on the right (numbers, Actions). */
type Col = { label: string; width?: number; right?: boolean; className?: string };

/** A list's table: its column heads over its rows, and a pager under them when there's more than a page. */
function Sheet({ cols, minWidth, children, pager, dim }: { cols: Col[]; minWidth: number; children: ReactNode; pager?: ReactNode; dim?: boolean }) {
  return (
    <div className={cx('overflow-x-auto rounded-10 border border-card bg-white transition-opacity', dim && 'opacity-60')}>
      {/* Fixed widths, so a long name is cut short rather than pushing the numbers off the row. */}
      <table className="w-full table-fixed border-collapse" style={{ minWidth }}>
        <colgroup>
          {cols.map((c) => (
            <col key={c.label} style={c.width ? { width: c.width } : undefined} />
          ))}
        </colgroup>
        <thead className="border-b border-card bg-shell">
          <tr>
            {cols.map((c) => (
              <th key={c.label} scope="col" className={cx(TH, c.right ? 'text-right' : 'text-left', c.className)}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {pager}
    </div>
  );
}
/** Rows of grey bars while the list loads. */
function LoadingRows({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <tr key={i} className="border-b border-card last:border-b-0">
          {Array.from({ length: cols }, (_, j) => (
            <td key={j} className={TD}>
              <Skeleton w={`${40 + ((i + j) % 4) * 15}%`} h={12} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
/** Nothing matches the search and filters — and a way back to everything. */
function NoMatch({ cols, what, onClear }: { cols: number; what: string; onClear: () => void }) {
  return (
    <tr>
      <td colSpan={cols} className="h-24 text-center text-13 text-ink-3">
        <span className="inline-flex items-center gap-2">
          No matching {what}
          <Button size="sm" variant="link" onClick={onClear}>
            Clear filters
          </Button>
        </span>
      </td>
    </tr>
  );
}
/** A row's View: opens it (the whole row does too, for a mouse). */
function ViewButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button
      size="sm"
      icon="eye"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      View
    </Button>
  );
}

/** My grades for one course: the exercise named in the address (?exercise=…), else the list of them. */
export function MyGradesFlow({ courseId }: { courseId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const open = params.get('exercise');
  // Opening an exercise, or going back to the list, changes only ?exercise= (the page's other settings stay).
  const go = (id: string | null) => {
    const p = new URLSearchParams(params.toString());
    if (id) p.set('exercise', id);
    else p.delete('exercise');
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };
  // Opened from a course page's list (its View result, ?from=…): Back goes to that page — its item and tab — not to the
  // list of every exercise here. Only ever a page of this site.
  const from = params.get('from');
  const back = from && from.startsWith('/') && !from.startsWith('//') ? from : null;
  const backTab = back ? new URLSearchParams(back.split('?')[1] ?? '').get('tab') : null;
  const leave = () => {
    if (!back) return go(null);
    // Came here from it: back in history, as it was left (its scroll too); opened on its own: go to it.
    if (window.history.length > 1) router.back();
    else router.push(back);
  };
  return open ? <ExerciseQuestions key={open} courseId={courseId} id={open} onBack={leave} backLabel={back ? `Back to ${backTab ?? 'the course'}` : undefined} /> : <Exercises courseId={courseId} onOpen={go} />;
}

// ───────────── 1. Exercises ─────────────

type Activity = '' | 'ASSIGNMENT' | 'ASSESSMENT';
type Standing = '' | keyof typeof STANDING;

/** Marks Scored: their best marked try over the exercise's marks — else where it stands, or a dash if not handed in. */
function Scored({ x }: { x: Row }) {
  const c = x.cell;
  if (!c) return <Dash />;
  if (c.score != null)
    return (
      <span className="num whitespace-nowrap">
        <b className="font-semibold text-ink">{num(c.score)}</b>
        <span className="text-ink-4">/{x.total}</span>
      </span>
    );
  return <span className={cx('text-12 font-medium', c.state === 'RETURNED' ? 'text-ask' : 'text-warn-text')}>{STANDING[c.state].label}</span>;
}
/** Grade: the grade band, the percent, and passed or failed against the pass mark — once marked. */
function Grade({ c }: { c: Cell | null }) {
  if (c?.pct == null) return <Dash />;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-1">
      {c.band && <Tag tone={TONE.plain}>{c.band}</Tag>}
      <span className="num font-medium text-ink">{pctOf(c.pct)}</span>
      {c.passed != null && <Outcome passed={c.passed} />}
    </span>
  );
}

function Exercises({ courseId, onOpen }: { courseId: string; onOpen: (id: string) => void }) {
  const q = useQuery({ queryKey: ['lms', 'grades', courseId, 'mine'], queryFn: () => api.get<Mine>(`/lms/courses/${courseId}/grades/mine`) });
  const [search, setSearch] = useState('');
  const [activity, setActivity] = useState<Activity>('');
  const [status, setStatus] = useState<Standing>('');
  const [page, setPage] = useState(1);

  if (q.isError) return <ErrorState title="Couldn’t load your grades" message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  const all = q.data?.exercises;
  if (all && !all.length) return <EmptyState compact title="No assignments or assessments yet" />;

  const t = search.trim().toLowerCase();
  const rows = (all ?? []).filter((x) => (!t || `${x.code ?? ''} ${x.title}`.toLowerCase().includes(t)) && (!activity || x.kind === activity) && (!status || (x.cell?.state ?? 'NONE') === status));
  const { pages, at, from, shown } = pageOf(rows, page);
  const filtering = !!(t || activity || status);
  const clear = () => (setSearch(''), setActivity(''), setStatus(''), setPage(1));
  // The exercise column is named for what's shown: one kind picked → its name.
  const col = activity === 'ASSIGNMENT' ? 'Assignment' : activity === 'ASSESSMENT' ? 'Assessment' : 'Assignment/Assessment';
  const cols: Col[] = [
    { label: '#', width: 56, right: true, className: 'pl-4' },
    { label: col },
    { label: 'Total Questions', width: 140, right: true },
    { label: 'Total Marks', width: 116, right: true },
    { label: 'Marks Scored', width: 156, right: true },
    { label: 'Grade', width: 196 },
    { label: 'Actions', width: 108, right: true, className: 'pr-4' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 max-[640px]:flex-wrap">
        <SearchInput label="Search exercises" placeholder="Search exercises…" value={search} onChange={(v) => (setSearch(v), setPage(1))} className="h-9 min-w-0 flex-1 max-[640px]:basis-full" />
        <Select aria-label="Activity" value={activity} onChange={(e) => (setActivity(e.target.value as Activity), setPage(1))} className="w-[170px] shrink-0 max-[640px]:flex-1">
          <option value="">All activities</option>
          <option value="ASSIGNMENT">Assignment</option>
          <option value="ASSESSMENT">Assessment</option>
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value as Standing), setPage(1))} className="w-[190px] shrink-0 max-[640px]:flex-1">
          <option value="">All Status</option>
          {(Object.keys(STANDING) as Array<keyof typeof STANDING>).map((s) => (
            <option key={s} value={s}>
              {STANDING[s].label}
            </option>
          ))}
        </Select>
        {filtering && all && <span className="num shrink-0 whitespace-nowrap text-12 text-ink-4">{fmt.plural(rows.length, 'result')}</span>}
      </div>
      <Sheet cols={cols} minWidth={980} pager={pages > 1 && <Pager page={at} pageCount={pages} total={rows.length} shown={shown.length} from={from} onPage={setPage} />}>
        {!all ? (
          <LoadingRows cols={cols.length} />
        ) : !shown.length ? (
          <NoMatch cols={cols.length} what="exercises" onClear={clear} />
        ) : (
          shown.map((x, i) => (
            <tr key={x.id} onClick={() => onOpen(x.id)} className="cursor-pointer border-b border-card last:border-b-0 hover:bg-shell">
              <td className={cx(TD, 'num pl-4 text-right text-ink-4')}>{from + i}</td>
              <td className={TD}>
                <span className="flex min-w-0 items-center gap-2">
                  <KindTag kind={x.kind} />
                  <span className="truncate font-medium text-ink" title={x.title}>
                    {x.title}
                  </span>
                </span>
              </td>
              <td className={cx(TD, 'num text-right')}>{x.questions || <Dash />}</td>
              <td className={cx(TD, 'num text-right')}>{x.total}</td>
              <td className={cx(TD, 'text-right')}>
                <Scored x={x} />
              </td>
              <td className={TD}>
                <Grade c={x.cell} />
              </td>
              <td className={cx(TD, 'pr-4 text-right')}>
                <ViewButton label={`View ${x.title}`} onClick={() => onOpen(x.id)} />
              </td>
            </tr>
          ))
        )}
      </Sheet>
    </div>
  );
}

// ───────────── 2. An exercise's questions ─────────────

/** A question's name: a program's title, else its prompt's first line. */
const titleOf = (q: MyQuestion) => q.title || q.prompt.trim().split('\n')[0]!.trim() || `Question ${q.n}`;
/** Answered in this try (a question left blank reads "Not attempted"). */
const answered = (q: MyQuestion) => q.result !== 'UNANSWERED';
/** A try in the picker: its number, and its marks — or where it stands while they aren't shown. */
const tryLabel = (a: Work['attempts'][number], total: number) =>
  `Try ${a.attempt} — ${a.score != null ? `${num(a.score)}/${total}` : a.status === 'RETURNED' ? 'sent back' : a.status === 'GRADED' ? 'marked' : 'waiting to be marked'}`;

/** Their overall for the exercise (its best marked try): marks out of the total, percent, grade band, passed or failed. */
function Overall({ c, total }: { c: Cell | null; total: number }) {
  if (c?.score == null) {
    const s = STANDING[c?.state ?? 'NONE'];
    return <Tag tone={s.tone}>{s.label}</Tag>;
  }
  return (
    <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
      <span className="num text-15 font-semibold text-ink">
        {num(c.score)}
        <span className="font-normal text-ink-4"> / {total}</span>
      </span>
      {c.pct != null && <span className="num text-13 font-medium text-ink-2">{pctOf(c.pct)}</span>}
      {c.band && <Tag tone={TONE.plain}>{c.band}</Tag>}
      {c.passed != null && <Outcome passed={c.passed} />}
    </span>
  );
}

function ExerciseQuestions({ courseId, id, onBack, backLabel = 'Back to exercises' }: { courseId: string; id: string; onBack: () => void; backLabel?: string }) {
  const [attempt, setAttempt] = useState<number | undefined>();
  const q = useQuery({
    queryKey: ['lms', 'grades', courseId, 'mine', id, attempt ?? 'best'],
    queryFn: () => api.get<Work>(`/lms/courses/${courseId}/grades/mine/${id}`, { attempt }),
    placeholderData: (prev) => prev,
  });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | 'SUBMITTED' | 'NOT'>('');
  const [difficulty, setDifficulty] = useState<'' | Difficulty>('');
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<string | null>(null);

  const back = (
    <Button size="sm" variant="ghost" icon="arrowLeft" onClick={onBack} className="-ml-2">
      {backLabel}
    </Button>
  );
  if (q.isError)
    return (
      <div className="flex flex-col items-start gap-3">
        {back}
        <ErrorState title="Couldn’t load this exercise" message={(q.error as Error).message} onRetry={() => q.refetch()} />
      </div>
    );
  const m = q.data;
  const x = m?.exercise;
  const t = m?.attempt ?? null;

  const term = search.trim().toLowerCase();
  const rows = (m?.questions ?? []).filter(
    (y) => (!term || `${titleOf(y)} ${y.prompt}`.toLowerCase().includes(term)) && (!status || (status === 'SUBMITTED') === answered(y)) && (!difficulty || y.difficulty === difficulty),
  );
  const { pages, at, from, shown } = pageOf(rows, page);
  const filtering = !!(term || status || difficulty);
  const clear = () => (setSearch(''), setStatus(''), setDifficulty(''), setPage(1));
  const open = m?.questions.find((y) => y.id === viewing) ?? null;
  const cols: Col[] = [
    { label: '#', width: 56, right: true, className: 'pl-4' },
    { label: 'Question' },
    { label: 'Difficulty', width: 116 },
    { label: 'Mark Scored', width: 124, right: true },
    { label: 'Attempts', width: 100, right: true },
    { label: 'Status', width: 144 },
    { label: 'Actions', width: 108, right: true, className: 'pr-4' },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {back}
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-card" />
        {m && x ? (
          <>
            <KindTag kind={x.kind} />
            <h2 className="min-w-0 truncate text-15 font-semibold text-ink" title={x.title}>
              {x.title}
            </h2>
            <span className="ml-auto">
              <Overall c={m.cell} total={x.total} />
            </span>
          </>
        ) : (
          <Skeleton w={240} h={14} />
        )}
      </div>

      {m && x && !t ? (
        <EmptyState
          compact
          title="Not handed in yet"
          actions={
            <ButtonLink size="sm" icon="external" href={`/lms/courses/${courseId}/activities/${x.id}`}>
              Open the exercise
            </ButtonLink>
          }
        />
      ) : (
        <>
          {t && !t.open && (
            <p className="rounded-8 bg-shell px-3 py-2 text-12 text-ink-2">
              {t.status === 'RETURNED' ? 'This try was sent back to you to redo.' : t.status === 'GRADED' ? 'Marks for each question show after the due time.' : 'Marks for each question show once this try is marked.'}
            </p>
          )}
          {t?.feedback && (
            <div className="rounded-10 border border-line bg-white px-3.5 py-2.5">
              <span className="block text-11 font-semibold uppercase tracking-[.05em] text-ink-4">Feedback</span>
              <p className="mt-1 whitespace-pre-wrap text-13 text-ink-2">{t.feedback}</p>
            </div>
          )}
          <div className="flex items-center gap-2 max-[640px]:flex-wrap">
            {(m?.questions.length ?? 0) > 0 && (
              <>
            <SearchInput label="Search questions" placeholder="Search questions…" value={search} onChange={(v) => (setSearch(v), setPage(1))} className="h-9 min-w-0 flex-1 max-[640px]:basis-full" />
            <Select aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value as typeof status), setPage(1))} className="w-[160px] shrink-0 max-[640px]:flex-1">
              <option value="">All Status</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="NOT">Not attempted</option>
            </Select>
            <Select aria-label="Difficulty" value={difficulty} onChange={(e) => (setDifficulty(e.target.value as typeof difficulty), setPage(1))} className="w-[160px] shrink-0 max-[640px]:flex-1">
              <option value="">All Difficulty</option>
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY[d]}
                </option>
              ))}
            </Select>
              </>
            )}
            {m && x && t && m.attempts.length > 1 && (
              <Select aria-label="Try" value={String(t.attempt)} onChange={(e) => (setAttempt(Number(e.target.value)), setPage(1))} className="w-[220px] shrink-0 max-[640px]:basis-full">
                {m.attempts.map((a) => (
                  <option key={a.attempt} value={a.attempt}>
                    {tryLabel(a, x.total)}
                  </option>
                ))}
              </Select>
            )}
            {filtering && m && <span className="num shrink-0 whitespace-nowrap text-12 text-ink-4">{fmt.plural(rows.length, 'result')}</span>}
          </div>
          <Sheet cols={cols} minWidth={880} dim={q.isPlaceholderData && q.isFetching} pager={pages > 1 && <Pager page={at} pageCount={pages} total={rows.length} shown={shown.length} from={from} onPage={setPage} />}>
            {!m ? (
              <LoadingRows cols={cols.length} />
            ) : !m.questions.length ? (
              <tr>
                <td colSpan={cols.length} className="h-24 text-center text-13 text-ink-3">
                  No questions in this exercise
                </td>
              </tr>
            ) : !shown.length ? (
              <NoMatch cols={cols.length} what="questions" onClear={clear} />
            ) : (
              shown.map((y) => (
                <tr key={y.id} onClick={() => setViewing(y.id)} className="cursor-pointer border-b border-card last:border-b-0 hover:bg-shell">
                  <td className={cx(TD, 'num pl-4 text-right text-ink-4')}>{y.n}</td>
                  <td className={TD}>
                    <span className="block truncate font-medium text-ink" title={titleOf(y)}>
                      {titleOf(y)}
                    </span>
                  </td>
                  <td className={TD}>
                    <DifficultyTag d={y.difficulty} />
                  </td>
                  <td className={cx(TD, 'num text-right')}>
                    {y.got != null ? (
                      <span className="whitespace-nowrap">
                        <b className="font-semibold text-ink">{num(y.got)}</b>
                        <span className="text-ink-4">/{y.marks}</span>
                      </span>
                    ) : (
                      <Dash />
                    )}
                  </td>
                  <td className={cx(TD, 'num text-right')}>{y.attempts}</td>
                  <td className={TD}>
                    <SubmittedTag on={answered(y)} />
                  </td>
                  <td className={cx(TD, 'pr-4 text-right')}>
                    <ViewButton label={`View question ${y.n}`} onClick={() => setViewing(y.id)} />
                  </td>
                </tr>
              ))
            )}
          </Sheet>
        </>
      )}
      {open && t && <AnswerDrawer q={open} t={t} onClose={() => setViewing(null)} />}
    </div>
  );
}

const SubmittedTag = ({ on }: { on: boolean }) => (on ? <Tag tone={TONE.green} icon="check">Submitted</Tag> : <Tag tone={TONE.grey} icon="x">Not attempted</Tag>);

// ───────────── 3. A question's answer ─────────────

/** Result: how the question went — or, while its marks aren't shown, where the try stands. */
function resultWord(q: MyQuestion, t: Try): string {
  switch (q.result) {
    case 'RIGHT':
      return 'Correct';
    case 'PARTLY':
      return 'Partly correct';
    case 'WRONG':
      return 'Wrong';
    case 'UNANSWERED':
      return 'Not answered';
    case 'TO_MARK':
      return 'Waiting to be marked';
    case 'ANSWERED':
      return t.status === 'RETURNED' ? 'Sent back' : t.status === 'GRADED' ? 'Not out yet' : 'Waiting to be marked';
  }
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-11 font-semibold uppercase tracking-[.05em] text-ink-4">{title}</h4>
      {children}
    </section>
  );
}
function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-105 font-semibold uppercase tracking-[.05em] text-ink-4">{label}</span>
      {children}
    </div>
  );
}
/** Read-only code or output, as written. */
function CodeBlock({ text, className }: { text: string; className?: string }) {
  return <pre className={cx('max-h-80 overflow-auto whitespace-pre rounded-8 border border-line bg-white px-3 py-2.5 font-mono text-12 leading-relaxed text-ink', className)}>{text}</pre>;
}
const Empty = () => <p className="text-13 text-ink-3">The answer was submitted without any saved content.</p>;

/** Their answer: their program (a project's files each), their choices among the options, or what they wrote. */
function AnswerBody({ q }: { q: MyQuestion }) {
  if (q.type === 'CODE') {
    if (!q.code) return <Empty />;
    const files = projectFiles(q.code);
    const lang = q.language ? (LANGUAGES[q.language as Language]?.label ?? q.language) : null;
    return (
      <div className="flex flex-col gap-2">
        {lang && <span className="self-start rounded-full bg-shell px-2 py-0.5 text-12 font-medium text-ink-2">{lang}</span>}
        {files ? (
          files.map((f, i) => (
            <details key={f.name} open={i === 0} className="group overflow-hidden rounded-8 border border-line bg-subtle">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 font-mono text-12 font-medium text-ink [&::-webkit-details-marker]:hidden">
                <Icon name="chevRight" size={12} className="text-ink-4 transition-transform group-open:rotate-90" />
                {f.name}
              </summary>
              <CodeBlock text={f.content} className="rounded-none border-x-0 border-b-0" />
            </details>
          ))
        ) : (
          <CodeBlock text={q.code} />
        )}
      </div>
    );
  }
  if (q.options.length)
    return (
      <ul className="flex flex-col gap-1.5">
        {q.options.map((o, i) => (
          <li key={i} className={cx('flex items-start gap-2 rounded-8 border px-3 py-2 text-13', o.chosen ? 'border-accent/30 bg-accent-row' : 'border-line bg-subtle')}>
            {o.chosen ? <Icon name="circleCheck" size={16} className="mt-px shrink-0 text-accent" /> : <span aria-hidden="true" className="mt-[2px] h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-ink-5" />}
            <span className="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">{o.text || `Option ${i + 1}`}</span>
            {o.chosen && <span className="shrink-0 text-11 font-semibold text-accent-ink">Your choice</span>}
            {o.right === true && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-11 font-semibold text-ok">
                <Icon name="check" size={11} strokeWidth={2.4} /> Correct
              </span>
            )}
            {o.right === false && o.chosen && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-11 font-semibold text-danger">
                <Icon name="x" size={11} strokeWidth={2.4} /> Wrong
              </span>
            )}
          </li>
        ))}
      </ul>
    );
  if (q.text) return <p className="whitespace-pre-wrap rounded-8 border border-line bg-subtle px-3 py-2.5 text-13 text-ink [overflow-wrap:anywhere]">{q.text}</p>;
  return <Empty />;
}

/** Its test cases: input, expected output and their program's output for each — a hidden one only passed or failed. */
function Tests({ tests }: { tests: NonNullable<MyQuestion['tests']> }) {
  return (
    <Part title={`Test cases — ${tests.passed}/${tests.total} passed`}>
      {tests.cases.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {tests.cases.map((c, i) => {
            const hidden = c.hidden || (c.input === undefined && c.expected === undefined);
            return (
              <details key={i} className="group rounded-8 border border-line bg-subtle">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-12 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                  <Icon name="chevRight" size={12} className="text-ink-4 transition-transform group-open:rotate-90" />
                  Test case {i + 1}
                  {hidden ? ' (hidden)' : ''}
                  <span className={cx('ml-auto inline-flex items-center gap-1 font-medium', c.ok ? 'text-ok' : 'text-danger')}>
                    <Icon name={c.ok ? 'check' : 'x'} size={12} strokeWidth={2.4} />
                    {c.ok ? 'Passed' : 'Failed'}
                  </span>
                </summary>
                {hidden ? (
                  <div className="flex flex-col gap-1 px-3 pb-3 text-12 text-ink-3">
                    <p>Hidden test case — its input and output aren’t shown.</p>
                    {c.error && <p className="text-danger">{c.error}</p>}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 px-3 pb-3">
                    <Labeled label="Input">
                      <CodeBlock text={c.input || '(none)'} />
                    </Labeled>
                    <Labeled label="Expected output">
                      <CodeBlock text={c.expected || '(none)'} />
                    </Labeled>
                    {c.got !== undefined && (
                      <Labeled label="Output">
                        <CodeBlock text={c.got || '(none)'} />
                      </Labeled>
                    )}
                    {c.error && <p className="whitespace-pre-wrap text-12 text-danger">{c.error}</p>}
                  </div>
                )}
              </details>
            );
          })}
        </div>
      )}
    </Part>
  );
}

/** "Question & answer": one question of their try — its marks, their answer, its tests, the teacher's feedback. */
function AnswerDrawer({ q, t, onClose }: { q: MyQuestion; t: Try; onClose: () => void }) {
  const did = answered(q);
  const heading = titleOf(q);
  // The prompt under its name: all of it under a program's title, else what follows its first line.
  const prompt = q.title ? q.prompt.trim() : q.prompt.trim().split('\n').slice(1).join('\n').trim();
  return (
    <Drawer open onClose={onClose} confirmDiscard={false} width={640} title="Question & answer">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        <div className="flex flex-col gap-2">
          <h3 className="text-15 font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{heading}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {q.difficulty && <DifficultyTag d={q.difficulty} />}
            <SubmittedTag on={did} />
          </div>
          {prompt && <p className="max-h-48 overflow-y-auto whitespace-pre-wrap text-13 text-ink-3 [overflow-wrap:anywhere]">{prompt}</p>}
        </div>

        <div className="grid grid-cols-3 divide-x divide-card rounded-10 border border-card bg-white">
          {[
            {
              label: 'Marks',
              value: (
                <>
                  {q.got != null ? num(q.got) : '—'}
                  <span className="text-13 font-normal text-ink-4">/{q.marks}</span>
                </>
              ),
            },
            { label: 'Attempts', value: q.attempts },
            { label: 'Result', value: resultWord(q, t) },
          ].map((s) => (
            <div key={s.label} className="flex flex-col items-center gap-0.5 px-3 py-3 text-center">
              <span className="text-11 font-medium uppercase tracking-[.05em] text-ink-4">{s.label}</span>
              <span className="num text-16 font-semibold leading-snug text-ink">{s.value}</span>
            </div>
          ))}
        </div>

        {did ? (
          <>
            <Part title="Answer">
              <AnswerBody q={q} />
            </Part>
            {q.tests && <Tests tests={q.tests} />}
          </>
        ) : (
          <p className="rounded-8 border border-line bg-subtle px-3 py-3 text-13 text-ink-3">No answer was submitted for this question.</p>
        )}
        {q.feedback && (
          <Part title="Feedback">
            <p className="whitespace-pre-wrap rounded-8 border border-line bg-subtle px-3 py-2.5 text-13 text-ink-2">{q.feedback}</p>
          </Part>
        )}
        {did && (
          <p className="inline-flex items-center gap-1.5 text-12 text-ink-3">
            <Icon name="clock" size={13} /> Submitted {fmt.dayTime(t.submittedAt)}
          </p>
        )}
      </div>
    </Drawer>
  );
}
