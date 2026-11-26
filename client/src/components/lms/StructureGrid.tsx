'use client';

/**
 * Copying another course's outline in (its titles, descriptions and planning — not its resources or work). The grid
 * itself is StructureEditor.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, SearchInput, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { type CourseCard, type CourseDetail } from '@/lib/lms';

/** Another course's outline, copied in after this one's own items. */
export function CopyOutline({ detail, onClose }: { detail: CourseDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['lms', 'courses', 'copy-from'], queryFn: () => api.get<{ items: CourseCard[] }>('/lms/courses', { status: 'ALL' }) });
  const items = (list.data?.items ?? []).filter((c) => c.id !== detail.course.id && c.outline > 0 && (!q.trim() || `${c.code} ${c.title}`.toLowerCase().includes(q.trim().toLowerCase())));
  const copy = useMutation({
    mutationFn: () => api.post<{ added: number }>(`/lms/courses/${detail.course.id}/outline/copy`, { fromId: pick }),
    onSuccess: (r) => {
      toast({ message: `Copied ${r.added} outline items` });
      void qc.invalidateQueries({ queryKey: ['lms', 'course', detail.course.id] });
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={620}
      title="Copy an outline from another course"
      description={`Its items go after this course’s own, with their descriptions, difficulty, skills and planned hours — not its resources or work. This course has ${detail.course.levelNames.length} level${detail.course.levelNames.length === 1 ? '' : 's'}.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!pick} loading={copy.isPending} onClick={() => copy.mutate()}>
            Copy outline
          </Button>
        </>
      }
    >
      <SearchInput value={q} onChange={setQ} label="Search courses" placeholder="Search code or name" className="h-8" />
      <ul className="flex max-h-[360px] flex-col gap-1 overflow-y-auto">
        {items.map((c) => (
          <li key={c.id}>
            <button type="button" role="radio" aria-checked={pick === c.id} onClick={() => setPick(c.id)} className={cx('flex w-full items-center gap-3 rounded-8 border px-3 py-2 text-left text-13', pick === c.id ? 'border-ink bg-subtle' : 'border-card hover:border-check')}>
              <Icon name="check" size={13} className={cx('shrink-0', pick === c.id ? 'text-ink' : 'text-transparent')} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-ink">{c.title}</span>
                <span className="num truncate text-12 text-ink-3">
                  {c.code} · {c.outline} outline item{c.outline === 1 ? '' : 's'}
                  {c.group ? ` · ${c.group}` : ''}
                </span>
              </span>
            </button>
          </li>
        ))}
        {list.data && !items.length && <li className="px-2 py-4 text-center text-12 text-ink-3">No other course with an outline{q ? ` matches “${q}”` : ''}.</li>}
      </ul>
      {!list.data && <p className="text-12 text-ink-3">Loading courses…</p>}
    </Dialog>
  );
}
