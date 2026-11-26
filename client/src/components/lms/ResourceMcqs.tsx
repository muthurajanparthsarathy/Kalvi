'use client';

/**
 * MCQs on a resource (LMS 10-5-2026's "Add MCQ"; server: modules/lms/resourceMcq.ts) — the teacher's side. A question
 * sits at a place: a page or slide (from 1), a second of a video, or after the resource (0). The window opens at one
 * place — the form on the left (the question, its options A–F with the right one marked, an optional explanation; Save
 * and Save & add another), that place's questions on the right to edit or remove — or on all of them (the ⋯ menu's
 * MCQs), grouped by place.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, Input, Textarea, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

export type StaffMcq = { id: string; position: number; question: string; options: string[]; correct: number; explanation: string | null; answered: number; right: number };
type McqList = { staff: true; items: StaffMcq[] };

/** How a resource's places are named: a slide, a page, a moment of a video — or after it. */
export type PlaceKind = 'slide' | 'page' | 'second' | 'after';

const LETTERS = 'ABCDEF';
const MAX_OPTIONS = 6;

export const mcqKey = (courseId: string, resourceId: string) => ['lms', 'resource-mcqs', courseId, resourceId] as const;

/** "1:05" for 65 seconds. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** "Slide 3", "Page 2", "0:45", "After the resource". */
export function placeName(kind: PlaceKind, position: number) {
  if (position === 0 || kind === 'after') return 'After the resource';
  return kind === 'second' ? clock(position) : `${kind === 'slide' ? 'Slide' : 'Page'} ${position}`;
}

/** The resource's MCQs, for its staff (everything, with answer counts). */
export function useStaffMcqs(courseId: string, resourceId: string, on: boolean) {
  return useQuery({ queryKey: mcqKey(courseId, resourceId), queryFn: () => api.get<McqList>(`/lms/courses/${courseId}/resources/${resourceId}/mcqs`), enabled: on });
}

type Draft = { question: string; options: string[]; correct: number | null; explain: boolean; explanation: string };
const EMPTY: Draft = { question: '', options: ['', '', '', ''], correct: null, explain: false, explanation: '' };
const draftOf = (m: StaffMcq): Draft => ({ question: m.question, options: [...m.options, ...Array(Math.max(0, 2 - m.options.length)).fill('')], correct: m.correct, explain: !!m.explanation, explanation: m.explanation ?? '' });

/**
 * The MCQ window. `position` set: that place (the form, and the questions there). Null: every question on the resource,
 * by place — picking one opens its place.
 */
