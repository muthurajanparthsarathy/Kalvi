'use client';

/**
 * All candidates and Finalized candidates: one table, two lists of the same drive's students.
 *
 * All candidates: a big card with how many students are eligible, nearly eligible and not eligible, each opening its
 * list; then every eligible student, with the coding filters behind Advanced filters. Those take nobody off the list: each student becomes Ready, Just miss or Not yet against them, on small cards and in a coloured column, and the
 * cell decides who gets the mail (the drive invitation, with Accept / Decline): the Ready students, or whoever it ticks.
 * The not eligible counts switch the table to ineligible and unable-to-assess students with the criteria they don't meet,
 * and the filters change to match. Nearly eligible students can be ticked there and marked as eligible: they join the
 * eligible list as "Marked eligible", still showing why they weren't.
 *
 * Finalized candidates: a big card with how many students were sent the mail, replied and were approved, each showing its
 * students; then the students themselves, with each student's response and the cell's approval as separate columns —
 * approve one, many (bulk bar) or everyone who's ready; reject with a reason.
 *
 * While Edit drive is open (`editing`) the list only shows: it may be a preview of unsaved criteria, so nothing can be sent
 * or decided, and nothing here leaves the page.
 */
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar, BulkButton, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, MultiSelect, Notice, Skeleton, Status, Textarea, useToast, type MultiOption } from '@/components/ui';
import { ClearFilters, ListPager, RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator, SearchField, ToolbarSelect } from '@/components/placement/ListControls';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { ELIG_LABEL, ELIG_TONE, NEARLY_WITHIN, RESP_LABEL, RESP_TONE, STAFF_LABEL, STAFF_TONE, type Candidate, type DriveDetail, type Preview } from '@/lib/placementDrives';
import { CODING_COLUMNS, CODING_META, codingCell, codingValue, type CodingColumn, type CodingPlatform } from '@/lib/coding';
import { codingParts, filterToDrop, JUST_MISS_SHARE, NO_CODING_FILTER, READINESS_LABEL, READINESS_ORDER, readiness, type CodingFilterValue, type Readiness } from '@/lib/codingFilter';
import { PlatformMark } from '@/components/placement/coding/parts';
import { CodingFilters } from './CodingFilters';
import { ResumeExport } from './ResumeExport';
import { byName, byRoll, EligibilityDialog, FiltersToggle, invalidateDrive, matchesPerson, optionsOf, PAGE_SIZES, pass, pickedText, ProgrammeCell, ProgrammeHead, sectionOf, sectionOptions, Showing, StudentCell, StudentHead, TableLoading, type Badge, type WorkspaceTab } from './shared';
import styles from './workspace.module.css';

type Mode = 'eligible' | 'not';
type Filters = { response: string[]; approval: string[]; eligibility: string[]; criteria: string[]; batch: string[]; degree: string[]; department: string[]; section: string[] };
const NONE: Filters = { response: [], approval: [], eligibility: [], criteria: [], batch: [], degree: [], department: [], section: [] };
const APPROVAL_LABEL: Record<string, string> = { ...STAFF_LABEL, FLAGGED: 'Flagged for review' };
const NOT_ELIGIBLE_LABEL: Record<string, string> = { NEARLY: 'Nearly eligible', INELIGIBLE: 'Ineligible', UNABLE_TO_ASSESS: 'Unable to assess' };
/** Where a student who isn't eligible stands; a nearly eligible student is ineligible, but only just. */
const notEligibleState = (x: Candidate) => (x.nearly ? 'NEARLY' : x.eligibility);
/** The big card's counts, and the states each not eligible one opens. */
type CountKey = 'eligible' | 'nearly' | 'not';
const COUNT_STATES: Record<CountKey, string[]> = { eligible: [], nearly: ['NEARLY'], not: ['INELIGIBLE', 'UNABLE_TO_ASSESS'] };
const MAIL_LABEL: Record<string, string> = { NOT_INVITED: 'Not sent', SENT: 'Sent', FAILED: 'Failed' };
/** The big card's counts on Finalized candidates, and what each one shows. */
const FINAL_COUNTS: Record<string, { response?: string[]; approval?: string[] }> = { all: {}, accepted: { response: ['ACCEPTED'] }, pending: { response: ['PENDING'] }, declined: { response: ['DECLINED'] }, approved: { approval: ['APPROVED'] } };
/** Students per request, so a long list shows its progress and no request runs for minutes. */
const MAIL_BATCH = 10;
/** Ready, Just miss and Not yet: their counts and their badges in the Status column. */
const READY_TONE: Record<Readiness, string | undefined> = { ready: styles.countOk, miss: styles.countWarn, not: styles.countDanger };
const READY_ICON: Record<Readiness, IconName> = { ready: 'check', miss: 'warn', not: 'x' };
const READY_BADGE: Record<Readiness, string | undefined> = { ready: styles.badgeOk, miss: styles.badgeWarn, not: styles.badgeDanger };
const closeEnough = `${Math.round(JUST_MISS_SHARE * 100)}%`;
const READY_NOTE: Record<Readiness, string> = { ready: 'Meet every filter', miss: `Reached ${closeEnough} or more`, not: `Below ${closeEnough}, or no username` };

/** The Overview's tiles and legend open these tabs with one of these ("eligible" = the whole eligible list). */
const PRESETS: Record<string, { mode?: Mode; f?: Partial<Filters> }> = {
  accepted: { f: { response: ['ACCEPTED'] } },
  // Accepted and waiting for the cell's approval (Placement → Overview links here).
  waiting: { f: { response: ['ACCEPTED'], approval: ['PENDING'] } },
  declined: { f: { response: ['DECLINED'] } },
  approved: { f: { approval: ['APPROVED'] } },
  rejected: { f: { approval: ['REJECTED'] } },
  flagged: { f: { approval: ['FLAGGED'] } },
  ineligible: { mode: 'not', f: { eligibility: ['INELIGIBLE', 'NEARLY'] } },
  unable: { mode: 'not', f: { eligibility: ['UNABLE_TO_ASSESS'] } },
};

/** Search and the class filters: the same for the eligible students and the rest. */
const inClass = (x: Candidate, q: string, f: Filters) => matchesPerson(q, x) && pass(f.batch, x.batch) && pass(f.degree, x.degree) && pass(f.department, x.department) && pass(f.section, sectionOf(x));

/** The criteria a student doesn't meet (failed, or couldn't be checked). */
const unmet = (x: Candidate) => x.reasons.filter((r) => r.status !== 'pass');
/** Marked eligible by hand and still missing something; once the criteria cover them they're simply eligible. */
const isMarked = (x: Candidate) => !!x.markedAt && unmet(x).length > 0;

/** Why a student can't be approved right now (undefined = they can). */
const blocker = (x: Candidate) =>
  x.staffStatus === 'APPROVED' ? 'Already approved' : x.response !== 'ACCEPTED' ? 'The student hasn’t accepted yet' : x.eligibility !== 'ELIGIBLE' ? 'Only eligible students can be approved' : x.flagged ? 'Review the flag first' : undefined;
