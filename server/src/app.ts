import express, { type Express, Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { toNodeHandler } from 'better-auth/node';
import { pinoHttp } from 'pino-http';
import { auth } from './auth/auth.js';
import { signOutLog } from './auth/signInLog.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { attachContext } from './middleware/context.js';
import { clearAccessCache } from './core/permissions/access.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { errors } from './lib/errors.js';
import { sessionRouter } from './routes/session.js';
import { devRouter } from './routes/dev.js';
import { filesRouter } from './routes/files.js';

/** Feature routers register here (platform, college, modules). */
export const apiRouters: Array<{ path: string; router: Router }> = [];

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'debug'),
    }),
  );

  const json = (code: string, message: string) => ({ error: { code, message, details: null } });

  // Sign-in throttle per client IP (default key handles IPv6 subnets). Must run before Better Auth.
  const signInLimiter = rateLimit({
    windowMs: 60_000,
    limit: env.AUTH_SIGNIN_LIMIT_PER_MINUTE,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json(json('RATE_LIMITED', 'Too many sign-in attempts. Wait a minute and try again.')),
  });
  app.post('/api/auth/sign-in/email', signInLimiter);
  app.post('/api/auth/request-password-reset', rateLimit({ windowMs: 60_000, limit: 5, handler: (_r, res) => res.status(429).json(json('RATE_LIMITED', 'Too many requests')) }));

  // Signing out goes in the log; who it was has to be read before Better Auth clears the cookie (auth/signInLog.ts).
  app.post('/api/auth/sign-out', signOutLog(auth));

  // Better Auth owns /api/auth/* (it parses its own bodies).
  app.all('/api/auth/{*splat}', toNodeHandler(auth));

  // A curriculum carries every course's syllabus (objectives, units, outcomes, books …) — allow a larger body there.
  // Notes carry their pictures inline (the LMS viewer's Notes panel).
  app.use(['/api/regulations', '/api/curricula', '/api/lms/notes'], express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // General API limiter (generous; protects token endpoints from brute force).
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use(['/api/invites', '/api/p'], rateLimit({ windowMs: 60_000, limit: 30, handler: (_r, res) => res.status(429).json(json('RATE_LIMITED', 'Too many requests')) }));

  // Any save clears the short access cache once it's done, so the next request sees the change.
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) res.on('finish', clearAccessCache);
    next();
  });
  app.use('/api', attachContext);
  app.use('/api', sessionRouter);
  app.use('/api', filesRouter);
  if (env.personaSwitcher) app.use('/api/dev', devRouter);
  // Signed in with a temporary password (a new College Admin, a new platform team member): the app shows "Choose a
  // password" first, and the API holds to it — only one's own session routes above (/me, /me/password) answer.
  app.use('/api', (req, _res, next) => next(req.ctx?.mustChangePassword ? errors.forbidden('Choose a new password first') : undefined));
  for (const r of apiRouters) app.use(`/api${r.path}`, r.router);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
