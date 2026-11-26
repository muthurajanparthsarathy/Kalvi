/**
 * Signing in and out, in the log.
 *
 * Every other row is written where the change happens; these two have no handler of ours to write them — Better Auth
 * owns /api/auth/*. A session created (a password accepted, an invite taken up, the dev persona switcher) is a sign-in;
 * a sign-out that the browser was actually signed in for is a sign-out. Both are `core` records, so anyone who may read
 * logs at all sees them.
 */
import type { NextFunction, Request, Response } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { audit } from '../core/audit.js';
import { prisma } from '../db/prisma.js';
import { clientIp } from '../lib/http.js';
import { logger } from '../lib/logger.js';

const WHO = { id: true, name: true, collegeId: true, kind: true } as const;

/** A session was created for this person: write it down. Never throws — a log must not stop anyone signing in. */
export async function logSignIn(userId: string, at: { ip?: string | null; userAgent?: string | null }) {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: WHO });
    if (!u) return;
    await audit(
      { collegeId: u.collegeId, actorId: u.id, actorName: u.name, ip: at.ip ?? null, userAgent: at.userAgent ?? null, source: u.kind === 'STUDENT' ? 'student_app' : 'web' },
      { action: 'sign_in', entityType: 'session', entityId: u.id, summary: `${u.name} signed in` },
    );
  } catch (err) {
    logger.error({ err }, 'sign-in log failed');
  }
}

/**
 * Mounted on POST /api/auth/sign-out, before Better Auth answers it: who is signed in has to be read while the cookie
 * is still good, and the row written only once the sign-out itself went through.
 */
export function signOutLog(auth: { api: { getSession: (a: { headers: Headers }) => Promise<{ user?: { id?: string } } | null> } }) {
  return (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      try {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
        const userId = session?.user?.id;
        if (!userId) return;
        const u = await prisma.user.findUnique({ where: { id: userId }, select: WHO });
        if (!u) return;
        res.on('finish', () => {
          if (res.statusCode >= 400) return;
          void audit(
            { collegeId: u.collegeId, actorId: u.id, actorName: u.name, ip: clientIp(req) ?? null, userAgent: req.get('user-agent') ?? null, source: u.kind === 'STUDENT' ? 'student_app' : 'web' },
            { action: 'sign_out', entityType: 'session', entityId: u.id, summary: `${u.name} signed out` },
          );
        });
      } catch (err) {
        logger.debug({ err }, 'sign-out log skipped');
      } finally {
        next();
      }
    })();
  };
}
