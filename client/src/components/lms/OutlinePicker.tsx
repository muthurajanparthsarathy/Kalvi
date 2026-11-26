'use client';

/**
 * Picking an outline item as a tree: each item under its parent, one step in, with its level (Unit, Topic …) and number
 * — open / close a branch with its arrow, search by name or number (the matches show with what they sit under), ↑ ↓ and
 * Enter. `allowed`: only these can be picked (the rest show, greyed, so the tree still reads). The first row is "the
 * whole course" (or the top level), `''`.
 *
 * PlaceField: where something being added goes. Added from the syllabus (Resources), it's the item picked there — shown,
 * not asked. Editing (to move it), or when that item has gone, it's the picker.
 */
import { Fragment, useMemo, useState } from 'react';
import { Field, Popover } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { flatOutline, levelName, type OutlineNode } from '@/lib/lms';

/**
 * The outline item of something being added or edited. `placed` (added from the syllabus): the item picked there, shown —
 * "Adds to: 1 Introduction to Java › 1.2 History and features of Java". If that item has left the outline since (removed
 * in another tab, or by a co-teacher) or the server turns it down, the picker comes back — and stays — so it can go
 * somewhere else without losing what's been typed. Not placed (editing — to move it): the picker.
 */
export function PlaceField({
  placed,
  value,
  onChange,
  outline,
  levelNames,
  help,
  error,
}: {
  placed: boolean;
  value: string;
  onChange: (id: string) => void;
  outline: OutlineNode[];
  levelNames: string[];
  help: string;
  error?: string;
}) {
  const gone = !!value && !outline.some((n) => n.id === value);
  const [asking, setAsking] = useState(false);
  if (placed && !asking && !gone && !error) return <PlacedIn outline={outline} levelNames={levelNames} nodeId={value} />;
  const lost = placed && gone && !error;
  return (
    <Field label="Outline item" help={help} error={error ?? (lost ? 'That item isn’t in the outline any more — pick where it goes' : undefined)}>
      {(id) => <OutlinePicker id={id} value={value} onChange={(v) => (setAsking(true), onChange(v))} outline={outline} levelNames={levelNames} invalid={!!error || lost} />}
    </Field>
  );
}

/** "Adds to: 1 Introduction to Java › 1.2 History and features of Java · Topic" (or the whole course). */
function PlacedIn({ outline, levelNames, nodeId }: { outline: OutlineNode[]; levelNames: string[]; nodeId: string }) {
  const flat = useMemo(() => flatOutline(outline), [outline]);
  const byId = useMemo(() => new Map(flat.map((n) => [n.id, n])), [flat]);
  const here = nodeId ? byId.get(nodeId) : undefined;
  const chain: Array<(typeof flat)[number]> = [];
  for (let n = here; n; n = n.parentId ? byId.get(n.parentId) : undefined) chain.unshift(n);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">Adds to</span>
      <div className="flex min-h-9 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-7 border border-line-soft bg-subtle px-2.5 py-1.5 text-13">
        {here ? (
          <>
            {chain.map((n, i) => (
              <Fragment key={n.id}>
                {i > 0 && <Icon name="chevRight" size={12} className="shrink-0 text-ink-4" />}
                <span className={i === chain.length - 1 ? 'font-medium text-ink' : 'text-ink-3'}>
                  <span className="num mr-1 text-ink-4">{n.path}</span>
                  {n.title}
                </span>
              </Fragment>
            ))}
            <span className="ml-0.5 shrink-0 rounded-full bg-white px-1.5 text-115 font-medium text-ink-3">{levelName(levelNames, here.level)}</span>
          </>
        ) : (
          <span className="font-medium text-ink">The whole course</span>
        )}
      </div>
      <span className="text-12 text-ink-3">From the syllabus — to add it somewhere else, close this and pick another item there.</span>
    </div>
  );
}

