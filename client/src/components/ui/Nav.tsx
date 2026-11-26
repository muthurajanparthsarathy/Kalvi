'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { pageZoom } from '@/lib/zoom';
import { openPanels, useOverlayHost } from './overlay';

/** View tabs (underline) with counts — saved views, filters. */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className,
  trailing,
}: {
  value: T;
  onChange: (v: T) => void;
  items: Array<{ value: T; label: ReactNode; count?: ReactNode }>;
  label: string;
  className?: string;
  trailing?: ReactNode;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx('flex gap-0.5 overflow-x-auto overflow-y-hidden px-5 shadow-[inset_0_-1px_0_var(--color-line)]', className)}>
      {items.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(t.value)}
            className={cx('inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-13 whitespace-nowrap', on ? 'border-ink font-medium text-ink' : 'border-transparent text-ink-3 hover:text-ink')}
          >
            {t.label}
            {t.count != null && <span className="num text-115 font-normal text-ink-4">{t.count}</span>}
          </button>
        );
      })}
      {trailing}
    </div>
  );
}

/** Removable filter token: "Batch is 2023–2027 ×" */
export function FilterToken({ field, value, onRemove }: { field: string; value: ReactNode; onRemove: () => void }) {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-7 border border-control bg-white pl-2.5 pr-1 text-125 text-ink-3">
      {field} is <b className="font-medium text-ink">{value}</b>
      <button type="button" aria-label={`Remove ${field} filter`} onClick={onRemove} className="inline-flex h-5 w-5 items-center justify-center rounded-4 text-ink-4 hover:bg-shell hover:text-ink">
        <Icon name="x" size={12} />
      </button>
    </span>
  );
}

/** Floating bulk-action bar (dark). */
export function BulkBar({ count, onClear, children, noun = 'selected' }: { count: number; onClear: () => void; children: ReactNode; noun?: string }) {
  if (count <= 0) return null;
  return (
    <div role="toolbar" aria-label="Bulk actions" className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 animate-up items-center gap-1 whitespace-nowrap rounded-12 bg-ink py-1.5 pl-3.5 pr-1.5 text-13 text-white shadow-bulk">
      <b className="font-medium">
        {count.toLocaleString('en-IN')} {noun}
      </b>
      <span className="mx-1.5 h-[18px] w-px bg-platform-line-2" />
      {children}
      <span className="mx-1.5 h-[18px] w-px bg-platform-line-2" />
      <button type="button" onClick={onClear} aria-label="Clear selection" className="h-[30px] rounded-7 px-2.5 text-platform-text hover:bg-ink-hover hover:text-white">
        Esc
      </button>
    </div>
  );
}

export function BulkButton({ children, onClick, disabled, icon, danger }: { children: ReactNode; onClick?: () => void; disabled?: boolean; icon?: Parameters<typeof Icon>[0]['name']; danger?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cx('inline-flex h-[30px] items-center gap-1.5 rounded-7 px-2.5 disabled:opacity-40', danger ? 'font-medium text-[#ff9d92] hover:bg-[#3b201d] hover:text-[#ffc2ba]' : 'text-[#E9EAEC] hover:bg-ink-hover hover:text-white')}
    >
      {icon && <Icon name={icon} size={14} />}
      {children}
    </button>
  );
}

const MENU_ITEMS = '[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])';
/** Page pixels between the trigger and the menu, and the least kept clear of the window's edge. */
const MENU_GAP = 6;
const MENU_EDGE = 8;
type MenuPlace = { top?: number; bottom?: number; left: number; maxHeight?: number; up: boolean };

/**
 * Small popover menu anchored to a trigger. Portalled to <body> with fixed positioning, as Popover is, so a table's or
 * card's `overflow: hidden` never clips it — a row's ⋯ menu on the last rows included. It opens on `placement`'s side
 * and flips to the other when that side is short of room and the other has more. It follows its trigger when the page
 * or a box scrolls (closing once the trigger has left the window), closes on outside click and Escape, and ↑ ↓ move
 * between its items.
 */