/** Eligible, accepted, waiting for the cell and not flagged. */
const isReady = (x: Candidate) => x.staffStatus === 'PENDING' && !blocker(x);
/** Who the mail can go to: eligible, not flagged, and without it (an email that failed can go again). */
const canMail = (x: Candidate) => x.eligibility === 'ELIGIBLE' && !x.flagged && x.inviteStatus !== 'SENT';
/** Has the mail and hasn't replied, so it can go again. */
const canResend = (x: Candidate) => x.eligibility === 'ELIGIBLE' && !x.flagged && x.inviteStatus === 'SENT' && x.response === 'PENDING' && x.staffStatus === 'PENDING';
/** Has been sent the mail, so the cell can decide on them. */
const mailed = (x: Candidate) => x.inviteStatus !== 'NOT_INVITED';

export function Candidates({ d, list, preset, view = 'eligible', editing = false, draft, onOpen }: { d: DriveDetail; list: UseQueryResult<Candidate[]>; preset?: string | null; view?: 'eligible' | 'finalized'; editing?: boolean; draft?: Preview | null; onOpen: (tab: WorkspaceTab, preset?: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const isFinal = view === 'finalized';
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<Mode>(() => (preset && PRESETS[preset]?.mode) || 'eligible');
  const [f, setF] = useState<Filters>(() => ({ ...NONE, ...(preset ? PRESETS[preset]?.f : undefined) }));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reject, setReject] = useState<string[] | null>(null);
  const [why, setWhy] = useState<Candidate | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  // Download resumes: the ticked students, in one template, as a ZIP named after the drive.
  const [resumesOf, setResumesOf] = useState<Candidate[] | null>(null);
  // Send mail: who it goes to, and how many in the list are left out because they can't get it.
  const [mailTo, setMailTo] = useState<{ students: Candidate[]; left: number; resend?: boolean } | null>(null);
  const [sort, setSort] = useState<'roll' | 'name' | 'responded' | CodingColumn>('roll');
  const [coding, setCoding] = useState<CodingFilterValue>(NO_CODING_FILTER);
  const parts = useMemo(() => codingParts(coding), [coding]);
  // Coding columns (one number in one unit each). Active days shows by default once any candidate has added a coding
  // username; each coding filter then brings its own tinted column.
  const [codingPick, setCodingPick] = useState<CodingColumn[] | null>(null);
  const hasCoding = useMemo(() => (list.data ?? []).some((x) => x.coding), [list.data]);
  const codingChosen = codingPick ?? (hasCoding && !parts.length ? (['active'] as CodingColumn[]) : []);
  // Always in the same order, whatever order they were ticked in.
  const codingCols = isFinal ? [] : CODING_COLUMNS.map((c) => c.key).filter((k) => codingChosen.includes(k));
  const isCodingSort = (s: string): s is CodingColumn => CODING_COLUMNS.some((c) => c.key === s);
  // Filters sit under the toolbar and the Filters button opens them. They start open on the eligible list, where
  // filtering comes first, and when the Overview preset one.
  const [showFilters, setShowFilters] = useState(() => !isFinal || !!(preset && PRESETS[preset]?.f));
  // The coding filters stay out of the way until someone needs them.
  const [showAdvanced, setShowAdvanced] = useState(false);
  // One group alone, from its card.
  const [seeing, setSeeing] = useState<Readiness | null>(null);
  const pick = (key: keyof Filters) => (v: string[]) => setF((cur) => ({ ...cur, [key]: v }));

  const decide = useMutation({
    mutationFn: (v: { userIds: string[]; decision: 'APPROVED' | 'REJECTED' | 'PENDING'; reason?: string }) => api.post<{ updated: number; skipped: string[] }>(`/placement/drives/${d.id}/candidates/decide`, v),
    onSuccess: (r, v) => {
      invalidateDrive(qc, d.id);
      setSel(new Set());
      setReject(null);
      setConfirmReady(false);
      const verb = v.decision === 'APPROVED' ? 'approved' : v.decision === 'REJECTED' ? 'rejected' : 'moved back to pending';
      toast({ message: `${fmt.int(r.updated)} ${r.updated === 1 ? 'student' : 'students'} ${verb}${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]})` : ''}`, tone: r.skipped.length && !r.updated ? 'error' : undefined });
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message, tone: 'error' }),
  });

  const mark = useMutation({
    mutationFn: (v: { userIds: string[]; marked: boolean }) => api.post<{ updated: Array<Pick<Candidate, 'userId' | 'eligibility' | 'nearly' | 'markedAt' | 'markedBy'>>; skipped: string[] }>(`/placement/drives/${d.id}/candidates/mark-eligible`, v),
    onSuccess: (r, v) => {
      // They move straight away: the list's own refresh takes seconds.
      const moved = new Map(r.updated.map((x) => [x.userId, x]));
      qc.setQueryData<Candidate[]>(['placement', 'drives', 'candidates', d.id, 'all'], (rows) => rows?.map((x) => ({ ...x, ...moved.get(x.userId) })));
      invalidateDrive(qc, d.id);
      setSel(new Set());
      const left = r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]})` : '';
      toast({ tone: r.skipped.length && !r.updated.length ? 'error' : undefined, message: `${word(r.updated.length)} ${v.marked ? 'marked as eligible' : 'moved back to not eligible'}${left}` });
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message, tone: 'error' }),
  });

  // Eligible students by default; the big card's other counts list the rest.
  const eligible = useMemo(() => (list.data ?? []).filter((x) => x.eligibility === 'ELIGIBLE'), [list.data]);
  const notEligible = useMemo(() => (list.data ?? []).filter((x) => x.eligibility !== 'ELIGIBLE'), [list.data]);
  // Finalized stays finalized: a student the criteria later drop is still listed, flagged for review.
  const finalized = useMemo(() => (list.data ?? []).filter(mailed), [list.data]);
  const showingNot = !isFinal && mode === 'not';
  const all = isFinal ? finalized : showingNot ? notEligible : eligible;
  // The coding filters sit on top of the others and only work on the eligible list.
  const withCoding = !isFinal && !showingNot;
  const tinted = withCoding ? parts : [];
  const codingActive = withCoding && (!!coding.sites || parts.length > 0);
  const base = useMemo(
    () =>
      all.filter((x) => {
        if (!inClass(x, q, f)) return false;
        if (showingNot) return pass(f.eligibility, notEligibleState(x)) && (!f.criteria.length || unmet(x).some((r) => f.criteria.includes(r.criterion)));
        return pass(f.response, x.response) && (!f.approval.length || f.approval.includes(x.staffStatus) || (f.approval.includes('FLAGGED') && x.flagged));
      }),
    [all, q, f, showingNot],
  );
  // Advanced filters take nobody off the list: they say where each student stands.
  const statusOf = useMemo(() => new Map<string, Readiness>(codingActive ? base.map((x): [string, Readiness] => [x.userId, readiness(x, coding, parts)]) : []), [base, codingActive, coding, parts]);
  const rankOf = (x: Candidate) => (showingNot ? (x.nearly ? 0 : 1) : READINESS_ORDER.indexOf(statusOf.get(x.userId) ?? 'ready'));
  // A group's card only counts while Advanced filters are on.
  const group = codingActive ? seeing : null;
  // Ready first (nearly eligible first in the not eligible view), then by the first coding filter, unless another order is picked.
  const sortFilter = sort === 'roll' ? tinted[0] : undefined;
  const filtered = useMemo(
    () =>
      (group ? base.filter((x) => statusOf.get(x.userId) === group) : [...base]).sort(
        (a, b) =>
          (sort === 'roll' ? rankOf(a) - rankOf(b) : 0) ||
          (sortFilter
            ? (sortFilter.value(b) ?? -1) - (sortFilter.value(a) ?? -1) || byRoll(a, b)
            : isCodingSort(sort)
              ? (codingValue(b.coding, sort) ?? -1) - (codingValue(a.coding, sort) ?? -1) || byRoll(a, b)
              : sort === 'name'
                ? byName(a, b)
                : sort === 'responded' && !showingNot
                  ? (b.respondedAt ?? '').localeCompare(a.respondedAt ?? '') || byRoll(a, b)
                  : byRoll(a, b)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rankOf comes from statusOf, sortFilter from coding and sort
    [base, statusOf, group, coding, parts, showingNot, sort],
  );
  useEffect(() => setPage(1), [q, f, pageSize, mode, sort, coding, seeing]);
  useEffect(() => setSel(new Set()), [q, f, mode, coding, editing, seeing]);
  useEffect(() => setSeeing(null), [coding]);
  // Switching views keeps the search and degree / department / batch; the view's own filters reset.
  const openList = (next: Mode, eligibility: string[] = []) => {
    setMode(next);
    setF((cur) => ({ ...NONE, batch: cur.batch, degree: cur.degree, department: cur.department, section: cur.section, eligibility }));
  };
  const criteriaOptions = [...new Set(notEligible.flatMap((x) => unmet(x).map((r) => r.criterion)))]
    .sort((a, b) => a.localeCompare(b))
    .map((c) => ({ value: c, label: c, count: notEligible.filter((x) => unmet(x).some((r) => r.criterion === c)).length }));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  const ready = all.filter(isReady);
  const canApprove = d.can.approve && !editing;
  // In the not eligible view only nearly eligible students can be ticked.
  const tickable = showingNot ? visible.filter((x) => x.nearly) : visible;
  const allOnPage = tickable.length > 0 && tickable.every((x) => sel.has(x.userId));
  const someOnPage = tickable.some((x) => sel.has(x.userId));
  const toggle = (id: string, on: boolean) => setSel((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const togglePage = (on: boolean) => setSel((cur) => { const n = new Set(cur); tickable.forEach((x) => (on ? n.add(x.userId) : n.delete(x.userId))); return n; });
  // What each bulk action would act on, out of the selected students.
  const picked = filtered.filter((x) => sel.has(x.userId));
  const toApprove = picked.filter((x) => !blocker(x)).map((x) => x.userId);
  const toReject = picked.filter((x) => mailed(x) && x.staffStatus !== 'REJECTED').map((x) => x.userId);
  const toPending = picked.filter((x) => x.staffStatus !== 'PENDING').map((x) => x.userId);
  // Send mail goes to the Ready students (or the group whose card is on), or to the ticked students from the bulk bar.
  const over = d.status === 'COMPLETED';
  const mailList = codingActive && !group ? filtered.filter((x) => statusOf.get(x.userId) === 'ready') : filtered;
  const toMail = mailList.filter(canMail);
  // Everyone here has the mail: the button sends it again to the students who haven't replied.
  const resending = !toMail.length && mailList.some(canResend);
  const mailNow = resending ? mailList.filter(canResend) : toMail;
  const markable = showingNot ? filtered.filter((x) => x.nearly) : [];
  const canMark = canApprove && !over && markable.length > 0;
  const pickedToMail = picked.filter(canMail);
  const pickedToResend = picked.filter(canResend);

  const filtering = !!q.trim() || Object.values(f).some((v) => v.length > 0) || codingActive;
  const clearAll = () => (setQ(''), setF(NONE), setCoding(NO_CODING_FILTER));
  // Nobody left after the coding filters: which one to remove.
  const drop = codingActive && !filtered.length ? filterToDrop(base, coding, parts) : null;
  // The filter row: the status filters first (Finalized candidates and the not eligible view have their own two; the
  // eligible list has none), then batch, degree, department, section.
  const fields: Array<{ key: keyof Filters; label: string; all: string; icon: IconName; options: MultiOption[]; searchable?: boolean; empty?: string }> = [
    ...(showingNot
      ? [
          { key: 'eligibility' as const, label: 'Eligibility', all: 'All eligibility states', icon: 'warn' as const, options: optionsOf(notEligible, notEligibleState, NOT_ELIGIBLE_LABEL) },
          { key: 'criteria' as const, label: 'Criteria not met', all: 'All criteria', icon: 'filter' as const, options: criteriaOptions, searchable: true, empty: 'No unmet criteria' },
        ]
      : isFinal
        ? [
            { key: 'response' as const, label: 'Student response', all: 'All responses', icon: 'mail' as const, options: optionsOf(all, (x) => x.response, RESP_LABEL) },
            { key: 'approval' as const, label: 'Approval status', all: 'All approval statuses', icon: 'check' as const, options: [...optionsOf(all, (x) => x.staffStatus, STAFF_LABEL), { value: 'FLAGGED', label: APPROVAL_LABEL.FLAGGED!, count: all.filter((x) => x.flagged).length }] },
          ]
        : []),
    { key: 'batch', label: 'Batch', all: 'All batches', icon: 'calendar', options: optionsOf(all, (x) => x.batch) },
    { key: 'degree', label: 'Degree', all: 'All degrees', icon: 'tree', options: optionsOf(all, (x) => x.degree) },
    { key: 'department', label: 'Department', all: 'All departments', icon: 'building', options: optionsOf(all, (x) => x.department), searchable: true },
    { key: 'section', label: 'Section', all: 'All sections', icon: 'columns', options: sectionOptions(all) },
  ];
  const codingCount = withCoding ? parts.length + (coding.sites ? 1 : 0) : 0;
  const activeFilters = fields.filter((x) => f[x.key].length > 0).length + codingCount;
  const clearFilters = () => (setF(NONE), setCoding(NO_CODING_FILTER));
  const badges: Badge[] = [
    q.trim() && { key: 'q', text: `“${q.trim()}”` },
    ...(withCoding ? parts.map((p) => ({ key: p.key, text: p.label })) : []),
    withCoding && !!coding.sites && { key: 'sites', text: pickedText(coding.sites, (v) => CODING_META[v as CodingPlatform].name, 'sites') },
    group && { key: 'group', text: READINESS_LABEL[group] },
    f.response.length > 0 && { key: 'response', text: pickedText(f.response, (v) => `${RESP_LABEL[v]} response`, 'responses') },
    f.approval.length > 0 && { key: 'approval', text: pickedText(f.approval, (v) => (v === 'FLAGGED' ? 'Flagged' : `${APPROVAL_LABEL[v]} approval`), 'approval states') },
    f.eligibility.length > 0 && { key: 'eligibility', text: pickedText(f.eligibility, (v) => NOT_ELIGIBLE_LABEL[v] ?? v, 'states') },
    f.criteria.length > 0 && { key: 'criteria', text: `Not meeting ${pickedText(f.criteria, (v) => v, 'criteria')}` },
    f.batch.length > 0 && { key: 'batch', text: pickedText(f.batch, (v) => v, 'batches') },
    f.degree.length > 0 && { key: 'degree', text: pickedText(f.degree, (v) => v, 'degrees') },
    f.department.length > 0 && { key: 'department', text: pickedText(f.department, (v) => v, 'departments') },
    f.section.length > 0 && { key: 'section', text: pickedText(f.section, (v) => (v === '—' ? 'No section' : `Section ${v}`), 'sections') },
  ].filter((b): b is Badge => !!b);

  // The big card follows the search and the class filters; the count whose list is showing stands out.
  const outInClass = notEligible.filter((x) => inClass(x, q, f));
  const nearlyInClass = outInClass.filter((x) => x.nearly).length;
  const finalInClass = finalized.filter((x) => inClass(x, q, f));
  const finalOpen = Object.keys(FINAL_COUNTS).find((k) => f.response.join() === (FINAL_COUNTS[k]!.response ?? []).join() && f.approval.join() === (FINAL_COUNTS[k]!.approval ?? []).join()) ?? null;
  const finalCounts: CountItem[] = [
    { key: 'all', label: 'Finalized students', value: finalInClass.length, note: 'Sent the drive mail', tone: styles.countTeal, icon: 'mail', title: 'Students who were sent the drive mail' },
    { key: 'accepted', label: 'Accepted students', value: finalInClass.filter((x) => x.response === 'ACCEPTED').length, note: `${fmt.int(finalInClass.filter(isReady).length)} ready to approve`, tone: styles.countOk, icon: 'check', title: 'Students who accepted the invitation' },
    { key: 'pending', label: 'Students yet to reply', value: finalInClass.filter((x) => x.response === 'PENDING').length, note: 'No answer so far', tone: styles.countWarn, icon: 'clock', title: 'Students who haven’t accepted or declined' },
    { key: 'declined', label: 'Declined students', value: finalInClass.filter((x) => x.response === 'DECLINED').length, note: 'Won’t take part', tone: styles.countDanger, icon: 'x', title: 'Students who declined the invitation' },
    { key: 'approved', label: 'Approved students', value: finalInClass.filter((x) => x.staffStatus === 'APPROVED').length, note: `${fmt.int(finalInClass.filter((x) => x.staffStatus === 'REJECTED').length)} rejected`, tone: styles.countIndigo, icon: 'sparkle', title: 'Students the cell approved for the drive' },
  ];
  const openCount: CountKey | null = !showingNot ? 'eligible' : (['nearly', 'not'] as const).find((k) => f.eligibility.length === COUNT_STATES[k].length && COUNT_STATES[k].every((s) => f.eligibility.includes(s))) ?? null;

  return (
    <div className={styles.content}>
      {editing && draft && (
        <Notice>
          {draft.newlyEligible || draft.noLongerEligible
            ? `Not saved yet. With your changes, the eligible list ${[draft.newlyEligible && `gains ${word(draft.newlyEligible)}`, draft.noLongerEligible && `loses ${word(draft.noLongerEligible)}`].filter(Boolean).join(' and ')}.`
            : 'Not saved yet. Your changes don’t add or remove any eligible student.'}
        </Notice>
      )}
      {isFinal && (
        <div className={styles.cardsBox}>
          <CountCard label="Finalized counts" items={finalCounts} open={finalOpen} loading={!list.data} onOpen={(k) => setF((cur) => ({ ...cur, response: [], approval: [], ...FINAL_COUNTS[k === finalOpen ? 'all' : k] }))} />
        </div>
      )}
      {!isFinal && (
        <ListCards
          loading={!list.data}
          shown={eligible.filter((x) => inClass(x, q, f)).length}
          eligible={eligible.length}
          marked={eligible.filter((x) => isMarked(x) && inClass(x, q, f)).length}
          nearly={nearlyInClass}
          out={outInClass.length - nearlyInClass}
          unable={outInClass.filter((x) => x.eligibility === 'UNABLE_TO_ASSESS').length}
          everyone={list.data?.length ?? 0}
          target={d.targetCount}
          open={openCount}
          onOpen={(k) => openList(k === 'eligible' ? 'eligible' : 'not', COUNT_STATES[k as CountKey])}
          groups={codingActive ? READINESS_ORDER.map((key) => ({ key, students: base.filter((x) => statusOf.get(x.userId) === key).length })) : null}
          seeing={group}
          onSee={setSeeing}
        />
      )}

      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <SearchField value={q} onChange={setQ} label="Search candidates" placeholder="Search by student name or roll number" className={styles.searchWide} />
        </div>
        <div className={styles.actions}>
          {withCoding && (
            <MultiSelect
              label="Coding columns"
              allLabel="Coding columns"
              prefix="Columns"
              icon="columns"
              options={CODING_COLUMNS.map((c) => ({ value: c.key, label: c.label, hint: `${c.unit} · read from the students’ public profiles` }))}
              value={codingCols}
              onChange={(v) => setCodingPick(v as CodingColumn[])}
              searchable={false}
              panelWidth={280}
            />
          )}
          <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={activeFilters} controls="candidate-filters" />
          {canApprove && withCoding && (
            <Button variant="primary" icon="mail" disabled={over || !mailNow.length} onClick={() => setMailTo({ students: mailNow, left: mailList.length - mailNow.length, resend: resending })} className={styles.primary} title={over ? 'This drive has finished' : resending ? 'They have the mail but haven’t replied: send it again' : toMail.length ? (mailList === filtered ? 'Send the drive mail to the students in this list' : 'Send the drive mail to the Ready students') : mailList.length ? 'Nobody here can get the mail: they’ve replied, or they’re flagged for review' : 'No students are Ready'}>
              {resending ? 'Resend mail' : 'Send mail'}<span className={styles.primaryCount}>{fmt.int(mailNow.length)}</span>
            </Button>
          )}
          {canApprove && isFinal && (
            <Button variant="primary" icon="check" disabled={!ready.length} onClick={() => setConfirmReady(true)} className={styles.primary} title={ready.length ? 'Approve everyone who is eligible, accepted and waiting' : 'No one is waiting for approval'}>
              Approve ready<span className={styles.primaryCount}>{fmt.int(ready.length)}</span>
            </Button>
          )}
        </div>
      </div>

      {showFilters && (
        <div id="candidate-filters" className={styles.filterArea}>
          <div className={styles.filterRow} role="group" aria-label="Filter candidates">
            {fields.map((x) => (
              <MultiSelect key={x.key} icon={x.icon} label={x.label} allLabel={x.all} options={x.options} value={f[x.key]} onChange={pick(x.key)} searchable={x.searchable} empty={x.empty} className={styles.filterGrow} panelWidth={x.key === 'criteria' ? 260 : undefined} />
            ))}
            <ToolbarSelect icon="arrange" label="Sort students" value={sort} onChange={(v) => setSort(v as typeof sort)} className={styles.sortCompact}>
              <option value="roll">Roll number</option>
              <option value="name">Name: A–Z</option>
              {isFinal && <option value="responded">Recently responded</option>}
              {!isFinal && CODING_COLUMNS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label} — high to low
                </option>
              ))}
            </ToolbarSelect>
            {withCoding && hasCoding && <FiltersToggle label="Advanced filters" strong open={showAdvanced} onToggle={() => setShowAdvanced((v) => !v)} active={codingCount} controls="candidate-advanced" />}
            {activeFilters > 0 && <ClearFilters onClick={clearFilters} />}
          </div>
          {withCoding && hasCoding && showAdvanced && (
            <div id="candidate-advanced">
              <CodingFilters people={base} value={coding} onChange={setCoding} />
            </div>
          )}
        </div>
      )}

      {(filtering || showingNot) && list.data && (
        <Showing badges={showingNot ? [{ key: 'mode', text: 'Not eligible', tone: 'danger' as const }, ...badges] : badges} shown={filtered.length} total={all.length} noun={isFinal ? 'finalized students' : showingNot ? 'not eligible students' : 'eligible students'} />
      )}

      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : !list.data ? (
        <TableLoading label="Loading candidates" />
      ) : !filtered.length ? (
        <EmptyState
          title={all.length ? 'No students match' : isFinal ? 'No finalized candidates yet' : showingNot ? 'Everyone evaluated is eligible' : 'No eligible students yet'}
          className={styles.empty}
          actions={
            all.length ? (
              <>
                {drop && <Button variant="primary" onClick={() => setCoding(drop.part.without(coding))}>Remove {drop.part.label}</Button>}
                <Button icon="x" onClick={clearAll}>Clear filters</Button>
              </>
            ) : isFinal ? (
              <Button icon="chevLeft" onClick={() => onOpen('candidates')}>Go to All candidates</Button>
            ) : showingNot ? (
              <Button icon="chevLeft" onClick={() => openList('eligible')}>Back to eligible students</Button>
            ) : undefined
          }
        >
          {drop
            ? `Without “${drop.part.label}”, ${fmt.int(drop.students)} ${drop.students === 1 ? 'student' : 'students'} would match.`
            : all.length
              ? 'Try another search or change the filters.'
              : isFinal
                ? 'Filter the students in All candidates and send them the mail. They appear here with their response.'
                : showingNot
                  ? 'No student is ineligible or unable to assess for this drive.'
                  : 'Students whose registration is approved and who meet every criterion appear here. Check the eligibility, or approve registrations first.'}
        </EmptyState>
      ) : showingNot ? (
        <div className={styles.scroll} role="region" aria-label="Not eligible students table" tabIndex={0}>
          <table className={styles.table}>
            <caption className="sr-only">Students who aren’t eligible, with the criteria they don’t meet</caption>
            <colgroup>
              {canMark && <col className={styles.colCheck} />}
              <col className={styles.colIndex} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: 140 }} />
              <col />
              <col className={canMark ? styles.colMark : styles.colMenu} />
            </colgroup>
            <thead>
              <tr>
                {canMark && (
                  <th scope="col" className={styles.check}>
                    <Checkbox label="Select every nearly eligible student on this page" checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage} />
                  </th>
                )}
                <th scope="col" className={styles.index}>S.No</th>
                <th scope="col"><StudentHead /></th>
                <th scope="col"><ProgrammeHead /></th>
                <th scope="col">Eligibility</th>
                <th scope="col">Criteria not met</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody key={`not-${current}`}>
              {visible.map((x, i) => {
                const misses = unmet(x);
                return (
                  <tr key={x.userId} className={cx(styles.row, sel.has(x.userId) && styles.rowOn)} style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}>
                    {canMark && <td className={styles.check}>{x.nearly && <Checkbox label={`Select ${x.name}`} checked={sel.has(x.userId)} onChange={(v) => toggle(x.userId, v)} />}</td>}
                    <td className={styles.index}>{(current - 1) * pageSize + i + 1}</td>
                    <td><StudentCell userId={x.userId} name={x.name} roll={x.roll} image={x.image} /></td>
                    <td><ProgrammeCell x={x} /></td>
                    <td><Status tone={x.nearly ? 'warn' : ELIG_TONE[x.eligibility]}>{NOT_ELIGIBLE_LABEL[notEligibleState(x)]}</Status></td>
                    <td>
                      <div className={styles.unmet}>
                        {misses.slice(0, 2).map((r) => (
                          <span key={r.criterion + r.text} className={styles.unmetRow} title={`${r.criterion}: ${r.text}`}>
                            <b className={r.status === 'fail' ? styles.unmetFail : styles.unmetUnknown}>{r.criterion}</b>
                            <span>{r.text}</span>
                          </span>
                        ))}
                        {misses.length > 2 && <button type="button" className={styles.unmetMore} onClick={() => setWhy(x)}>+{misses.length - 2} more</button>}
                        {!misses.length && <span className={styles.sub}>{x.reason ?? 'Not assessed'}</span>}
                      </div>
                    </td>
                    <td>
                      <div className={styles.actionsCell}>
                        {canMark && x.nearly && (
                          <button type="button" className={styles.approve} disabled={mark.isPending} onClick={() => mark.mutate({ userIds: [x.userId], marked: true })}>
                            <Icon name="check" size={12} strokeWidth={2.6} />Mark as eligible
                          </button>
                        )}
                        {!editing && (
                          <RowMenu label={`Actions for ${x.name}`}>
                            {(close) => (
                              <>
                                <RowMenuLink href={`/placement/registrations/${x.userId}`} icon="user" onClick={close}>View profile</RowMenuLink>
                                <RowMenuButton icon="filter" onClick={() => (close(), setWhy(x))}>Eligibility details</RowMenuButton>
                                <RowMenuButton icon="download" onClick={() => (close(), setResumesOf([x]))}>Download resume</RowMenuButton>
                              </>
                            )}
                          </RowMenu>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Candidates table" tabIndex={0}>
          <table className={styles.table} style={{ minWidth: (isFinal ? 980 : 880) + (tinted.length + codingCols.length) * 116 + (codingActive ? 104 : 0) }}>
            <caption className="sr-only">{isFinal ? 'Students sent the drive mail, with their response and approval' : 'Eligible students and whether they have the mail'}</caption>
            <colgroup>
              {canApprove && <col className={styles.colCheck} />}
              <col className={styles.colIndex} />
              <col style={{ width: isFinal ? '26%' : '24%' }} />
              <col style={{ width: isFinal ? '20%' : '19%' }} />
              {!isFinal && <col style={{ width: '22%' }} />}
              {codingActive && <col style={{ width: 104 }} />}
              {tinted.map((p) => (
                <col key={p.key} style={{ width: 116 }} />
              ))}
              {codingCols.map((k) => (
                <col key={k} style={{ width: 116 }} />
              ))}
              <col style={{ width: 112 }} />
              {isFinal && <col style={{ width: 120 }} />}
              {isFinal && <col style={{ width: 128 }} />}
              <col style={{ width: isFinal ? 128 : 72 }} />
            </colgroup>
            <thead>
              <tr>
                {canApprove && (
                  <th scope="col" className={styles.check}>
                    <Checkbox label="Select every student on this page" checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage} />
                  </th>
                )}
                <th scope="col" className={styles.index}>S.No</th>
                <th scope="col"><StudentHead /></th>
                <th scope="col"><ProgrammeHead /></th>
                {!isFinal && <th scope="col">Eligibility</th>}
                {codingActive && <th scope="col">Status</th>}
                {tinted.map((p) => (
                  <th key={p.key} scope="col" className={styles.tintHead} title={`The student’s number for ${p.label}`}>{p.column}</th>
                ))}
                {codingCols.map((k) => {
                  const c = CODING_COLUMNS.find((x) => x.key === k)!;
                  return (
                    <th key={k} scope="col" title={`${c.label} — ${c.unit}, read from the students’ public profiles`} style={{ whiteSpace: 'normal' }}>
                      <span className="inline-flex items-center gap-1.5 leading-tight">
                        {k !== 'active' && <PlatformMark platform={k} size={16} />}
                        {c.label}
                      </span>
                    </th>
                  );
                })}
                <th scope="col">Mail</th>
                {isFinal && <th scope="col">Student response</th>}
                {isFinal && <th scope="col">Your approval</th>}
                <th scope="col" className={styles.center}>Actions</th>
              </tr>
            </thead>
            <tbody key={current}>
              {visible.map((x, i) => {
                const on = sel.has(x.userId);
                const stop = blocker(x);
                const status = statusOf.get(x.userId) ?? 'not';
                return (
                  <tr key={x.userId} className={cx(styles.row, on && styles.rowOn)} style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}>
                    {canApprove && (
                      <td className={styles.check}>
                        <Checkbox label={`Select ${x.name}`} checked={on} onChange={(v) => toggle(x.userId, v)} />
                      </td>
                    )}
                    <td className={styles.index}>{(current - 1) * pageSize + i + 1}</td>
                    <td>
                      <StudentCell userId={x.userId} name={x.name} roll={x.roll} image={x.image}>
                        {x.flagged && <span className={styles.flag} title={x.flagReason ?? undefined}><Icon name="warn" size={11} />{x.flagReason ?? 'Flagged for review'}</span>}
                      </StudentCell>
                    </td>
                    <td><ProgrammeCell x={x} /></td>
                    {!isFinal && (
                      <td>
                        <div className={styles.stack}>
                          {isMarked(x) ? (
                            <>
                              <Status tone="warn" title={x.markedBy ? `Marked by ${x.markedBy}` : undefined}>Marked eligible</Status>
                              <button type="button" onClick={() => setWhy(x)} className={cx(styles.reason, styles.reasonMarked)} title="Why they weren’t eligible · see every criterion">{unmet(x).map((r) => `${r.criterion} ${r.text}`).join(' · ')}</button>
                            </>
                          ) : (
                            <>
                              <Status tone={ELIG_TONE[x.eligibility]}>{ELIG_LABEL[x.eligibility]}</Status>
                              <button type="button" onClick={() => setWhy(x)} className={styles.reason} title="See every criterion">{x.reason ?? 'Meets every criterion'}</button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                    {codingActive && (
                      <td title={parts.filter((p) => (p.value(x) ?? -1) < p.min).map((p) => { const v = p.value(x); return `${p.label}: ${v == null ? 'not added' : `has ${p.cell(v)}`}`; }).join(' · ') || undefined}>
                        <span className={cx(styles.badge, READY_BADGE[status])}>{READINESS_LABEL[status]}</span>
                      </td>
                    )}
                    {tinted.map((p) => {
                      const v = p.value(x);
                      return (
                        <td key={p.key} className={styles.tintCell} title={p.title(x)}>
                          <span className={cx('num whitespace-nowrap', v == null ? 'text-12 text-ink-4' : 'font-semibold')}>{v == null ? 'Not added' : p.cell(v)}</span>
                        </td>
                      );
                    })}
                    {codingCols.map((k) => {
                      const cellv = codingCell(x.coding, k);
                      return (
                        <td key={k} title={cellv.title}>
                          <span className={cx('num whitespace-nowrap', cellv.muted ? 'text-12 text-ink-4' : 'font-semibold')}>{cellv.text}</span>
                        </td>
                      );
                    })}
                    <td>
                      <div className={styles.stack}>
                        <Status tone={x.inviteStatus === 'SENT' ? 'ok' : x.inviteStatus === 'FAILED' ? 'danger' : 'neutral'}>{MAIL_LABEL[x.inviteStatus]}</Status>
                        {x.invitedAt && <span className={styles.sub}>{fmt.day(x.invitedAt)}</span>}
                      </div>
                    </td>
                    {isFinal && (
                      <>
                        <td>
                          <div className={styles.stack}>
                            <Status tone={RESP_TONE[x.response]}>{RESP_LABEL[x.response]}</Status>
                            {x.respondedAt && <span className={styles.sub}>{fmt.day(x.respondedAt)}</span>}
                          </div>
                        </td>
                        <td>
                          <div className={styles.stack}>
                            <Status tone={STAFF_TONE[x.staffStatus]}>{STAFF_LABEL[x.staffStatus]}</Status>
                            {x.staffReason && <span className={styles.sub} title={x.staffReason}>{x.staffReason}</span>}
                          </div>
                        </td>
                      </>
                    )}
                    <td>
                      <div className={styles.actionsCell}>
                        {isFinal && canApprove && !stop && (
                          <button type="button" className={styles.approve} disabled={decide.isPending} onClick={() => decide.mutate({ userIds: [x.userId], decision: 'APPROVED' })}>
                            <Icon name="check" size={12} strokeWidth={2.6} />Approve
                          </button>
                        )}
                        {!editing && <RowMenu label={`Actions for ${x.name}`}>
                          {(close) => (
                            <>
                              <RowMenuLink href={`/placement/registrations/${x.userId}`} icon="user" onClick={close}>View profile</RowMenuLink>
                              <RowMenuButton icon="filter" onClick={() => (close(), setWhy(x))}>Eligibility details</RowMenuButton>
                              <RowMenuButton icon="download" onClick={() => (close(), setResumesOf([x]))}>Download resume</RowMenuButton>
                              {canApprove && !over && canMail(x) && (
                                <RowMenuButton icon="mail" onClick={() => (close(), setMailTo({ students: [x], left: 0 }))}>{x.inviteStatus === 'FAILED' ? 'Send mail again' : 'Send mail'}</RowMenuButton>
                              )}
                              {canApprove && !over && canResend(x) && (
                                <RowMenuButton icon="mail" onClick={() => (close(), setMailTo({ students: [x], left: 0, resend: true }))}>Resend mail</RowMenuButton>
                              )}
                              {canApprove && !over && isMarked(x) && x.inviteStatus === 'NOT_INVITED' && (
                                <RowMenuButton icon="history" onClick={() => (close(), mark.mutate({ userIds: [x.userId], marked: false }))}>Move back to not eligible</RowMenuButton>
                              )}
                              {isFinal && canApprove && mailed(x) && (
                                <>
                                  <RowMenuSeparator />
                                  {x.staffStatus !== 'APPROVED' && (
                                    <RowMenuButton icon="check" disabled={!!stop} title={stop} onClick={() => (close(), decide.mutate({ userIds: [x.userId], decision: 'APPROVED' }))}>Approve</RowMenuButton>
                                  )}
                                  {x.staffStatus !== 'PENDING' && (
                                    <RowMenuButton icon="history" onClick={() => (close(), decide.mutate({ userIds: [x.userId], decision: 'PENDING' }))}>Move back to pending</RowMenuButton>
                                  )}
                                  {x.staffStatus !== 'REJECTED' && (
                                    <RowMenuButton icon="x" danger onClick={() => (close(), setReject([x.userId]))}>Reject…</RowMenuButton>
                                  )}
                                </>
                              )}
                            </>
                          )}
                        </RowMenu>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {sortFilter && filtered.length > 0 && <p className={styles.sortNote}>Ready students first, then by {sortFilter.column}, highest first. The tinted columns show each student’s highest number on any one site.</p>}
      {list.data && filtered.length > 0 && <ListPager total={filtered.length} page={current} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="student" many="students" />}

      {/* Mail, approve or reject many at once: tick rows (or the header box for the page); the bar appears at the bottom
          of the window. It's portalled so the tab's fade-in (a transform) can't pin it to this panel instead. */}
      {canApprove && !showingNot && sel.size > 0 && typeof document !== 'undefined' && createPortal(
        <BulkBar count={sel.size} onClear={() => setSel(new Set())} noun={sel.size === 1 ? 'student selected' : 'students selected'}>
          {sel.size < filtered.length && <BulkButton icon="check" onClick={() => setSel(new Set(filtered.map((x) => x.userId)))}>Select all {fmt.int(filtered.length)}</BulkButton>}
          {!isFinal && (pickedToMail.length > 0 || !pickedToResend.length) && (
            <BulkButton icon="mail" disabled={over || !pickedToMail.length} onClick={() => setMailTo({ students: pickedToMail, left: picked.length - pickedToMail.length })}>
              Send mail {fmt.int(pickedToMail.length)}
            </BulkButton>
          )}
          {pickedToResend.length > 0 && (
            <BulkButton icon="mail" disabled={over} onClick={() => setMailTo({ students: pickedToResend, left: picked.length - pickedToResend.length - pickedToMail.length, resend: true })}>
              Resend mail {fmt.int(pickedToResend.length)}
            </BulkButton>
          )}
          {isFinal && (
            <BulkButton icon="check" disabled={decide.isPending || !toApprove.length} onClick={() => decide.mutate({ userIds: toApprove, decision: 'APPROVED' })}>
              Approve {fmt.int(toApprove.length)}
            </BulkButton>
          )}
          {isFinal && (
            <BulkButton icon="x" disabled={decide.isPending || !toReject.length} onClick={() => setReject(toReject)}>
              Reject {fmt.int(toReject.length)}
            </BulkButton>
          )}
          {isFinal && toPending.length > 0 && (
            <BulkButton icon="history" disabled={decide.isPending} onClick={() => decide.mutate({ userIds: toPending, decision: 'PENDING' })}>
              Move back to pending {fmt.int(toPending.length)}
            </BulkButton>
          )}
          <BulkButton icon="download" onClick={() => setResumesOf(picked)}>
            Download resumes
          </BulkButton>
        </BulkBar>,
        document.body,
      )}
      {canMark && sel.size > 0 && typeof document !== 'undefined' && createPortal(
        <BulkBar count={sel.size} onClear={() => setSel(new Set())} noun={sel.size === 1 ? 'student selected' : 'students selected'}>
          {sel.size < markable.length && <BulkButton icon="check" onClick={() => setSel(new Set(markable.map((x) => x.userId)))}>Select all {fmt.int(markable.length)}</BulkButton>}
          <BulkButton icon="check" disabled={mark.isPending} onClick={() => mark.mutate({ userIds: [...sel], marked: true })}>Mark as eligible {fmt.int(sel.size)}</BulkButton>
        </BulkBar>,
        document.body,
      )}
      {resumesOf && <ResumeExport driveId={d.id} picked={resumesOf} onClose={() => setResumesOf(null)} />}
      {mailTo && <SendMailDialog d={d} students={mailTo.students} left={mailTo.left} resend={mailTo.resend} onClose={() => setMailTo(null)} onSent={() => (setMailTo(null), setSel(new Set()))} onOpen={onOpen} />}
      <RejectDialog n={reject?.length ?? 0} open={!!reject} busy={decide.isPending} onClose={() => setReject(null)} onReject={(reason) => reject && decide.mutate({ userIds: reject, decision: 'REJECTED', reason })} />
      <Dialog
        open={confirmReady}
        onClose={() => setConfirmReady(false)}
        title={`Approve ${ready.length === 1 ? 'the 1 student who is' : `all ${fmt.int(ready.length)} students who are`} ready?`}
        description="Everyone who is eligible, accepted the invitation and is waiting for the cell. They’re told by email and in their inbox, and go into round 1."
        footer={
          <>
            <Button onClick={() => setConfirmReady(false)}>Cancel</Button>
            <Button variant="primary" icon="check" loading={decide.isPending} onClick={() => decide.mutate({ userIds: ready.map((x) => x.userId), decision: 'APPROVED' })}>
              Approve {fmt.int(ready.length)}
            </Button>
          </>
        }
      />
      <EligibilityDialog candidate={why} onClose={() => setWhy(null)} />
    </div>
  );
}

const word = (n: number) => `${fmt.int(n)} ${n === 1 ? 'student' : 'students'}`;

type CountItem = { key: string; label: string; value: number; note: string; tone: string | undefined; icon: IconName; title: string };

/** One card of highlighted counts, in the look of the Overview tiles; each opens its students, and the one showing is tinted. */
function CountCard({ label, items, open, loading, onOpen }: { label: string; items: CountItem[]; open: string | null; loading: boolean; onOpen: (key: string) => void }) {
  return (
    <section className={styles.counts} aria-label={label}>
      {items.map((c) => (
        <button key={c.key} type="button" aria-pressed={open === c.key} onClick={() => onOpen(c.key)} className={cx(styles.count, c.tone, open === c.key && styles.countOn)} title={c.title}>
          <span className={styles.countIcon} aria-hidden="true"><Icon name={c.icon} size={16} strokeWidth={1.9} /></span>
          <span className={styles.countText}>
            <span className={styles.countLabel}>{c.label}</span>
            {loading ? <Skeleton w={52} h={22} className="my-1" /> : <b className={cx(styles.countValue, 'num')}>{fmt.int(c.value)}</b>}
            <small className={styles.countNote}>{c.note}</small>
          </span>
        </button>
      ))}
    </section>
  );
}

/**
 * Above the search: the big card with the students who are eligible, nearly eligible and not eligible. Under it, once
 * Advanced filters are on, how many are Ready, Just miss and Not yet; a group's card shows just those.
 */
function ListCards({ shown, eligible, marked, nearly, out, unable, everyone, target, loading, open, onOpen, groups, seeing, onSee }: { shown: number; eligible: number; marked: number; nearly: number; out: number; unable: number; everyone: number; target: number | null; loading: boolean; open: CountKey | null; onOpen: (k: string) => void; groups: Array<{ key: Readiness; students: number }> | null; seeing: Readiness | null; onSee: (group: Readiness | null) => void }) {
  const counts: CountItem[] = [
    {
      key: 'eligible',
      label: 'Eligible students',
      value: shown,
      note: [shown < eligible ? `of ${fmt.int(eligible)} eligible` : !target ? `of ${fmt.int(everyone)} students checked` : eligible >= target ? `Target of ${fmt.int(target)} met` : `${fmt.int(target - eligible)} short of the target of ${fmt.int(target)}`, marked > 0 && `${fmt.int(marked)} marked eligible`].filter(Boolean).join(' · '),
      tone: styles.countOk,
      icon: 'check',
      title: 'Students who meet every criterion',
    },
    {
      key: 'nearly',
      label: 'Nearly eligible students',
      value: nearly,
      note: `Marks within ${NEARLY_WITHIN} of the limit`,
      tone: styles.countWarn,
      icon: 'warn',
      title: `Right batch, degree and department, and every mark or score they miss is within ${NEARLY_WITHIN} of its limit`,
    },
    { key: 'not', label: 'Not eligible students', value: out, note: unable ? `${fmt.int(unable)} unable to assess` : 'Don’t meet the criteria', tone: styles.countDanger, icon: 'x', title: 'Students further from the criteria, or whose marks are missing' },
  ];
  return (
    <div className={styles.cardsBox}>
      <CountCard label="Eligibility counts" items={counts} open={open} loading={loading} onOpen={onOpen} />
      {groups && (
        <CountCard
          label="Where the students stand"
          items={groups.map((g) => ({ key: g.key, label: READINESS_LABEL[g.key], value: g.students, note: READY_NOTE[g.key], tone: READY_TONE[g.key], icon: READY_ICON[g.key], title: seeing === g.key ? 'Show every student again' : `Show only these ${word(g.students)}` }))}
          open={seeing}
          loading={false}
          onOpen={(k) => onSee(seeing === k ? null : (k as Readiness))}
        />
      )}
    </div>
  );
}

/** Who gets the mail, then the sending, a few students at a time. It can't be undone, so it always asks first. `resend`: they have it already. */
function SendMailDialog({ d, students, left, resend = false, onClose, onSent, onOpen }: { d: DriveDetail; students: Candidate[]; left: number; resend?: boolean; onClose: () => void; onSent: () => void; onOpen: (tab: WorkspaceTab) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [done, setDone] = useState(0);
  const n = students.length;
  const send = useMutation({
    mutationFn: async () => {
      const total = { sent: 0, failed: 0 };
      for (let i = 0; i < n; i += MAIL_BATCH) {
        setDone(i);
        const r = await api.post<{ sent: number; failed: number; skipped: string[] }>(`/placement/drives/${d.id}/candidates/mail`, { userIds: students.slice(i, i + MAIL_BATCH).map((x) => x.userId), resend });
        total.sent += r.sent;
        total.failed += r.failed;
      }
      return total;
    },
    onSuccess: (r) => {
      invalidateDrive(qc, d.id);
      onSent();
      toast({
        tone: r.failed && !r.sent ? 'error' : undefined,
        duration: 8000,
        message: (
          <>
            {r.sent ? `Mail sent${resend ? ' again' : ''} to ${word(r.sent)}` : 'No mail went out'}
            {r.failed > 0 && ` · ${fmt.int(r.failed)} failed`}
            {' · '}
            <button type="button" className="underline underline-offset-2" onClick={() => onOpen('finalized')}>Open Finalized candidates</button>
          </>
        ),
      });
    },
    onError: (e: Error) => {
      // Batches before the one that failed have gone out, so the lists still need to catch up.
      invalidateDrive(qc, d.id);
      toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message, tone: 'error' });
    },
  });
  const names = students.slice(0, 4).map((x) => x.name).join(', ');
  return (
    <Dialog
      open
      onClose={() => !send.isPending && onClose()}
      title={`${resend ? 'Resend' : 'Send'} mail to ${n === 1 ? students[0]!.name : word(n)}?`}
      description={`The ${d.company} drive invitation${resend ? ' again' : ''}, by email and in their inbox, with Accept and Decline buttons. This can’t be undone.`}
      footer={
        <>
          <Button disabled={send.isPending} onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="mail" loading={send.isPending} onClick={() => send.mutate()}>{resend ? 'Resend mail' : 'Send mail'}</Button>
        </>
      }
    >
      {n > 1 && <p className="text-13 text-ink-2">{names}{n > 4 && ` and ${fmt.int(n - 4)} more`}</p>}
      <p className="text-13 text-ink-3">{resend ? 'They have the mail already and haven’t replied yet.' : `${n === 1 ? 'They’re' : 'They’re all'} added to Finalized candidates, where you’ll see each response.`}</p>
      {left > 0 && <Notice tone="info">{word(left)} in this list can’t get it: {resend ? 'they’ve already replied' : 'they already have the mail'}, or they’re flagged for review.</Notice>}
      {send.isPending && <p aria-live="polite" className="text-13 font-medium text-ink">Sending {fmt.int(Math.min(done + MAIL_BATCH, n))} of {fmt.int(n)}…</p>}
    </Dialog>
  );
}

function RejectDialog({ n, open, busy, onClose, onReject }: { n: number; open: boolean; busy: boolean; onClose: () => void; onReject: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const close = () => (setReason(''), setTried(false), onClose());
  const short = reason.trim().length < 3;
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Reject ${n === 1 ? 'this student' : `${fmt.int(n)} students`} for this drive?`}
      description="They’re told by email and in their inbox, with your reason."
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={() => {
              if (short) {
                setTried(true);
                field.current?.focus();
                return;
              }
              onReject(reason.trim());
              setReason('');
              setTried(false);
            }}
          >
            Reject
          </Button>
        </>
      }
    >
      <Field label="Reason" required error={tried && short ? 'Write a short reason — the student sees it' : undefined}>
        {(id, describedBy, invalid) => <Textarea ref={field} id={id} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the company shortlisted on resume" maxLength={300} aria-describedby={describedBy} invalid={invalid} />}
      </Field>
    </Dialog>
  );
}
