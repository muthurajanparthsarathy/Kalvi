/**
 * Student home — the whole placement picture in one call: where they stand, what needs them now,
 * every drive they were invited to (response, cell approval, round progress), upcoming rounds,
 * registration progress, academics, documents and recent placement messages.
 * Students only ever see round results the placement cell has published.
 */
import type { PlacementDrive, PlacementDriveCandidate } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { clock } from '../../lib/clock.js';
import { activeSeason } from './engine.js';
import { blockedReason, myDrives, shapeDrive } from './drives.js';
import type { Ctx } from './hub.js';
import { REVIEW_LABEL } from './hub.js';
import { STATUS_LABEL, STEP } from './labels.js';
import { completion, derived, readProfile } from './profile.js';
import { closedReason, whenText, windowOf } from './window.js';
import { roundsOf } from './workspace.js';

type Tone = 'ok' | 'warn' | 'danger' | 'progress' | 'neutral';
type RoundState = 'SELECTED' | 'NOT_SELECTED' | 'CURRENT' | 'LATER' | 'NONE';
type Stage = 'RESPOND' | 'MISSED' | 'DECLINED' | 'AWAITING_APPROVAL' | 'NOT_APPROVED' | 'ON_HOLD' | 'APPROVED' | 'IN_PROGRESS' | 'FINAL_SELECTED' | 'NOT_SELECTED';

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone }).format(clock.now());
/** "Today", "Tomorrow" or "12 Oct" for a YYYY-MM-DD date. */
const dayWords = (iso: string, today: string) => {
  const days = Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
};
/** "14:30" → "2:30 PM". */
const time12 = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  return `${((h + 11) % 12) + 1}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

/** One invitation as the student sees it — published results only. */
export function studentView(d: PlacementDrive, c: PlacementDriveCandidate, canAccept: boolean) {
  const rs = roundsOf(d);
  const results = (c.results && typeof c.results === 'object' ? c.results : {}) as Record<string, { result?: string; notified?: string }>;
  const approved = c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
  let inPlay = approved;
  let current: (typeof rs)[number] | null = null;
  let failedAt: (typeof rs)[number] | null = null;
  let absent = false;
  const rounds = rs.map((r) => {
    // What the student was told when the round was published; later drafts stay hidden until they're published.
    const result = r.resultsPublishedAt ? results[String(r.no)]?.notified : undefined;
    let state: RoundState;
    if (!approved) state = 'NONE';
    else if (!inPlay) state = current ? 'LATER' : 'NONE';
    else if (result === 'SELECTED') state = 'SELECTED';
    else if (result === 'NOT_SELECTED' || result === 'NOT_ATTENDED') {
      state = 'NOT_SELECTED';
      absent = result === 'NOT_ATTENDED';
    }
    else state = 'CURRENT';
    if (state === 'CURRENT') current = r;
    if (state === 'NOT_SELECTED') failedAt = r;
    if (state !== 'SELECTED') inPlay = false;
    return { no: r.no, name: r.name, duration: r.duration, state, schedule: state === 'CURRENT' && r.schedule.status === 'SCHEDULED' ? r.schedule : null };
  });
  const finished = shapeDrive(d).status === 'COMPLETED';
  const cur = current as (typeof rs)[number] | null;
  const fail = failedAt as (typeof rs)[number] | null;
  const lastSelected = rounds.length > 0 && rounds[rounds.length - 1]!.state === 'SELECTED';
  let stage: Stage;
  let label: string;
  let tone: Tone;
  if (c.flagged) [stage, label, tone] = ['ON_HOLD', 'On hold — registration under review', 'warn'];
  else if (c.response === 'PENDING') [stage, label, tone] = finished ? ['MISSED', 'Not answered', 'neutral'] : ['RESPOND', 'Awaiting your response', 'warn'];
  else if (c.response === 'DECLINED') [stage, label, tone] = ['DECLINED', 'You declined', 'neutral'];
  else if (c.staffStatus === 'PENDING') [stage, label, tone] = ['AWAITING_APPROVAL', 'Accepted · awaiting the placement cell', 'progress'];
  else if (c.staffStatus === 'REJECTED') [stage, label, tone] = ['NOT_APPROVED', 'Not approved by the placement cell', 'danger'];
  else if (lastSelected) [stage, label, tone] = ['FINAL_SELECTED', 'Final selected', 'ok'];
  else if (fail) [stage, label, tone] = ['NOT_SELECTED', `${absent ? 'Not attended' : 'Not selected'} · Round ${fail.no} ${fail.name}`, 'danger'];
  else if (cur) [stage, label, tone] = ['IN_PROGRESS', `Round ${cur.no} · ${cur.name}`, 'progress'];
  else [stage, label, tone] = ['APPROVED', 'Approved to attend', 'ok'];
  const lastRound = rs[rs.length - 1];
  return {
    ...shapeDrive(d),
    /** Final selected: cleared every round — when the last round's result was published. */
    selectedOn: stage === 'FINAL_SELECTED' ? (lastRound?.resultsPublishedAt ?? null) : null,
    roundsCleared: rounds.filter((r) => r.state === 'SELECTED').length,
    response: c.response,
    respondedAt: c.respondedAt?.toISOString() ?? null,
    staffStatus: c.staffStatus,
    staffReason: c.staffStatus === 'REJECTED' ? c.staffReason : null,
    flagged: c.flagged,
    invitedAt: c.invitedAt?.toISOString() ?? null,
    canRespond: canAccept && !blockedReason(d, c),
    stage,
    stageLabel: label,
    stageTone: tone,
    rounds,
  };
}

const selectedOf = <T extends ReturnType<typeof studentView>>(drives: T[]) =>
  drives.filter((d) => d.stage === 'FINAL_SELECTED').sort((a, b) => (b.selectedOn ?? b.heldFrom).localeCompare(a.selectedOn ?? a.heldFrom));

/** Student Drives page: invitations with where each one stands (round progress, final result) + the selections. */
export async function myDrivesOverview(ctx: Ctx) {
  const base = await myDrives(ctx);
  const cands = await prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId, inviteStatus: { not: 'NOT_INVITED' } }, include: { drive: true } });
  const views = new Map(cands.map((c) => [c.driveId, studentView(c.drive, c, base.canRespond)]));
  const invitations = base.invitations.map((i) => {
    const v = views.get(i.id);
    return { ...i, stage: v?.stage ?? 'RESPOND', stageLabel: v?.stageLabel ?? i.responseLabel, stageTone: v?.stageTone ?? 'warn', rounds: v?.rounds ?? [], selectedOn: v?.selectedOn ?? null, roundsCleared: v?.roundsCleared ?? 0, canRespond: v?.canRespond ?? false };
  });
  return { ...base, invitations, selected: selectedOf([...views.values()]) };
}

export async function studentDashboard(ctx: Ctx) {
  const season = await activeSeason(ctx.collegeId);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { alternateEmail: true, degree: { select: { level: true } } } });
  const pg = user.degree?.level === 'PG';
  const p = season
    ? await prisma.placementParticipation.findFirst({
        where: { collegeId: ctx.collegeId, seasonId: season.id, userId: ctx.userId },
        include: { registration: { include: { documents: { where: { supersededAt: null }, select: { field: true, label: true, status: true, remarks: true } } } } },
      })
    : null;
  const canAccept = ctx.access.perms.has('placement.applications.create');
  const [cands, notes, others] = await Promise.all([
    prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId, inviteStatus: { not: 'NOT_INVITED' } }, include: { drive: true } }),
    prisma.notification.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId, moduleKey: 'placement' }, orderBy: { createdAt: 'desc' }, take: 8 }),
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId, driveDate: { gte: new Date(`${todayIso()}T00:00:00Z`) }, candidates: { none: { userId: ctx.userId, inviteStatus: { not: 'NOT_INVITED' } } } }, orderBy: { driveDate: 'asc' }, take: 4 }),
  ]);

  // Drives: what needs an answer first, then what's running, then the rest — newest first within each.
  const order: Record<Stage, number> = { RESPOND: 0, IN_PROGRESS: 1, APPROVED: 2, AWAITING_APPROVAL: 3, ON_HOLD: 4, FINAL_SELECTED: 5, NOT_SELECTED: 6, NOT_APPROVED: 7, DECLINED: 8, MISSED: 9 };
  const drives = cands
    .map((c) => studentView(c.drive, c, canAccept))
    .sort((a, b) => order[a.stage] - order[b.stage] || b.heldFrom.localeCompare(a.heldFrom));

  const count = (...s: Stage[]) => drives.filter((d) => s.includes(d.stage)).length;
  const stats = {
    invited: drives.length,
    awaiting: count('RESPOND'),
    accepted: drives.filter((d) => d.response === 'ACCEPTED').length,
    approved: drives.filter((d) => d.staffStatus === 'APPROVED').length,
    inProgress: count('IN_PROGRESS', 'APPROVED'),
    selected: count('FINAL_SELECTED'),
    notSelected: count('NOT_SELECTED'),
  };

  // Upcoming: the round each student is in now (when scheduled), else the drive day of approved / accepted drives.
  const today = todayIso();
  const upcoming = drives
    .flatMap((d) => {
      const cur = d.rounds.find((r) => r.state === 'CURRENT');
      if (cur?.schedule && cur.schedule.date >= today) return [{ driveId: d.id, company: d.company, title: `Round ${cur.no} · ${cur.name}`, date: cur.schedule.date, startTime: cur.schedule.startTime, endTime: cur.schedule.endTime, mode: cur.schedule.mode, venue: cur.schedule.venue, link: cur.schedule.link, instructions: cur.schedule.instructions }];
      if ((d.stage === 'APPROVED' || d.stage === 'IN_PROGRESS' || d.stage === 'AWAITING_APPROVAL') && d.heldFrom >= today) return [{ driveId: d.id, company: d.company, title: 'Drive day', date: d.heldFrom, startTime: '', endTime: '', mode: d.mode ?? '', venue: d.location ?? '', link: '', instructions: '' }];
      return [];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

  // Registration
  const reg = p?.registration ?? null;
  const files = new Set(reg?.documents.map((d) => d.field) ?? []);
  const profile = readProfile(reg?.profile, pg);
  const docs = reg?.documents ?? [];
  const w = p ? { ...windowOf(p), open: !closedReason(p), reason: closedReason(p) } : null;
  const active = !!p && ['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED'].includes(p.status);
  const registration = p && active
    ? {
        state: !reg ? ('NOT_STARTED' as const) : reg.confirmedAt ? ('SUBMITTED' as const) : ('DRAFT' as const),
        reviewStatus: reg?.reviewStatus ?? 'DRAFT',
        reviewLabel: REVIEW_LABEL[reg?.reviewStatus ?? 'DRAFT'] ?? 'Draft',
        reviewNote: reg?.reviewNote ?? null,
        submittedAt: reg?.confirmedAt?.toISOString() ?? null,
        completion: completion(profile, files, user.alternateEmail, pg),
        window: w!,
        documents: { total: docs.length, approved: docs.filter((d) => d.status === 'APPROVED').length, pending: docs.filter((d) => d.status === 'PENDING').length, rejected: docs.filter((d) => d.status === 'REJECTED').length },
        rejected: docs.filter((d) => d.status === 'REJECTED').map((d) => ({ label: d.label, remarks: d.remarks })),
        hasResume: files.has('resume'),
      }
    : null;
  const dv = derived(profile, pg);
  const academics = reg ? { overallCgpa: dv.overallCgpa, ugCgpa: dv.ugCgpa, pgCgpa: dv.pgCgpa, diplomaCgpa: dv.diplomaCgpa, sslcPct: dv.sslcPct, hslcPct: dv.hslcPct, arrears: dv.arrears, gpaScale: 10 } : null;

  // What needs the student now — most urgent first.
  type Action = { key: string; tone: Tone; title: string; detail: string; href: string; cta: string };
  const actions: Action[] = [];
  if (registration?.reviewStatus === 'CHANGES_REQUIRED') {
    actions.push({ key: 'fix', tone: 'danger', title: 'Correct your registration and resubmit', detail: registration.reviewNote ?? registration.rejected.map((x) => x.label).join(', ') ?? 'A document was rejected.', href: '/me/placement/register', cta: 'Fix now' });
  }
  for (const d of drives.filter((x) => x.stage === 'RESPOND')) {
    actions.push({ key: `respond-${d.id}`, tone: 'warn', title: `Respond to the ${d.company} invitation`, detail: `${d.role ? `${d.role} · ` : ''}${d.duration}`, href: `/me/placement/drives/${d.id}`, cta: 'Open' });
  }
  for (const u of upcoming.filter((x) => x.date <= new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10))) {
    actions.push({ key: `round-${u.driveId}`, tone: 'progress', title: `${u.company} · ${u.title}`, detail: [dayWords(u.date, today), u.startTime && time12(u.startTime), u.venue || u.link].filter(Boolean).join(' · '), href: `/me/placement/drives/${u.driveId}`, cta: 'Details' });
  }
  if (registration && registration.reviewStatus !== 'CHANGES_REQUIRED' && w?.state === 'OPEN' && (registration.state !== 'SUBMITTED' || registration.completion.percent < 100)) {
    actions.push({
      key: 'register',
      tone: 'progress',
      title: registration.state === 'SUBMITTED' ? `Registration is open until ${whenText(new Date(w.closesAt!))}` : `Complete your registration — ${registration.completion.percent}% done`,
      detail: registration.state === 'SUBMITTED' ? `Add anything missing (${registration.completion.items.filter((x) => !x.done).map((x) => x.label.toLowerCase()).slice(0, 3).join(', ')}).` : `Submit it before ${whenText(new Date(w.closesAt!))}.`,
      href: registration.state === 'SUBMITTED' ? '/me/placement/register?edit=1' : '/me/placement/register',
      cta: registration.state === 'SUBMITTED' ? 'Edit' : 'Continue',
    });
  }
  if (registration && w?.state === 'SCHEDULED') actions.push({ key: 'window', tone: 'neutral', title: `Registration opens ${whenText(new Date(w.opensAt!))}`, detail: `Open until ${whenText(new Date(w.closesAt!))}.`, href: '/me/placement', cta: 'View' });
  if (active && !user.alternateEmail) actions.push({ key: 'alt', tone: 'warn', title: 'Add your alternate email', detail: 'Placement updates also go there.', href: '/me/placement/register', cta: 'Add' });

  return {
    season: season ? { name: season.name } : null,
    participation: p ? { status: p.status, label: STATUS_LABEL[p.status], step: STEP[p.status] } : null,
    canRespond: canAccept,
    stats,
    /** Every company that selected the student (all rounds cleared) — newest first. */
    selected: selectedOf(drives),
    actions,
    drives,
    upcoming,
    registration,
    academics,
    otherDrives: others.map(shapeDrive),
    activity: notes.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, at: n.createdAt.toISOString(), read: !!n.readAt })),
  };
}
