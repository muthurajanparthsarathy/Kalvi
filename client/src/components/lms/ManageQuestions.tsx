'use client';

/**
 * Manage questions — an exercise's questions as a table: search them, filter by source and difficulty, put them in
 * order, edit or remove one, and tick several to remove them together. Add Question first asks which difficulty and
 * which source (Add Questions), then opens the question form; Save & Continue there writes one and opens the next.
 *
 * How many questions the exercise still wants comes from its plan (lms/plan.ts): a level-based part wants so many
 * Easy, Medium and Hard, a general one just a number.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Button, Dialog, EmptyState, Menu, MenuItem, Notice, SearchInput, Select, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { LANGUAGES } from '@/lib/coderun';
import { cx } from '@/lib/format';
import { openMock, useMockEdits } from '@/lib/exam';
import { Icon, type IconName } from '@/lib/icons';
import { CONTENT, DIFFICULTY, PART, partOf, partsOf, QTYPE, type ActivityDetail, type CourseDetail, type Difficulty, type Question } from '@/lib/lms';
import { plainText } from '@/lib/richText';
import { ActivityForm } from './ExerciseForm';
import { QuestionsPreview } from './QuestionsPreview';
import { QuestionDialog } from './QuestionForm';
import { DOC_ACCEPT } from '@/lib/questionDoc';
import { DocumentQuestionsDialog, QuestionBankDialog, type Source } from './QuestionSources';

const DIFFS: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const DIFF_TONE: Record<Difficulty, string> = {
  EASY: 'bg-accent-row text-accent-ink',
  MEDIUM: 'bg-warn-wash text-warn-text',
  HARD: 'bg-danger-wash text-danger',
};

/** What the plan still wants, in all and by difficulty. A part with no level split only counts towards the total. */
function slotsOf(d: ActivityDetail) {
  const a = d.activity;
  const byLevel = Object.fromEntries(DIFFS.map((x) => [x, { configured: 0, added: 0, marks: null as number | null }])) as Record<Difficulty, { configured: number; added: number; marks: number | null }>;
  let configured = 0;
  let levelled = false;
  for (const part of partsOf(a.content)) {
    const p = a.plan[part];
    if (!p) continue;
    const mine = d.questions.filter((q) => partOf(a.content, q.type) === part);
    if (part !== 'quiz' && p.strategy === 'LEVEL') {
      levelled = true;
      for (const x of DIFFS) {
        const c = p.levels?.[x].count ?? 0;
        configured += c;
        byLevel[x].configured += c;
        byLevel[x].added += mine.filter((q) => q.difficulty === x).length;
        byLevel[x].marks = p.levels?.[x].marks ?? null;
      }
    } else configured += p.questions;
  }
  const added = d.questions.length;
  return { configured, added, remaining: Math.max(0, configured - added), byLevel, levelled };
}

// ───────────── Add Questions — difficulty and source ─────────────

type SourceKey = 'manual' | 'ai' | 'platform';
const SOURCES: Array<{ key: SourceKey; label: string; icon: IconName; note: string; off?: boolean }> = [
  { key: 'manual', label: 'Manual', icon: 'edit', note: 'Write it yourself' },
  { key: 'ai', label: 'AI Automation', icon: 'sparkle', note: 'Off for this course', off: true },
  { key: 'platform', label: 'Other Platform', icon: 'globe', note: 'No platform connected', off: true },
];

