'use client';

/**
 * Floating panel anchored to a trigger, portalled to <body> with fixed positioning so scroll boxes and
 * `overflow: hidden` cards never clip it. Flips above the trigger when there's more room there, caps its height
 * to the space available, closes on outside click / Escape / resize / page scroll, and lets ↑ ↓ move between
 * menu items and options. A popover opened from inside another one (a filter inside a picker) counts as part of it:
 * clicks and scrolls in the inner one don't close the outer one, and Escape closes only the innermost.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { pageZoom } from '@/lib/zoom';
import { openPanels, useOverlayHost } from './overlay';

const ITEMS = '[role="menuitem"]:not([aria-disabled="true"]),[role="option"]:not([aria-disabled="true"]),[role="menuitemcheckbox"]:not([aria-disabled="true"])';
type Place = { top?: number; bottom?: number; left: number; maxHeight: number; up: boolean };
/** Open panels, innermost last, are `openPanels` (overlay.ts) — so Escape closes the panel, not the drawer under it. */

export function Popover({
  trigger,
  children,
  align = 'left',
  side = 'bottom',
  width,
  label,
  role = 'dialog',
  className,
}: {
  trigger: (props: { open: boolean; toggle: () => void; ref: RefObject<HTMLButtonElement | null> }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  /** Where it opens: under the trigger (flipping above when there's more room), or beside it on the right (a side rail). */
  side?: 'bottom' | 'right';
  /** Panel width in px; defaults to the trigger's width (min 200). */
  width?: number;
  label: string;
  role?: 'dialog' | 'menu' | 'listbox';
  className?: string;
}) {
  const host = useOverlayHost();
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [panelWidth, setPanelWidth] = useState(width ?? 200);
  const close = useCallback(() => setPlace(null), []);

  const open = () => {
    // The trigger and the window in page pixels — the page may be scaled to the screen (lib/zoom.ts).
    const z = pageZoom();
    const r = anchor.current!.getBoundingClientRect();
    const box = { top: r.top / z, bottom: r.bottom / z, left: r.left / z, right: r.right / z, width: r.width / z };
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const w = width ?? Math.max(200, box.width);
    if (side === 'right') {
      // Level with the trigger, beside it; moved up when it would run off the bottom.
      const top = Math.max(8, Math.min(box.top, vh - 280));
      setPanelWidth(w);
      setPlace({ top, left: Math.min(box.right + 8, vw - w - 8), maxHeight: vh - top - 12, up: false });
      return;
    }
    const below = vh - box.bottom - 12;
    const above = box.top - 12;
    const up = below < 260 && above > below;
    const left = Math.min(Math.max(8, align === 'right' ? box.right - w : box.left), vw - w - 8);
    setPanelWidth(w);
    setPlace(up ? { bottom: vh - box.top + 6, left, maxHeight: above - 6, up } : { top: box.bottom + 6, left, maxHeight: below - 6, up });
  };

  useEffect(() => {
    if (!place) return;
    const el = panel.current;
    if (el) openPanels.push(el);
    (el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(ITEMS) ?? el)?.focus();
    const inner = () => (el ? openPanels.slice(openPanels.indexOf(el) + 1) : []);
    const outside = (target: EventTarget | null) => !panel.current?.contains(target as Node) && !anchor.current?.contains(target as Node) && !inner().some((p) => p.contains(target as Node));
    const onDown = (event: MouseEvent) => outside(event.target) && close();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || inner().length) return;
      event.stopPropagation();
      close();
      anchor.current?.focus();
    };
    const onScroll = (event: Event) => outside(event.target) && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      if (el && openPanels.includes(el)) openPanels.splice(openPanels.indexOf(el), 1);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
    // Only (re)bind when it opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!place, close]);

  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
    if (!items.length) return;
    event.preventDefault();
    const next = items.indexOf(document.activeElement as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1);
    items[(next + items.length) % items.length]!.focus();
  };

  return (
    <>
      {trigger({ open: !!place, toggle: () => (place ? close() : open()), ref: anchor })}
      {place &&
        host &&
        createPortal(
          <div
            ref={panel}
            role={role}
            aria-label={label}
            tabIndex={-1}
            onKeyDown={onPanelKey}
            className={cx(
              'fixed z-[70] flex animate-pop flex-col overflow-hidden rounded-10 border border-card bg-white text-ink shadow-[0_16px_40px_-12px_rgba(23,24,27,.28),0_2px_6px_rgba(23,24,27,.06)] outline-none',
              place.up ? 'origin-bottom' : 'origin-top',
              className,
            )}
            style={{ top: place.top, bottom: place.bottom, left: place.left, width: panelWidth, maxHeight: Math.max(160, place.maxHeight) }}
          >
            {children(close)}
          </div>,
          host,
        )}
    </>
  );
}
