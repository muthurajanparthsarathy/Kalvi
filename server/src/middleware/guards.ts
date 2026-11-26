import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { errors } from '../lib/errors.js';
import { registry } from '../core/modules/registry.js';
import type { Action } from '../core/modules/types.js';
import type { RequestContext } from './context.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.ctx) return next(errors.unauthenticated());
  next();
}

/** Tenant routes: the caller must belong to a college. */
export function requireCollege(req: Request, _res: Response, next: NextFunction) {
  if (!req.ctx) return next(errors.unauthenticated());
  if (!req.ctx.collegeId || !req.ctx.access) return next(errors.forbidden('This area belongs to a college workspace'));
  next();
}

export function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.ctx) return next(errors.unauthenticated());
  if (!req.ctx.isPlatformAdmin) return next(errors.forbidden('Platform console is for Kalvi staff only'));
  next();
}

/** The module must be enabled for the college (and not switched off for this person). */
export function requireModule(moduleKey: string): RequestHandler {
  return (req, _res, next) => {
    if (!req.ctx?.access) return next(errors.unauthenticated());
    if (!registry.get(moduleKey)?.core && !req.ctx.access.modules.includes(moduleKey)) return next(errors.moduleDisabled(moduleKey));
    next();
  };
}

/**
 * requirePermission('placement.participation', 'approve').
 * Checks module enablement + the effective permission. Data scope is applied
 * in services via userScopeWhere()/inScope().
 */
export function requirePermission(resource: string, action: Action): RequestHandler {
  const moduleKey = resource.split('.')[0]!;
  const key = `${resource}.${action}`;
  return (req, _res, next) => {
    const ctx = req.ctx;
    if (!ctx) return next(errors.unauthenticated());
    if (!ctx.access || !ctx.collegeId) return next(errors.forbidden());
    if (!registry.get(moduleKey)?.core && !ctx.access.modules.includes(moduleKey)) return next(errors.moduleDisabled(moduleKey));
    if (!ctx.access.perms.has(key)) return next(errors.forbidden('You don’t have access to this', { permission: key }));
    next();
  };
}

/** Narrowed context for handlers behind requireCollege. */
export function tenant(req: Request): RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> } {
  const ctx = req.ctx;
  if (!ctx?.collegeId || !ctx.access) throw errors.unauthenticated();
  return ctx as RequestContext & { collegeId: string; access: NonNullable<RequestContext['access']> };
}

export function actorOf(ctx: RequestContext, source: 'web' | 'platform' = 'web') {
  return {
    collegeId: ctx.collegeId,
    actorId: ctx.userId,
    actorName: ctx.user.name,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
    source,
  };
}
