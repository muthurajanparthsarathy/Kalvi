/**
 * Live notices for the people signed in right now (Server-Sent Events): each open tab keeps a stream
 * (GET /api/notifications/stream) and notify() pushes every new notice down it at once — the toast and the inbox
 * update without a refresh. In-process: one API server holds the streams (several would share them over pub/sub).
 */
import type { Response } from 'express';

const streams = new Map<string, Set<Response>>();

/** Keep a person's stream open; returns how to let it go (when the tab closes). */
export function openStream(userId: string, res: Response) {
  const mine = streams.get(userId) ?? new Set<Response>();
  mine.add(res);
  streams.set(userId, mine);
  return () => {
    mine.delete(res);
    if (!mine.size) streams.delete(userId);
  };
}

/** An event to everyone of these people who has a tab open (none open: nothing to do — the inbox has it). */
export function pushTo(userIds: string[], event: string, data: unknown) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const id of new Set(userIds))
    for (const res of streams.get(id) ?? []) {
      try {
        res.write(line);
      } catch {
        /* a closed tab — dropped on its close event */
      }
    }
}

/**
 * Sign these people out of every tab they have open, now (made inactive): each tab is told why — it goes to sign-in,
 * which says so — and its stream ends. Their sessions are already gone, so it can't come back.
 */
export function signOutLive(userIds: string[], reason: 'deactivated') {
  pushTo(userIds, 'signed_out', { reason });
  for (const id of new Set(userIds))
    for (const res of streams.get(id) ?? []) {
      try {
        res.end();
      } catch {
        /* already closed */
      }
    }
}

/** How many tabs are listening (for tests and health). */
export const openStreams = () => [...streams.values()].reduce((n, s) => n + s.size, 0);
