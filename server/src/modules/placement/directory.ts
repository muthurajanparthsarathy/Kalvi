import type { ParticipationStatus } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { positionOf } from '../../core/academic.js';
import type { ModuleHooks, ParticipationDetail, Viewer } from '../../core/modules/types.js';
import { dayMonth } from '../../lib/dates.js';
import { REASON_LABEL, SOURCE_LABEL, STATUS_LABEL, STEP } from './labels.js';

async function activeSeason(collegeId: string) {
  return prisma.placementSeason.findFirst({ where: { collegeId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
}

/** Reasons are visible only with placement.reasons.view, and (for department scope) in the viewer's department. */
export function canSeeReason(viewer: Viewer, person: { departmentId: string | null }) {
  const scope = viewer.perms.get('placement.reasons.view');
  if (!scope) return false;
  if (scope === 'COLLEGE') return true;
  if (scope === 'DEPARTMENT' || scope === 'SECTION') return !!person.departmentId && viewer.anchors.departmentIds.includes(person.departmentId);
  if (scope === 'DEGREE') return true;
  return false;
}

export const placementDirectoryHooks: Pick<ModuleHooks, 'participationMany' | 'participationFilter' | 'participationDetail' | 'participationPreview'> = {
  async participationMany(collegeId, userIds) {
    const season = await activeSeason(collegeId);
    if (!season) return {};
    const rows = await prisma.placementParticipation.findMany({ where: { collegeId, seasonId: season.id, userId: { in: userIds } }, select: { userId: true, status: true } });
    return Object.fromEntries(rows.map((r) => [r.userId, { state: r.status, label: STATUS_LABEL[r.status], step: STEP[r.status], steps: 4, optedOut: r.status === 'NOT_INTERESTED' }]));
  },

  async participationFilter(collegeId, state) {
    const season = await activeSeason(collegeId);
    if (!season || !(state in STATUS_LABEL)) return [];
    const rows = await prisma.placementParticipation.findMany({ where: { collegeId, seasonId: season.id, status: state as ParticipationStatus }, select: { userId: true } });
    return rows.map((r) => r.userId);
  },

  async participationDetail(collegeId, userId, viewer): Promise<ParticipationDetail | null> {
    const season = await activeSeason(collegeId);
    if (!season) return null;
    const p = await prisma.placementParticipation.findFirst({
      where: { collegeId, seasonId: season.id, userId },
      include: { events: { orderBy: { createdAt: 'asc' } }, invitations: { orderBy: { createdAt: 'desc' }, take: 1 }, user: { select: { departmentId: true } } },
    });
    if (!p) return null;
    const inv = p.invitations[0];
    const showReason = canSeeReason(viewer, p.user);
    const at = (status: ParticipationStatus) => [...p.events].reverse().find((e) => e.toStatus === status);
    const invitedMeta = inv
      ? `Invited ${dayMonth(inv.sentAt ?? inv.createdAt)}${inv.state === 'BOUNCED' ? ' · email bounced' : inv.remindersSent ? ` · reminded ${inv.remindersSent === 1 ? 'once' : inv.remindersSent === 2 ? 'twice' : `${inv.remindersSent}×`}` : ''}`
      : 'Not invited yet';

    if (p.status === 'NOT_INTERESTED') {
      const e = at('NOT_INTERESTED');
      return {
        state: p.status,
        label: 'Not interested',
        optedOut: true,
        track: [
          { label: 'Invited', meta: inv ? `${dayMonth(inv.sentAt ?? inv.createdAt)} · participation email ${inv.state === 'BOUNCED' ? 'bounced' : 'delivered'}` : '—', state: 'done' },
          {
            label: `Not interested${showReason && p.reasonCode ? ` · ${REASON_LABEL[p.reasonCode]}` : ''}`,
            meta: `${e ? dayMonth(e.createdAt) : '—'} · ${p.responseSource ? SOURCE_LABEL[p.responseSource].toLowerCase() : ''} · LMS and other modules unaffected`,
            state: 'current',
          },
        ],
        next: null,
        historyHref: `/placement/participation?person=${userId}`,
      };
    }
    const order: ParticipationStatus[] = ['NOT_DECIDED', 'INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'];
    const cur = STEP[p.status];
    const meta = (s: ParticipationStatus): string => {
      if (s === 'NOT_DECIDED') return invitedMeta;
      const e = at(s);
      if (!e) return 'Waiting';
      if (s === 'INTERESTED') return `${e.source ? SOURCE_LABEL[e.source] : 'Recorded'} · ${dayMonth(e.createdAt)}`;
      if (s === 'REGISTERED') return `Resume and marks · ${dayMonth(e.createdAt)}`;
      return `${e.actorName ?? 'Staff'} · ${dayMonth(e.createdAt)}`;
    };
    const nexts: Record<string, { label: string; action: string } | null> = {
      NOT_DECIDED: { label: 'Remind to decide', action: 'remind' },
      INTERESTED: { label: 'Remind to register', action: 'remind' },
      // DPC verification and PC confirmation happen in the registration review (documents, order, assigned reviewers).
      REGISTERED: null,
      VERIFIED: null,
      APPROVED: null,
    };
    const reviewable = (p.status === 'REGISTERED' || p.status === 'VERIFIED') && (viewer.perms.has('placement.participation.approve') || viewer.perms.has('placement.registration.approve'));
    return {
      state: p.status,
      label: STATUS_LABEL[p.status],
      optedOut: false,
      track: order.map((s, i) => ({ label: STATUS_LABEL[s], meta: i <= cur ? meta(s) : 'Waiting', state: i < cur ? 'done' : i === cur ? 'current' : 'todo' })),
      next: nexts[p.status] ?? null,
      reviewHref: reviewable ? `/placement/registrations/${userId}` : null,
      reviewLabel: p.status === 'REGISTERED' ? 'Review registration · DPC verification' : 'Review registration · PC confirmation',
      historyHref: `/placement/participation?person=${userId}`,
    };
  },

  async participationPreview(collegeId, input) {
    if (input.kind !== 'STUDENT') return { on: false, label: 'Not applicable', why: 'Placement participation is for students. Staff get Placement access through their role.' };
    const season = await activeSeason(collegeId);
    if (!input.batchId) return { on: false, label: 'Pick a batch', why: 'Eligibility depends on the batch.' };
    const batch = await prisma.batch.findFirst({ where: { id: input.batchId, collegeId }, include: { degree: { select: { durationYears: true } }, terms: true } });
    if (!batch) return { on: false, label: 'Not eligible yet', why: 'The participation email is sent in the final year. The account is unaffected.' };
    const eligible = season ? season.eligibleBatchIds.includes(batch.id) : false;
    if (eligible) return { on: true, label: 'Invitation will be sent', why: `Batch ${batch.label} is in the placement window — a participation email (Willing / Not willing) goes out as soon as the account is created.` };
    const finalStart = batch.admissionYear + batch.degree.durationYears - 1;
    const pos = positionOf(batch, batch.degree.durationYears);
    if (pos.isFinalYear) return { on: false, label: 'Joins when the season opens', why: `Batch ${batch.label} is in its final year; the email goes out when the Placement Officer opens the season.` };
    return { on: false, label: 'Not eligible yet', why: `The participation email is sent in the final year (${finalStart}–${String(finalStart + 1).slice(2)}). The account is unaffected.` };
  },
};
