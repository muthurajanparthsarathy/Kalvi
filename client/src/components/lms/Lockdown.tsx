'use client';

/**
 * An exercise's security rules while a student answers (Security in the exercise form) — in the browser, so best effort:
 * leaving the page is counted (and past its limit, the work is handed in), copy / cut / paste, right click, developer-tool
 * keys and printing are blocked, reloading is blocked and following a link asks first, and full screen is required
 * (leaving it is counted). Closing the window or tab always asks first (the browser's own Leave site?), rules or not,
 * until it's handed in or closed from its own Exit (release). What was seen goes with the hand-in (`counts`), for the teacher. The start card says
 * what's on before they begin — full screen needs that click.
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { Icon } from '@/lib/icons';
import type { Proctor, Security } from '@/lib/lms';
import { isLeavingSignedOut } from '@/lib/signedOut';

const LEAVE = 'Leave this page? What you answered isn’t handed in.';

/** `initial`: what a try carried on (a reload, another window) had seen already — its counts go on from there. */
export function useLockdown(security: Security, { onForce, notice, initial }: { onForce: (why: 'TABS') => void; notice: (message: string) => void; initial?: Omit<Proctor, 'forced'> }) {
  const [counts, setCounts] = useState<Proctor>(() => ({ tabSwitches: initial?.tabSwitches ?? 0, copyBlocked: initial?.copyBlocked ?? 0, fullscreenExits: initial?.fullscreenExits ?? 0 }));
  const [outOfFull, setOutOfFull] = useState(false);
  const latest = useRef({ counts, onForce, notice });
  latest.current = { counts, onForce, notice };
  // Handed in (or cancelled): leaving is fine now.
  const done = useRef(false);

  useEffect(() => {
    const off: Array<() => void> = [];
    const on = (target: Document | Window, type: string, fn: (e: Event) => void, capture = false) => {
      target.addEventListener(type, fn, capture);
      off.push(() => target.removeEventListener(type, fn, capture));
    };
    if (security.tabSwitch)
      on(document, 'visibilitychange', () => {
        if (document.visibilityState !== 'hidden' || done.current) return;
        const n = latest.current.counts.tabSwitches + 1;
        setCounts((c) => ({ ...c, tabSwitches: n }));
        if (n > security.tabLimit) latest.current.onForce('TABS');
        else latest.current.notice(`You left the page — ${n} of ${security.tabLimit} allowed. Any more and it’s handed in automatically.`);
      });
    if (security.copyPaste)
      // Caught on the way in, before the code editor (which pastes by itself) gets it.
      for (const type of ['copy', 'cut', 'paste'])
        on(
          document,
          type,
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            setCounts((c) => ({ ...c, copyBlocked: c.copyBlocked + 1 }));
            latest.current.notice('Copy and paste are off for this exercise');
          },
          true,
        );
    if (security.rightClick) on(document, 'contextmenu', (e) => e.preventDefault());
    if (security.devTools || security.printing || security.leaveWarning)
      on(
        document,
        'keydown',
        (ev) => {
          const e = ev as KeyboardEvent;
          const k = e.key.toLowerCase();
          const mod = e.ctrlKey || e.metaKey;
          const dev = e.key === 'F12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) || (mod && k === 'u');
          const print = mod && k === 'p';
          const reload = e.key === 'F5' || (mod && k === 'r');
          if ((security.devTools && dev) || (security.printing && print) || (security.leaveWarning && reload)) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        true,
      );
    if (security.printing) {
      const style = document.createElement('style');
      style.textContent = '@media print { body { display: none !important; } }';
      document.head.appendChild(style);
      off.push(() => style.remove());
    }
    // Closing the tab or window (its ×, Ctrl+W, the browser closing): always asked first while it's being answered.
    on(window, 'beforeunload', (e) => {
      // Handed in, closed from its own Exit, or closing because the browser signed out (its answers saved first).
      if (done.current || isLeavingSignedOut()) return;
      e.preventDefault();
      (e as BeforeUnloadEvent).returnValue = '';
    });
    if (security.leaveWarning) {
      // Links inside the app (the sidebar, breadcrumbs) don't unload the page — ask on those too.
      on(
        document,
        'click',
        (e) => {
          const a = (e.target as Element).closest?.('a[href]');
          if (!a || done.current || a.getAttribute('target') === '_blank') return;
          if (!window.confirm(LEAVE)) {
            e.preventDefault();
            e.stopPropagation();
          } else done.current = true;
        },
        true,
      );
    }
    if (security.fullscreen) {
      // The window may never have got into full screen at all — it opened in a tab of its own (nothing was clicked in
      // it), or the browser turned the request down. Then the gate is up from the start, and its button — the click the
      // browser wants — puts it in. Without this the rule was simply off: nothing ever asked for full screen again.
      if (!document.fullscreenElement && !done.current) setOutOfFull(true);
      on(document, 'fullscreenchange', () => {
        if (document.fullscreenElement) return setOutOfFull(false);
        if (done.current) return;
        setCounts((c) => ({ ...c, fullscreenExits: c.fullscreenExits + 1 }));
        setOutOfFull(true);
      });
    } else setOutOfFull(false);
    return () => off.forEach((f) => f());
  }, [security]);

  return {
    counts,
    outOfFull,
    /** Handed in, or the form closed: leaving and full screen are free again. */
    release: () => {
      done.current = true;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
    },
    enterFull: () => void document.documentElement.requestFullscreen?.().catch(() => null),
  };
}