export function Menu({
  trigger,
  children,
  align = 'left',
  placement = 'bottom',
  className,
  dark,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
  className?: string;
  dark?: boolean;
}) {
  const host = useOverlayHost();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  // Bumped when a scroll or resize may have moved the trigger, so the menu is placed again.
  const [moved, setMoved] = useState(0);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setPlace(null);
  }, []);
  const focusTrigger = () => anchor.current?.querySelector<HTMLElement>('button,[href],[tabindex]:not([tabindex="-1"])')?.focus();

  // Placed once it has rendered (hidden at first), so its real size picks the side — all before the browser paints.
  useLayoutEffect(() => {
    const el = panel.current;
    const at = anchor.current;
    if (!open || !el || !at) return;
    // The trigger and the window in page pixels — the page may be scaled to the screen (lib/zoom.ts).
    const z = pageZoom();
    const r = at.getBoundingClientRect();
    const box = { top: r.top / z, bottom: r.bottom / z, left: r.left / z, right: r.right / z };
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    // Its full height, even while a height cap from an earlier placing makes it scroll.
    const w = el.offsetWidth;
    const h = el.scrollHeight + el.offsetHeight - el.clientHeight;
    const below = vh - box.bottom - MENU_GAP - MENU_EDGE;
    const above = box.top - MENU_GAP - MENU_EDGE;
    const up = placement === 'top' ? above >= h || above >= below : below < h && above > below;
    const room = up ? above : below;
    const left = Math.max(MENU_EDGE, Math.min(align === 'right' ? box.right - w : box.left, vw - w - MENU_EDGE));
    setPlace({ ...(up ? { bottom: vh - box.top + MENU_GAP } : { top: box.bottom + MENU_GAP }), left, maxHeight: h > room ? Math.max(120, room) : undefined, up });
  }, [open, host, align, placement, moved]);

  useEffect(() => {
    const el = panel.current;
    if (!place || !el) return;
    openPanels.push(el);
    // Focus goes into the menu: it sits at the end of <body>, not after its trigger, so Tab alone wouldn't reach it.
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(MENU_ITEMS) ?? el).focus({ preventScroll: true });
    const inner = () => openPanels.slice(openPanels.indexOf(el) + 1);
    const outside = (target: EventTarget | null) => !el.contains(target as Node) && !anchor.current?.contains(target as Node) && !inner().some((p) => p.contains(target as Node));
    let frame = 0;
    const follow = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = anchor.current?.getBoundingClientRect();
        if (!r || r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) close();
        else setMoved((n) => n + 1);
      });
    };
    const onDown = (event: MouseEvent) => outside(event.target) && close();
    const onScroll = (event: Event) => outside(event.target) && follow();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || inner().length) return;
      event.stopPropagation();
      close();
      focusTrigger();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      if (openPanels.includes(el)) openPanels.splice(openPanels.indexOf(el), 1);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', follow);
    };
    // Bound when it opens and unbound when it closes — not again each time it's re-placed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!place, close]);

  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input,select,textarea')) return;
    // Tab from an item leaves the menu the way it would have from its trigger.
    if (event.key === 'Tab' && target.matches(MENU_ITEMS)) {
      close();
      focusTrigger();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(MENU_ITEMS) ?? []);
    if (!items.length) return;
    // The keys are the menu's — not also the row cursor of a table it was opened from.
    event.preventDefault();
    event.stopPropagation();
    const down = event.key === 'ArrowDown';
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[at < 0 ? (down ? 0 : items.length - 1) : (at + (down ? 1 : -1) + items.length) % items.length]!.focus();
  };

  return (
    <div ref={anchor} className="relative">
      {trigger({ open, toggle: () => (open ? close() : setOpen(true)) })}
      {open &&
        host &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            tabIndex={-1}
            onKeyDown={onPanelKey}
            className={cx(
              'fixed z-[70] min-w-[220px] animate-pop rounded-10 border p-1 shadow-[0_12px_32px_rgba(0,0,0,.16)] outline-none',
              dark ? 'border-platform-line bg-platform-2 text-platform-text' : 'border-card bg-white text-ink',
              place?.up ? 'origin-bottom' : 'origin-top',
              place?.maxHeight != null && 'overflow-y-auto',
              className,
            )}
            style={place ? { top: place.top, bottom: place.bottom, left: place.left, maxHeight: place.maxHeight } : { top: 0, left: 0, visibility: 'hidden' }}
          >
            {children(close)}
          </div>,
          host,
        )}
    </div>
  );
}

export function MenuItem({ children, onClick, icon, hint, danger, disabled, dark }: { children: ReactNode; onClick?: () => void; icon?: Parameters<typeof Icon>[0]['name']; hint?: ReactNode; danger?: boolean; disabled?: boolean; dark?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'flex h-8 w-full items-center gap-2.5 rounded-7 px-2.5 text-left text-13 disabled:opacity-40',
        dark ? 'hover:bg-platform-on hover:text-white' : 'hover:bg-shell',
        danger && 'text-danger',
      )}
    >
      {icon && <Icon name={icon} size={14} />}
      <span className="flex-1 truncate">{children}</span>
      {hint && <span className="text-115 text-ink-4">{hint}</span>}
    </button>
  );
}

export function MenuLabel({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return <div className={cx('px-2.5 pb-1 pt-2 text-115 font-medium', dark ? 'text-platform-group' : 'text-group')}>{children}</div>;
}
