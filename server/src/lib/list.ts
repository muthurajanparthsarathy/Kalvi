import { z } from 'zod';

/** Shared list query: pagination, sorting, free-text search. */
export const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.string().max(40).optional(),
  dir: z.enum(['asc', 'desc']).default('asc'),
  q: z.string().trim().max(120).optional(),
});
export type ListQuery = z.infer<typeof listQuery>;

export function paginate(q: Pick<ListQuery, 'page' | 'pageSize'>) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function pageMeta(q: Pick<ListQuery, 'page' | 'pageSize'>, total: number) {
  return { page: q.page, pageSize: q.pageSize, total, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
}

/** Whitelisted sort → Prisma orderBy. Falls back to the first allowed key. */
export function orderBy<T extends string, R>(
  sort: string | undefined,
  dir: 'asc' | 'desc',
  allowed: Record<T, (dir: 'asc' | 'desc') => R>,
): R {
  const keys = Object.keys(allowed) as T[];
  const key = (sort && keys.includes(sort as T) ? sort : keys[0]) as T;
  return allowed[key](dir);
}

/** Comma-separated list in a query string → string[] */
export const csv = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []));