/** What's on while they answer, in words — the instructions page and the start card. */
export function rulesOf(security: Security, timeLimit: number | null, autoTimed: boolean, note?: string) {
  return [
    note,
    security.fullscreen && 'It opens in full screen — leaving full screen is counted.',
    security.tabSwitch && (security.tabLimit ? `Leaving this page (another tab or window) is counted — after ${security.tabLimit} time${security.tabLimit === 1 ? '' : 's'}, it’s handed in automatically.` : 'Leaving this page (another tab or window) hands it in automatically.'),
    security.copyPaste && 'Copy and paste are off.',
    security.leaveWarning && 'Reloading the page is off, and following a link out of it asks first.',
    autoTimed && timeLimit && `You have ${timeLimit} minute${timeLimit === 1 ? '' : 's'} — it’s handed in automatically when time is up.`,
    security.warnAt > 0 && `You’re warned ${security.warnAt} minute${security.warnAt === 1 ? '' : 's'} before time is up.`,
    (security.devTools || security.rightClick || security.printing) && [security.rightClick && 'right click', security.printing && 'printing', security.devTools && 'developer tools'].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()) + ' are off.',
  ].filter(Boolean) as string[];
}

/** What's on, before they begin — Start (full screen needs this click). */
export function StartCard({ security, timeLimit, autoTimed, onStart, note, title = 'Before you start', action = 'Start' }: { security: Security; timeLimit: number | null; autoTimed: boolean; onStart: () => void; note?: string; title?: string; action?: string }) {
  const rules = rulesOf(security, timeLimit, autoTimed, note);
  return (
    <section className="flex flex-col gap-3 rounded-12 border border-card bg-white p-5">
      <div className="flex items-center gap-2">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-8 bg-shell text-ink-2">
          <Icon name="lock" size={15} />
        </span>
        <span className="text-15 font-semibold text-ink">{title}</span>
      </div>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-13 text-ink-2">
        {rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {(security.tabSwitch || security.copyPaste || security.fullscreen) && <p className="text-12 text-ink-3">Your teacher sees how often the page was left, copying was tried and full screen was left.</p>}
      <Button variant="primary" size="lg" icon="nav" className="self-start" onClick={onStart}>
        {action}
      </Button>
    </section>
  );
}

/** Out of full screen: back to it (a click, which the browser needs). */
export function FullScreenGate({ exits, onBack }: { exits: number; onBack: () => void }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(23,24,27,.72)] p-4">
      <div className="flex max-w-[420px] flex-col items-center gap-3 rounded-14 bg-white p-6 text-center shadow-pop">
        <Icon name="warn" size={22} className="text-warn-text" />
        <span className="text-15 font-semibold text-ink">{exits ? 'Back to full screen' : 'This exercise needs full screen'}</span>
        <p className="text-13 text-ink-3">{exits ? `This exercise is answered in full screen. Leaving it is counted — ${exits} time${exits === 1 ? '' : 's'} so far.` : 'This exercise is answered in full screen. Leaving it is counted.'}</p>
        <Button variant="primary" onClick={onBack}>
          {exits ? 'Return to full screen' : 'Go full screen'}
        </Button>
      </div>
    </div>
  );
}
