'use client';

/**
 * Answering in its own window, as SmartCliff LMS does it. A list's Start / Continue / Take again opens the exercise's
 * instructions in a new window (`openExam`); its Start begins a try kept on the server (server: work.ts → Answering),
 * and the questions take that window. What's answered is saved as it goes (`useAutosave`), the time is the server's
 * (`useServerClock`), and a hand-in tells the course's own window to show it (`useHandIns`).
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import type { ActivityItem } from './lms';

/** The exercise's instructions — the window's first page. */
export const examHref = (activityId: string) => `/exam/${activityId}`;
/** Its questions, once a try has started. */
export const answerHref = (activityId: string) => `/exam/${activityId}/answer`;
/** Staff sitting it themselves to check it: the students' own screens, with nothing written down. */
export const previewHref = (activityId: string) => `/exam/${activityId}/preview`;
/** Mock: every question read back as it was written, one at a time — a page of its own, like Preview. */
export const mockHref = (activityId: string, at = 0) => `/exam/${activityId}/mock${at > 0 ? `?at=${at}` : ''}`;

/** Opens the exercise in its own window (a click: browsers let only those open one). Nothing of this window goes with it. */
export function openExam(activityId: string, preview = false) {
  window.open(preview ? previewHref(activityId) : examHref(activityId), '_blank', 'noopener,noreferrer');
}

/**
 * Mock in a window of its own, opened at the question asked for. `noopener` is left off on purpose: the window tells
 * this one which question to edit (`tellMockEdit`), and closes itself.
 */
export function openMock(activityId: string, at = 0) {
  window.open(mockHref(activityId, at), `kalvi-mock-${activityId}`);
}

const MOCK_CHANNEL = 'kalvi-lms-mock-edit';
/** From the Mock window: Edit this question — the course's window opens it in the question form. */
export function tellMockEdit(activityId: string, questionId: string) {
  try {
    const c = new BroadcastChannel(MOCK_CHANNEL);
    c.postMessage({ activityId, questionId });
    c.close();
  } catch {
    // An old browser: the Mock window just closes, and the question is opened by hand.
  }
}
/** The course's window, while Mock is open in another: Edit this question there opens it here. */
export function useMockEdits(activityId: string, onEdit: (questionId: string) => void) {
  const latest = useRef(onEdit);
  latest.current = onEdit;
  useEffect(() => {
    let c: BroadcastChannel | null = null;
    try {
      c = new BroadcastChannel(MOCK_CHANNEL);
      c.onmessage = (e: MessageEvent<{ activityId?: string; questionId?: string }>) => {
        const m = e.data ?? {};
        if (m.activityId === activityId && m.questionId) latest.current(m.questionId);
      };
    } catch {
      return;
    }
    return () => c?.close();
  }, [activityId]);
}

const CHANNEL = 'kalvi-lms-work';
/** Says, to every window of the app, that work was handed in (or a try started) — their lists show it at once. */
export function tellHandIn(activityId: string) {
  try {
    const c = new BroadcastChannel(CHANNEL);
    c.postMessage({ activityId });
    c.close();
  } catch {
    // An old browser: the course's window shows it when next loaded.
  }
}
/** The course's window: work handed in in another window shows at once. */
export function useHandIns() {
  const qc = useQueryClient();
  useEffect(() => {
    let c: BroadcastChannel | null = null;
    try {
      c = new BroadcastChannel(CHANNEL);
      c.onmessage = () => void qc.invalidateQueries({ queryKey: ['lms'] });
    } catch {
      return;
    }
    return () => c?.close();
  }, [qc]);
}

/** The server's time, as the server last said it — the countdown follows it, whatever this computer's clock says. */
export function useServerClock(serverNow: string | null) {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (serverNow) setOffset(Date.parse(serverNow) - Date.now());
  }, [serverNow]);
  return useCallback(() => Date.now() + offset, [offset]);
}

export type SaveState = 'saved' | 'saving' | 'waiting' | 'offline';
type Saved = { savedAt: string; now: string; endsAt: string | null; autoSubmit: boolean };

/** How long after a change the answers are saved, and how often what the browser has seen is sent anyway. */
const AFTER_CHANGE_MS = 2_000;
const EVERY_MS = 30_000;

