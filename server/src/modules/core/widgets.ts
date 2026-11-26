import { prisma } from '../../db/prisma.js';
import type { WidgetProvider } from '../../core/modules/types.js';
import { termsFor } from '../../core/terminology/terms.js';
import { clock } from '../../lib/clock.js';
import { computeSetup } from '../../college/setup.js';

const n = (x: number) => x.toLocaleString('en-IN');

/** Core Home widgets — tasks, metrics and the academic agenda. */
export const coreWidgets: Record<string, WidgetProvider> = {
  async 'core.tasks'(ctx) {
    if (!ctx.isCollegeAdmin) return {};
    const tasks = [];
    const t = await termsFor(ctx.collegeId);
    const lastImport = await prisma.importJob.findFirst({ where: { collegeId: ctx.collegeId, kind: { startsWith: 'people' }, status: 'DONE' }, orderBy: { createdAt: 'desc' } });
    const skipped = (lastImport?.summary as { skipped?: number } | null)?.skipped ?? 0;
    if (lastImport && skipped > 0) tasks.push({ title: `${n(skipped)} ${t('label.student', { plural: skipped !== 1, lower: true })} skipped in the last import`, meta: `${lastImport.fileName} · unknown codes or duplicates`, action: 'Fix', href: '/people/import', priority: 90 });
    const bounced = await prisma.user.count({ where: { collegeId: ctx.collegeId, status: 'BOUNCED', deletedAt: null } });
    if (bounced) tasks.push({ title: `${n(bounced)} invite${bounced === 1 ? '' : 's'} bounced`, meta: 'Check the email addresses and resend', action: 'Review', href: '/people?view=&status=BOUNCED', priority: 60 });
    const setup = await computeSetup(ctx.collegeId);
    const next = setup.steps.find((s) => !s.done && s.key !== 'people' && s.key !== 'live');
    if (next) tasks.push({ title: next.key === 'modules' ? 'Configure your modules' : next.key === 'open' ? next.title : `Finish setup: ${next.title}`, meta: next.detail, action: next.action ?? 'Open', href: next.href ?? '/setup', priority: 70 });
    return { tasks };
  },

  async 'core.metrics'(ctx) {
    const t = await termsFor(ctx.collegeId);
    const scope = ctx.perms.get('core.people.view');
    if (ctx.isCollegeAdmin) {
      const college = await prisma.college.findUniqueOrThrow({ where: { id: ctx.collegeId }, select: { studentsLicensed: true } });
      const [students, faculty, active, accepted, invited, bounced] = await Promise.all([
        prisma.user.count({ where: { collegeId: ctx.collegeId, kind: 'STUDENT', deletedAt: null } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, kind: 'FACULTY', deletedAt: null } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, status: 'ACTIVE', lastActiveAt: { gte: clock.addDays(ctx.now, -7) } } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, status: 'ACTIVE' } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, status: 'INVITED' } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, status: 'BOUNCED' } }),
      ]);
      const licensed = college.studentsLicensed;
      return {
        metrics: [
          { label: t('label.student', { plural: true }), value: n(students), note: licensed ? `of ~${n(licensed)} licensed · ${Math.round((students / licensed) * 100)}%` : 'accounts', priority: 50 },
          { label: t('label.staff', { plural: true }), value: n(faculty), note: 'teaching accounts', priority: 49 },
          { label: 'Active this week', value: accepted ? `${Math.round((active / accepted) * 100)}%` : '—', note: 'of accepted accounts', priority: 48 },
          { label: 'Invites pending', value: n(invited), note: bounced ? `${n(bounced)} bounced` : 'none bounced', priority: 47 },
        ],
      };
    }
    if (scope === 'DEPARTMENT' && ctx.anchors.departmentIds.length) {
      const dept = await prisma.department.findFirst({ where: { id: { in: ctx.anchors.departmentIds } }, select: { code: true, id: true } });
      const [students, faculty, batches, sections] = await Promise.all([
        prisma.user.count({ where: { collegeId: ctx.collegeId, kind: 'STUDENT', deletedAt: null, departmentId: { in: ctx.anchors.departmentIds } } }),
        prisma.user.count({ where: { collegeId: ctx.collegeId, kind: 'FACULTY', deletedAt: null, departmentId: { in: ctx.anchors.departmentIds } } }),
        prisma.batch.count({ where: { collegeId: ctx.collegeId, status: 'ACTIVE', sections: { some: { departmentId: { in: ctx.anchors.departmentIds } } } } }),
        prisma.section.count({ where: { collegeId: ctx.collegeId, departmentId: { in: ctx.anchors.departmentIds } } }),
      ]);
      return {
        metrics: [
          { label: `${dept?.code ?? ''} ${t('label.student', { plural: true, lower: true })}`, value: n(students), note: `${batches} ${t('label.batch', { plural: batches !== 1, lower: true })} · ${sections} ${t('label.section', { plural: sections !== 1, lower: true })}`, priority: 50 },
          { label: t('label.staff', { plural: true }), value: n(faculty), note: `in ${dept?.code ?? 'your department'}`, priority: 49 },
        ],
      };
    }
    return {};
  },

  async 'core.agenda'(ctx) {
    if (!ctx.isCollegeAdmin) return {};
    const year = clock.year(undefined, ctx.now);
    const month = clock.month(undefined, ctx.now);
    const odd = month >= 6 && month <= 11;
    const end = odd ? new Date(Date.UTC(year, 10, 30, 6)) : new Date(Date.UTC(month >= 12 ? year + 1 : year, 3, 30, 6));
    return { agenda: [{ at: end, title: `${odd ? 'Odd' : 'Even'} semester ends`, meta: 'Batch promotion runs automatically' }] };
  },
};