export function OutlinePicker({
  id,
  value,
  onChange,
  outline,
  levelNames,
  noneLabel = 'The whole course',
  allowed,
  invalid,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  outline: OutlineNode[];
  levelNames: string[];
  noneLabel?: string;
  allowed?: Set<string>;
  invalid?: boolean;
}) {
  const flat = useMemo(() => flatOutline(outline), [outline]);
  const parents = useMemo(() => new Set(outline.map((n) => n.parentId).filter(Boolean) as string[]), [outline]);
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const picked = flat.find((n) => n.id === value) ?? null;
  const byId = useMemo(() => new Map(flat.map((n) => [n.id, n])), [flat]);
  const ancestors = (n: (typeof flat)[number]) => {
    const out: string[] = [];
    for (let p = n.parentId; p; p = byId.get(p)?.parentId ?? null) out.push(p);
    return out;
  };
  // Searching shows the matches and what they sit under; otherwise a closed branch hides what's under it.
  const t = q.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!t) return null;
    const keep = new Set<string>();
    for (const n of flat)
      if (`${n.path} ${n.title}`.toLowerCase().includes(t)) {
        keep.add(n.id);
        for (const a of ancestors(n)) keep.add(a);
      }
    return keep;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, flat]);
  const rows = flat.filter((n) => (matches ? matches.has(n.id) : !ancestors(n).some((a) => shut.has(a))));
  const toggle = (nid: string) => setShut((s) => (s.has(nid) ? new Set([...s].filter((x) => x !== nid)) : new Set([...s, nid])));
  const allShut = [...parents].every((p) => shut.has(p));

  return (
    <Popover
      label="Outline item"
      role="listbox"
      width={460}
      trigger={({ open, toggle: show, ref }) => (
        <button
          ref={ref}
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={show}
          className={cx(
            'flex h-9 w-full items-center gap-2 rounded-7 border bg-white px-2.5 text-left text-135 transition-[border-color,box-shadow]',
            invalid ? 'border-danger' : open ? 'border-accent shadow-focus-soft' : 'border-control hover:border-control-hover',
          )}
        >
          {picked ? (
            <>
              <span className="shrink-0 rounded-full bg-shell px-1.5 text-115 font-medium text-ink-3">{levelName(levelNames, picked.level)}</span>
              <span className="num shrink-0 text-ink-3">{picked.path}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{picked.title}</span>
            </>
          ) : value ? (
            <span className="min-w-0 flex-1 truncate text-ink-4">Pick an item</span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-ink">{noneLabel}</span>
          )}
          <Icon name="chevDown" size={14} className={cx('shrink-0 text-ink-4 transition-transform', open && 'rotate-180')} />
        </button>
      )}
    >
      {(close) => (
        <div className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2">
            <Icon name="search" size={14} className="text-ink-4" />
            <input data-dirty-ignore data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number…" aria-label="Search the outline" className="h-7 flex-1 bg-transparent text-13 outline-none placeholder:text-ink-4" />
            {parents.size > 0 && !t && (
              <button type="button" onClick={() => setShut(allShut ? new Set() : new Set(parents))} className="shrink-0 text-12 font-medium text-link hover:underline">
                {allShut ? 'Open all' : 'Close all'}
              </button>
            )}
          </div>
          <ul className="max-h-[320px] overflow-y-auto p-1">
            <li>
              <button type="button" role="option" aria-selected={!value} onClick={() => (onChange(''), close())} className={cx('flex h-8 w-full items-center gap-2 rounded-7 px-2.5 text-left text-13 hover:bg-shell focus:bg-shell focus:outline-none', !value && 'font-medium')}>
                <Icon name="check" size={13} className={cx('shrink-0', !value ? 'text-ink' : 'text-transparent')} />
                {noneLabel}
              </button>
            </li>
            {rows.map((n) => {
              const on = n.id === value;
              const ok = !allowed || allowed.has(n.id);
              const branch = parents.has(n.id);
              const open = !shut.has(n.id) || !!matches;
              return (
                <li key={n.id} className="flex items-center">
                  {/* One step in for each level, with a line down from the parent. */}
                  {Array.from({ length: n.level - 1 }, (_, i) => (
                    <span key={i} aria-hidden="true" className="ml-[9px] h-8 w-[11px] shrink-0 border-l border-line" />
                  ))}
                  {branch ? (
                    <button type="button" tabIndex={-1} aria-label={open ? `Close ${n.title}` : `Open ${n.title}`} disabled={!!matches} onClick={() => toggle(n.id)} className="inline-flex h-6 w-5 shrink-0 items-center justify-center rounded-5 text-ink-4 hover:bg-shell hover:text-ink">
                      <Icon name="chevRight" size={12} className={cx('transition-transform', open && 'rotate-90')} />
                    </button>
                  ) : (
                    <span className="w-5 shrink-0" />
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    aria-disabled={!ok}
                    disabled={!ok}
                    onClick={() => (onChange(n.id), close())}
                    className={cx('flex h-8 min-w-0 flex-1 items-center gap-2 rounded-7 px-2 text-left text-13 focus:outline-none', ok ? 'hover:bg-shell focus:bg-shell' : 'cursor-not-allowed text-ink-4', on && 'bg-accent-row font-medium text-accent-ink')}
                  >
                    <span className={cx('shrink-0 rounded-full px-1.5 text-115 font-medium', on ? 'bg-white/70' : 'bg-shell text-ink-3')}>{levelName(levelNames, n.level)}</span>
                    <span className="num shrink-0 text-ink-3">{n.path}</span>
                    <span className="min-w-0 flex-1 truncate">{n.title}</span>
                    {on && <Icon name="check" size={13} className="shrink-0" />}
                  </button>
                </li>
              );
            })}
            {matches && !rows.length && <li className="px-3 py-2 text-12 text-ink-3">Nothing matches “{q}”.</li>}
            {!flat.length && <li className="px-3 py-2 text-12 text-ink-3">The outline is empty — add units in the Outline tab.</li>}
          </ul>
        </div>
      )}
    </Popover>
  );
}
