import { Router } from 'express';
import { z } from 'zod';
import { issueSession } from '../auth/auth.js';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { PERSONAS } from '../dev/personas.js';
import { errors } from '../lib/errors.js';
import { h, parse } from '../lib/http.js';
import { logger } from '../lib/logger.js';

/**
 * Dev-only persona switcher. Mounted only when ENABLE_PERSONA_SWITCHER=1 and
 * NODE_ENV !== production; every handler re-checks to be safe.
 */
export const devRouter = Router();

devRouter.use((_req, _res, next) => {
  if (!env.personaSwitcher) return next(errors.notFound());
  next();
});

devRouter.get(
  '/personas',
  h(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: PERSONAS.map((p) => p.email) } },
      select: { email: true, id: true },
    });
    const byEmail = new Map(users.map((u) => [u.email, u.id]));
    // Only accounts that exist — the demo ones go once the demo college is gone.
    return { personas: PERSONAS.filter((p) => byEmail.has(p.email)).map((p) => ({ key: p.key, label: p.label, hint: p.hint, available: true })) };
  }),
);

devRouter.post(
  '/persona',
  h(async (req, res) => {
    const { key } = parse(z.object({ key: z.enum(PERSONAS.map((p) => p.key) as [string, ...string[]]) }), req.body);
    const persona = PERSONAS.find((p) => p.key === key)!;
    const user = await prisma.user.findUnique({ where: { email: persona.email }, select: { id: true, collegeId: true } });
    if (!user) throw errors.notFound('Persona (run the seed)');
    const cookies = await issueSession(user.id);
    for (const c of cookies) res.append('Set-Cookie', c);
    logger.info({ persona: key }, 'dev persona switched');
    return { ok: true, redirect: user.collegeId ? (key === 'student' ? '/me' : '/home') : '/platform' };
  }),
);
