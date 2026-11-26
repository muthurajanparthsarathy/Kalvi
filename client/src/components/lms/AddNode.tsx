'use client';

/**
 * Adding one outline item — a module, unit, topic … whatever the course calls its levels: a dialog with its name,
 * description, skills (only what the course's Test configuration ticks) and level. Opened from the grid's and the tree's
 * add buttons and from a cell's ⋮ (Add — right after that item; Add inside — under it).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, Field, Input, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { levelName, NODE_DIFFICULTY, techLabel, type NodeDifficulty } from '@/lib/lms';

/** Chips to tick — several may be on. */
export function ChipField({ label, options, value, onChange, empty }: { label: string; options: Array<{ value: string; label: string }>; value: string[]; onChange: (v: string[]) => void; empty?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">
        {label} <span className="font-normal text-ink-3">· optional</span>
      </span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])} className={cx('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-12 font-medium', on ? 'border-ink bg-ink text-white' : 'border-control text-ink-2 hover:border-control-hover')}>
              {on && <Icon name="check" size={11} strokeWidth={3} />}
              {o.label}
            </button>
          );
        })}
        {!options.length && empty && <span className="text-12 text-ink-4">{empty}</span>}
      </div>
    </div>
  );
}

/** The skills an item may have: what its course's Test configuration ticks (and any it already has). */
export const skillOptions = (languages: string[], have: string[] = []) => [...new Set([...languages, ...have])].map((s) => ({ value: s, label: techLabel(s) }));
export const NO_SKILLS = 'None to pick — tick languages in the course’s Test configuration (Course details) first.';

export type AddAt = {
  /** Under this item (null: the top level). */
  parentId: string | null;
  /** Right after this one of its siblings (null: at the end). */
  after: string | null;
};

export function AddNodeDialog({ course, at, parentTitle, afterTitle, siblings, onAdded, onClose }: { course: { id: string; levelNames: string[]; languages: string[] }; at: AddAt & { level: number }; parentTitle?: string; afterTitle?: string; siblings: string[]; onAdded?: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<NodeDifficulty[]>([]);
  const [err, setErr] = useState<Record<string, string>>({});
  // Added from an item's ⋮: right after it, not at the end — and "Add and another" goes after the one just added.
  const [after, setAfter] = useState({ id: at.after, title: afterTitle, order: siblings });
  const word = levelName(course.levelNames, at.level);
  const save = useMutation({
    mutationFn: async (again: boolean) => {
      if (!title.trim()) throw new ApiError(422, 'VALIDATION_FAILED', `Give the ${word.toLowerCase()} a name`, [{ path: 'title', message: 'Give it a name' }]);
      const r = await api.post<{ id: string }>(`/lms/courses/${course.id}/outline`, { parentId: at.parentId, title: title.trim(), summary: summary.trim() || null, skills, difficulty });
      if (!after.id) return { again, next: null };
      const k = after.order.indexOf(after.id);
      const order = [...after.order];
      order.splice(k < 0 ? order.length : k + 1, 0, r.id);
      if (k >= 0 && k < after.order.length - 1) await api.put(`/lms/courses/${course.id}/outline/order`, { parentId: at.parentId, ids: order });
      return { again, next: { id: r.id, title: title.trim(), order } };
    },
    onSuccess: ({ again, next }) => {
      onAdded?.();
      void qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] });
      toast({ message: `${word} “${title.trim()}” added` });
      if (!again) return onClose();
      if (next) setAfter(next);
      setTitle('');
      setSummary('');
      setErr({});
    },
    onError: (e) => {
      if (e instanceof ApiError) setErr(e.fieldErrors);
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const where = after.title ? `After “${after.title}”${parentTitle ? `, under “${parentTitle}”` : ''}` : parentTitle ? `Under “${parentTitle}”` : `At the top level — ${course.levelNames.join(' → ')}`;
  return (
    <Dialog
      open
      onClose={onClose}
      width={640}
      title={`Add ${word.toLowerCase()}`}
      description={where}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)}>
            Add and another
          </Button>
          <Button variant="primary" loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>
            Add {word.toLowerCase()}
          </Button>
        </>
      }
    >
      <Field label="Name" required error={err.title}>
        {(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), save.mutate(false))} placeholder={`${word} name`} maxLength={200} autoFocus invalid={!!err.title} />}
      </Field>
      <Field label="Description" optional error={err.summary}>
        {(id) => <Textarea id={id} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What it covers" />}
      </Field>
      <ChipField label="Skills" options={skillOptions(course.languages)} value={skills} onChange={setSkills} empty={NO_SKILLS} />
      <ChipField label="Level" options={(Object.keys(NODE_DIFFICULTY) as NodeDifficulty[]).map((d) => ({ value: d, label: NODE_DIFFICULTY[d] }))} value={difficulty} onChange={(v) => setDifficulty(v as NodeDifficulty[])} />
    </Dialog>
  );
}
