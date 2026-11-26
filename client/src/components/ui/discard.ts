'use client';

/**
 * "Discard your changes?" for modals and drawers (Dialog, Drawer). They close only from their ×, a Cancel / Close button
 * in them, or Esc — never a click outside — and once something in them was typed or picked (any input, dropdown,
 * checkbox, radio, toggle or list choice; searching doesn't count) those ask first. Saving closes straight away (the form
 * calls `onClose` itself). A search box that shouldn't count takes `data-dirty-ignore`; a close button not labelled
 * Cancel / Close takes `data-dialog-close`. A form that asks its own question passes `enabled = false`.
 */
import { useCallback, useEffect, useRef, type MouseEvent, type RefObject, type SyntheticEvent } from 'react';
import { useConfirm } from './Confirm';

/** Clicks that change something: segmented choices, checkboxes, toggles, option cards, list picks. */
const PICKS = '[role="radio"],[role="checkbox"],[role="switch"],[role="option"],[role="menuitemcheckbox"],[role="menuitemradio"],[aria-pressed]';
const isCloseButton = (b: HTMLButtonElement) => b.hasAttribute('data-dialog-close') || /^(cancel|close)$/i.test(b.textContent?.trim() ?? '');

/** `requestClose` for its × and Esc; `panelProps` go on the panel (they watch for edits and catch its Cancel / Close). */
export function useDiscardGuard(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, enabled = true) {
  const confirm = useConfirm();
  const latest = useRef(onClose);
  latest.current = onClose;
  /** Something was typed or picked since it opened. */
  const edited = useRef(false);
  /** A Cancel click let through after "Discard". */
  const letThrough = useRef(false);
  useEffect(() => {
    if (open) edited.current = false;
  }, [open]);

  const discard = useCallback(
    async () => !enabled || !edited.current || confirm({ title: 'Discard your changes?', body: 'What you typed or picked here isn’t saved.', action: 'Discard' }),
    [confirm, enabled],
  );
  const requestClose = useCallback(async () => {
    if (await discard()) latest.current();
  }, [discard]);

  // Events reach the panel from its own content and its pickers' popups (React bubbles through portals) — not from
  // another modal opened inside it.
  const mine = (t: EventTarget) => {
    const owner = (t as Element).closest?.('[aria-modal="true"]');
    return !owner || owner === ref.current;
  };
  const onEdit = (e: SyntheticEvent) => {
    const t = e.target as HTMLElement;
    if (mine(t) && !t.closest?.('[data-dirty-ignore]')) edited.current = true;
  };
  const onClickCapture = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (!enabled || !mine(t)) return;
    if (t.closest?.(PICKS)) edited.current = true;
    const b = t.closest?.('button');
    if (!b || letThrough.current || !edited.current || !isCloseButton(b)) return;
    // Its Cancel / Close: ask first, then let the click through to the button's own handler.
    e.preventDefault();
    e.stopPropagation();
    void discard().then((yes) => {
      if (!yes) return;
      letThrough.current = true;
      b.click();
      letThrough.current = false;
    });
  };
  return { requestClose, panelProps: { onInput: onEdit, onChange: onEdit, onClickCapture } };
}
