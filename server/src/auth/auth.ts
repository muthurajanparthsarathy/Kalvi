import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import type { BetterAuthPlugin } from 'better-auth';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { sendPasswordResetEmail } from '../services/emails.js';
import { logSignIn } from './signInLog.js';

/**
 * Server-only endpoint that issues a session for a user id. Used after invite
 * acceptance (password just set) and by the dev persona switcher. It is never
 * registered on the HTTP router (SERVER_ONLY), so it can't be called from outside.
 */
const kalviSessions = () =>
  ({
    id: 'kalvi-sessions',
    endpoints: {
      issueSessionFor: createAuthEndpoint.serverOnly(
        { method: 'POST', body: z.object({ userId: z.string().min(1) }) },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          if (!user) throw new Error('User not found');
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;

/** What a deactivated person is told when they sign in (and when their open tabs are signed out). */
export const DEACTIVATED_MESSAGE = 'Your account is deactivated. Please contact your administrator.';

export const auth = betterAuth({
  appName: 'Kalvi',
  baseURL: env.BETTER_AUTH_URL,
  basePath: '/api/auth',
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.CLIENT_ORIGIN, env.BETTER_AUTH_URL],
  database: prismaAdapter(prisma, { provider: 'postgresql' }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // accounts are created by admins and activated through invites
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: false,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendPasswordResetEmail({ userId: user.id, email: user.email, name: user.name, url });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // The session is read from a signed cookie for up to a minute — no database look-up on every request.
    cookieCache: { enabled: true, maxAge: 60 },
  },
  // A deactivated (or deleted) account can't start a session: sign-in says so — only once the password checks out, so
  // the message doesn't tell anyone else the account exists.
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const u = await prisma.user.findUnique({ where: { id: session.userId }, select: { status: true, deletedAt: true } });
          if (u?.status === 'DISABLED' || u?.deletedAt) throw new APIError('FORBIDDEN', { message: DEACTIVATED_MESSAGE, code: 'ACCOUNT_DEACTIVATED' });
        },
        // In the log, with everything else the person goes on to do (auth/signInLog.ts).
        after: async (session) => {
          await logSignIn(session.userId, { ip: session.ipAddress, userAgent: session.userAgent });
        },
      },
    },
  },
  // Sign-in throttling is done by express-rate-limit (AUTH_SIGNIN_LIMIT_PER_MINUTE).
  rateLimit: { enabled: false },
  advanced: {
    cookiePrefix: 'kalvi',
    useSecureCookies: env.isProd,
    defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure: env.isProd },
  },
  telemetry: { enabled: false },
  plugins: [kalviSessions()],
});

/** Issue a session for a user and return the Set-Cookie headers to forward. */
export async function issueSession(userId: string): Promise<string[]> {
  const res = (await auth.api.issueSessionFor({ body: { userId }, asResponse: true })) as Response;
  return res.headers.getSetCookie();
}
