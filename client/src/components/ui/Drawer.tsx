'use client';

/**
 * Side drawer — edit in place, keep context. It closes from its ×, a Cancel / Close button in it, or Esc — not a
 * click outside — and asks "Discard your changes?" first once something in it was typed or picked (see discard.ts).
 * `side="left"` opens over the sidebar; `beside` leaves the page bright and usable, for a form that changes it live.
 */
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { CloseButton } from './CloseButton';
import { useDiscardGuard } from './discard';
import { useOverlay, useOverlayHost } from './overlay';

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  headerExtra,
  children,
  footer,
  stamp,
  width = 780,
  side = 'right',
  beside = false,
  className,
  confirmDiscard = true,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  headerExtra?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** At the top, under the title: the form's "Created" stamp. */
  stamp?: ReactNode;
  /** Pixels, or any CSS length. */
  width?: number | string;
  side?: 'left' | 'right';
  /** No dimming, and the page stays clickable next to it. */
  beside?: boolean;
  className?: string;
  /** false: the form asks its own "discard?" question in `onClose`. */
  confirmDiscard?: boolean;
}) {
  const host = useOverlayHost();
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  const { requestClose, panelProps } = useDiscardGuard(ref, open, onClose, confirmDiscard);
  useOverlay(ref, open, requestClose, { trap: !beside });
  if (!open || !host) return null;
  return createPortal(
    <div className={cx('fixed inset-0 z-[50]', beside && 'pointer-events-none')}>
      {!beside && <div className="absolute inset-0 bg-[rgba(23,24,27,.28)]" aria-hidden="true" />}
      <section
        ref={ref}
        role="dialog"
        aria-modal={beside ? undefined : true}
        aria-labelledby={`${id}-t`}
        tabIndex={-1}
        {...panelProps}
        className={cx('pointer-events-auto absolute bottom-2 top-2 flex flex-col rounded-12 bg-white max-[700px]:inset-0 max-[700px]:w-full! max-[700px]:rounded-none', side === 'left' ? 'left-2 animate-slide-left shadow-[16px_0_48px_rgba(23,24,27,.18)]' : 'right-2 animate-slide shadow-drawer', className)}
        style={{ width: `min(${typeof width === 'number' ? `${width}px` : width}, calc(100% - 16px))` }}
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 flex-col leading-[1.3]">
            <h2 id={`${id}-t`} className="text-16 font-semibold">
              {title}
            </h2>
            {subtitle && <span className="lbl">{subtitle}</span>}
            {stamp && <div className="flex min-w-0 items-center pt-1">{stamp}</div>}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {headerExtra}
            <CloseButton onClick={() => void requestClose()} />
          </div>
        </div>
        <div className="flex min-h-0 flex-1">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2.5 border-t border-line px-5 py-3.5">{footer}</div>}
      </section>
    </div>,
    host,
  );
}
