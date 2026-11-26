import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { errors } from './errors.js';
import { dbUnavailable } from '../db/prisma.js';

/** Backoff between retries of a read that found the database busy or the pooler full. */
const READ_RETRY_DELAYS_MS = [150, 450];

/**
 * Typed async handler: returned values are sent as JSON.
 *
 * A read that fails because the database was momentarily out of connections
 * (Supabase's pooler full, pool timeout) is retried a couple of times before it
 * becomes a 503 — a free slot usually appears within a few hundred milliseconds.
 * Only GET/HEAD is retried, so nothing is ever applied twice.
 */
export const h =
  (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  async (req, res, next) => {
    const retryable = req.method === 'GET' || req.method === 'HEAD';
    for (let attempt = 0; ; attempt++) {
      try {
        const out = await fn(req, res, next);
        if (out !== undefined && !res.headersSent) res.json(out);
        return;
      } catch (e) {
        const delay = READ_RETRY_DELAYS_MS[attempt];
        if (!retryable || res.headersSent || delay === undefined || !dbUnavailable(e)) {
          next(e);
          return;
        }
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  };

/** Zod's built-in wording ("Too big: expected number to be <=20") in plain words; messages a schema sets pass through. */
function plainMessage(i: z.core.$ZodIssue): string {
  if (i.code === 'too_big' && i.message.startsWith('Too big')) {
    const max = Number(i.maximum);
    return i.origin === 'string' ? `Keep it to ${max} characters or fewer` : i.origin === 'array' || i.origin === 'set' ? `Up to ${max} allowed` : `Must be ${max} or less`;
  }
  if (i.code === 'too_small' && i.message.startsWith('Too small')) {
    const min = Number(i.minimum);
    return i.origin === 'string' ? (min <= 1 ? 'This is required' : `Needs at least ${min} characters`) : i.origin === 'array' || i.origin === 'set' ? `Add at least ${min}` : `Must be ${min} or more`;
  }
  return i.message;
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw errors.validation(
      'Some fields need attention',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: plainMessage(i), code: i.code })),
    );
  }
  return r.data;
}

export function clientIp(req: Request): string | undefined {
  return req.ip ?? req.socket.remoteAddress ?? undefined;
}

export function param(req: Request, name: string): string {
  const v = req.params[name];
  if (typeof v !== 'string' || !v) throw errors.badRequest(`Missing ${name}`);
  return v;
}
