import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../auth/auth.js';
import { prisma } from '../db/prisma.js';
import { cachedAccess, onAccessCacheClear, type Access } from '../core/permissions/access.js';
import { clock } from '../lib/clock.js';
import { errors } from '../lib/errors.js';
import { clientIp } from '../lib/http.js';
import { logger } from '../lib/logger.js';

export type CtxUser = {
  id: string;
  name: string;
  email: string;
  collegeId: string | null;
  isPlatformAdmin: boolean;
  platformTitle: string | null;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
  departmentId: string | null;
  degreeId: string | null;
  sectionId: string | null;
  batchId: string | null;
  designation: string | null;
};

export type RequestContext = {
  userId: string;
  user: CtxUser;
  /** Tenant — always from the session, never from the client. */
  collegeId: string | null;
  isPlatformAdmin: boolean;
  access: Access | null;
  /** Signed in with a temporary password: nothing but choosing a new one until it's changed (app.ts). */
  mustChangePassword?: boolean;
  ip?: string;
  userAgent?: string;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: RequestContext;
    }
  }
}

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  collegeId: true,
  isPlatformAdmin: true,
  platformTitle: true,
  kind: true,
  departmentId: true,
  degreeId: true,
  sectionId: true,
  batchId: true,
  designation: true,
  status: true,
  deletedAt: true,
  lastActiveAt: true,
  mustChangePassword: true,
} as const;

/** The signed-in person's row, reused for a short while (cleared with the access cache after any save). */
const USER_TTL = 30_000;
const userCache = new Map<string, { at: number; u: Awaited<ReturnType<typeof loadUser>> }>();
onAccessCacheClear(() => userCache.clear());
const loadUser = (id: string) => prisma.user.findUnique({ where: { id }, select: USER_SELECT });
async function userOf(id: string) {
  const hit = userCache.get(id);
  if (hit && Date.now() - hit.at < USER_TTL) return hit.u;
  const u = await loadUser(id);
  userCache.set(id, { at: Date.now(), u });
  return u;
}

/** Waits before trying a failed session lookup again. */
const RETRY_MS = [300, 900];

/**
 * Resolves the Better Auth session (if any) into req.ctx. A lookup that fails — the database busy or out of reach
 * (Better Auth throws only then; a bad or expired cookie is simply no session) — is tried again, then answered 503.
 * Never as signed out: that would send the person back to the sign-in page over a passing database hiccup.
 */
export async function attachContext(req: Request, _res: Response, next: NextFunction) {
  let failure: unknown = null;
  for (let i = 0; i <= RETRY_MS.length; i++) {
    if (i) await new Promise((r) => setTimeout(r, RETRY_MS[i - 1]));
    try {
      await resolveContext(req);
      return next();
    } catch (err) {
      failure = err;
    }
  }
  logger.warn({ err: failure }, 'session lookup failed');
  next(errors.unavailable());
}

async function resolveContext(req: Request) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return;
  const u = await userOf(session.user.id);
  if (!u || u.deletedAt || u.status === 'DISABLED') return;

  const access = u.collegeId ? await cachedAccess(u.collegeId, u) : null;
  req.ctx = {
    userId: u.id,
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      collegeId: u.collegeId,
      isPlatformAdmin: u.isPlatformAdmin,
      platformTitle: u.platformTitle,
      kind: u.kind,
      departmentId: u.departmentId,
      degreeId: u.degreeId,
      sectionId: u.sectionId,
      batchId: u.batchId,
      designation: u.designation,
    },
    collegeId: u.collegeId,
    isPlatformAdmin: u.isPlatformAdmin,
    access,
    mustChangePassword: u.mustChangePassword,
    ip: clientIp(req),
    userAgent: req.get('user-agent') ?? undefined,
  };

  // Throttled "last active" stamp (at most every 5 minutes).
  const now = clock.now();
  if (!u.lastActiveAt || now.getTime() - u.lastActiveAt.getTime() > 5 * 60_000) {
    prisma.user.update({ where: { id: u.id }, data: { lastActiveAt: now } }).catch(() => undefined);
  }
}
