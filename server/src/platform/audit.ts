/**
 * Platform → Platform audit: everything the Kalvi team did — in every college (pricing, modules, renewals, logins,
 * invoices, support) and on the platform itself (the team, plans). A college's own people's changes are on that
 * college's Activity tab; this is the team's. Filters: search, college (or the platform), person, action, when.
 * Server: GET /platform/audit(/report).
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { moduleOfEntity } from '../core/audit.js';
import { registry } from '../core/modules/registry.js';

export type AuditFilters = { q?: string; collegeId?: string; actorId?: string; action?: string; from?: Date; to?: Date };

function whereOf(q: AuditFilters): Prisma.AuditLogWhereInput {
  return {
    source: 'platform',
    ...(q.collegeId === 'platform' ? { collegeId: null } : q.collegeId ? { collegeId: q.collegeId } : {}),
    ...(q.actorId ? { actorId: q.actorId } : {}),
    ...(q.action ? { action: q.action } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    ...(q.q ? { OR: [{ summary: { contains: q.q, mode: 'insensitive' } }, { actorName: { contains: q.q, mode: 'insensitive' } }] } : {}),
  };
}

const moduleName = (key: string) => (key === 'core' ? 'Institution' : (registry.get(key)?.name ?? key));

async function rowsOf(rows: Array<{ id: string; createdAt: Date; actorName: string | null; action: string; summary: string | null; entityType: string; collegeId: string | null; ip: string | null }>) {
  const ids = [...new Set(rows.map((r) => r.collegeId).filter((x): x is string => !!x))];
  const names = new Map((ids.length ? await prisma.college.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));
  return rows.map((r) => ({
    id: r.id,
    at: r.createdAt.toISOString(),
    who: r.actorName ?? 'Kalvi',
    collegeId: r.collegeId,
    college: r.collegeId ? (names.get(r.collegeId) ?? 'A college') : 'Platform',
    action: r.action,
    summary: r.summary ?? r.action,
    module: moduleName(moduleOfEntity(r.entityType)),
    ip: r.ip,
  }));
}

export async function platformAudit(q: AuditFilters & { page: number; pageSize: number }) {
  const where = whereOf(q);
  const base: Prisma.AuditLogWhereInput = { source: 'platform' };
  const [rows, total, actors, actions, colleges] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ['actorId', 'actorName'], where: { ...base, actorId: { not: null } }, _count: { _all: true }, orderBy: { _count: { actorId: 'desc' } }, take: 60 }),
    prisma.auditLog.groupBy({ by: ['action'], where: base, _count: { _all: true }, orderBy: { _count: { action: 'desc' } }, take: 60 }),
    prisma.auditLog.groupBy({ by: ['collegeId'], where: base, _count: { _all: true } }),
  ]);
  const collegeIds = colleges.map((c) => c.collegeId).filter((x): x is string => !!x);
  const names = collegeIds.length ? await prisma.college.findMany({ where: { id: { in: collegeIds } }, select: { id: true, name: true } }) : [];
  const detail = await prisma.auditLog.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, before: true, after: true } });
  const changes = new Map(detail.map((d) => [d.id, d]));
  return {
    items: (await rowsOf(rows)).map((r) => ({ ...r, before: changes.get(r.id)?.before ?? null, after: changes.get(r.id)?.after ?? null })),
    total,
    page: q.page,
    pageSize: q.pageSize,
    pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
    actors: actors.map((a) => ({ id: a.actorId!, name: a.actorName ?? 'Someone', count: a._count._all })),
    actions: actions.map((a) => ({ value: a.action, count: a._count._all })),
    colleges: [...(colleges.some((c) => !c.collegeId) ? [{ id: 'platform', name: 'Platform' }] : []), ...names.sort((a, b) => a.name.localeCompare(b.name))],
  };
}

export async function platformAuditReport(q: AuditFilters) {
  const rows = await prisma.auditLog.findMany({ where: whereOf(q), orderBy: { createdAt: 'desc' }, take: 5000 });
  return { items: await rowsOf(rows) };
}
