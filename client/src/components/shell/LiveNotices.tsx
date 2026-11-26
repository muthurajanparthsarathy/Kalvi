'use client';

/**
 * Live notices: while someone is signed in, the server pushes each new notification the moment it's made
 * (Server-Sent Events, /api/notifications/stream). It pops up at the top right like a push notification — click to
 * open it, ✕ to close, gone by itself after a few seconds (three at most) — and the inbox and its unread count refresh.
 * If the connection drops (an API restart, a network blip, a sleeping laptop) it reconnects by itself and the inbox
 * catches up. Made inactive by the college: the server signs the tab out — it goes straight to sign-in, which says why.
 */
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/lib/icons';
import { tellSignedOut } from '@/lib/signedOut';

type Notice = { moduleKey: string; eventKey: string; title: string; body: string | null; href: string | null; createdAt: string };
type Shown = Notice & { id: number };

const SHOW_MS = 8000;

export function LiveNotices() {
  const qc = useQueryClient();
  const router = useRouter();
  const [shown, setShown] = useState<Shown[]>([]);
  const seq = useRef(0);
  const close = useCallback((id: number) => setShown((xs) => xs.filter((x) => x.id !== id)), []);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let stream: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = 2000;
    let stopped = false;
    const connect = () => {
      clearTimeout(retry);
      if (stopped || (stream && stream.readyState !== EventSource.CLOSED)) return;
      stream = new EventSource('/api/notifications/stream');
      // (Re)connected: anything that came while it was down shows in the inbox and its count.
      stream.addEventListener('open', () => {
        wait = 2000;
        void qc.invalidateQueries({ queryKey: ['notifications'] });
      });
      // The browser retries a dropped stream by itself — but gives up for good on an error answer (the API
      // restarting behind the proxy), so then this tries again, waiting a little longer each time (30 s at most).
      stream.addEventListener('error', () => {
        if (stream?.readyState !== EventSource.CLOSED) return;
        retry = setTimeout(connect, wait);
        wait = Math.min(wait * 2, 30_000);
      });
      stream.addEventListener('signed_out', () => {
        stopped = true;
        stream?.close();
        // The session is gone already; clear its cookie too, then a fresh page (nothing of theirs left in memory).
        void fetch('/api/auth/sign-out', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' })
          .catch(() => undefined)
          .finally(() => (tellSignedOut(), window.location.replace('/sign-in?reason=deactivated')));
      });
      stream.addEventListener('notice', (e) => {
        let n: Notice;
        try {
          n = JSON.parse((e as MessageEvent<string>).data) as Notice;
        } catch {
          return;
        }
        // The inbox, its unread count, and the module's own lists (Approvals …) catch up.
        void qc.invalidateQueries({ queryKey: ['notifications'] });
        void qc.invalidateQueries({ queryKey: [n.moduleKey] });
        setShown((xs) => [{ ...n, id: ++seq.current }, ...xs].slice(0, 3));
      });
    };
    // Back online, or back to the tab: reconnect at once if it had given up.
    const now = () => {
      wait = 2000;
      if (document.visibilityState === 'visible') connect();
    };
    connect();
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      stopped = true;
      clearTimeout(retry);
      stream?.close();
      window.removeEventListener('online', now);
      document.removeEventListener('visibilitychange', now);
    };
  }, [qc]);

  if (!shown.length) return null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 top-4 z-[90] flex w-[360px] max-w-[calc(var(--app-w)-32px)] flex-col gap-2">
      {shown.map((n) => (
        <PushCard
          key={n.id}
          n={n}
          onClose={() => close(n.id)}
          onOpen={() => {
            close(n.id);
            if (n.href) router.push(n.href);
          }}
        />
      ))}
    </div>
  );
}

/** One notice: the icon, its title and a line of detail — click to open, ✕ to close; it leaves by itself (not while hovered). */
function PushCard({ n, onClose, onOpen }: { n: Shown; onClose: () => void; onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (hover) return;
    const t = setTimeout(onClose, SHOW_MS);
    return () => clearTimeout(t);
  }, [hover, onClose]);
  return (
    <div
      role="status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="pointer-events-auto flex animate-slide items-start gap-3 rounded-12 border border-hairline bg-white p-3 shadow-toast"
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-row text-accent-ink" aria-hidden="true">
        <Icon name="inbox" size={15} />
      </span>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left" title={n.href ? 'Open' : undefined}>
        <span className="text-11 font-medium uppercase tracking-[.04em] text-ink-4">New notification · now</span>
        <b className="line-clamp-2 text-13 font-semibold text-ink">{n.title}</b>
        {n.body && <span className="line-clamp-2 text-12 text-ink-3">{n.body}</span>}
        {n.href && <span className="pt-0.5 text-12 font-medium text-link">Open</span>}
      </button>
      <button type="button" aria-label="Close" onClick={onClose} className="-mr-1 -mt-1 rounded-6 p-1 text-danger hover:bg-danger hover:text-white">
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}
