'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useOverlay } from './overlay';

export type CommandItem = {
  id: string;
  group: string;
  label: string;
  sub?: string;
  icon: string;
  /** Glyph background (module colour) — default neutral. */
  color?: string;
  href?: string;
  onSelect?: () => void;
};

/**
 * ⌘K palette. Controlled query; the host supplies items (server search +
 * static navigation). ↑/↓ move · ↵ open · Tab cycles the type filter · Esc closes.
 */
export function CommandMenu({
  open,
  onClose,
  query,
  onQuery,
  items,
  groupsOrder,
  scopeLabel,
  loading,
  onPick,
  placeholder = 'Search people, structure, settings — or type a command',
  hint = 'Try a roll number, a department code or an action like “add”.',
}: {
  open: boolean;
  onClose: () => void;
  query: string;
  onQuery: (q: string) => void;
  items: CommandItem[];
  groupsOrder: string[];
  scopeLabel?: string;
  loading?: boolean;
  onPick: (item: CommandItem) => void;
  /** The search box's placeholder and the empty state's suggestion — what this palette can find. */
  placeholder?: string;
  hint?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  useOverlay(ref, open, onClose);

  useEffect(() => setActive(0), [query, typeFilter]);
  useEffect(() => {
    if (!open) setTypeFilter(null);
  }, [open]);

  const presentGroups = groupsOrder.filter((g) => items.some((i) => i.group === g));
  const visible = useMemo(() => items.filter((i) => !typeFilter || i.group === typeFilter), [items, typeFilter]);
  const ordered = useMemo(() => presentGroups.flatMap((g) => visible.filter((i) => i.group === g)), [presentGroups, visible]);

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open || typeof document === 'undefined') return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(ordered.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = ordered[active];
      if (it) onPick(it);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const cycle = [null, ...presentGroups];
      const i = cycle.indexOf(typeFilter);
      setTypeFilter(cycle[(i + (e.shiftKey ? cycle.length - 1 : 1)) % cycle.length] ?? null);
    }
  };

  let idx = -1;
  return createPortal(
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-[rgba(23,24,27,.32)] backdrop-blur-[1.5px]" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Command menu"
        className="absolute left-1/2 top-[110px] flex w-[min(660px,calc(100%-32px))] -translate-x-1/2 animate-pop flex-col overflow-hidden rounded-14 bg-white shadow-pop"
      >
        <div className="flex h-14 items-center gap-3 border-b border-line px-[18px]">
          <Icon name="search" size={18} className="text-ink-3" />
          <input
            data-autofocus
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKey}
            placeholder={placeholder}
            aria-label="Search"
            aria-controls="cmdk-list"
            aria-activedescendant={ordered[active] ? `cmdk-${ordered[active]!.id}` : undefined}
            className="flex-1 border-none bg-transparent text-16 outline-none placeholder:text-ink-4"
          />
          {typeFilter && (
            <button type="button" onClick={() => setTypeFilter(null)} className="inline-flex h-6 items-center gap-1.5 rounded-6 bg-accent-wash px-2 text-12 text-accent-ink">
              {typeFilter}
              <Icon name="x" size={11} />
            </button>
          )}
          {scopeLabel && <span className="inline-flex h-6 items-center rounded-6 bg-shell px-2 text-12 text-ink-2">{scopeLabel}</span>}
        </div>
        <div id="cmdk-list" role="listbox" className="max-h-[460px] overflow-auto px-2 pb-2 pt-1.5">
          {presentGroups
            .filter((g) => !typeFilter || g === typeFilter)
            .map((g) => (
              <div key={g} role="group" aria-label={g}>
                <div className="px-2.5 pb-1 pt-2.5 text-115 font-medium text-group">{g}</div>
                {visible
                  .filter((i) => i.group === g)
                  .map((it) => {
                    idx++;
                    const me = idx;
                    const on = me === active;
                    return (
                      <button
                        key={it.id}
                        id={`cmdk-${it.id}`}
                        data-idx={me}
                        type="button"
                        role="option"
                        aria-selected={on}
                        onMouseMove={() => setActive(me)}
                        onClick={() => onPick(it)}
                        className={cx('flex h-10 w-full items-center gap-3 rounded-8 px-2.5 text-left text-135', on ? 'bg-shell' : 'hover:bg-wash')}
                      >
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-6" style={{ background: it.color ?? '#F2F1EE', color: it.color ? '#fff' : '#45484F' }}>
                          <Icon d={it.icon} size={13} />
                        </span>
                        <span className="whitespace-nowrap font-medium">{it.label}</span>
                        {it.sub && <span className="ml-0.5 truncate text-125 text-ink-3">{it.sub}</span>}
                        <span className="ml-auto text-115 text-ink-4">{on ? '↵' : ''}</span>
                      </button>
                    );
                  })}
              </div>
            ))}
          {!loading && ordered.length === 0 && (
            <div className="flex flex-col items-center gap-1.5 px-4 py-9 text-center">
              <b className="font-medium">{query ? `Nothing matches “${query}”` : 'Start typing'}</b>
              <span className="text-125 text-ink-3">{hint}</span>
            </div>
          )}
          {loading && ordered.length === 0 && <div className="px-4 py-9 text-center text-125 text-ink-3">Searching…</div>}
        </div>
        <div className="flex items-center gap-4 border-t border-line bg-subtle px-4 py-2.5 text-12 text-ink-3">
          <span className="flex items-center gap-1.5">
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd>Move
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="kbd">↵</kbd>Open
          </span>
          <span className="flex items-center gap-1.5 max-[600px]:hidden">
            <kbd className="kbd">Tab</kbd>Filter by type
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            <kbd className="kbd">Esc</kbd>Close
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
