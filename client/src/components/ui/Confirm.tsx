'use client';

/**
 * "Are you sure?" before anything saved is removed or deleted — one dialog for the whole app (mounted in providers).
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: 'Remove Office Staff?', body: 'It leaves the Role name dropdown.', action: 'Remove' }))) return;
 *
 * Cancel is focused first, so Enter never removes by accident; Esc or its × cancels.
 */
import { createContext, useCallback, useContext, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

export type ConfirmOptions = {
  title: ReactNode;
  /** What happens, in a line — what goes, and whether it can be brought back. */
  body?: ReactNode;
  /** The button: Delete (default), Remove, Cancel booking … */
  action?: string;
  /** 'primary' for a go-ahead that takes nothing away (Turn on, Approve) — a dark button without the bin. */
  tone?: 'danger' | 'primary';
  /** The primary button's icon (Issue → "file"). */
  icon?: ComponentProps<typeof Button>['icon'];
};

// Without the provider (shouldn't happen) the browser's own confirm still asks.
const Ask = createContext<(o: ConfirmOptions) => Promise<boolean>>(async (o) => typeof window !== 'undefined' && window.confirm(typeof o.title === 'string' ? o.title : 'Are you sure?'));

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<ConfirmOptions | null>(null);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        answer.current?.(false);
        answer.current = resolve;
        setAsking(o);
      }),
    [],
  );
  const reply = (yes: boolean) => {
    answer.current?.(yes);
    answer.current = null;
    setAsking(null);
  };
  return (
    <Ask.Provider value={confirm}>
      {children}
      <Dialog
        open={!!asking}
        onClose={() => reply(false)}
        width={440}
        title={asking?.title}
        description={asking?.body}
        footer={
          <>
            <Button onClick={() => reply(false)} data-autofocus>
              Cancel
            </Button>
            {asking?.tone === 'primary' ? (
              <Button variant="primary" icon={asking.icon} onClick={() => reply(true)}>
                {asking.action ?? 'Continue'}
              </Button>
            ) : (
              <Button variant="danger" icon="trash" onClick={() => reply(true)}>
                {asking?.action ?? 'Delete'}
              </Button>
            )}
          </>
        }
      />
    </Ask.Provider>
  );
}

export const useConfirm = () => useContext(Ask);
