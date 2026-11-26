/**
 * A sign-out reaches every window of the app — an exercise's own window (lib/exam openExam), Try it yourself, any other
 * tab of it. Before it happens, windows with work in hand finish it (an exercise saves its answers: `useBeforeSignOut`),
 * waited for a few seconds at most. Once signed out, they hear of it at once (a broadcast, and the storage event for
 * browsers without one) and close themselves; one the browser won't let a page close (opened by hand, not from the app)
 * goes to the sign-in page instead. The window that signed out stays, on the sign-in page.
 * A window that missed it checks again whenever it comes back into view: signed out, to the sign-in page.
 */
import { useEffect, useRef } from 'react';

const CHANNEL = 'kalvi-auth';
const KEY = 'kalvi-signed-out';

/** This window is signing out: what it says to the others isn't for itself. */
let signingOutHere = false;
/** Leaving because the browser signed out: nothing should stop it (Lockdown's Leave site? stays quiet). */
let leaving = false;
export const isLeavingSignedOut = () => leaving;

/** This window's name in the conversation below. */
const me = Math.random().toString(36).slice(2);

type Message = 'signed-out' | { type: 'signing-out'; id: string } | { type: 'busy' | 'ready'; to: string; from: string };

/** What this window must finish before the browser signs out (an exercise: saving its answers). */
const beforeSignOut = new Set<() => Promise<unknown>>();
/** Run `fn` (and wait for it, a few seconds at most) before this browser signs out in any window. */
export function useBeforeSignOut(fn: () => Promise<unknown>) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const run = () => latest.current();
    beforeSignOut.add(run);
    return () => {
      beforeSignOut.delete(run);
    };
  }, []);
}
const finishWork = () => Promise.race([Promise.allSettled([...beforeSignOut].map((f) => f())), new Promise((done) => setTimeout(done, 3_000))]);

/**
 * Before signing out: every window with work in hand finishes it — they say so at once ("busy"), then each when it's
 * done ("ready"); this waits for them all, 4 seconds at most. This window's own work too.
 */
export async function readyForSignOut() {
  signingOutHere = true;
  const own = beforeSignOut.size ? finishWork() : Promise.resolve();
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL);
  } catch {
    return void (await own);
  }
  const id = Math.random().toString(36).slice(2);
  const busy = new Set<string>();
  const ready = new Set<string>();
  const others = new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(settle);
      clearTimeout(cap);
      resolve();
    };
    const check = () => [...busy].every((b) => ready.has(b)) && finish();
    ch!.onmessage = (e: MessageEvent<Message>) => {
      const m = e.data;
      if (typeof m !== 'object' || !('to' in m) || m.to !== id) return;
      busy.add(m.from);
      if (m.type === 'ready') {
        ready.add(m.from);
        check();
      }
    };
    const settle = window.setTimeout(check, 250);
    const cap = window.setTimeout(finish, 4_000);
    ch!.postMessage({ type: 'signing-out', id } satisfies Message);
  });
  await Promise.all([own, others]);
  ch.close();
}

/** Says, to every other window of the app, that this browser has signed out. */
export function tellSignedOut() {
  signingOutHere = true;
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage('signed-out' satisfies Message);
    ch.close();
  } catch {
    // No broadcast here: the storage event below still reaches the others.
  }
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage blocked: the others find out on their next check.
  }
  // Signed in again later in this same window (no reload): it hears the next one's sign-out like any other.
  window.setTimeout(() => (signingOutHere = false), 3_000);
}

/** To the sign-in page — and back to this page once signed in again. */
export function toSignIn() {
  const next = `${window.location.pathname}${window.location.search}`;
  window.location.replace(`/sign-in?next=${encodeURIComponent(next)}`);
}

/** Signed out in another window: this one closes — or, when the browser won't let it, goes to the sign-in page. */
function leave() {
  if (signingOutHere || leaving) return;
  leaving = true;
  window.close();
  window.setTimeout(() => {
    if (!window.closed) toSignIn();
  }, 300);
}

/** Still signed in? Not (the server says so): to the sign-in page. No answer (offline): nothing — it's asked again later. */
export async function checkSignedIn() {
  try {
    const r = await fetch('/api/me', { credentials: 'include', cache: 'no-store' });
    if (r.status === 401) toSignIn();
  } catch {
    // Offline: the page says so already; asked again on the next move.
  }
}

/** Every window of the app: finishes its work before a sign-out, then closes (or goes to sign-in) once signed out. */
export function useSignedOutGuard({ checkOnShow = true }: { checkOnShow?: boolean } = {}) {
  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(CHANNEL);
      ch.onmessage = (e: MessageEvent<Message>) => {
        const m = e.data;
        if (m === 'signed-out') return leave();
        if (typeof m === 'object' && m.type === 'signing-out' && !signingOutHere && beforeSignOut.size) {
          ch?.postMessage({ type: 'busy', to: m.id, from: me } satisfies Message);
          void finishWork().then(() => ch?.postMessage({ type: 'ready', to: m.id, from: me } satisfies Message));
        }
      };
    } catch {
      ch = null;
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) leave();
    };
    const onShow = () => {
      if (document.visibilityState === 'visible') void checkSignedIn();
    };
    window.addEventListener('storage', onStorage);
    if (checkOnShow) {
      document.addEventListener('visibilitychange', onShow);
      window.addEventListener('focus', onShow);
    }
    return () => {
      ch?.close();
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [checkOnShow]);
}