export function ResourceMcqs({ courseId, resourceId, title, kind, position: start, onClose }: { courseId: string; resourceId: string; title: string; kind: PlaceKind; position: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useStaffMcqs(courseId, resourceId, true);
  const [position, setPosition] = useState<number | null>(start);
  const [editing, setEditing] = useState<string | null>(null);
  const [d, setD] = useState<Draft>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [again, setAgain] = useState(false);
  const all = q.data?.items ?? [];
  const here = position == null ? [] : all.filter((m) => m.position === position);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: mcqKey(courseId, resourceId) });
    void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] });
  };
  const fresh = () => (setEditing(null), setD(EMPTY), setErrs({}));
  const open = (m: StaffMcq) => (setPosition(m.position), setEditing(m.id), setD(draftOf(m)), setErrs({}));

  const save = useMutation({
    mutationFn: () => {
      const body = { position, question: d.question, options: d.options, correct: d.correct ?? -1, explanation: d.explain ? d.explanation : null };
      return editing ? api.put(`/lms/courses/${courseId}/resources/${resourceId}/mcqs/${editing}`, body) : api.post(`/lms/courses/${courseId}/resources/${resourceId}/mcqs`, body);
    },
    onSuccess: () => {
      toast({ message: editing ? 'Question updated' : 'Question saved' });
      refresh();
      if (again || !editing) fresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrs(e.fieldErrors);
      else toast({ message: (e as Error).message || 'Save failed', tone: 'error' });
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/lms/courses/${courseId}/resources/${resourceId}/mcqs/${id}`),
    onSuccess: (_, id) => {
      toast({ message: 'Question removed' });
      if (editing === id) fresh();
      refresh();
    },
    onError: () => toast({ message: 'Failed to delete. Please try again.', tone: 'error' }),
  });
  const remove = async (m: StaffMcq) => {
    if (await confirm({ title: 'Remove this question?', body: m.answered ? `${m.answered} student${m.answered === 1 ? ' has' : 's have'} answered it — their answers go too.` : 'It goes from the resource.', action: 'Remove' })) del.mutate(m.id);
  };
  const submit = (more: boolean) => {
    const e: Record<string, string> = {};
    if (!d.question.trim()) e.question = 'Write the question';
    if (d.options.filter((o) => o.trim()).length < 2) e.options = 'Write at least 2 options';
    if (d.correct == null || !d.options[d.correct]?.trim()) e.correct = 'Mark the right answer';
    setErrs(e);
    if (Object.keys(e).length) return;
    setAgain(more);
    save.mutate();
  };
  const setOption = (i: number, v: string) => setD((x) => ({ ...x, options: x.options.map((o, j) => (j === i ? v : o)) }));
  const dropOption = (i: number) => setD((x) => ({ ...x, options: x.options.filter((_, j) => j !== i), correct: x.correct == null ? null : x.correct === i ? null : x.correct > i ? x.correct - 1 : x.correct }));

  // Every question on the resource, by place (the ⋯ menu's MCQs).
  if (position == null) {
    const places = [...new Set(all.map((m) => m.position))].sort((a, b) => a - b);
    return (
      <Dialog open onClose={onClose} confirmDiscard={false} width={640} title={`MCQs · ${title}`} description={`${all.length} question${all.length === 1 ? '' : 's'}`} footer={<Button onClick={onClose}>Close</Button>}>
        {!q.data ? (
          <p className="py-6 text-center text-13 text-ink-3">Loading…</p>
        ) : !all.length ? (
          <p className="rounded-10 border border-dashed border-card px-4 py-8 text-center text-13 text-ink-3">No MCQs yet — open the resource and use + Add MCQ on a {kind === 'second' ? 'moment of the video' : kind === 'after' ? 'resource' : kind}.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {places.map((p) => (
              <section key={p} className="flex flex-col gap-1.5">
                <h3 className="text-12 font-semibold text-ink-3">{placeName(kind, p)}</h3>
                <ul className="flex flex-col divide-y divide-line-soft rounded-10 border border-card bg-white">
                  {all
                    .filter((m) => m.position === p)
                    .map((m) => (
                      <McqRow key={m.id} m={m} onOpen={() => open(m)} onRemove={() => void remove(m)} />
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Dialog>
    );
  }

  const place = placeName(kind, position);
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={980}
      title={
        <span className="flex items-center gap-2">
          MCQ <Icon name="chevRight" size={13} className="text-ink-4" /> {place}
          <span className="rounded-full bg-shell px-2 text-11 font-semibold text-ink-3">
            {here.length} question{here.length === 1 ? '' : 's'}
          </span>
        </span>
      }
      description={title}
      footer={
        <>
          <span className={cx('mr-auto text-12', save.isPending ? 'text-ink-3' : 'text-ink-4')}>{save.isPending ? 'Saving…' : editing ? 'Editing a saved question' : 'New question'}</span>
          <Button onClick={onClose}>Close</Button>
          {!editing && (
            <Button loading={save.isPending && again} onClick={() => submit(true)}>
              Save & add another
            </Button>
          )}
          <Button variant="primary" loading={save.isPending && !again} onClick={() => submit(false)}>
            {editing ? 'Update question' : 'Save question'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_280px] gap-5 max-[800px]:grid-cols-1">
        {/* The question. */}
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-13 font-medium text-ink">Question</span>
            <Textarea value={d.question} onChange={(e) => setD((x) => ({ ...x, question: e.target.value }))} rows={3} maxLength={2000} placeholder="Type your question here…" invalid={!!errs.question} />
            {errs.question && <span className="text-12 text-danger">{errs.question}</span>}
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="flex items-center justify-between text-13 font-medium text-ink">
              Options
              <span className="text-12 font-normal text-ink-3">Tick the right answer</span>
            </span>
            <ul className="flex flex-col gap-2">
              {d.options.map((o, i) => {
                const right = d.correct === i;
                return (
                  <li key={i} className={cx('flex items-center gap-2 rounded-10 border px-2 py-1.5', right ? 'border-accent bg-accent-row' : 'border-card')}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={right}
                      aria-label={`Option ${LETTERS[i]} is the right answer`}
                      title={right ? 'The right answer' : 'Mark as the right answer'}
                      onClick={() => setD((x) => ({ ...x, correct: i }))}
                      className={cx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.5px] text-11 font-semibold', right ? 'border-accent bg-accent text-white' : 'border-check text-ink-3 hover:border-accent')}
                    >
                      {right ? <Icon name="check" size={12} strokeWidth={2.6} /> : LETTERS[i]}
                    </button>
                    <Input value={o} onChange={(e) => setOption(i, e.target.value)} maxLength={500} placeholder={`Option ${LETTERS[i]}`} className="h-8 min-w-0 flex-1 border-none bg-transparent shadow-none" />
                    {right && <span className="shrink-0 text-11 font-semibold text-accent-ink">Right answer</span>}
                    {d.options.length > 2 && (
                      <button type="button" aria-label={`Remove option ${LETTERS[i]}`} onClick={() => dropOption(i)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-7 text-ink-4 hover:bg-shell hover:text-ink">
                        <Icon name="x" size={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {(errs.options || errs.correct) && <span className="text-12 text-danger">{errs.options ?? errs.correct}</span>}
            {d.options.length < MAX_OPTIONS && (
              <button type="button" onClick={() => setD((x) => ({ ...x, options: [...x.options, ''] }))} className="inline-flex items-center gap-1.5 self-start text-12 font-medium text-accent hover:underline">
                <Icon name="plus" size={12} /> Add option
              </button>
            )}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-13 text-ink-2">
            <input type="checkbox" className="h-4 w-4 accent-[#1D5D52]" checked={d.explain} onChange={(e) => setD((x) => ({ ...x, explain: e.target.checked }))} />
            Add explanation
          </label>
          {d.explain && <Textarea value={d.explanation} onChange={(e) => setD((x) => ({ ...x, explanation: e.target.value }))} rows={2} maxLength={2000} placeholder="Explain the correct answer…" />}
        </div>

        {/* That place's questions. */}
        <aside className="flex min-h-0 flex-col gap-2 rounded-12 border border-card bg-subtle p-3">
          <span className="text-12 font-semibold text-ink-3">Questions on {place.toLowerCase().startsWith('after') ? 'this resource (after it)' : place}</span>
          <button type="button" onClick={fresh} className={cx('flex items-center gap-2 rounded-8 border px-2.5 py-2 text-left text-13 font-medium', !editing ? 'border-accent bg-white text-accent-ink' : 'border-card bg-white text-ink-2 hover:border-check')}>
            <Icon name="plus" size={13} /> Add new question
          </button>
          {!q.data ? (
            <p className="py-4 text-center text-12 text-ink-3">Loading…</p>
          ) : !here.length ? (
            <p className="px-1 py-4 text-center text-12 text-ink-3">No questions yet — save one to see it here.</p>
          ) : (
            <ul className="flex max-h-[420px] flex-col gap-1.5 overflow-y-auto">
              {here.map((m, i) => (
                <li key={m.id} className={cx('group flex items-start gap-2 rounded-8 border bg-white px-2.5 py-2', editing === m.id ? 'border-accent' : 'border-card')}>
                  <button type="button" onClick={() => open(m)} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                    <span className="line-clamp-2 text-13 font-medium text-ink">
                      {i + 1}. {m.question}
                    </span>
                    <span className="truncate text-12 text-accent-ink">
                      <Icon name="check" size={11} className="mr-1 inline" />
                      {m.options[m.correct]}
                    </span>
                  </button>
                  <button type="button" aria-label="Remove question" title="Remove" onClick={() => void remove(m)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-7 text-ink-4 hover:bg-danger-wash hover:text-danger">
                    <Icon name="trash" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </Dialog>
  );
}

function McqRow({ m, onOpen, onRemove }: { m: StaffMcq; onOpen: () => void; onRemove: () => void }) {
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="text-13 font-medium text-ink hover:underline">{m.question}</span>
        <span className="truncate text-12 text-accent-ink">
          <Icon name="check" size={11} className="mr-1 inline" />
          {m.options[m.correct]}
        </span>
        {m.answered > 0 && (
          <span className="text-12 text-ink-3">
            {m.right} of {m.answered} answered right
          </span>
        )}
      </button>
      <button type="button" aria-label="Remove question" title="Remove" onClick={onRemove} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-7 text-ink-4 hover:bg-danger-wash hover:text-danger">
        <Icon name="trash" size={13} />
      </button>
    </li>
  );
}