/**
 * Saves a try's answers as they go: a moment after each change, every half minute, and once more as the window closes.
 * `onOver`: the server handed the try in already (its time was up, or the exercise closed) — 409.
 */
export function useAutosave({ activityId, tryId, payload, enabled, onSaved, onOver }: { activityId: string; tryId: string | null; payload: () => Record<string, unknown>; enabled: boolean; onSaved: (s: Saved) => void; onOver: (message: string) => void }) {
  const [state, setState] = useState<SaveState>('saved');
  const dirty = useRef(false);
  /** The save on its way: another call waits for it rather than sending a second. */
  const inFlight = useRef<Promise<boolean> | null>(null);
  const latest = useRef({ payload, onSaved, onOver, tryId, enabled });
  latest.current = { payload, onSaved, onOver, tryId, enabled };
  const path = `/lms/activities/${activityId}/try`;

  /** Saves now. true: nothing is left only in the browser (saved, nothing to save, or handed in already); false: it couldn't. */
  const save = useCallback(async (): Promise<boolean> => {
    const l = latest.current;
    if (!l.enabled || !l.tryId) return true;
    if (inFlight.current) return inFlight.current;
    const job = (async () => {
      dirty.current = false;
      setState('saving');
      try {
        const r = await api.put<Saved>(path, { attempt: l.tryId, ...l.payload() });
        setState(dirty.current ? 'waiting' : 'saved');
        l.onSaved(r);
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setState('saved');
          latest.current.onOver(e.message);
          return true;
        }
        // Offline, or the server busy: kept here, and tried again.
        dirty.current = true;
        setState('offline');
        return false;
      }
    })();
    inFlight.current = job;
    try {
      return await job;
    } finally {
      inFlight.current = null;
    }
  }, [path]);

  /** Something changed: saved a moment from now. */
  const changed = useCallback(() => {
    dirty.current = true;
    setState((s) => (s === 'offline' ? s : 'waiting'));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const soon = window.setInterval(() => {
      if (dirty.current) void save();
    }, AFTER_CHANGE_MS);
    const always = window.setInterval(() => void save(), EVERY_MS);
    // The window closing: one last save that outlives it (best effort — a large answer may not fit).
    const last = () => {
      const l = latest.current;
      if (!dirty.current || !l.tryId || !l.enabled) return;
      void fetch(api.url(path), { method: 'PUT', credentials: 'include', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempt: l.tryId, ...l.payload() }) }).catch(() => null);
    };
    window.addEventListener('pagehide', last);
    return () => {
      window.clearInterval(soon);
      window.clearInterval(always);
      window.removeEventListener('pagehide', last);
    };
  }, [enabled, save, path]);

  return { state, changed, saveNow: save };
}

/**
 * A student's way in from a list, as SmartCliff LMS words it: Continue (an attempt being answered), Start (`first`),
 * Retake (an assessment with attempts left, or an assignment not marked yet — the new hand-in replaces the one before),
 * Redo (sent back to redo). Null: nothing to answer now (not open yet, closed, marked, no attempts left) — the list links
 * to the exercise instead. `hint`: what it means, for the button's tooltip.
 */
export function takeOf(a: ActivityItem, first = 'Start'): { label: string; hint: string } | null {
  if (a.answering) return { label: 'Continue', hint: a.answering.endsAt ? 'Carry on — the time keeps running' : 'Carry on where you left off' };
  const now = Date.now();
  const open = a.status === 'PUBLISHED' && !(a.opensAt && Date.parse(a.opensAt) > now) && (!(a.dueAt && Date.parse(a.dueAt) < now) || (a.allowLate && !(a.cutOffAt && Date.parse(a.cutOffAt) < now)));
  if (!open) return null;
  if (!a.mine) return { label: first, hint: 'Opens in its own window' };
  if (a.kind === 'ASSESSMENT') {
    const used = a.mine.attempt;
    if (a.attempts === 0) return { label: 'Retake', hint: `Attempt ${used} used · no limit` };
    const left = a.attempts - used;
    return left <= 0 ? null : { label: 'Retake', hint: `Attempt ${used} of ${a.attempts} used · ${left} left` };
  }
  if (a.mine.status === 'GRADED') return null;
  return a.mine.status === 'RETURNED' ? { label: 'Redo', hint: 'Sent back to redo — hand it in again' } : { label: 'Retake', hint: 'Your new hand-in replaces the one before, until it’s marked' };
}
