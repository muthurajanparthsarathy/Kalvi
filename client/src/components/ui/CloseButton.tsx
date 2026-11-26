'use client';

/** The × that closes a modal, drawer or panel: red on a light-red box, the same everywhere. */
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

export function CloseButton({ onClick, label = 'Close', className }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cx('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-7 bg-danger-wash text-danger transition-colors hover:bg-danger hover:text-white', className)}
    >
      <Icon name="x" size={15} />
    </button>
  );
}
