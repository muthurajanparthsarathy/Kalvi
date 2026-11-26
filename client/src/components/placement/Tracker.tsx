'use client';

import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { PStatus } from '@/lib/placement';

const LABEL: Record<string, string> = { INTERESTED: 'Interested', REGISTERED: 'Registered', VERIFIED: 'Verified', APPROVED: 'Approved' };

/**
 * Interested → Registered → Verified → Approved.
 * Every stage reached is done (green circle, white tick); the next stage is in progress (green ring).
 */
export function Tracker({ status }: { status: PStatus }) {
  const steps: PStatus[] = ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'];
  const cur = steps.indexOf(status);
  return (
    <div className="flex items-center overflow-x-auto" role="list" aria-label="Placement progress">
      {steps.map((s, i) => {
        const done = i <= cur;
        const next = i === cur + 1;
        return (
          <span key={s} className="contents">
            <span role="listitem" aria-current={next ? 'step' : undefined} className={cx('flex items-center gap-2 whitespace-nowrap text-13 max-[480px]:gap-1 max-[480px]:text-12', done ? 'font-medium text-ink' : next ? 'font-semibold text-ink' : 'text-ink-4')}>
              <i className={cx('inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] not-italic', done ? 'border-ok bg-ok text-white' : next ? 'border-ok bg-white shadow-[0_0_0_3px_#E3F1E8]' : 'border-control-hover bg-white')}>
                {done && <Icon name="check" size={11} strokeWidth={3} />}
              </i>
              {/* Phones: only the current step is labelled; the others keep their tick (and screen-reader text). */}
              <span className={cx(i !== cur && !(cur < 0 && i === 0) && 'max-[480px]:sr-only')}>{LABEL[s]}</span>
              <span className="sr-only">{done ? ' — done' : next ? ' — in progress' : ''}</span>
            </span>
            {i < steps.length - 1 && <span className={cx('mx-2.5 h-[2px] min-w-4 flex-[1_1_24px] rounded-full max-[480px]:mx-1 max-[480px]:min-w-2', i < cur ? 'bg-ok' : 'bg-card')} />}
          </span>
        );
      })}
    </div>
  );
}
