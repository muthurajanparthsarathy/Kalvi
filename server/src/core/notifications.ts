import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { pushTo } from './live.js';

export type NotifyInput = {
  collegeId: string;
  userIds: string[];
  moduleKey?: string;
  eventKey: string;
  title: string;
  body?: string;
  href?: string;
};

/** In-app notifications. Modules publish events; the core delivers them — saved for the inbox, and pushed live to anyone signed in. */
export async function notify(input: NotifyInput): Promise<void> {
  if (!input.userIds.length) return;
  const createdAt = clock.now();
  await prisma.notification.createMany({
    data: [...new Set(input.userIds)].map((userId) => ({
      collegeId: input.collegeId,
      userId,
      moduleKey: input.moduleKey ?? 'core',
      eventKey: input.eventKey,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      createdAt,
    })),
  });
  pushTo(input.userIds, 'notice', { moduleKey: input.moduleKey ?? 'core', eventKey: input.eventKey, title: input.title, body: input.body ?? null, href: input.href ?? null, createdAt: createdAt.toISOString() });
}

/** A module was switched on for people (added to it) or off (taken off it): tell them — inbox and the live pop-up. */
export async function tellModuleChange(collegeId: string, userIds: string[], moduleName: string, on: boolean, by: string) {
  if (!userIds.length) return;
  await notify({
    collegeId,
    userIds,
    moduleKey: 'core',
    eventKey: on ? 'core.module_on' : 'core.module_off',
    title: on ? `You now have ${moduleName}` : `${moduleName} is no longer on for you`,
    body: on ? `${by} added you to ${moduleName} — it’s in your menu now.` : `${by} took you off ${moduleName}. Your account and your other modules stay as they are.`,
    href: '/home',
  });
}

/** Users in a college holding any of the given roles (optionally inside departments). */
export async function usersWithRoles(collegeId: string, roleKeys: string[], departmentId?: string | null): Promise<string[]> {
  const rows = await prisma.userRole.findMany({
    where: {
      collegeId,
      role: { key: { in: roleKeys } },
      ...(departmentId ? { OR: [{ departmentId }, { user: { departmentId } }] } : {}),
    },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}
