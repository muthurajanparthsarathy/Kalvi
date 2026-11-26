'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/lib/icons';

type ToastInput = { message: ReactNode; tone?: 'success' | 'error' | 'info'; undo?: () => void | Promise<void>; duration?: number };
type ToastItem = ToastInput & { id: number };

const Ctx = createContext<{ toast: (t: ToastInput) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const remove = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const toast = useCallback((t: ToastInput) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-6 left-1/2 z-[80] flex -translate-x-1/2 flex-col items-center gap-2">
        {items.map((t) => (
          <ToastView key={t.id} item={t} onDone={() => remove(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastView({ item, onDone }: { item: ToastItem; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(onDone, item.duration ?? (item.undo ? 7000 : 4500));
    return () => clearTimeout(t);
  }, [item, onDone]);
  const color = item.tone === 'error' ? '#F4A79D' : item.tone === 'info' ? '#C9CCD3' : '#8FD3BE';
  return (
    <div role={item.tone === 'error' ? 'alert' : 'status'} className="pointer-events-auto flex min-w-[300px] max-w-[520px] animate-up items-center gap-2.5 rounded-10 bg-ink px-3 py-2.5 text-13 text-white shadow-toast">
      <Icon name={item.tone === 'error' ? 'warn' : item.tone === 'info' ? 'info' : 'check'} style={{ color }} />
      <span className="flex-grow">{item.message}</span>
      {item.undo && (
        <button
          type="button"
          disabled={busy}
          className="rounded-6 px-1.5 text-[#A9ADB6] hover:text-white focus-visible:shadow-focus"
          onClick={async () => {
            setBusy(true);
            try {
              await item.undo?.();
            } finally {
              onDone();
            }
          }}
        >
          Undo
        </button>
      )}
      <button type="button" aria-label="Dismiss" className="text-[#7C808A] hover:text-white" onClick={onDone}>
        <Icon name="x" size={12} />
      </button>
    </div>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast outside ToastProvider');
  return ctx.toast;
}
