'use client';

/**
 * Centered modal for confirmations and focused edits. It closes from its ×, a Cancel / Close button in it, or Esc — not
 * a click outside — and asks "Discard your changes?" first once something in it was typed or picked (see discard.ts).
 */
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/lib/format';
import { CloseButton } from './CloseButton';
import { useDiscardGuard } from './discard';
import { useOverlay, useOverlayHost } from './overlay';

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  stamp,
  width = 480,
  className,
  confirmDiscard = true,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** In the top corner: the form's stamp — created / updated, the time now (FormStamp). */
  stamp?: ReactNode;
  width?: number;
  className?: string;
  /** false: the form asks its own "discard?" question in `onClose`. */
  confirmDiscard?: boolean;
}) {
  const host = useOverlayHost();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const { requestClose, panelProps } = useDiscardGuard(ref, open, onClose, confirmDiscard);
  useOverlay(ref, open, requestClose);
  if (!open || !host) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 max-[600px]:p-2">
      <div className="fixed inset-0 bg-[rgba(23,24,27,.32)] backdrop-blur-[1.5px]" aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        tabIndex={-1}
        {...panelProps}
        className={cx('relative z-[61] flex max-h-[calc(var(--app-h)-32px)] w-full animate-pop flex-col overflow-hidden rounded-14 bg-white shadow-pop max-[600px]:max-h-[calc(var(--app-h)-16px)]', className)}
        style={{ maxWidth: width }}
      >
        {/* The form's stamp (created / updated, the time now) sits in the top corner — under the title on a phone. */}
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-x-3 gap-y-1 px-5 pb-2 pt-4 max-[600px]:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={`${id}-t`} className="text-16 font-semibold tracking-[-.01em]">
              {title}
            </h2>
            {description && <p className="text-13 text-ink-3">{description}</p>}
          </div>
          {stamp && <div className="flex min-w-0 flex-col items-end gap-0.5 pt-1 max-[600px]:order-3 max-[600px]:col-span-2 max-[600px]:items-start max-[600px]:pt-0">{stamp}</div>}
          <CloseButton onClick={() => void requestClose()} className="-mr-1" />
        </div>
        {children && <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3">{children}</div>}
        {footer && <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-subtle px-5 py-3">{footer}</div>}
      </div>
    </div>,
    host,
  );
}
