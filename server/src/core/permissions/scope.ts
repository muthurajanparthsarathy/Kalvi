import type { Prisma } from '@prisma/client';
import { errors } from '../../lib/errors.js';
import type { RequestContext } from '../../middleware/context.js';
import type { Scope } from '../modules/types.js';

/** Scope granted for a permission, or throws 403. */
export function scopeOf(ctx: RequestContext, permKey: string): Scope {
  const s = ctx.access?.perms.get(permKey);
  if (!s) throw errors.forbidden();
  return s;
}

/**
 * Prisma filter on users for a data scope. Own = self; Section = sections
 * they advise / are assigned; Department / Degree = their anchors; College = all.
 */
export function userScopeWhere(ctx: RequestContext, permKey: string): Prisma.UserWhereInput {
  const where = structureScopeWhere(ctx, permKey);
  // From a module's People page: only the people in that module.
  const via = permKey.startsWith('core.people.') ? ctx.access!.peopleVia : null;
  if (via) return { AND: [where, { id: { in: via.ids } }] };
  // People reached through category roles (Hall Incharge …): staff active in those modules (or holding a role in the
  // other categories), college-wide, and students within the role's reach (section, department …).
  const cats = permKey.startsWith('core.people.') ? ctx.access!.peopleCategories : null;
  return cats
    ? {
        OR: [{ AND: [where, { kind: 'STUDENT' }] }, { kind: { not: 'STUDENT' }, id: { in: ctx.access!.peopleIds ?? [] } }, { id: ctx.userId }],
      }
    : where;
}

function structureScopeWhere(ctx: RequestContext, permKey: string): Prisma.UserWhereInput {
  const scope = scopeOf(ctx, permKey);
  const a = ctx.access!.anchors;
  switch (scope) {
    case 'COLLEGE':
      return {};
    case 'DEGREE':
      return { degreeId: { in: a.degreeIds } };
    case 'DEPARTMENT':
      return { departmentId: { in: a.departmentIds } };
    case 'SECTION':
      return { OR: [{ sectionId: { in: a.sectionIds } }, { id: ctx.userId }] };
    case 'OWN':
    default:
      return { id: ctx.userId };
  }
}

/** True when the given person falls inside the caller's scope for a permission. */
export function inScope(
  ctx: RequestContext,
  permKey: string,
  person: { id: string; departmentId: string | null; degreeId: string | null; sectionId: string | null },
): boolean {
  const scope = ctx.access?.perms.get(permKey);
  if (!scope) return false;
  const a = ctx.access!.anchors;
  switch (scope) {
    case 'COLLEGE':
      return true;
    case 'DEGREE':
      return !!person.degreeId && a.degreeIds.includes(person.degreeId);
    case 'DEPARTMENT':
      return !!person.departmentId && a.departmentIds.includes(person.departmentId);
    case 'SECTION':
      return person.id === ctx.userId || (!!person.sectionId && a.sectionIds.includes(person.sectionId));
    case 'OWN':
    default:
      return person.id === ctx.userId;
  }
}
