'use client';

/**
 * The course's syllabus down the left of a page about one of its items — its outline as a tree that folds, with the
 * item being worked on marked. The branches leading to it are open when the page loads; a click on any item opens that
 * item's resources.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { treeOf, type OutlineNode, type OutlineTree } from '@/lib/lms';

/** The item, its parent, its parent's parent … — the branches that have to be open for it to show. */
function branchesTo(outline: OutlineNode[], id: string | null): string[] {
  const out: string[] = [];
  for (let n = id ? outline.find((x) => x.id === id) : undefined; n; n = n.parentId ? outline.find((x) => x.id === n!.parentId) : undefined) out.unshift(n.id);
  return out;
}

export function SyllabusRail({ courseId, outline, current, className }: { courseId: string; outline: OutlineNode[]; current: string | null; className?: string }) {
  const tree = useMemo(() => treeOf(outline), [outline]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(branchesTo(outline, current)));
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = (list: OutlineTree[], depth: number): React.ReactNode =>
    list.map((n) => {
      const on = n.id === current;
      const kids = n.children.length > 0;
      const shown = open.has(n.id);
      return (
        <li key={n.id}>
          <div className={cx('group flex items-center gap-1 rounded-8 pr-1', on ? 'bg-accent-wash' : 'hover:bg-navhover')} style={{ paddingLeft: depth * 12 }}>
            {kids ? (
              <button type="button" aria-label={shown ? `Collapse ${n.title}` : `Expand ${n.title}`} aria-expanded={shown} onClick={() => toggle(n.id)} className="flex h-6 w-5 shrink-0 items-center justify-center text-ink-4 hover:text-ink">
                <Icon name="chevRight" size={12} className={cx('transition-transform', shown && 'rotate-90')} />
              </button>
            ) : (
              <span className="flex h-6 w-5 shrink-0 items-center justify-center">
                <span className={cx('h-1 w-1 rounded-full', on ? 'bg-accent' : 'bg-check')} />
              </span>
            )}
            <Link
              href={`/lms/courses/${courseId}/resources?node=${n.id}`}
              title={n.title}
              className={cx('flex min-w-0 flex-1 items-center gap-2 py-1.5 text-125 leading-snug', on ? 'font-semibold text-accent-ink' : depth === 0 ? 'font-medium text-ink' : 'text-ink-2 hover:text-ink')}
            >
              <Icon name={kids ? 'layers' : 'file'} size={13} className={cx('shrink-0', on ? 'text-accent' : 'text-ink-4')} />
              <span className="truncate">{n.title}</span>
            </Link>
          </div>
          {kids && shown && <ul className="flex flex-col">{rows(n.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <nav aria-label="Syllabus" className={cx('flex min-h-0 flex-col gap-1 overflow-y-auto rounded-12 border border-card bg-wash p-2.5', className)}>
      <p className="px-2 pb-1 pt-0.5 text-105 font-semibold uppercase tracking-[.07em] text-ink-4">Syllabus</p>
      {tree.length === 0 ? <p className="px-2 py-1 text-12 text-ink-4">This course has no outline yet.</p> : <ul className="flex flex-col">{rows(tree, 0)}</ul>}
    </nav>
  );
}
