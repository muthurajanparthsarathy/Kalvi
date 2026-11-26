import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace' ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });

if (!env.isProd) globalForPrisma.prisma = prisma;

/**
 * The database couldn't be reached or had no connection free — the pooler full (EMAXCONNSESSION), the pool timed
 * out, the server gone. Nothing wrong with the request itself; it's worth trying again.
 */
export function dbUnavailable(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientInitializationError) return true;
  if (err instanceof Prisma.PrismaClientKnownRequestError) return ['P1001', 'P1002', 'P1008', 'P1017', 'P2024'].includes(err.code);
  if (err instanceof Prisma.PrismaClientUnknownRequestError || err instanceof Prisma.PrismaClientRustPanicError)
    return /EMAXCONN|max clients reached|too many (clients|connections)|can't reach database|timed out fetching a new connection|connection (reset|refused|closed)|server closed the connection/i.test(err.message);
  return false;
}

/**
 * Tenant-owned models. Every read/write through `forTenant()` is forced to
 * the session's college. Creates must use scalar foreign keys (collegeId is
 * injected), never `college: { connect }`.
 */
const TENANT_MODELS = new Set<Prisma.ModelName>([
  'Subscription',
  'SubscriptionItem',
  'User',
  'Role',
  'RolePermission',
  'RoleModuleLevel',
  'UserRole',
  'ModuleAccess',
  'ModuleSetting',
  'Degree',
  'Department',
  'BatchTerm',
  'DepartmentTerm',
  'AreaAccess',
  'DepartmentBatch',
  'UserPermission',
  'Semester',
  'Batch',
  'Section',
  'SectionStudent',
  'Course',
  'Terminology',
  'AuditLog',
  'Notification',
  'SavedView',
  'ImportJob',
  'PlacementSeason',
  'PlacementParticipation',
  'ParticipationEvent',
  'ParticipationInvitation',
  'PlacementRegistration',
  'PreferenceRequest',
  'PlacementDrive',
  'Regulation',
  'Curriculum',
]);

const WHERE_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
]);

type AnyArgs = Record<string, unknown> & { where?: Record<string, unknown>; data?: unknown };

function build(collegeId: string) {
  return prisma.$extends({
    name: 'tenant',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_MODELS.has(model as Prisma.ModelName)) return query(args);
          const a = { ...(args as AnyArgs) };
          if (WHERE_OPS.has(operation)) {
            a.where = { ...(a.where ?? {}), collegeId };
          } else if (operation === 'create') {
            a.data = { ...(a.data as object), collegeId };
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            a.data = Array.isArray(a.data)
              ? a.data.map((d: object) => ({ ...d, collegeId }))
              : { ...(a.data as object), collegeId };
          } else if (operation === 'upsert') {
            const u = a as AnyArgs & { create: object };
            a.where = { ...(u.where ?? {}), collegeId };
            (a as { create: object }).create = { ...u.create, collegeId };
          }
          return query(a as typeof args);
        },
      },
    },
  });
}

export type TenantDb = ReturnType<typeof build>;

const cache = new Map<string, TenantDb>();

/** Prisma client bound to one college. The only way services touch tenant data. */
export function forTenant(collegeId: string): TenantDb {
  let db = cache.get(collegeId);
  if (!db) {
    if (cache.size > 500) cache.clear();
    db = build(collegeId);
    cache.set(collegeId, db);
  }
  return db;
}

export { Prisma };

/** Either the tenant client or an interactive transaction opened on it. */
export type TenantClient = Omit<TenantDb, '$transaction' | '$connect' | '$disconnect' | '$on' | '$extends'>;
