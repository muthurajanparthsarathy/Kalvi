import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';

export type AuditSource = 'web' | 'email_link' | 'student_app' | 'staff_on_behalf' | 'bulk' | 'import' | 'system' | 'platform';

export type AuditActor = {
  collegeId: string | null;
  actorId?: string | null;
  actorName?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  source?: AuditSource;
};

export type AuditEntry = {
  action: string; // create | update | delete | participation.change | invite.sent | ...
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
};

type Db = { auditLog: { create: (args: { data: Prisma.AuditLogUncheckedCreateInput }) => Promise<unknown> } };

const SECRET_KEYS = /password|token|hash|secret/i;

function clean(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === undefined || v === null) return undefined;
  return JSON.parse(
    JSON.stringify(v, (k, val) => (SECRET_KEYS.test(k) ? '[redacted]' : typeof val === 'bigint' ? val.toString() : val)),
  ) as Prisma.InputJsonValue;
}

/** Only the fields that actually changed, so audit rows stay readable. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const bv = before[k];
    const av = after[k];
    if (JSON.stringify(bv) !== JSON.stringify(av)) {
      b[k] = bv;
      a[k] = av;
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}

/** Write an audit row. Pass a transaction client to make it atomic with the change. */
export async function audit(actor: AuditActor, entry: AuditEntry, db: Db = prisma): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        collegeId: actor.collegeId,
        actorId: actor.actorId ?? null,
        actorName: actor.actorName ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        summary: entry.summary ?? null,
        before: clean(entry.before),
        after: clean(entry.after),
        source: actor.source ?? 'web',
        ip: actor.ip ?? null,
        userAgent: actor.userAgent?.slice(0, 300) ?? null,
        createdAt: clock.now(),
      },
    });
  } catch (err) {
    // Inside a transaction we want the failure to roll back the change.
    if ((db as unknown) !== prisma) throw err;
    logger.error({ err, entry: entry.action }, 'audit write failed');
  }
}

// ───────────── Which module a logged record belongs to ─────────────

/**
 * Every row names the record it changed (`entityType`): `lms_course`, `placement_drive`, `hall_booking`, `user`, `role`…
 * The module it belongs to is read from that name, so no row has to carry one — a record is either a module's own
 * (`lms_…`, or the module's bare key) or the institution's (people, roles, structure, calendar, the college itself),
 * which is `core`. Logs are shown only for the modules the person reading them works in, so this is what decides that.
 */
const MODULE_KEYS = ['lms', 'placement', 'hall', 'hostel', 'leave', 'events'] as const;

export function moduleOfEntity(entityType: string): string {
  const t = entityType.toLowerCase();
  for (const k of MODULE_KEYS) if (t === k || t.startsWith(`${k}_`)) return k;
  // The events module's records are named in the singular.
  if (t === 'event' || t.startsWith('event_')) return 'events';
  return 'core';
}

/** Rows belonging to `module` — for `core`, everything that belongs to no module. */
export function moduleWhere(module: string): Prisma.AuditLogWhereInput {
  const own = (k: string): Prisma.AuditLogWhereInput[] => [{ entityType: k }, { entityType: { startsWith: `${k}_` } }, ...(k === 'events' ? [{ entityType: 'event' }, { entityType: { startsWith: 'event_' } }] : [])];
  if (module !== 'core') return { OR: own(module) };
  return { NOT: { OR: MODULE_KEYS.flatMap(own) } };
}

/** Rows belonging to any of `modules` (none given: everything). */
export function modulesWhere(modules: string[]): Prisma.AuditLogWhereInput {
  if (!modules.length) return {};
  return { OR: modules.map(moduleWhere) };
}
