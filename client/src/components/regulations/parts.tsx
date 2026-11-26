'use client';

import type { ReactNode } from 'react';
import { Button, Dialog } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { Regulation } from '@/lib/regulations';

/** Regulations pages: the regulation's code tile, the "added — what's next" dialog and empty-state starters. */

export function CodeTile({ code, body, large }: { code: string; body: Regulation['body']; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'num inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold leading-none shadow-[inset_0_0_0_1px_rgba(23,24,27,.05)]',
        body === 'UNIVERSITY' ? 'bg-[#eceffb] text-[#3a4ba0]' : 'bg-[#e6f2ef] text-[#1d5d52]',
        large ? 'h-[42px] min-w-[52px] rounded-10 px-1.5 text-13' : 'h-[34px] min-w-[46px] rounded-8 px-1 text-11',
      )}
    >
      {code.length > 8 ? code.slice(0, 8) : code}
    </span>
  );
}

export function NextStep({ title, description, steps, onLater, primary }: { title: string; description: string; steps: Array<{ label: string; detail: string; done?: boolean }>; onLater: () => void; primary?: { label: string; run: () => void } }) {
  const next = steps.findIndex((x) => !x.done);
  return (
    <Dialog
      open
      onClose={onLater}
      width={480}
      title={
        <span className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-white">
            <Icon name="check" size={13} strokeWidth={2.6} />
          </span>
          {title}
        </span>
      }
      description={description}
      footer={
        <>
          <Button onClick={onLater}>Later</Button>
          {primary && (
            <Button variant="primary" onClick={primary.run}>
              {primary.label}
            </Button>
          )}
        </>
      }
    >
      <ol className="flex flex-col">
        {steps.map((x, i) => (
          <li key={x.label} className="relative flex gap-3 pb-3.5 last:pb-0">
            {i < steps.length - 1 && <span aria-hidden="true" className={cx('absolute bottom-0 left-[11px] top-7 w-px', x.done ? 'bg-accent/50' : 'bg-line')} />}
            <span className={cx('relative z-[1] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-semibold', x.done ? 'bg-accent text-white' : i === next ? 'bg-ink text-white' : 'bg-shell text-ink-3')}>
              {x.done ? <Icon name="check" size={12} strokeWidth={2.6} /> : i + 1}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 pt-0.5">
              <span className={cx('text-13 font-medium', x.done ? 'text-ink-3' : 'text-ink')}>
                {x.label}
                {i === next && <span className="ml-2 text-115 font-medium text-accent-ink">Next</span>}
              </span>
              <span className="text-12 text-ink-3">{x.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

export function Starter({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex max-w-[460px] animate-up flex-col items-center gap-3 text-center">
      <span className="relative flex h-12 w-12 items-center justify-center rounded-full bg-shell text-ink-2">
        <Icon name={icon} size={20} />
      </span>
      <b className="text-15 font-semibold">{title}</b>
      <p className="text-13 text-ink-3">{body}</p>
      {action && <div className="mt-1 flex gap-2">{action}</div>}
    </div>
  );
}