function AddQuestionsDialog({
  d,
  onClose,
  onStart,
  onBank,
  onDocument,
}: {
  d: ActivityDetail;
  onClose: () => void;
  onStart: (difficulty: Difficulty | null) => void;
  /** Manual, from the question bank: the side picked on the dropdown, then filled into the form. */
  onBank: (difficulty: Difficulty | null, source: Source) => void;
  /** Manual, from a document: its questions read, picked, then filled into the form. */
  onDocument: (difficulty: Difficulty | null, file: File) => void;
}) {
  const s = slotsOf(d);
  const [level, setLevel] = useState<Difficulty | null>(() => DIFFS.find((x) => s.byLevel[x].configured > s.byLevel[x].added) ?? null);
  const [source, setSource] = useState<SourceKey>('manual');
  const left = level ? Math.max(0, s.byLevel[level].configured - s.byLevel[level].added) : s.remaining;
  const ready = (!s.levelled || !!level) && source === 'manual' && left > 0;
  // A document's questions each fill their own level, so it's open while any level has room.
  const docRoom = s.levelled ? s.remaining > 0 : left > 0;
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title="Add Questions"
      description="Choose difficulty and source"
      confirmDiscard={false}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" iconRight="chevRight" disabled={!ready} onClick={() => onStart(level)}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-3 rounded-10 border border-card bg-subtle px-3.5 py-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-9 bg-accent-wash text-accent">
          <Icon name={d.activity.content === 'PROGRAM' ? 'squareCode' : 'quiz'} size={18} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-105 font-semibold uppercase tracking-[.07em] text-ink-4">Adding to</span>
          <span className="truncate text-14 font-semibold text-ink">{d.activity.title}</span>
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {[
          { label: 'Configured', value: s.configured },
          { label: 'Added', value: s.added },
          { label: 'Remaining', value: s.remaining },
        ].map((x) => (
          <div key={x.label} className="rounded-10 border border-card bg-subtle px-3 py-2.5">
            <div className="text-12 text-ink-3">{x.label}</div>
            <div className="num text-22 font-semibold text-ink">{x.value}</div>
          </div>
        ))}
      </div>

      {s.levelled && (
        <div className="flex flex-col gap-2">
          <span className="text-13 font-semibold text-ink">Choose difficulty</span>
          <div className="grid grid-cols-3 gap-2.5 max-[640px]:grid-cols-1">
            {DIFFS.map((x) => {
              const b = s.byLevel[x];
              const none = b.configured === 0;
              const done = !none && b.added >= b.configured;
              const on = level === x;
              return (
                <button
                  key={x}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={none || done}
                  onClick={() => setLevel(x)}
                  className={cx(
                    'flex flex-col gap-1 rounded-10 border px-3 py-2.5 text-left transition-colors',
                    none || done ? 'cursor-not-allowed border-line-soft bg-subtle' : on ? 'border-accent bg-accent-row shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'border-control bg-white hover:border-check',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className={cx('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', on ? 'border-accent' : 'border-check')}>
                      {on && <span className="h-2 w-2 rounded-full bg-accent" />}
                    </span>
                    <span className={cx('text-13 font-semibold', none || done ? 'text-ink-4' : 'text-ink')}>{DIFFICULTY[x]}</span>
                  </span>
                  <span className="num text-11 text-ink-3">
                    {b.added} / {b.configured} added · {Math.max(0, b.configured - b.added)} left
                  </span>
                  {b.marks ? <span className="num text-11 text-ink-4">{b.marks} marks per question</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-13 font-semibold text-ink">Choose source</span>
          <span className="num ml-auto rounded-full bg-shell px-2.5 py-0.5 text-11 text-ink-2">
            {left} question {left === 1 ? 'slot' : 'slots'} available
          </span>
        </div>
        <p className="text-12 text-ink-3">How this question gets written{s.levelled && level ? ` at ${DIFFICULTY[level].toLowerCase()} difficulty` : ''}.</p>
        <div className="grid grid-cols-3 gap-2.5 max-[640px]:grid-cols-1">
          {SOURCES.map((x) => {
            const on = source === x.key;
            return (
              <button
                key={x.key}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={x.off}
                onClick={() => setSource(x.key)}
                className={cx(
                  'flex items-center gap-2.5 rounded-10 border px-3 py-2.5 text-left transition-colors',
                  x.off ? 'cursor-not-allowed border-line-soft bg-subtle' : on ? 'border-accent bg-accent-row shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'border-control bg-white hover:border-check',
                )}
              >
                <span className={cx('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', on && !x.off ? 'border-accent' : 'border-check')}>
                  {on && !x.off && <span className="h-2 w-2 rounded-full bg-accent" />}
                </span>
                <Icon name={x.icon} size={15} className={cx('shrink-0', x.off ? 'text-ink-5' : on ? 'text-accent' : 'text-ink-4')} />
                <span className="flex min-w-0 flex-col">
                  <span className={cx('text-13 font-medium', x.off ? 'text-ink-4' : 'text-ink')}>{x.label}</span>
                  <span className="truncate text-11 text-ink-4">{x.note}</span>
                </span>
              </button>
            );
          })}
        </div>
        {/* Manual: write one (Continue), or bring them in — read from a document, or picked from the question bank. */}
        {source === 'manual' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input
              ref={fileRef}
              type="file"
              hidden
              accept={DOC_ACCEPT}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) onDocument(level, f);
              }}
            />
            <Button icon="upload" disabled={!docRoom} onClick={() => fileRef.current?.click()}>
              Upload via document
            </Button>
            {/* The two places questions come from, picked before the picker opens (it can still switch inside). */}
            <Menu
              trigger={({ toggle }) => (
                <Button icon="layers" iconRight="chevDown" disabled={!((!s.levelled || !!level) && left > 0)} onClick={toggle}>
                  Question bank
                </Button>
              )}
            >
              {(close) => (
                <div className="flex w-[190px] flex-col p-1">
                  {/* No hints: MenuItem puts a hint beside the label and the label loses the room. */}
                  <MenuItem icon="layers" onClick={() => (close(), onBank(level, 'college'))}>
                    College bank
                  </MenuItem>
                  <MenuItem icon="file" onClick={() => (close(), onBank(level, 'course'))}>
                    This course
                  </MenuItem>
                </div>
              )}
            </Menu>
          </div>
        )}
      </div>

      {left === 0 && <Notice tone="warn">Every question the plan asks for is written. Raise the counts in Settings → Question configuration to add more.</Notice>}
    </Dialog>
  );
}

// ───────────── The table ─────────────

export function ManageQuestions({ d, onRefresh, onEditExercise }: { d: ActivityDetail; onRefresh?: () => void; /** Opens the exercise's own settings — the Preview panel offers it. */ onEditExercise?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const a = d.activity;
  const all = d.questions;
  const can = d.can.editActivities;

  const [q, setQ] = useState('');
  const [source, setSource] = useState('all');
  const [level, setLevel] = useState('all');
  const [ticked, setTicked] = useState<string[]>([]);
  const [chooser, setChooser] = useState(false);
  // Brought in — from the question bank, or read from a document — and waiting to fill the form, one after another.
  /**
   * Questions brought in together (question bank, or read from a document): all of them are kept here and stepped
   * through, then written in one go by Save & finish. Writing one by hand has no batch — it saves as it always did.
   */
  const [batch, setBatch] = useState<{ drafts: Question[]; at: number } | null>(null);
  const [bankFor, setBankFor] = useState<{ level: Difficulty | null; source: Source } | null>(null);
  const [docFor, setDocFor] = useState<{ level: Difficulty | null; file: File } | null>(null);
  // `nonce` remounts the form, so Save & Continue opens a blank one for the next question.
  // `justSaved`: the question that completed the plan, still being shown — it is swapped in as soon as the list
  // comes back with it, so the form turns from "new" into editing that question without closing.
  const [writing, setWriting] = useState<{ question: Question | null; difficulty: Difficulty | null; nonce: number; justSaved?: string } | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['lms', 'activity', a.id] });
    void qc.invalidateQueries({ queryKey: ['lms'] });
    onRefresh?.();
  };
  const del = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => api.del(`/lms/activities/${a.id}/questions/${id}`))),
    onSuccess: (_r, ids) => (toast({ message: ids.length === 1 ? 'Question removed' : `${ids.length} questions removed` }), setTicked([]), refresh()),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const order = useMutation({
    mutationFn: (ids: string[]) => api.put(`/lms/activities/${a.id}/questions/order`, { ids }),
    onSuccess: refresh,
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });

  const found = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((x) => {
      if (level !== 'all' && x.difficulty !== level) return false;
      if (source !== 'all' && source !== 'manual') return false;
      if (!needle) return true;
      return [x.prompt, QTYPE[x.type].label, x.difficulty ? DIFFICULTY[x.difficulty] : '', x.explanation ?? '', ...x.options.map((o) => o.text)].join(' ').toLowerCase().includes(needle);
    });
  }, [all, q, level, source]);
  const filtered = q.trim() !== '' || level !== 'all' || source !== 'all';

  const move = (id: string, by: -1 | 1) => {
    const ids = all.map((x) => x.id);
    const i = ids.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    order.mutate(ids);
  };
  const s = slotsOf(d);
  /** Every question the plan asks for is written: nothing more can be added until the plan changes. */
  const full = s.configured > 0 && s.remaining === 0;
  /** Room for more: at a level, on a plan by difficulty — else in all. */
  const roomAt = (level: Difficulty | null) => (s.levelled && level ? Math.max(0, s.byLevel[level].configured - s.byLevel[level].added) : s.remaining);
  /** Questions brought in are looked over one after another, then written together by Save & finish. */
  const fill = (drafts: Question[], level: Difficulty | null) => {
    if (!drafts.length) return;
    setBatch({ drafts, at: 0 });
    setWriting({ question: null, difficulty: level, nonce: Date.now() });
  };
  /** Mock: every question read back, one at a time — in a window of its own, as Preview sits the exercise in one. */
  const openMockAt = (questionId?: string) => openMock(a.id, Math.max(0, questionId ? all.findIndex((x) => x.id === questionId) : 0));
  // Edit this question, pressed in the Mock window: it closes, and the question opens in the form here.
  useMockEdits(a.id, (questionId) => {
    const q = all.find((x) => x.id === questionId);
    if (q) setWriting({ question: q, difficulty: null, nonce: Date.now() });
  });
  const [previewing, setPreviewing] = useState(false);
  // Edit exercise opens the exercise's own settings here, over whatever is on screen — the same wizard its page
  // shows. The course is what that form is built from; it is only asked for once the button is pressed.
  const [editing, setEditing] = useState(false);
  const course = useQuery({ queryKey: ['lms', 'course', a.courseId], queryFn: () => api.get<CourseDetail>(`/lms/courses/${a.courseId}`), enabled: editing });
  const editExercise = onEditExercise ?? (() => setEditing(true));

  return (
    <div className="flex flex-col gap-3">
      {/* Which exercise these belong to, and the way in. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-10 border border-card bg-white px-3.5 py-2.5">
        <span className="text-12 text-ink-3">
          Id: <strong className="num font-semibold text-ink">{a.code ?? '—'}</strong>
        </span>
        <span className="min-w-0 text-12 text-ink-3">
          Exercise name: <strong className="font-semibold text-ink">{a.title}</strong>
        </span>
        <span className="text-12 text-ink-3">
          Exercise type: <strong className="font-semibold text-ink">{CONTENT[a.content].label}</strong>
        </span>
        <span className="num text-12 text-ink-3">
          Added: <strong className="font-semibold text-ink">{s.added}</strong> of {s.configured || '—'}
        </span>
        {full && <span className="shrink-0 rounded-full bg-warn-wash px-2 py-0.5 text-11 font-medium text-warn-text">Plan complete</span>}
        <div className="ml-auto flex items-center gap-2">
          <Button size="icon" variant="ghost" aria-label="Refresh" title="Load them again" onClick={refresh}>
            <Icon name="rotate" size={14} />
          </Button>
          <Button icon="eye" disabled={!all.length} title={all.length ? 'Look over every question written so far' : 'Write a question first'} onClick={() => setPreviewing(true)}>
            Preview
          </Button>
          <Button icon="eye" disabled={!all.length} title={all.length ? 'Read every question back, one at a time' : 'Write a question first'} onClick={() => openMockAt()}>
            Mock
          </Button>
          {can && (
            <Button
              variant="primary"
              icon="plus"
              disabled={full}
              title={full ? `All ${s.configured} planned questions are written — raise the counts in Settings → Question configuration` : undefined}
              onClick={() => setChooser(true)}
            >
              Add Question
            </Button>
          )}
        </div>
      </div>

      {/* Search and filters — once there are questions to search. */}
      {all.length > 0 && (
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Search questions…" label="Search questions" className="h-9 min-w-[260px] flex-1" />
        <label className="flex items-center gap-2 text-12 text-ink-3">
          Source:
          <Select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className="h-9 w-[132px]">
            <option value="all">All</option>
            <option value="manual">Manual</option>
          </Select>
        </label>
        <label className="flex items-center gap-2 text-12 text-ink-3">
          Difficulty:
          <Select aria-label="Difficulty" value={level} onChange={(e) => setLevel(e.target.value)} className="h-9 w-[132px]">
            <option value="all">All</option>
            {DIFFS.map((x) => (
              <option key={x} value={x}>
                {DIFFICULTY[x]}
              </option>
            ))}
          </Select>
        </label>
      </div>
      )}

      {ticked.length > 0 && can && (
        <div className="flex items-center gap-3 rounded-9 border border-accent-soft bg-accent-row px-3 py-2">
          <span className="num text-12 font-medium text-accent-ink">{ticked.length} selected</span>
          <Button
            size="sm"
            icon="trash"
            loading={del.isPending}
            onClick={async () =>
              (await confirm({ title: `Remove ${ticked.length} question${ticked.length === 1 ? '' : 's'}?`, body: 'Marks of work already handed in are worked out again.', action: 'Remove' })) && del.mutate(ticked)
            }
          >
            Remove
          </Button>
          <button type="button" onClick={() => setTicked([])} className="text-12 text-ink-3 hover:underline">
            Clear
          </button>
        </div>
      )}

      {all.length === 0 ? (
        <EmptyState compact title="No questions yet" actions={can ? <Button variant="primary" icon="plus" disabled={full} onClick={() => setChooser(true)}>Add Question</Button> : undefined}>
          {a.kind === 'ASSESSMENT' ? 'An assessment needs questions — choices are marked automatically.' : 'Add exercises, or leave it to a written answer / file.'}
        </EmptyState>
      ) : found.length === 0 ? (
        <EmptyState compact title="Nothing matches">Try other words, or set the filters back to All.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-10 border border-card bg-white">
          <table className="w-full min-w-[820px] text-13">
            <thead>
              <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                {can && (
                  <th scope="col" className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select every question shown"
                      className="h-4 w-4 accent-[#1d5d52]"
                      checked={found.length > 0 && found.every((x) => ticked.includes(x.id))}
                      onChange={(e) => setTicked(e.target.checked ? found.map((x) => x.id) : [])}
                    />
                  </th>
                )}
                <th scope="col" className="w-12 px-3 py-2.5 font-medium">
                  #
                </th>
                {can && (
                  <th scope="col" className="w-20 px-3 py-2.5 font-medium">
                    Order
                  </th>
                )}
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Question
                </th>
                <th scope="col" className="w-28 px-3 py-2.5 font-medium">
                  Source
                </th>
                <th scope="col" className="w-28 px-3 py-2.5 font-medium">
                  Difficulty
                </th>
                <th scope="col" className="w-20 px-3 py-2.5 text-right font-medium">
                  Marks
                </th>
                {can && (
                  <th scope="col" className="w-16 px-3 py-2.5 text-right font-medium">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {found.map((x) => {
                const i = all.findIndex((y) => y.id === x.id);
                const on = ticked.includes(x.id);
                return (
                  <tr key={x.id} className={cx('border-b border-line-soft last:border-0', on && 'bg-accent-sel')}>
                    {can && (
                      <td className="px-3 py-2.5 align-top">
                        <input
                          type="checkbox"
                          aria-label={`Select question ${i + 1}`}
                          className="h-4 w-4 accent-[#1d5d52]"
                          checked={on}
                          onChange={(e) => setTicked((t) => (e.target.checked ? [...t, x.id] : t.filter((y) => y !== x.id)))}
                        />
                      </td>
                    )}
                    <td className="num px-3 py-2.5 align-top font-semibold text-ink-2">{i + 1}</td>
                    {can && (
                      <td className="px-3 py-2 align-top">
                        <div className="flex items-center gap-0.5">
                          <Button size="icon" variant="ghost" aria-label={`Move question ${i + 1} up`} disabled={i === 0 || filtered} onClick={() => move(x.id, -1)}>
                            <Icon d="m6 15 6-6 6 6" size={13} />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label={`Move question ${i + 1} down`} disabled={i === all.length - 1 || filtered} onClick={() => move(x.id, 1)}>
                            <Icon name="chevDown" size={13} />
                          </Button>
                        </div>
                      </td>
                    )}
                    <td className="px-3 py-2.5 align-top">
                      <p className="line-clamp-1 font-medium text-ink">{plainText(x.prompt).trim() || 'Untitled question'}</p>
                      <p className="line-clamp-1 text-115 text-ink-4">
                        {QTYPE[x.type].label}
                        {x.type === 'CODE' && x.config ? ` · ${LANGUAGES[x.config.language]?.label ?? x.config.language} · ${x.config.tests.length} test case${x.config.tests.length === 1 ? '' : 's'}` : ''}
                        {x.required ? ' · required' : ''}
                        {` · ${PART[partOf(a.content, x.type)].label}`}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span className="rounded-5 bg-shell px-2 py-0.5 text-105 font-semibold uppercase tracking-[.04em] text-ink-2">Manual</span>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      {x.difficulty ? (
                        <span className={cx('rounded-5 px-2 py-0.5 text-105 font-semibold uppercase tracking-[.04em]', DIFF_TONE[x.difficulty])}>{DIFFICULTY[x.difficulty]}</span>
                      ) : (
                        <span className="text-115 text-ink-4">—</span>
                      )}
                    </td>
                    <td className="num px-3 py-2.5 text-right align-top text-ink-2">{a.graded ? x.marks : '—'}</td>
                    {can && (
                      <td className="px-3 py-2 text-right align-top">
                        <Menu
                          align="right"
                          trigger={({ toggle }) => (
                            <Button size="icon" variant="ghost" aria-label={`More for question ${i + 1}`} onClick={toggle}>
                              <Icon name="dots" size={14} />
                            </Button>
                          )}
                        >
                          {(close) => (
                            <div className="flex flex-col p-1">
                              <MenuItem icon="edit" onClick={() => (close(), setWriting({ question: x, difficulty: null, nonce: Date.now() }))}>
                                Edit
                              </MenuItem>
                              <MenuItem
                                icon="trash"
                                danger
                                onClick={async () =>
                                  (close(), (await confirm({ title: `Remove question ${i + 1}?`, body: 'Marks of work already handed in are worked out again.', action: 'Remove' })) && del.mutate([x.id]))
                                }
                              >
                                Remove
                              </MenuItem>
                            </div>
                          )}
                        </Menu>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="num flex items-center justify-between border-t border-line-soft px-3.5 py-2.5 text-12 text-ink-3">
            <span>
              Showing {found.length === 0 ? 0 : 1} – {found.length} of {all.length} question{all.length === 1 ? '' : 's'}
            </span>
            {a.graded && <span>Total {a.total} marks</span>}
          </div>
        </div>
      )}
      {filtered && all.length > 0 && <p className="text-115 text-ink-4">Questions can only be put in order with the search and filters cleared.</p>}

      {editing && course.data && (
        // Its own layer, above the question form underneath — which is left open, so closing this comes back to it.
        <div className="relative z-[90]">
          <ActivityForm
            detail={course.data}
            phase={a.phase}
            activity={a}
            questions={d.questions}
            onPreview={() => setPreviewing(true)}
            onClose={() => (setEditing(false), onRefresh?.())}
          />
        </div>
      )}
      {previewing && (
        <QuestionsPreview
          d={d}
          planned={s.configured}
          onEdit={(x) => (setPreviewing(false), setWriting({ question: x, difficulty: null, nonce: Date.now() }))}
          onRemove={async (x) =>
            (await confirm({ title: `Remove “${x.config?.title || 'this question'}”?`, body: 'Marks of work already handed in are worked out again.', action: 'Remove' })) && del.mutate([x.id])
          }
          onClose={() => setPreviewing(false)}
        />
      )}
      {chooser && (
        <AddQuestionsDialog
          d={d}
          onClose={() => setChooser(false)}
          onStart={(difficulty) => (setChooser(false), setBatch(null), setWriting({ question: null, difficulty, nonce: Date.now() }))}
          onBank={(level, source) => (setChooser(false), setBankFor({ level, source }))}
          onDocument={(level, file) => (setChooser(false), setDocFor({ level, file }))}
        />
      )}
      {bankFor && (
        <QuestionBankDialog
          a={a}
          level={s.levelled ? bankFor.level : null}
          limit={roomAt(bankFor.level)}
          start={bankFor.source}
          onPick={(drafts) => (setBankFor(null), fill(drafts, bankFor.level))}
          onClose={() => setBankFor(null)}
        />
      )}
      {docFor && (
        <DocumentQuestionsDialog
          a={a}
          file={docFor.file}
          level={s.levelled ? docFor.level : null}
          room={(x) => roomAt(x)}
          onPick={(drafts) => (setDocFor(null), fill(drafts, docFor.level))}
          onClose={() => setDocFor(null)}
        />
      )}
      {writing &&
        (() => {
          // The written question the form is on, if any — picked with Back, or the one just saved.
          const shown = writing.question ?? (writing.justSaved ? (all.find((x) => x.id === writing.justSaved) ?? null) : null);
          // The batch is on screen only when no written question has taken the form over; otherwise it waits.
          const showBatch = !!batch && !shown;
          return (
            <QuestionDialog
              // A batch remounts the form on each step, so every draft opens with its own fields.
              key={`${writing.nonce}:${showBatch ? `batch-${batch!.at}` : (shown?.id ?? 'new')}`}
              a={a}
              questions={all}
              // A question already written, stepped back to, takes over the form — the batch waits where it was.
              question={shown}
              // The one of the batch being looked at — filled in, written only at the end.
              draft={showBatch ? (batch!.drafts[batch!.at] ?? null) : null}
              batchWaiting={!showBatch && batch ? batch.drafts.length : undefined}
              onSavedLast={showBatch ? undefined : (id) => setWriting((w) => (w ? { ...w, question: null, justSaved: id, nonce: Date.now() } : w))}
              difficulty={writing.difficulty ?? undefined}
              {...(showBatch
                ? {
                    batch: {
                      drafts: batch!.drafts,
                      index: batch!.at,
                      // Stepping on keeps how the one being left now looks — nothing is written.
                      onGo: (to: number, current: Question) =>
                        setBatch({ drafts: batch!.drafts.map((d, i) => (i === batch!.at ? current : d)), at: Math.max(0, Math.min(to, batch!.drafts.length - 1)) }),
                      // Left out: it goes from the batch, never written. The last one out closes the form.
                      onRemove: () => {
                        const drafts = batch!.drafts.filter((_, i) => i !== batch!.at);
                        if (!drafts.length) return setBatch(null), setWriting(null);
                        setBatch({ drafts, at: Math.min(batch!.at, drafts.length - 1) });
                      },
                      // Written: that many are the exercise's own now, so they leave the batch. Whatever is left was
                      // refused — the form stays open on the first of them to be put right and tried again.
                      onWritten: (count: number, drafts: Question[]) => {
                        const left = drafts.slice(count);
                        if (left.length) return setBatch({ drafts: left, at: 0 });
                        setBatch(null);
                        onRefresh?.();
                        // One flow: the form stays open on a blank question so more can be typed or brought in. Only a
                        // plan with no room left closes it.
                        const nowFull = s.configured > 0 && s.added + count >= s.configured;
                        setWriting((w) => (nowFull || !w ? null : { question: null, difficulty: w.difficulty, nonce: Date.now() }));
                      },
                    },
                  }
                : {
                    // Saved: write the next one (a blank form, as ever).
                    onContinue: () => setWriting((w) => (w ? { question: null, difficulty: w.difficulty, nonce: Date.now() } : null)),
                  })}
              onBringIn={(how, file) => {
                const level = writing.difficulty ?? null;
                if (how === 'document') {
                  if (file) setDocFor({ level, file });
                  return;
                }
                setBankFor({ level, source: how === 'course' ? 'course' : 'college' });
              }}
              onMock={() => openMockAt(writing.question?.id)}
              onPreview={() => setPreviewing(true)}
              onEditExercise={editExercise}
              {...(() => {
                // Where the form sits in the list — a new question sits after the last written one.
                const i = writing.question ? all.findIndex((x) => x.id === writing.question!.id) : all.length;
                const go = (n: number) => setWriting({ question: all[n]!, difficulty: null, nonce: Date.now() });
                // Past the last written one there is still the one being written next, while the plan has room —
                // so Back from a new question and Next again returns to it rather than dead-ending.
                const onward =
                  i >= 0 && i === all.length - 1 && (batch || !full) ? () => setWriting({ question: null, difficulty: all[i]?.difficulty ?? null, nonce: Date.now() }) : undefined;
                return {
                  onPrevQuestion: i > 0 ? () => go(i - 1) : undefined,
                  onNextQuestion: i >= 0 && i < all.length - 1 ? () => go(i + 1) : onward,
                };
              })()}
              onNext={(fromId) => {
                // Update & Continue keeps going: the question after this one, or — when this was the last and the plan
                // still has room — a blank one at the same difficulty. Only a full plan closes the form.
                const from = all.find((x) => x.id === fromId);
                const next = all[all.findIndex((x) => x.id === fromId) + 1];
                if (next) return setWriting({ question: next, difficulty: null, nonce: Date.now() });
                if (!full) return setWriting({ question: null, difficulty: from?.difficulty ?? null, nonce: Date.now() });
                setWriting(null);
              }}
              onClose={() => (setBatch(null), setWriting(null))}
            />
          );
        })()}
    </div>
  );
}
