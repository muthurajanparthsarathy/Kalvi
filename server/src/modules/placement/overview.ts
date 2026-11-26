/**
 * Placement → Overview (staff landing page), one call:
 *   season + opt-in window, the season funnel (eligible → interested → registered → DPC verified → PC confirmed →
 *   in drives → placed), what needs the viewer now (their DPC / PC step, drive approvals, results to enter or publish,
 *   rounds without a date, preference requests, undecided students), active drives with round progress, department-wise
 *   numbers, the next rounds and the latest placements.
 * Students are the viewer's Participation → View scope; the review queue follows Registration → View plus the classes
 * they review (as on Registrations). Queries run in parallel — the old overview ran them one after another.
 */
import type { PlacementDriveCandidate, Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import { userScopeWhere } from '../../core/permissions/scope.js';
import { clock } from '../../lib/clock.js';
import { errors } from '../../lib/errors.js';
import { activeSeason } from './engine.js';
import { driveStatus, shapeDrive } from './drives.js';
import { assignmentsOf, coverWhere, mayAct, overrides } from './reviewers.js';
import { cell, finalOutcome, roundsOf } from './workspace.js';
import type { Ctx } from './hub.js';

type Tone = 'danger' | 'warn' | 'progress' | 'neutral';
type Todo = { key: string; tone: Tone; kind: 'verify' | 'confirm' | 'mail' | 'approve' | 'publish' | 'results' | 'schedule' | 'requests' | 'undecided'; title: string; detail: string; cta: string; href: string };
const TONE_ORDER: Record<Tone, number> = { danger: 0, warn: 1, progress: 2, neutral: 3 };
const INTERESTED = new Set(['INTERESTED', 'REGISTERED', 'VERIFIED', 'APPROVED']);

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone }).format(clock.now());
const dayIso = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: clock.timezone }).format(d);
const daysFrom = (today: string, iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
const short = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
/** "today", "tomorrow", "in 3 days" or "on 12 Oct". */
const when = (iso: string, today: string) => {
  const n = daysFrom(today, iso);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 && n < 7 ? `in ${n} days` : `on ${short(iso)}`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const attending = (c: Pick<PlacementDriveCandidate, 'response' | 'staffStatus' | 'flagged'>) => c.response === 'ACCEPTED' && c.staffStatus === 'APPROVED' && !c.flagged;
type Stored = Record<string, { result?: string; notified?: string; updatedAt?: string }>;
const resultsOf = (c: Pick<PlacementDriveCandidate, 'results'>) => (c.results && typeof c.results === 'object' ? (c.results as Stored) : {});

export async function staffOverview(ctx: Ctx) {
  const perms = ctx.access.perms;
  const [season, reviewers] = await Promise.all([activeSeason(ctx.collegeId), assignmentsOf(ctx.collegeId)]);
  if (!season) throw errors.notFound('Active placement season');
  const today = todayIso();

  const scoped: Prisma.PlacementParticipationWhereInput = { collegeId: ctx.collegeId, seasonId: season.id, user: { AND: [userScopeWhere(ctx, 'placement.participation.view'), { deletedAt: null }] } };
  // The review queue: Registration → View, plus every class the viewer reviews (DPC / PC).
  const mine = coverWhere(reviewers, ctx.userId);
  const regView = userScopeWhere(ctx, 'placement.registration.view');
  const [parts, queue, drives, cands, requests, lastReminder, batches, companies] = await Promise.all([
    prisma.placementParticipation.findMany({
      where: scoped,
      select: {
        id: true,
        status: true,
        registration: { select: { confirmedAt: true, reviewStatus: true } },
        user: { select: { id: true, name: true, image: true, rollNumber: true, departmentId: true, department: { select: { code: true, name: true, sortOrder: true, degree: { select: { shortName: true } } } } } },
      },
    }),
    prisma.placementParticipation.findMany({
      where: {
        collegeId: ctx.collegeId,
        seasonId: season.id,
        status: { not: 'NOT_INTERESTED' },
        registration: { is: { confirmedAt: { not: null }, reviewStatus: { in: ['PENDING_VERIFICATION', 'VERIFIED'] } } },
        user: { AND: [mine ? { OR: [regView, mine] } : regView, { deletedAt: null }] },
      },
      select: { registration: { select: { reviewStatus: true, verifiedById: true, confirmedAt: true, verifiedAt: true } }, user: { select: { departmentId: true, batchId: true, sectionId: true } } },
    }),
    prisma.placementDrive.findMany({ where: { collegeId: ctx.collegeId }, orderBy: { driveDate: 'asc' } }),
    prisma.placementDriveCandidate.findMany({ where: { collegeId: ctx.collegeId }, select: { driveId: true, participationId: true, eligibility: true, inviteStatus: true, response: true, staffStatus: true, flagged: true, results: true } }),
    perms.has('placement.participation.approve')
      ? prisma.preferenceRequest.findMany({ where: { collegeId: ctx.collegeId, status: 'PENDING', participation: scoped }, orderBy: { createdAt: 'asc' }, select: { createdAt: true, participation: { select: { userId: true, user: { select: { name: true } } } } } })
      : Promise.resolve([]),
    prisma.participationEvent.findFirst({ where: { collegeId: ctx.collegeId, type: 'reminded', participation: { seasonId: season.id } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    prisma.batch.findMany({ where: { id: { in: season.eligibleBatchIds } }, select: { label: true, degree: { select: { shortName: true } } } }),
    prisma.placementCompany.count({ where: { collegeId: ctx.collegeId } }),
  ]);

  // ── Students in scope: the funnel and the department table ──
  const partIds = new Set(parts.map((p) => p.id));
  const mineCands = cands.filter((c) => partIds.has(c.participationId));
  const driveById = new Map(drives.map((d) => [d.id, d]));
  const roundsBy = new Map(drives.map((d) => [d.id, roundsOf(d)]));
  const outcome = (c: (typeof cands)[number]) => (attending(c) ? finalOutcome(roundsBy.get(c.driveId) ?? [], c as PlacementDriveCandidate) : '—');
  const inDrives = new Set<string>();
  const placedBy = new Map<string, Array<{ driveId: string; at: string }>>();
  let offers = 0;
  for (const c of mineCands) {
    if (!attending(c)) continue;
    inDrives.add(c.participationId);
    if (outcome(c) !== 'FINAL_SELECTED') continue;
    offers++;
    const rs = roundsBy.get(c.driveId) ?? [];
    const last = rs[rs.length - 1];
    const at = (last && resultsOf(c)[String(last.no)]?.updatedAt) || driveById.get(c.driveId)!.driveDate.toISOString();
    placedBy.set(c.participationId, [...(placedBy.get(c.participationId) ?? []), { driveId: c.driveId, at }]);
  }

  const zero = () => ({ eligible: 0, interested: 0, notInterested: 0, notDecided: 0, registered: 0, verified: 0, confirmed: 0, inDrives: 0, placed: 0 });
  const funnel = zero();
  const depts = new Map<string, ReturnType<typeof zero> & { id: string | null; code: string; name: string; degree: string; order: number }>();
  for (const p of parts) {
    const reg = p.registration;
    const submitted = !!reg?.confirmedAt;
    const key = p.user.departmentId ?? '—';
    const d = depts.get(key) ?? { ...zero(), id: p.user.departmentId, code: p.user.department?.code ?? '—', name: p.user.department?.name ?? 'No department', degree: p.user.department?.degree?.shortName ?? '', order: p.user.department?.sortOrder ?? 999 };
    for (const t of [funnel, d]) {
      t.eligible++;
      if (INTERESTED.has(p.status)) t.interested++;
      if (p.status === 'NOT_INTERESTED') t.notInterested++;
      if (p.status === 'NOT_DECIDED') t.notDecided++;
      if (submitted && p.status !== 'NOT_INTERESTED') {
        t.registered++;
        if (reg!.reviewStatus === 'VERIFIED' || reg!.reviewStatus === 'APPROVED') t.verified++;
        if (reg!.reviewStatus === 'APPROVED') t.confirmed++;
      }
      if (inDrives.has(p.id)) t.inDrives++;
      if (placedBy.has(p.id)) t.placed++;
    }
    depts.set(key, d);
  }
  const changesRequired = parts.filter((p) => p.registration?.confirmedAt && p.registration.reviewStatus === 'CHANGES_REQUIRED' && p.status !== 'NOT_INTERESTED').length;

  // ── Drives: this season's active ones (and those that ended in the last three weeks), with round progress ──
  const shaped = drives.map((d) => {
    const status = driveStatus(d);
    const rounds = roundsBy.get(d.id)!;
    const list = mineCands.filter((c) => c.driveId === d.id);
    const roundInfo = rounds.map((r) => {
      let participants = 0;
      let published = 0;
      let drafts = 0;
      for (const c of list) {
        const at = cell(rounds, c as PlacementDriveCandidate, r.no);
        if (at === 'NOT_PARTICIPATED') continue;
        participants++;
        if (at === 'SELECTED' || at === 'NOT_SELECTED' || at === 'NOT_ATTENDED') published++;
        const saved = resultsOf(c)[String(r.no)];
        if (saved?.result && saved.result !== saved.notified) drafts++;
      }
      return { no: r.no, name: r.name, date: r.schedule.date || null, startTime: r.schedule.startTime || null, endTime: r.schedule.endTime || null, mode: r.schedule.mode || null, venue: r.schedule.venue || null, scheduled: r.schedule.status === 'SCHEDULED' && !!r.schedule.date, participants, published, drafts, done: participants > 0 && published === participants };
    });
    const current = roundInfo.find((r) => !r.done) ?? null;
    return {
      ...shapeDrive(d),
      status,
      rounds: roundInfo.map((r) => ({ no: r.no, name: r.name, date: r.date, state: r.done ? ('done' as const) : r === current ? ('current' as const) : ('later' as const) })),
      current: current ? { no: current.no, name: current.name, date: current.date, startTime: current.startTime } : null,
      counts: {
        eligible: list.filter((c) => c.eligibility === 'ELIGIBLE').length,
        mailed: list.filter((c) => c.inviteStatus !== 'NOT_INVITED').length,
        accepted: list.filter((c) => c.response === 'ACCEPTED').length,
        waiting: list.filter((c) => c.response === 'ACCEPTED' && c.staffStatus === 'PENDING' && !c.flagged).length,
        approved: list.filter((c) => c.staffStatus === 'APPROVED').length,
        selected: list.filter((c) => outcome(c) === 'FINAL_SELECTED').length,
      },
      roundInfo,
    };
  });
  const ORDER = { ONGOING: 0, UPCOMING: 1, COMPLETED: 2 } as const;
  const recentCutoff = clock.addDays(clock.now(), -21);
  const active = shaped
    .filter((d) => d.status !== 'COMPLETED' || (driveById.get(d.id)!.heldUntil ?? driveById.get(d.id)!.driveDate) >= recentCutoff)
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.status === 'COMPLETED' ? b.heldFrom.localeCompare(a.heldFrom) : a.heldFrom.localeCompare(b.heldFrom)));

  // ── What needs the viewer now ──
  const todo: Todo[] = [];
  const verifyRows = queue.filter((r) => r.registration!.reviewStatus === 'PENDING_VERIFICATION' && mayAct(ctx, reviewers, 'DPC', r.user));
  const confirmRows = queue.filter((r) => r.registration!.reviewStatus === 'VERIFIED' && mayAct(ctx, reviewers, 'PC', r.user) && (r.registration!.verifiedById !== ctx.userId || overrides(ctx, reviewers, 'PC')));
  // Both steps open the same list (Registrations → Waiting for you), so they make one item.
  const since = [...verifyRows.map((r) => r.registration!.confirmedAt), ...confirmRows.map((r) => r.registration!.verifiedAt ?? r.registration!.confirmedAt)]
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  if (verifyRows.length || confirmRows.length) {
    const waitDays = since ? -daysFrom(today, dayIso(since)) : 0;
    const waited = since ? ` · oldest waiting ${waitDays <= 0 ? 'since today' : waitDays === 1 ? 'since yesterday' : `${waitDays} days`}` : '';
    const both = verifyRows.length > 0 && confirmRows.length > 0;
    todo.push({
      key: 'registrations',
      kind: confirmRows.length && !verifyRows.length ? 'confirm' : 'verify',
      tone: waitDays >= 3 ? 'danger' : 'warn',
      title: both ? `Review ${plural(verifyRows.length + confirmRows.length, 'registration')}` : verifyRows.length ? `Verify ${plural(verifyRows.length, 'registration')}` : `Confirm ${plural(confirmRows.length, 'registration')}`,
      detail: both ? `${verifyRows.length} to verify (DPC) · ${confirmRows.length} to confirm (PC)${waited}` : `${verifyRows.length ? 'DPC verification' : 'PC confirmation'}${waited}`,
      cta: 'Review',
      href: '/placement/registrations?view=students&stage=yours',
    });
  }
  const driveWhen = (d: { status: string; heldFrom: string; heldUntil: string }) => (d.status === 'ONGOING' ? `drive on now, until ${short(d.heldUntil)}` : `drive ${when(d.heldFrom, today)}`);
  const canApprove = perms.has('placement.applications.approve');
  const canResults = perms.has('placement.applications.edit');
  for (const d of active) {
    const at = `/placement/drives/${d.id}`;
    // Nothing goes out on its own any more: a drive nobody has been mailed for needs the cell.
    if (canApprove && d.counts.eligible && !d.counts.mailed && d.status !== 'COMPLETED')
      todo.push({ key: `mail:${d.id}`, kind: 'mail', tone: d.status === 'ONGOING' || daysFrom(today, d.heldFrom) <= 2 ? 'danger' : 'warn', title: `Send the drive mail · ${d.company}`, detail: `${plural(d.counts.eligible, 'eligible student')}, nobody mailed yet · ${driveWhen(d)}`, cta: 'Choose students', href: `${at}?tab=candidates` });
    if (canApprove && d.counts.waiting && d.status !== 'COMPLETED')
      todo.push({ key: `approve:${d.id}`, kind: 'approve', tone: d.status === 'ONGOING' || daysFrom(today, d.heldFrom) <= 2 ? 'danger' : 'warn', title: `Approve ${plural(d.counts.waiting, 'candidate')} · ${d.company}`, detail: `Accepted the invitation and waiting for your approval · ${driveWhen(d)}`, cta: 'Approve', href: `${at}?tab=finalized&f=waiting` });
    if (!canResults) continue;
    for (const [i, r] of d.roundInfo.entries()) {
      // A round opens for results only once the round before is finished.
      if (i > 0 && !d.roundInfo[i - 1]!.done) break;
      if (r.drafts) todo.push({ key: `publish:${d.id}:${r.no}`, kind: 'publish', tone: 'progress', title: `Publish ${r.name} results · ${d.company}`, detail: `${plural(r.drafts, 'result')} saved as a draft — students see them once published`, cta: 'Publish', href: `${at}?tab=results&f=${r.no}` });
      else if (r.participants > r.published && r.date && r.date < today)
        todo.push({ key: `results:${d.id}:${r.no}`, kind: 'results', tone: 'warn', title: `Enter ${r.name} results · ${d.company}`, detail: `Held on ${short(r.date)} · ${plural(r.participants - r.published, 'student')} without a result`, cta: 'Update results', href: `${at}?tab=results&f=${r.no}` });
    }
    const unscheduled = d.roundInfo.filter((r) => !r.scheduled).length;
    if (unscheduled && d.status !== 'COMPLETED' && daysFrom(today, d.heldFrom) <= 7)
      todo.push({ key: `schedule:${d.id}`, kind: 'schedule', tone: daysFrom(today, d.heldFrom) <= 2 ? 'warn' : 'neutral', title: `Schedule rounds · ${d.company}`, detail: `${unscheduled} of ${plural(d.roundInfo.length, 'round')} without a date · ${driveWhen(d)}`, cta: 'Schedule', href: `${at}?tab=schedule` });
  }
  if (requests.length) {
    const first = requests[0]!.participation;
    todo.push({ key: 'requests', kind: 'requests', tone: 'warn', title: `${plural(requests.length, 'preference change request')}`, detail: requests.length === 1 ? `${first.user.name} wants to change their decision` : `${requests.slice(0, 2).map((r) => r.participation.user.name).join(', ')}${requests.length > 2 ? ` and ${requests.length - 2} more` : ''}`, cta: 'Decide', href: requests.length === 1 ? `/placement/participation?person=${first.userId}` : '/placement/participation?tab=int' });
  }
  const windowOpen = clock.nowMs() >= season.windowOpensAt.getTime() && clock.nowMs() <= season.windowClosesAt.getTime();
  const daysLeft = Math.max(0, Math.ceil((season.windowClosesAt.getTime() - clock.nowMs()) / 86_400_000));
  if (perms.has('placement.participation.edit') && funnel.notDecided && windowOpen) {
    const ago = lastReminder ? -daysFrom(today, dayIso(lastReminder.createdAt)) : null;
    todo.push({ key: 'undecided', kind: 'undecided', tone: daysLeft <= 3 ? 'danger' : 'neutral', title: `${plural(funnel.notDecided, 'student')} haven’t answered`, detail: `Opt-in closes ${when(dayIso(season.windowClosesAt), today)}${ago !== null ? ` · last reminded ${ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`}` : ''}`, cta: 'Remind', href: '/placement/participation?tab=nd' });
  }
  todo.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

  // ── Coming up: scheduled rounds from today, else the drive's first day ──
  const events: Array<{ key: string; date: string; time: string | null; endTime: string | null; driveId: string; company: string; label: string; mode: string | null; venue: string | null }> = [];
  for (const d of active) {
    if (d.status === 'COMPLETED') continue;
    const dated = d.roundInfo.filter((r) => r.scheduled && r.date && r.date >= today);
    for (const r of dated) events.push({ key: `${d.id}:${r.no}`, date: r.date!, time: r.startTime, endTime: r.endTime, driveId: d.id, company: d.company, label: r.name, mode: r.mode ?? d.mode, venue: r.venue ?? d.location });
    if (!dated.length && d.heldFrom >= today) events.push({ key: `${d.id}:start`, date: d.heldFrom, time: null, endTime: null, driveId: d.id, company: d.company, label: d.roundInfo.length ? 'Drive day · rounds not scheduled' : 'Drive day', mode: d.mode, venue: d.location });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'));

  // ── Latest placements ──
  const byPart = new Map(parts.map((p) => [p.id, p]));
  const placed = [...placedBy.entries()]
    .flatMap(([pid, list]) => list.map((x) => ({ pid, ...x })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6)
    .map((x) => {
      const u = byPart.get(x.pid)!.user;
      return { key: `${x.pid}:${x.driveId}`, userId: u.id, name: u.name, image: u.image ?? null, roll: u.rollNumber, department: u.department?.name ?? '—', company: driveById.get(x.driveId)!.company, driveId: x.driveId, at: x.at };
    });

  const span = Math.max(1, season.windowClosesAt.getTime() - season.windowOpensAt.getTime());
  return {
    season: {
      name: season.name,
      batches: batches.map((b) => `${b.degree.shortName} ${b.label}`),
      opensAt: season.windowOpensAt.toISOString(),
      closesAt: season.windowClosesAt.toISOString(),
      open: windowOpen,
      daysLeft,
      progress: Math.min(1, Math.max(0, (clock.nowMs() - season.windowOpensAt.getTime()) / span)),
      lastReminderAt: lastReminder?.createdAt.toISOString() ?? null,
    },
    funnel: { ...funnel, offers, changesRequired },
    drives: {
      total: drives.length,
      ongoing: shaped.filter((d) => d.status === 'ONGOING').length,
      upcoming: shaped.filter((d) => d.status === 'UPCOMING').length,
      completed: shaped.filter((d) => d.status === 'COMPLETED').length,
      companies,
      list: active.slice(0, 8).map(({ roundInfo: _r, ...d }) => d),
    },
    todo,
    departments: [...depts.values()].sort((a, b) => a.order - b.order || a.code.localeCompare(b.code)).map(({ order: _o, ...d }) => d),
    upcoming: events.slice(0, 6),
    placed,
    today,
  };
}
