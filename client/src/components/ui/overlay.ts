'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Open overlays, innermost last: only the top one answers Escape and traps Tab (a dialog over a drawer closes alone). */
const stack: symbol[] = [];
/** The page's own overflow, kept while any overlay is open — restored when the last one closes, in whatever order they close. */
let pageOverflow = '';
/** Open popover panels (Popover.tsx), innermost last — while one is open, Escape is its to close, not the drawer's / dialog's. */
export const openPanels: HTMLElement[] = [];

/** Traps Tab inside `ref` (`trap: false` lets it leave), closes on Escape, restores focus on unmount, locks body scroll. */
export function useOverlay(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, opts: { autoFocus?: boolean; trap?: boolean } = {}) {
  // Escape calls the latest onClose — so a form's "discard your changes?" check sees what was typed since it opened.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (!stack.length) pageOverflow = document.body.style.overflow === 'hidden' ? '' : document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const me = Symbol('overlay');
    stack.push(me);
    if (el && opts.autoFocus !== false) {
      const target = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE);
      (target ?? el).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape') {
        if (openPanels.length) return;
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !el || opts.trap === false) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) document.body.style.overflow = pageOverflow;
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/** Close when clicking outside `ref`. */
export function useClickOutside(ref: RefObject<HTMLElement | null>, active: boolean, onOutside: () => void) {
  useEffect(() => {
    if (!active) return;
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [ref, active, onOutside]);
}

/**
 * Where an overlay portals to. Normally <body> — but while something is in full screen (the file viewer's Full view,
 * ResourceStage) the browser draws only that element, so anything under <body> is invisible. Menus, dialogs and drawers
 * go inside the full-screen element instead, and move back when it leaves full screen.
 */
export function useOverlayHost(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const sync = () => setHost(document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : document.body);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  return host;
}
