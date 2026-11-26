'use client';

/**
 * People → Students / Staff → Bulk upload. One page that walks through it step by step — each step a card that opens
 * and closes (closed = its one-line summary), the next one opening as the last is done:
 *   1 Get the sample   Excel / PDF / CSV samples (with the college's own codes) and what each column holds;
 *   2 Upload the file  drop or choose it → read, columns matched, every row checked (staged animation); columns can be re-matched;
 *   3 Check the list   ready / needs a fix / left out — one-click fixes for each kind of problem, then the list itself
 *                      (search + related filters, every heading sorts): tick rows to change them together (batch,
 *                      department, section, type, employment … · leave out / add back) or click one to change that person;
 *   4 Notifications    sign-in invites, a welcome note, a note to their HODs / class advisors.
 * People are added with their details only — roles are given in Roles & access (each gets their kind's default role, if
 * the college has one).
 * The side panel keeps the count, the steps and "Add n students"; adding asks for a summary first, shows the work as it
 * happens, then says what was done and what's next (Undo for 15 minutes).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar, BulkButton, Button, Checkbox, CreatedStamp, Dialog, Input, MultiSelect, Select, Spinner, Toggle, useToast, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ListPager, SearchField } from '@/components/placement/ListControls';
import { SortButton, SortPair, useTableSort } from '@/components/placement/drives/workspace/shared';
import { facetCounts, narrow, optionsFrom, type FacetDefs } from '@/components/reports/facets';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { columnGuide, downloadCsvSample, downloadExcelSample, downloadPdfSample, downloadPeopleList, type UploadGroup } from '@/lib/peopleSamples';
import { useCan, useMe } from '@/lib/session';
import type { Structure } from '@/lib/structure';
import styles from './BulkUpload.module.css';

type Field = { key: string; label: string; required: boolean };
type Upload = {
  importId: string;
  kind: 'STUDENT' | 'FACULTY';
  fileName: string;
  source: 'csv' | 'xlsx' | 'pdf';
  detail: string | null;
  headers: string[];
  sample: Array<Record<string, string>>;
  rowCount: number;
  mapping: Record<string, string>;
  fields: Field[];
};
type FixGroup = {
  key: string;
  field: string;
  tone: 'fix' | 'skip' | 'note';
  title: string;
  detail: string;
  count: number;
  rows: number[];
  value?: string;
  suggestion?: { label: string; value: string } | null;
  options?: Array<{ label: string; value: string }>;
};
type Row = {
  row: number;
  name: string;
  initial: string;
  code: string;
  email: string;
  mobile: string;
  gender: string;
  degree: string;
  department: string;
  departmentName: string | null;
  section: string;
  year: string;
  batch: string | null;
  designation: string;
  /** Staff: Teaching / Non-teaching, Full time / Part time. */
  type: string;
  employment: string;
  state: 'ready' | 'fix' | 'skip';
  notes: string[];
  keys: string[];
  /** Fields filled from the value for everyone / set for this person on the page. */
  filled: string[];
  edited: string[];
};
type Check = { rows: number; valid: number; skipped: number; groups: FixGroup[]; batches: Array<{ label: string; count: number }>; list: Row[]; filled: Record<string, number>; licence?: { limit: number | null; used: number; left: number | null } | null };
type Values = Record<string, string>;
type Inputs = { mapping: Record<string, string>; fixes: Fixes; defaults: Values; cells: Record<string, Values> };
type Result = { added: number; skipped: number; invitesQueued: number; welcomed: number; headsTold: number; roles: Array<{ name: string; count: number }> };
type Fixes = Record<string, Record<string, string>>;
type StepId = 'sample' | 'file' | 'list' | 'notify';
type Phase = 'reading' | 'matching' | 'checking';
type Notify = { invite: boolean; welcome: boolean; heads: boolean };

const STEPS: StepId[] = ['sample', 'file', 'list', 'notify'];
const PAGE_SIZES = [25, 50, 100];
const STATE_LABEL: Record<Row['state'], string> = { ready: 'Ready', fix: 'Needs a fix', skip: 'Left out' };
const STATE_ORDER: Record<Row['state'], number> = { fix: 0, ready: 1, skip: 2 };
/** Left out for good (already in Kalvi, example rows) — not worth a place in the "to fix" file. */
const NOTHING_TO_FIX = new Set(['sample-row', 'email-exists', 'roll-exists', 'emp-exists']);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const typeOf = (name: string): 'xlsx' | 'pdf' | 'csv' => (/\.pdf$/i.test(name) ? 'pdf' : /\.(xlsx|xlsm|xls)$/i.test(name) ? 'xlsx' : 'csv');
/** Columns that can be filled in on the page (same keys as the server's FILLABLE), in the order they're shown. */
const FILLABLE: Record<UploadGroup, string[]> = { students: ['admissionYear', 'degree', 'department', 'section', 'gender'], staff: ['type', 'employment', 'department', 'degree', 'designation', 'gender'] };
const NEEDED: Record<UploadGroup, string[]> = { students: ['admissionYear', 'degree', 'department', 'gender'], staff: ['type', 'employment'] };
const FIELD_LABEL: Record<string, string> = { admissionYear: 'Batch', degree: 'Degree', department: 'Department', section: 'Section', gender: 'Gender', designation: 'Designation', type: 'Type', employment: 'Employment' };
/** Optional columns still worth saying are missing from a file (and offering to fill in). */
const SURFACE: Record<UploadGroup, string[]> = { students: ['section'], staff: ['department', 'designation'] };
/** The server's "Missing …" keys → the field the page can fill. */
const MISSING_FIELD: Record<string, string> = { 'dept-missing': 'department', 'degree-missing': 'degree', 'gender-missing': 'gender', 'year-missing': 'admissionYear', 'type-missing': 'type', 'employment-missing': 'employment' };
/** The server's "Missing …" groups — shown as "Fill in what's missing" instead. */
const MISSING_KEYS = new Set(['dept-missing', 'degree-missing', 'gender-missing', 'year-missing', 'type-missing', 'employment-missing']);
/** Red rows: can't be added because of a problem — needs a fix, already in Kalvi, or repeated in the file. Example rows from the sample stay grey. */
const isError = (r: Row) => r.state === 'fix' || (r.state === 'skip' && !r.keys.includes('sample-row'));
const skipLabel = (r: Row) => (r.keys.includes('sample-row') ? 'Example row' : r.keys.some((k) => k.endsWith('-dup')) ? 'Repeated in the file' : 'Already in Kalvi');
const valueOf = (r: Row, f: string) => (({ admissionYear: r.year, degree: r.degree, department: r.department, section: r.section, gender: r.gender, designation: r.designation, type: r.type, employment: r.employment }) as Values)[f] ?? '';
type Option = { value: string; label: string; group?: string };

/** What a fillable field can be set to — from Academic structure; `at` narrows departments / sections to one person's degree, department and year. */
function fillOptions(s: Structure | undefined, f: string, at: Values = {}): Option[] {
  if (f === 'type') return ['Teaching', 'Non-teaching'].map((g) => ({ value: g, label: g }));
  if (f === 'employment') return ['Full time', 'Part time'].map((g) => ({ value: g, label: g }));
  if (!s) return [];
  const degreeOf = (v: string) => s.degrees.find((d) => d.shortName === v || d.code === v || d.name === v);
  const deg = at.degree ? degreeOf(at.degree) : undefined;
  if (f === 'degree')
    return s.degrees
      .filter((d) => s.departments.some((x) => x.degreeId === d.id))
      .map((d) => ({ value: d.shortName, label: d.name.toLowerCase() === d.shortName.toLowerCase() ? d.shortName : `${d.shortName} · ${d.name}` }));
  if (f === 'department')
    return s.departments.filter((d) => !deg || d.degreeId === deg.id).map((d) => ({ value: d.code, label: `${d.code} · ${d.name}`, group: s.degrees.find((x) => x.id === d.degreeId)?.shortName }));
  if (f === 'admissionYear') {
    const dur = deg?.durationYears;
    return Array.from({ length: 8 }, (_, i) => s.now.ayStart + 1 - i).map((y) => ({ value: String(y), label: dur ? `${y}–${y + dur}` : `Joined ${y}` }));
  }
  if (f === 'section') {
    const dept = s.departments.find((d) => d.code === at.department && (!deg || d.degreeId === deg.id));
    const batch = deg && at.admissionYear ? s.batches.find((b) => b.degreeId === deg.id && b.admissionYear === Number(at.admissionYear)) : undefined;
    const names =
      dept && batch
        ? s.sections.filter((x) => x.departmentId === dept.id && x.batchId === batch.id).map((x) => x.name)
        : s.sections.filter((x) => s.batches.some((b) => b.id === x.batchId && b.status !== 'GRADUATED')).map((x) => x.name);
    return [...new Set(names)].sort().map((n) => ({ value: n, label: `Section ${n}` }));
  }
  if (f === 'gender') return ['Female', 'Male', 'Other'].map((g) => ({ value: g, label: g }));
  if (f === 'type') return ['Teaching', 'Non-teaching'].map((g) => ({ value: g, label: g }));
  if (f === 'employment') return ['Full time', 'Part time'].map((g) => ({ value: g, label: g }));
  return [];
}

function OptionList({ options }: { options: Option[] }) {
  const groups = [...new Set(options.map((o) => o.group ?? ''))];
  if (groups.length <= 1)
    return (
      <>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </>
    );
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {options
            .filter((o) => (o.group ?? '') === g)
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

export function BulkUpload() {
  const params = useSearchParams();
  const router = useRouter();
  const group: UploadGroup = params.get('group') === 'staff' ? 'staff' : 'students';
  const isStudents = group === 'students';
  const can = useCan();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const structure = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure'), enabled: can('core.structure.view') });
  const many = isStudents ? 'students' : 'staff';
  const noun = (n: number) => (isStudents ? (n === 1 ? 'student' : 'students') : n === 1 ? 'staff member' : 'staff');
  const Noun = isStudents ? 'Students' : 'Staff';

  // ── The upload ──
  const [up, setUp] = useState<Upload | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [fixes, setFixes] = useState<Fixes>({});
  // Filled in on the page: one value for everyone without it, and values set for one person (row number → values).
  const [defaults, setDefaults] = useState<Values>({});
  const [cells, setCells] = useState<Record<string, Values>>({});
  const [check, setCheck] = useState<Check | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [incoming, setIncoming] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [got, setGot] = useState<Set<string>>(new Set());
  const [showGuide, setShowGuide] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // Who's in: every ready row unless unticked.
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [notifyOpts, setNotifyOpts] = useState<Notify>({ invite: true, welcome: true, heads: true });
  const [closed, setClosed] = useState<Set<StepId>>(new Set(['list', 'notify']));
  const [flash, setFlash] = useState<StepId | null>(null);
  const [confirm, setConfirm] = useState<'confirm' | 'working' | 'done' | null>(null);
  const [result, setResult] = useState<(Result & { importId: string; at: number }) | null>(null);
  const busy = !!phase;

  const reset = () => {
    setUp(null);
    setMapping({});
    setFixes({});
    setDefaults({});
    setCells({});
    setCheck(null);
    setError(null);
    setIncoming(null);
    setExcluded(new Set());
    setShowMap(false);
    setResult(null);
    setClosed(new Set(['list', 'notify']));
  };

  const goTo = (id: StepId) => {
    setClosed((c) => {
      const next = new Set(c);
      next.delete(id);
      return next;
    });
    requestAnimationFrame(() => document.getElementById(`step-${id}`)?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }));
    setFlash(id);
    setTimeout(() => setFlash(null), 1400);
  };
  const toggleStep = (id: StepId) =>
    setClosed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Read → match → check, each stage shown as it happens. */
  const start = async (f: File) => {
    if (busy) return;
    reset();
    setIncoming({ name: f.name, size: f.size });
    if (/\.xls$/i.test(f.name)) return setError('This is an old Excel file (.xls) — open it in Excel and save it as .xlsx, or use the sample.');
    if (!/\.(xlsx|xlsm|csv|txt|pdf)$/i.test(f.name)) return setError('Upload an Excel (.xlsx), CSV or PDF file.');
    if (f.size > 10 * 1024 * 1024) return setError('This file is over 10 MB — split it into smaller files.');
    try {
      setPhase('reading');
      const fd = new FormData();
      fd.append('file', f);
      fd.append('kind', isStudents ? 'STUDENT' : 'FACULTY');
      const [u] = await Promise.all([api.upload<Upload>('/people/import', fd), wait(650)]);
      setUp(u);
      setMapping(u.mapping);
      setPhase('matching');
      await wait(550);
      setPhase('checking');
      const [c] = await Promise.all([api.post<Check>(`/people/import/${u.importId}/validate`, { mapping: u.mapping, fixes: {}, defaults: {}, cells: {} }), wait(700)]);
      setCheck(c);
      setPhase(null);
      // Only the columns that say who someone is must be matched; batch, department … can be filled in step 3.
      const unmatched = u.fields.some((x) => x.required && !u.mapping[x.key] && !FILLABLE[group].includes(x.key));
      setShowMap(unmatched);
      // Columns the file doesn't have (degree, department, section …): stay on the file and say so, with the ways to give them.
      const missing = u.fields.some((x) => !u.mapping[x.key] && FILLABLE[group].includes(x.key) && (x.required || SURFACE[group].includes(x.key)));
      // The story moves on: the sample and the file fold into one line, the list opens, then notifications.
      setClosed(new Set<StepId>(unmatched ? ['sample', 'notify'] : missing ? ['sample'] : ['sample', 'file']));
      if (!unmatched) setTimeout(() => goTo(missing ? 'file' : 'list'), 120);
    } catch (e) {
      setPhase(null);
      setUp(null);
      setError((e as Error).message);
    }
  };

  const recheck = useMutation({
    mutationFn: (v: Inputs) => api.post<Check>(`/people/import/${up!.importId}/validate`, v),
    onSuccess: (c) => setCheck(c),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  /** Everything the server needs to check the rows again, with one part changed. */
  const inputs = (over: Partial<Inputs> = {}): Inputs => ({ mapping, fixes, defaults, cells, ...over });
  const remap = (key: string, header: string) => {
    const next = { ...mapping, [key]: header };
    if (!header) delete next[key];
    setMapping(next);
    recheck.mutate(inputs({ mapping: next }));
  };
  const applyFix = (g: FixGroup, value: string) => {
    if (g.value === undefined) return;
    const next = { ...fixes, [g.field]: { ...(fixes[g.field] ?? {}), [g.value]: value } };
    setFixes(next);
    recheck.mutate(inputs({ fixes: next }));
  };
  /** One value for every row without its own; a department brings its degree along when that's missing too. */
  const setDefault = (f: string, value: string) => {
    const next = { ...defaults };
    if (value) next[f] = value;
    else delete next[f];
    if (f === 'department' && value && !next.degree && list.some((r) => r.state !== 'skip' && !r.degree)) {
      const d = structure.data?.departments.find((x) => x.code === value);
      const deg = structure.data?.degrees.find((x) => x.id === d?.degreeId);
      if (deg) next.degree = deg.shortName;
    }
    setDefaults(next);
    recheck.mutate(inputs({ defaults: next }));
  };
  /** The same values for several people at once (ticked in the list) — kept per person, like the one-person editor. */
  const setManyValues = (rows: number[], values: Values) => {
    const next = { ...cells };
    for (const row of rows) next[String(row)] = { ...(next[String(row)] ?? {}), ...values };
    setCells(next);
    recheck.mutate(inputs({ cells: next }));
  };
  /** Values for one person (null = back to the file's). */
  const setRowValues = (row: number, values: Values | null) => {
    const next = { ...cells };
    if (values && Object.keys(values).length) next[String(row)] = values;
    else delete next[String(row)];
    setCells(next);
    recheck.mutate(inputs({ cells: next }));
  };
  const fixCount = Object.values(fixes).reduce((n, x) => n + Object.keys(x).length, 0);

  // ── Who gets added ──
  const list = check?.list ?? [];
  const ready = list.filter((r) => r.state === 'ready');
  const chosen = ready.filter((r) => !excluded.has(r.row));
  const needFix = list.filter((r) => r.state === 'fix').length;
  const leftOut = list.filter((r) => r.state === 'skip').length;
  const unmatched = up ? up.fields.filter((x) => x.required && !mapping[x.key] && !FILLABLE[group].includes(x.key)) : [];
  /** Columns the file doesn't have that can be given on the page (step 3) or added in Excel — needed ones, and a few useful optional ones. */
  const toFill = up ? up.fields.filter((x) => !mapping[x.key] && FILLABLE[group].includes(x.key) && (x.required || SURFACE[group].includes(x.key))) : [];
  const toFillNeeded = toFill.filter((x) => x.required);
  const done = !!result;

  const batchCounts = useMemo(() => {
    const m = new Map<string, number>();
    // A batch is a degree's intake — B.E. 2026–2030 and B.Tech 2026–2030 are two.
    for (const r of chosen) if (r.batch) m.set(`${r.degree} ${r.batch}`, (m.get(`${r.degree} ${r.batch}`) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[0].slice(-9).localeCompare(a[0].slice(-9)) || a[0].localeCompare(b[0]));
  }, [chosen]);
  const depts = [...new Set(chosen.map((r) => r.department).filter(Boolean))];

  // ── Step states (numbers, summaries, what's next) ──
  const onCount = Object.values(notifyOpts).filter(Boolean).length;
  const stepInfo: Record<StepId, { title: string; state: 'done' | 'todo' | 'bad' | 'wait' | 'optional'; stateText: string; hint: string }> = {
    sample: {
      title: 'Get the sample',
      state: up || got.size ? 'done' : 'optional',
      stateText: got.size ? 'Downloaded' : up ? 'Done' : 'Optional',
      hint: closed.has('sample') ? 'Excel, PDF or CSV — with your degree and department codes' : 'Fill in the sample — or use your own list with the same column names',
    },
    file: {
      title: 'Upload the file',
      state: busy ? 'todo' : !up ? 'todo' : unmatched.length ? 'bad' : 'done',
      stateText: busy ? 'Reading…' : !up ? 'File needed' : unmatched.length ? `${unmatched.length} column${unmatched.length === 1 ? '' : 's'} to match` : fmt.plural(up.rowCount, 'row', 'rows'),
      hint:
        busy && incoming
          ? `Reading ${incoming.name}…`
          : up
            ? `${up.fileName}${up.detail ? ` · ${up.detail}` : ''} · ${unmatched.length ? 'some columns aren’t matched' : toFill.length ? `not in the file: ${toFill.map((f) => FIELD_LABEL[f.key] ?? f.label).join(', ')}` : 'every column matched'}`
            : 'Excel (.xlsx), CSV or PDF — up to 10,000 rows',
    },
    list: {
      title: 'Check the list',
      state: !check ? 'wait' : !ready.length || needFix ? 'bad' : 'done',
      stateText: !check ? 'After the upload' : !ready.length ? 'No one ready yet' : needFix ? `${needFix} need${needFix === 1 ? 's' : ''} a fix` : `${fmt.int(chosen.length)} ready`,
      hint: !check
        ? 'See every row — fix what you can, change many at once or one by one'
        : `${fmt.int(chosen.length)} to add · ${fmt.int(needFix)} need a fix · ${fmt.int(leftOut + ready.length - chosen.length)} left out`,
    },
    notify: {
      title: 'Notifications',
      state: !check ? 'wait' : 'done',
      stateText: !check ? 'After the upload' : onCount ? `${onCount} on` : 'None',
      hint: !check
        ? 'Sign-in invites, a welcome note, and a note to their heads'
        : notifyOpts.invite || notifyOpts.welcome || notifyOpts.heads
          ? [notifyOpts.invite ? 'Sign-in invite by email' : 'No invite email yet', notifyOpts.welcome && 'Welcome note', notifyOpts.heads && (isStudents ? 'HODs & advisors told' : 'HODs told')]
              .filter(Boolean)
              .join(' · ')
          : 'Nothing sent — invite them from People later',
    },
  };
  // "Next" = the first step still waiting on the user (the sample is optional; notifications have defaults).
  const nextStep = STEPS.find((id) => stepInfo[id].state === 'todo' || stepInfo[id].state === 'bad') ?? null;
  // The student licence: more ticked than it has left → nothing can be added until fewer are ticked or more are bought.
  const seatsLeft = check?.licence?.left ?? null;
  const overLicence = seatsLeft !== null && chosen.length > seatsLeft;
  const canAdd = !!check && chosen.length > 0 && !unmatched.length && !busy && !recheck.isPending && !done && !overLicence;

  // ── Add ──
  const [stage, setStage] = useState(0);
  const stageRef = useRef(0);
  const apply = useMutation({
    mutationFn: () =>
      api.post<Result>(`/people/import/${up!.importId}/apply`, {
        mapping,
        fixes,
        defaults,
        cells,
        exclude: ready.filter((r) => excluded.has(r.row)).map((r) => r.row),
        sendInvites: notifyOpts.invite,
        welcome: notifyOpts.welcome,
        notifyHeads: notifyOpts.heads,
      }),
  });
  const WORK = [
    `Creating ${fmt.plural(chosen.length, noun(1), noun(2))}`,
    isStudents ? 'Placing them in batches & sections' : 'Setting their departments',
    'Sending notifications',
  ];
  /**
   * Adding didn't answer (a dropped connection, a slow server): it may still have been done — ask, for up to 90 s, and
   * carry on with what was added if it was.
   */
  const finished = async (): Promise<Result | null> => {
    for (let i = 0; i < 30; i++) {
      const s = await api.get<Result & { status: string }>(`/people/import/${up!.importId}`).catch(() => null);
      if (s?.status === 'DONE') return { ...s, skipped: list.length - s.added };
      await wait(3000);
    }
    return null;
  };
  const run = async () => {
    setConfirm('working');
    const show = (n: number) => {
      stageRef.current = n;
      setStage(n);
    };
    show(0);
    const step = Math.max(450, Math.min(1600, chosen.length * 6));
    const timer = setInterval(() => show(Math.min(stageRef.current + 1, WORK.length - 1)), step);
    try {
      // A refusal (4xx) is shown as it is; no answer or a server error may still have been added.
      const r = await apply.mutateAsync().catch(async (e: Error) => (e instanceof ApiError && e.status < 500 ? Promise.reject(e) : ((await finished()) ?? Promise.reject(e))));
      clearInterval(timer);
      // Quick on the server or not, each stage ticks off in turn.
      for (let n = stageRef.current + 1; n <= WORK.length; n++) {
        await wait(reduced() ? 0 : 320);
        show(n);
      }
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      await wait(650);
      // Everyone in the file added: straight to their table (Students / Staff), newest first. Anyone left: the result here.
      if (r.added === list.length) {
        setConfirm(null);
        toast({ message: `${fmt.plural(r.added, noun(1), noun(2))} added${r.invitesQueued ? ' · invites go out in a minute' : ''}` });
        router.push(peopleHref);
        return;
      }
      setResult({ ...r, importId: up!.importId, at: Date.now() });
      setConfirm('done');
    } catch (e) {
      clearInterval(timer);
      setConfirm(null);
      toast({ message: (e as Error).message, tone: 'error' });
      // The rows may have changed since the check (someone added one of them meanwhile).
      if (up) recheck.mutate(inputs());
    }
  };
  const undo = useMutation({
    mutationFn: () => api.post<{ removed: number }>(`/people/import/${result!.importId}/undo`),
    onSuccess: (r) => {
      toast({ message: `Upload undone — ${fmt.plural(r.removed, 'person', 'people')} removed${notifyOpts.invite ? ', invites stopped' : ''}` });
      setResult(null);
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ['people'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const peopleHref = `/people?recent=1${isStudents ? '' : '&group=staff'}`;

  // The rows not added, in the sample's columns + what to fix, ready to upload again.
  const guide = columnGuide(group, structure.data, me?.college?.emailDomain);
  const toFix = list.filter((r) => (r.state !== 'ready' || excluded.has(r.row)) && !r.keys.some((k) => NOTHING_TO_FIX.has(k)));
  const cellsOf = () => {
    const value: Record<string, (r: Row) => string> = isStudents
      ? {
          'Roll number': (r) => r.code,
          'Student name': (r) => r.name,
          Initial: (r) => r.initial,
          Email: (r) => r.email,
          Mobile: (r) => r.mobile,
          Gender: (r) => r.gender,
          Degree: (r) => r.degree,
          Department: (r) => r.department,
          Section: (r) => r.section,
          'Admission year': (r) => r.year,
        }
      : {
          'Employee ID': (r) => r.code,
          Name: (r) => r.name,
          Email: (r) => r.email,
          Mobile: (r) => r.mobile,
          Gender: (r) => r.gender,
          Degree: (r) => r.degree,
          Department: (r) => r.department,
          Designation: (r) => r.designation,
          Type: (r) => r.type,
          Employment: (r) => r.employment,
        };
    return value;
  };
  const asSheetRow = (r: Row) => Object.fromEntries(guide.map((c) => [c.label, cellsOf()[c.label]?.(r) ?? '']));
  const downloadToFix = () =>
    downloadPeopleList(
      `${many}-to-fix.xlsx`,
      group,
      toFix.map((r) => ({ ...asSheetRow(r), 'What to fix': r.state === 'ready' ? 'Unticked — not added' : r.notes.join('; ') })),
      structure.data,
      me?.college?.emailDomain,
      'What to fix',
    );
  /** Everyone in the file (not those left out), in the sample's columns — the missing ones empty, with drop-downs — to fill in Excel and upload again. */
  const downloadToComplete = () => {
    downloadPeopleList(`${many}-to-complete.xlsx`, group, list.filter((r) => r.state !== 'skip').map(asSheetRow), structure.data, me?.college?.emailDomain);
    toast({ message: `Fill ${toFill.map((f) => FIELD_LABEL[f.key]).join(', ')} in Excel — the columns have drop-downs — then upload the file here again` });
  };

  const title = isStudents ? 'Bulk upload students' : 'Bulk upload staff';
  const allClosed = STEPS.every((s) => closed.has(s));
  const sectionProps = (id: StepId, no: number) => ({ id, no, ...stepInfo[id], closed: closed.has(id), onToggle: () => toggleStep(id), flash: flash === id });

  return (
    <div className={styles.screen}>
      <PageBar crumbs={['Institution', { label: 'People', href: '/people' }, { label: Noun, href: isStudents ? '/people' : '/people?group=staff' }, 'Bulk upload']} />
      <div className={styles.layout}>
        <div className={styles.formPane}>
          <div className={styles.form}>
            <div className={styles.formTools}>
              <span>Add many {many} at once — nothing is added until you check the list and confirm.</span>
              {done && result ? <CreatedStamp at={new Date(result.at).toISOString()} className="ml-auto mr-3" /> : <CreatedStamp live className="ml-auto mr-3" />}
              <button type="button" onClick={() => setClosed(allClosed ? new Set() : new Set(STEPS))}>
                <Icon name="chevUpDown" size={13} />
                {allClosed ? 'Expand all' : 'Collapse all'}
              </button>
            </div>

            {/* 1 · Get the sample */}
            <Step {...sectionProps('sample', 1)}>
              <Group title="Download a sample" meta="Fill it in, then upload it in step 2">
                <div className={styles.samples}>
                  {(
                    [
                      ['xlsx', 'Excel sample', 'With how-to and your codes', () => downloadExcelSample(group, structure.data, me?.college?.emailDomain), true],
                      ['pdf', 'PDF sample', 'The layout a PDF list must have', () => downloadPdfSample(group, me?.college?.name ?? '', structure.data, me?.college?.emailDomain), false],
                      ['csv', 'CSV sample', 'Plain text, for other tools', () => downloadCsvSample(group, structure.data, me?.college?.emailDomain), false],
                    ] as const
                  ).map(([kind, name, what, get, best]) => (
                    <button
                      key={kind}
                      type="button"
                      className={styles.sample}
                      onClick={async () => {
                        try {
                          await get();
                          setGot((g) => new Set(g).add(kind));
                        } catch (e) {
                          toast({ message: (e as Error).message, tone: 'error' });
                        }
                      }}
                    >
                      <FileBadge kind={kind} />
                      <span className={styles.sampleText}>
                        <span className={styles.sampleName}>
                          {name}
                          {best && <span className={styles.tag}>Best</span>}
                        </span>
                        <span className={styles.sampleWhat}>{what}</span>
                      </span>
                      <span className={cx(styles.sampleGet, got.has(kind) && styles.sampleGot)} title={got.has(kind) ? 'Downloaded' : 'Download'}>
                        <Icon name={got.has(kind) ? 'check' : 'download'} size={14} strokeWidth={got.has(kind) ? 2.6 : undefined} />
                      </span>
                    </button>
                  ))}
                </div>
              </Group>
              <Group
                title="What goes in each column"
                meta={`Required: ${guide
                  .filter((c) => c.required)
                  .map((c) => c.label)
                  .join(', ')}`}
                right={
                  <button type="button" className={styles.linkButton} onClick={() => setShowGuide((v) => !v)} aria-expanded={showGuide}>
                    {showGuide ? 'Hide' : `Show all ${guide.length}`}
                  </button>
                }
              >
                {showGuide && (
                  <div className={styles.scroll}>
                    <table className={styles.guide}>
                      <colgroup>
                        <col style={{ width: 150 }} />
                        <col style={{ width: 90 }} />
                        <col />
                        <col style={{ width: 200 }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th scope="col">Column</th>
                          <th scope="col">Needed</th>
                          <th scope="col">What to put</th>
                          <th scope="col">Example</th>
                        </tr>
                      </thead>
                      <tbody>
                        {guide.map((c) => (
                          <tr key={c.label}>
                            <td>{c.label}</td>
                            <td className={cx(styles.need, !c.required && styles.needOptional)}>{c.required ? 'Required' : 'Optional'}</td>
                            <td>{c.what}</td>
                            <td className={styles.example}>{c.example}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Group>
            </Step>

            {/* 2 · Upload the file */}
            <Step {...sectionProps('file', 2)}>
              <Group title={up && !busy ? 'Your file' : ''}>
                {busy && incoming ? (
                  <Reading file={incoming} phase={phase!} />
                ) : up ? (
                  <div className={styles.file}>
                    <FileBadge kind={up.source} />
                    <span className={styles.fileText}>
                      <span className={styles.fileName}>{up.fileName}</span>
                      <span className={styles.fileMeta}>
                        <b>{fmt.plural(up.rowCount, 'row', 'rows')}</b>
                        {up.detail ? ` · ${up.detail}` : ''} · {up.source === 'pdf' ? 'read from the PDF’s table' : up.source === 'xlsx' ? 'Excel' : 'CSV'}
                      </span>
                    </span>
                    {!done && (
                      <Button size="sm" icon="upload" onClick={() => fileInput.current?.click()}>
                        Choose another file
                      </Button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    className={cx(styles.drop, dragging && styles.dropOn)}
                    onClick={() => fileInput.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) void start(f);
                    }}
                  >
                    <span className={styles.dropIcon}>
                      <Icon name="upload" size={18} />
                    </span>
                    <span className={styles.dropTitle}>
                      {dragging ? (
                        'Drop it to upload'
                      ) : (
                        <>
                          Drop the {isStudents ? 'student' : 'staff'} list here, or <u>choose a file</u>
                        </>
                      )}
                    </span>
                    <span className={styles.dropNote}>Excel (.xlsx), CSV or PDF · up to 10,000 rows · 10 MB</span>
                    <span className={styles.dropKinds} aria-hidden="true">
                      <FileBadge kind="xlsx" />
                      <FileBadge kind="csv" />
                      <FileBadge kind="pdf" />
                    </span>
                  </button>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  accept=".xlsx,.xlsm,.xls,.csv,.pdf,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void start(f);
                  }}
                />
                {error && !busy && (
                  <p className={styles.error} role="alert">
                    <Icon name="warn" size={14} />
                    <span>
                      {incoming ? <b className="font-medium">{incoming.name}: </b> : null}
                      {error}
                    </span>
                  </p>
                )}
              </Group>
              {up && !busy && (
                <Group
                  title="Columns"
                  meta={
                    unmatched.length
                      ? `${unmatched.map((f) => f.label).join(', ')} ${unmatched.length === 1 ? 'isn’t' : 'aren’t'} matched — pick the column that holds it`
                      : `All ${up.fields.filter((f) => mapping[f.key]).length} found columns matched`
                  }
                  right={
                    !unmatched.length && (
                      <button type="button" className={styles.linkButton} onClick={() => setShowMap((v) => !v)}>
                        {showMap ? 'Hide' : 'Change'}
                      </button>
                    )
                  }
                >
                  {(showMap || unmatched.length > 0) && (
                    <div className={styles.mapGrid}>
                      {up.fields.map((f) => {
                        const h = mapping[f.key];
                        return (
                          <label key={f.key} className={styles.mapRow}>
                            <span className={styles.mapLabel}>
                              {f.label}
                              {f.required && <em> *</em>}
                            </span>
                            <Select
                              className={styles.mapSelect}
                              value={h ?? ''}
                              invalid={f.required && !h && !FILLABLE[group].includes(f.key)}
                              disabled={done || recheck.isPending}
                              onChange={(e) => remap(f.key, e.target.value)}
                              aria-label={`Column for ${f.label}`}
                            >
                              <option value="">{FILLABLE[group].includes(f.key) ? 'Not in the file — fill it in step 3' : f.required ? 'Pick a column' : 'Not in the file'}</option>
                              {up.headers.map((x) => (
                                <option key={x} value={x}>
                                  {x}
                                </option>
                              ))}
                            </Select>
                            <span className={styles.mapSample}>
                              {h
                                ? up.sample
                                    .map((r) => r[h])
                                    .filter(Boolean)
                                    .slice(0, 3)
                                    .join(' · ') || 'Empty in the first rows'
                                : '—'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </Group>
              )}
              {up && !busy && !unmatched.length && toFill.length > 0 && (
                <Group
                  title="Not in your file"
                  meta={
                    toFillNeeded.length
                      ? `${isStudents ? 'Students' : 'Staff'} can’t be added without ${toFillNeeded.map((f) => FIELD_LABEL[f.key]!.toLowerCase()).join(' and ')} — give them here, or in Excel`
                      : 'Optional — give them here if you have them, or in Excel'
                  }
                >
                  <div className={styles.missing}>
                    <ul className={styles.missingCols} aria-label="Columns not in the file">
                      {toFill.map((f) => (
                        <li key={f.key} className={cx(styles.missingCol, f.required && styles.missingColNeeded)}>
                          {f.required ? <Icon name="warn" size={12} /> : <i className={cx(styles.dot, styles.dotSkip)} />}
                          {FIELD_LABEL[f.key] ?? f.label}
                          <span>{f.required ? 'needed' : 'optional'}</span>
                        </li>
                      ))}
                    </ul>
                    <div className={styles.missingWays}>
                      <div className={styles.missingWay}>
                        <span className={styles.missingWayText}>
                          <b>Give them on this page</b>
                          <span>The same for everyone, for students you tick, or one by one</span>
                        </span>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => (goTo('list'), setTimeout(() => document.getElementById('fill-missing')?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' }), 260))}
                        >
                          Give them now
                        </Button>
                      </div>
                      <div className={styles.missingWay}>
                        <span className={styles.missingWayText}>
                          <b>Or fill them in Excel</b>
                          <span>Your list comes back with these columns added — with drop-downs — upload it here again</span>
                        </span>
                        <Button size="sm" icon="download" onClick={downloadToComplete}>
                          Download your list
                        </Button>
                      </div>
                    </div>
                  </div>
                </Group>
              )}
            </Step>

            {/* 3 · Check the list */}
            <Step {...sectionProps('list', 3)}>
              {!check ? (
                <p className={styles.waitLine}>Upload your file in step 2 — every row shows up here, checked against your degrees, departments and the people already in Kalvi.</p>
              ) : (
                <ReviewList
                  check={check}
                  isStudents={isStudents}
                  excluded={excluded}
                  setExcluded={setExcluded}
                  locked={done}
                  stale={recheck.isPending}
                  fixCount={fixCount}
                  onFix={applyFix}
                  onUndoFixes={() => {
                    setFixes({});
                    recheck.mutate(inputs({ fixes: {} }));
                  }}
                  onDownloadToFix={toFix.length ? downloadToFix : undefined}
                  toFixCount={toFix.length}
                  s={structure.data}
                  fillFields={FILLABLE[group]}
                  needed={NEEDED[group]}
                  notInFile={toFill.map((f) => f.key)}
                  onFillInExcel={toFill.length ? downloadToComplete : undefined}
                  defaults={defaults}
                  cells={cells}
                  onDefault={setDefault}
                  onRowValues={setRowValues}
                  onManyValues={setManyValues}
                />
              )}
            </Step>

            {/* 4 · Notifications */}
            <Step {...sectionProps('notify', 4)}>
              {!check ? (
                <p className={styles.waitLine}>After the upload: choose who hears about it — the new {many}, and their heads.</p>
              ) : (
                <Group title="Who hears about it" meta="All in Kalvi, except the invite email">
                  <div className={styles.notes}>
                    <NoteRow
                      on={notifyOpts.invite}
                      disabled={done}
                      onChange={(v) => setNotifyOpts((x) => ({ ...x, invite: v }))}
                      title="Email a sign-in invite"
                      hint="Each person gets a link to set a password — sent a minute after adding, so Undo can still stop it. Off = send it later from People."
                    />
                    <NoteRow
                      on={notifyOpts.welcome}
                      disabled={done}
                      onChange={(v) => setNotifyOpts((x) => ({ ...x, welcome: v }))}
                      title="Welcome note"
                      hint="Waits in their notifications for the first sign-in — asks them to check their details."
                    />
                    <NoteRow
                      on={notifyOpts.heads}
                      disabled={done}
                      onChange={(v) => setNotifyOpts((x) => ({ ...x, heads: v }))}
                      title={isStudents ? 'Tell HODs and class advisors' : 'Tell the heads of department'}
                      hint={`A note that ${fmt.plural(chosen.length, noun(1), noun(2))} joined${depts.length ? ` ${depts.slice(0, 4).join(', ')}${depts.length > 4 ? ' …' : ''}` : ''}${isStudents ? ' — to each HOD and the advisor of each section' : ' — to each HOD'}.`}
                    />
                  </div>
                </Group>
              )}
            </Step>
          </div>
        </div>

        {/* ── Side panel: the count, the steps, Add ── */}
        <aside className={styles.rail} aria-label="Upload summary">
          <div className={styles.railBody}>
            <div className={styles.sumHead}>
              <span className={styles.sumName}>{title}</span>
              <span className={styles.sumSub}>{done ? `Added · ${up?.fileName}` : up ? up.fileName : 'No file yet'}</span>
            </div>
            <div className={styles.sumFigures}>
              <SumFigure label={done ? 'Added' : 'To add'} value={done ? result!.added : check ? chosen.length : null} />
              <SumFigure label="Need a fix" value={check ? needFix : null} bad />
              <SumFigure label="Left out" value={check ? leftOut + (ready.length - chosen.length) : null} bad={list.some((r) => r.state === 'skip' && isError(r))} />
            </div>
            <div className={styles.block}>
              <span className={styles.blockTitle}>
                Steps
                <span>{done ? 'All done' : `${STEPS.filter((s) => stepInfo[s].state === 'done').length} of ${STEPS.length} done`}</span>
              </span>
              <ol className={styles.steps}>
                {STEPS.map((id, i) => {
                  const s = stepInfo[id];
                  const isNext = !done && nextStep === id;
                  return (
                    <li key={id} className="relative">
                      {i < STEPS.length - 1 && <span aria-hidden="true" className={cx(styles.stepLine, s.state === 'done' && styles.stepLineDone)} />}
                      <button type="button" className={styles.step} onClick={() => goTo(id)}>
                        <span className={cx(styles.stepNo, s.state === 'done' && styles.stepNoDone, isNext && styles.stepNoNow, s.state === 'bad' && styles.stepNoBad)}>
                          {s.state === 'done' ? <Icon name="check" size={11} strokeWidth={2.8} /> : i + 1}
                        </span>
                        <span className={styles.stepText}>
                          <span className={styles.stepName}>
                            {s.title}
                            {isNext && <span className={styles.stepNext}>Next</span>}
                          </span>
                          <span className={styles.stepWhat}>{s.state === 'wait' ? 'After the upload' : s.stateText}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
            {isStudents && batchCounts.length > 0 && (
              <div className={styles.block}>
                <span className={styles.blockTitle}>
                  Batches
                  <span>worked out from the admission year</span>
                </span>
                {batchCounts.map(([label, n]) => (
                  <span key={label} className={styles.batchLine}>
                    <span className="num">{label}</span>
                    <b>{fmt.int(n)}</b>
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className={styles.actions}>
            <p>
              {done
                ? `${fmt.plural(result!.added, noun(1), noun(2))} added — they’re in People now.`
                : busy
                  ? 'Reading your file…'
                  : !up
                    ? 'Upload a file to start.'
                    : unmatched.length
                      ? 'Match the columns in step 2 first.'
                      : !chosen.length
                        ? 'No one is ready to add yet.'
                        : overLicence
                          ? seatsLeft === 0
                            ? `All ${fmt.int(check!.licence!.limit)} student licences are used. Buy more licences from Kalvi to add more students.`
                            : `Only ${fmt.int(seatsLeft)} of ${fmt.int(check!.licence!.limit)} student licences are left. Untick ${fmt.int(chosen.length - seatsLeft!)}, or buy more licences from Kalvi.`
                          : 'Checked again as they’re added · Undo for 15 minutes.'}
            </p>
            <div className={styles.actionRow}>
              {done ? (
                <>
                  <Button onClick={() => reset()}>Upload another</Button>
                  <Button variant="primary" onClick={() => router.push(peopleHref)}>
                    View in People
                  </Button>
                </>
              ) : (
                <Button variant="primary" icon="check" disabled={!canAdd} onClick={() => setConfirm('confirm')} className={cx(canAdd && 'save-due')}>
                  {check && chosen.length ? `Add ${fmt.plural(chosen.length, noun(1), noun(2))}` : `Add ${many}`}
                </Button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Confirm with a summary → the work as it happens → what was done and what's next */}
      <Dialog
        open={!!confirm}
        onClose={() => confirm !== 'working' && setConfirm(null)}
        width={confirm === 'done' ? 500 : 520}
        title={
          confirm === 'done' && result ? (
            <span className={styles.doneTitle}>
              <span className={styles.doneTick}>
                <Icon name="check" size={13} strokeWidth={2.6} />
              </span>
              {fmt.plural(result.added, noun(1), noun(2))} added
            </span>
          ) : confirm === 'working' ? (
            `Adding ${fmt.plural(chosen.length, noun(1), noun(2))}…`
          ) : (
            `Add ${fmt.plural(chosen.length, noun(1), noun(2))}?`
          )
        }
        description={confirm === 'confirm' ? 'Check the summary — they’re added to People when you confirm.' : confirm === 'working' ? 'Keep this page open — it takes a moment.' : undefined}
        footer={
          confirm === 'confirm' ? (
            <>
              <Button onClick={() => setConfirm(null)}>Back to the list</Button>
              <Button variant="primary" icon="check" onClick={() => void run()}>
                Add {fmt.plural(chosen.length, noun(1), noun(2))}
              </Button>
            </>
          ) : confirm === 'done' ? (
            <>
              <Button variant="ghost" loading={undo.isPending} onClick={() => undo.mutate()} className="mr-auto">
                Undo upload
              </Button>
              <Button onClick={() => (setConfirm(null), reset())}>Upload another</Button>
              <Button variant="primary" onClick={() => router.push(peopleHref)}>
                View in People
              </Button>
            </>
          ) : undefined
        }
      >
        {confirm === 'confirm' && (
          <dl className={styles.confirmList}>
            <div>
              <dt>{Noun}</dt>
              <dd>
                <b className="font-semibold">{fmt.int(chosen.length)}</b> of {fmt.plural(list.length, 'row', 'rows')} in {up?.fileName}
              </dd>
            </div>
            {isStudents && batchCounts.length > 0 && (
              <div>
                <dt>Batches</dt>
                <dd>{batchCounts.map(([l, n]) => `${l} · ${fmt.int(n)}`).join(', ')}</dd>
              </div>
            )}
            <div>
              <dt>Left out</dt>
              <dd>
                {needFix + leftOut + (ready.length - chosen.length) ? (
                  [
                    needFix && `${fmt.int(needFix)} need a fix`,
                    leftOut && `${fmt.int(leftOut)} already in Kalvi or repeated`,
                    ready.length - chosen.length && `${fmt.int(ready.length - chosen.length)} unticked`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                ) : (
                  <span className={styles.confirmNone}>No one</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Notifications</dt>
              <dd>{stepInfo.notify.hint}</dd>
            </div>
          </dl>
        )}
        {confirm === 'working' && (
          <div className={styles.work} aria-live="polite">
            <div className={styles.workHead}>
              <span>{WORK[Math.min(stage, WORK.length - 1)]}</span>
              <b>{Math.round((Math.min(stage + 0.6, WORK.length) / WORK.length) * 100)}%</b>
            </div>
            <div className={styles.bar}>
              <span className={styles.barFill} style={{ width: `${(Math.min(stage + 0.6, WORK.length) / WORK.length) * 100}%` }} />
            </div>
            <ol className={styles.workSteps}>
              {WORK.map((w, i) => (
                <Stage key={w} label={w} state={i < stage ? 'done' : i === stage ? 'now' : 'todo'} />
              ))}
            </ol>
          </div>
        )}
        {confirm === 'done' && result && (
          <ol className={styles.doneSteps}>
            <DoneStep
              label={`${fmt.plural(result.added, noun(1), noun(2))} in People`}
              what={isStudents && batchCounts.length ? `In ${batchCounts.map(([l]) => l).join(', ')}` : `From ${up?.fileName}`}
            />
            <DoneStep
              label={result.invitesQueued ? 'Invites on their way' : 'No invites sent yet'}
              what={[
                result.invitesQueued ? 'Emailed in a minute' : 'Send them from People when you’re ready',
                result.welcomed && 'welcome note waiting',
                result.headsTold && `${fmt.plural(result.headsTold, 'head', 'heads')} told`,
              ]
                .filter(Boolean)
                .join(' · ')}
            />
            {toFix.length > 0 ? (
              <DoneStep
                next
                label={`Fix the ${fmt.plural(toFix.length, 'row', 'rows')} left out`}
                what={
                  <>
                    Download them with what to fix, correct them and upload that file.{' '}
                    <button type="button" className={styles.linkButton} onClick={downloadToFix}>
                      Download
                    </button>
                  </>
                }
              />
            ) : (
              <DoneStep
                next
                label="Check them in People"
                what={`They show under “Recently added” — ${result.invitesQueued ? 'each turns Active once they sign in' : 'invite them when you’re ready'}.`}
              />
            )}
          </ol>
        )}
      </Dialog>
    </div>
  );
}

// ── 3 · The list ──

function ReviewList({
  check,
  isStudents,
  excluded,
  setExcluded,
  locked,
  stale,
  fixCount,
  onFix,
  onUndoFixes,
  onDownloadToFix,
  toFixCount,
  s,
  fillFields,
  needed,
  notInFile,
  defaults,
  cells,
  onDefault,
  onRowValues,
  onManyValues,
  onFillInExcel,
}: {
  check: Check;
  isStudents: boolean;
  excluded: Set<number>;
  setExcluded: (fn: (s: Set<number>) => Set<number>) => void;
  locked: boolean;
  stale: boolean;
  fixCount: number;
  onFix: (g: FixGroup, value: string) => void;
  onUndoFixes: () => void;
  onDownloadToFix?: () => void;
  toFixCount: number;
  s: Structure | undefined;
  fillFields: string[];
  needed: string[];
  notInFile: string[];
  defaults: Values;
  cells: Record<string, Values>;
  onDefault: (f: string, value: string) => void;
  onRowValues: (row: number, values: Values | null) => void;
  onManyValues: (rows: number[], values: Values) => void;
  /** The list back as Excel with the missing columns added (drop-downs) — to fill there and upload again. */
  onFillInExcel?: () => void;
}) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  // Ticked rows — changed together from the bar at the bottom.
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [bulkEdit, setBulkEdit] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setSel(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // "Pick per person": the list shows only the rows without this field.
  const [without, setWithout] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<'state' | 'batch' | 'department' | 'type', string[]>>({ state: [], batch: [], department: [], type: [] });
  const { sort, toggle: sortBy, ariaSort } = useTableSort({ key: 'state', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  useEffect(() => setPage(1), [q, picked, sort, pageSize, without]);

  const needle = q.trim().toLowerCase();
  const base = without ? check.list.filter((r) => r.state !== 'skip' && !valueOf(r, without)) : check.list;
  const searched = needle ? base.filter((r) => [r.name, r.code, r.email, r.mobile, r.department, r.designation].some((v) => v.toLowerCase().includes(needle)) || String(r.row) === needle) : base;
  const defs: FacetDefs<Row> = { state: (r) => r.state, batch: (r) => r.batch ?? '', department: (r) => r.department, type: (r) => r.type };
  const counts = facetCounts(searched, defs, picked);
  const shown = searched.filter((r) => (Object.keys(defs) as Array<keyof typeof picked>).every((k) => !picked[k].length || picked[k].includes(String(defs[k]!(r) ?? ''))));
  const key = (r: Row): string | number =>
    ({
      state: STATE_ORDER[r.state] * 100000 + r.row,
      row: r.row,
      name: r.name.toLowerCase(),
      code: r.code,
      degree: `${r.degree} ${r.department}`,
      department: r.department,
      batch: r.batch ?? '',
      section: r.section,
      designation: r.designation.toLowerCase(),
      type: `${r.type} ${r.employment}`,
      email: r.email,
      mobile: r.mobile,
    })[sort.key] ?? r.row;
  const sorted = [...shown].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return (sort.dir === 'asc' ? c : -c) || a.row - b.row;
  });
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  // Ticking selects rows to change together; whether a ready row is added is "Leave out" / "Add back".
  const selectable = shown.filter((r) => r.state !== 'skip');
  const allSel = selectable.length > 0 && selectable.every((r) => sel.has(r.row));
  const someSel = selectable.some((r) => sel.has(r.row));
  const select = (rows: Row[], on: boolean) =>
    setSel((cur) => {
      const next = new Set(cur);
      rows.forEach((r) => (on ? next.add(r.row) : next.delete(r.row)));
      return next;
    });
  const chosenRows = check.list.filter((r) => sel.has(r.row) && r.state !== 'skip');
  const include = (rows: Row[], on: boolean) =>
    setExcluded((cur) => {
      const next = new Set(cur);
      rows.filter((r) => r.state === 'ready').forEach((r) => (on ? next.delete(r.row) : next.add(r.row)));
      return next;
    });
  const readyRows = check.list.filter((r) => r.state === 'ready');
  const ready = check.list.filter((r) => r.state === 'ready').length;
  const fix = check.list.filter((r) => r.state === 'fix').length;
  const skip = check.list.length - ready - fix;
  const showState = (s: Row['state']) => setPicked((p) => ({ ...p, state: p.state.length === 1 && p.state[0] === s ? [] : [s] }));
  const fixGroups = check.groups.filter((g) => g.tone !== 'skip' && !MISSING_KEYS.has(g.key));
  // Fill in what's missing: a needed field some rows lack, a column the file doesn't have, or one already set for everyone.
  // Optional values left empty on purpose (office staff without a department) aren't asked for.
  const missingCount = (f: string) => check.list.filter((r) => r.state !== 'skip' && !valueOf(r, f)).length;
  const fillLines = fillFields.filter((f) => (needed.includes(f) && missingCount(f) > 0) || defaults[f] || notInFile.includes(f));
  const columns = isStudents ? 6 : 7;
  const skipGroups = check.groups.filter((g) => g.tone === 'skip');
  const stateOptions: MultiOption[] = (['ready', 'fix', 'skip'] as const).map((s) => ({ value: s, label: STATE_LABEL[s] }));

  return (
    <>
      <div className={styles.group}>
        <div className={styles.figures} role="group" aria-label="Rows by state">
          {(
            [
              ['ready', 'Ready to add', ready, styles.dotReady],
              ['fix', 'Need a fix', fix, styles.dotFix],
              [
                'skip',
                check.list.some((r) => r.state === 'skip' && isError(r)) ? 'Already in Kalvi · left out' : 'Left out',
                skip,
                check.list.some((r) => r.state === 'skip' && isError(r)) ? styles.dotFix : styles.dotSkip,
              ],
            ] as const
          ).map(([s, label, n, dot]) => (
            <button
              key={s}
              type="button"
              className={cx(styles.figure, picked.state.length === 1 && picked.state[0] === s && styles.figureOn)}
              onClick={() => showState(s)}
              aria-pressed={picked.state.length === 1 && picked.state[0] === s}
            >
              <span className={styles.figureLabel}>
                <i className={cx(styles.dot, dot)} />
                {label}
              </span>
              <span className={cx(styles.figureValue, s !== 'ready' && n > 0 && dot === styles.dotFix && styles.figureBad)}>
                {fmt.int(n)}
                <small>of {fmt.int(check.list.length)}</small>
              </span>
            </button>
          ))}
        </div>
      </div>

      {fillLines.length > 0 && (
        <Group
          title="Fill in what’s missing"
          meta={`One value for everyone without it, or per person · different for different ${isStudents ? 'students' : 'people'}? Tick them in the list below and use “Change…”`}
          right={
            onFillInExcel && !locked ? (
              <button type="button" className={styles.linkButton} onClick={onFillInExcel}>
                Fill in Excel instead
              </button>
            ) : undefined
          }
        >
          <div className={styles.fills} id="fill-missing">
            {fillLines.map((f) => {
              const n = missingCount(f);
              const set = defaults[f];
              const optional = !needed.includes(f);
              const options = fillOptions(s, f);
              const label = (v: string) => (f === 'admissionYear' ? `Joined ${v}` : f === 'section' ? `Section ${v}` : v);
              const lead = notInFile.includes(f) && !set ? `Not in the file — ${fmt.plural(n, 'row needs', 'rows need')} one` : n ? `${fmt.plural(n, 'row', 'rows')} without one` : '';
              return (
                <div key={f} className={styles.fill}>
                  <span className={styles.fillText}>
                    <span className={styles.fillName}>
                      {FIELD_LABEL[f]}
                      {f === 'admissionYear' && <span className={styles.fillOptional}> · admission year</span>}
                      {optional && <span className={styles.fillOptional}> · optional</span>}
                    </span>
                    <span className={cx(styles.fillWhat, optional && styles.fillWhatOptional)}>
                      {lead}
                      {set ? (
                        <span className={styles.fillSet}>
                          {lead ? ' · ' : ''}
                          {label(set)} for {fmt.plural(check.filled?.[f] ?? 0, 'row', 'rows')} without one
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {!locked && (
                    <span className={styles.fillActions}>
                      {f === 'designation' ? (
                        <TextFill value={set ?? ''} disabled={stale} placeholder="e.g. Assistant Professor" onSet={(v) => onDefault(f, v)} />
                      ) : (
                        <Select
                          className={styles.fillSelect}
                          value={set ?? ''}
                          disabled={stale}
                          onChange={(e) => onDefault(f, e.target.value)}
                          aria-label={`${FIELD_LABEL[f]} for everyone without one`}
                        >
                          <option value="">{set ? 'No value for everyone' : `Set for ${n === 1 ? 'that row' : `all ${fmt.int(n)}`}…`}</option>
                          <OptionList options={options} />
                        </Select>
                      )}
                      {n > 0 && (
                        <button type="button" className={styles.linkButton} onClick={() => (setWithout(f), setEditing(null))}>
                          Pick per person
                        </button>
                      )}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </Group>
      )}

      {(fixGroups.length > 0 || skipGroups.length > 0 || fixCount > 0) && (
        <Group
          title={fixGroups.some((g) => g.tone === 'fix') ? 'Fix once — it applies to every row with it' : 'Notes'}
          meta={fixGroups.some((g) => g.tone === 'fix') ? 'Or fix them in your file and upload it again' : undefined}
          right={
            <>
              {fixCount > 0 && !locked && (
                <button type="button" className={styles.linkButton} onClick={onUndoFixes}>
                  Undo {fmt.plural(fixCount, 'fix', 'fixes')}
                </button>
              )}
              {onDownloadToFix && (
                <button type="button" className={styles.linkButton} onClick={onDownloadToFix}>
                  Download {fmt.plural(toFixCount, 'row', 'rows')} to fix
                </button>
              )}
            </>
          }
        >
          {fixGroups.length > 0 ? (
            <div className={styles.fixes}>
              {fixGroups.map((g) => (
                <div key={g.key} className={styles.fix}>
                  <span className={styles.fixText}>
                    <span className={styles.fixTitle}>
                      <i className={cx(styles.dot, g.tone === 'fix' ? styles.dotFix : styles.dotSkip)} />
                      {g.title}
                      <span className={styles.count}>· {fmt.plural(g.count, 'row', 'rows')}</span>
                    </span>
                    <span className={styles.fixDetail}>
                      {g.detail} · row{g.count === 1 ? '' : 's'} {g.rows.slice(0, 8).join(', ')}
                      {g.count > 8 ? ' …' : ''}
                    </span>
                  </span>
                  {!locked && g.value !== undefined && (g.suggestion || g.options?.length) ? (
                    <span className={styles.fixActions}>
                      {g.suggestion && (
                        <Button size="sm" variant={g.tone === 'fix' ? 'primary' : 'default'} disabled={stale} onClick={() => onFix(g, g.suggestion!.value)}>
                          {g.suggestion.label}
                        </Button>
                      )}
                      {g.options && g.options.length > 0 && (
                        <Select className={styles.fixSelect} value="__" disabled={stale} onChange={(e) => e.target.value !== '__' && onFix(g, e.target.value)} aria-label={`Use instead of ${g.value}`}>
                          <option value="__">{g.suggestion ? 'Or use…' : `Use instead of “${g.value}”…`}</option>
                          {g.options.map((o) => (
                            <option key={`${o.value}-${o.label}`} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </Select>
                      )}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : fixCount > 0 ? (
            <p className={styles.fixed}>
              <Icon name="check" size={13} strokeWidth={2.6} /> Every fixable row is fixed.
            </p>
          ) : null}
          {skipGroups.length > 0 && (
            <div className={cx(styles.skipLine, fixGroups.length > 0 && 'mt-3')}>
              <span className="text-ink-4">Left out:</span>
              {skipGroups.map((g) => (
                <span key={g.key} title={g.detail} className={cx(g.key !== 'sample-row' && styles.skipBad)}>
                  <i className={cx(styles.dot, g.key === 'sample-row' ? styles.dotSkip : styles.dotFix)} />
                  {g.title} · {fmt.int(g.count)}
                </span>
              ))}
            </div>
          )}
        </Group>
      )}

      <Group
        title={isStudents ? 'Students in the file' : 'Staff in the file'}
        meta="Tick rows to change them together · click a row to change one person"
        right={
          stale ? (
            <span className={styles.busy}>
              <Spinner size={12} /> Checking again…
            </span>
          ) : !locked && readyRows.length > 0 && !readyRows.every((r) => sel.has(r.row)) ? (
            <button type="button" className={styles.linkButton} onClick={() => select(readyRows, true)}>
              Select all {fmt.int(readyRows.length)} ready
            </button>
          ) : !locked && sel.size > 0 ? (
            <button type="button" className={styles.linkButton} onClick={() => setSel(new Set())}>
              Clear selection
            </button>
          ) : undefined
        }
      >
        <div className={styles.toolbar} role="group" aria-label="Find in the list">
          <SearchField
            value={q}
            onChange={setQ}
            label="Search the list"
            placeholder={isStudents ? 'Search name, roll no., email or mobile' : 'Search name, employee ID, email or designation'}
            className={styles.search}
          />
          <MultiSelect
            icon="filter"
            label="Status"
            allLabel="All statuses"
            options={narrow(stateOptions, counts.state, picked.state)}
            value={picked.state}
            onChange={(v) => setPicked((p) => ({ ...p, state: v }))}
            panelWidth={220}
            className={styles.filter}
          />
          {isStudents ? (
            <MultiSelect
              icon="calendar"
              label="Batch"
              allLabel="All batches"
              options={optionsFrom(counts.batch, (v) => v || 'No batch')}
              value={picked.batch}
              onChange={(v) => setPicked((p) => ({ ...p, batch: v }))}
              panelWidth={240}
              className={styles.filter}
              empty="No batches"
            />
          ) : (
            <MultiSelect
              icon="person"
              label="Type"
              allLabel="All types"
              options={optionsFrom(counts.type, (v) => v || 'No type')}
              value={picked.type}
              onChange={(v) => setPicked((p) => ({ ...p, type: v }))}
              panelWidth={220}
              className={styles.filter}
              empty="No types"
            />
          )}
          <MultiSelect
            icon="building"
            label="Department"
            allLabel="All departments"
            options={optionsFrom(counts.department, (v) => v || 'No department')}
            value={picked.department}
            onChange={(v) => setPicked((p) => ({ ...p, department: v }))}
            searchable
            panelWidth={240}
            className={styles.filter}
            empty="No departments"
          />
        </div>
        {without && (
          <p className={styles.withoutLine}>
            <span>
              Rows without a {FIELD_LABEL[without]!.toLowerCase()} · <b className="num">{fmt.int(base.length)}</b> — click one to set it for that person
            </span>
            <button type="button" className={styles.linkButton} onClick={() => setWithout(null)}>
              Show all rows
            </button>
          </p>
        )}
        <div className={cx(styles.scroll, stale && styles.stale)} role="region" aria-label="The rows of the file" tabIndex={0}>
          <table className={styles.table}>
            <caption className="sr-only">Every row of the file with whether it can be added</caption>
            <colgroup>
              <col className={styles.colCheck} />
              <col className={styles.colIndex} />
              {/* Staff: type and employment get their own column. */}
              <col style={{ width: isStudents ? '26%' : '19%' }} />
              <col style={{ width: isStudents ? '24%' : '15%' }} />
              {!isStudents && <col style={{ width: '27%' }} />}
              <col style={{ width: isStudents ? '26%' : '16%' }} />
              <col style={{ width: isStudents ? 150 : 132 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={styles.check}>
                  <Checkbox label="Select every row shown" checked={allSel} indeterminate={!allSel && someSel} disabled={locked || !selectable.length} onChange={(on) => select(selectable, on)} />
                </th>
                <th scope="col" className={styles.index} aria-sort={ariaSort('row')}>
                  <SortButton label="Row" sortKey="row" sort={sort} onSort={sortBy} title="Row number in your file" />
                </th>
                <th scope="col" aria-sort={ariaSort('name', 'code')}>
                  <SortPair top={{ key: 'name', label: 'Name' }} sub={{ key: 'code', label: isStudents ? 'Roll no.' : 'Employee ID' }} sort={sort} onSort={sortBy} />
                </th>
                {isStudents ? (
                  <th scope="col" aria-sort={ariaSort('degree', 'batch')}>
                    <SortPair top={{ key: 'degree', label: 'Degree · Dept' }} sub={{ key: 'batch', label: 'Batch · Section' }} sort={sort} onSort={sortBy} />
                  </th>
                ) : (
                  <>
                    <th scope="col" aria-sort={ariaSort('department', 'designation')}>
                      <SortPair top={{ key: 'department', label: 'Department' }} sub={{ key: 'designation', label: 'Designation' }} sort={sort} onSort={sortBy} />
                    </th>
                    <th scope="col" aria-sort={ariaSort('type')}>
                      <SortButton label="Type · Employment" sortKey="type" sort={sort} onSort={sortBy} />
                    </th>
                  </>
                )}
                <th scope="col" aria-sort={ariaSort('email', 'mobile')}>
                  <SortPair top={{ key: 'email', label: 'Email' }} sub={{ key: 'mobile', label: 'Mobile' }} sort={sort} onSort={sortBy} />
                </th>
                <th scope="col" aria-sort={ariaSort('state')}>
                  <SortButton label="Status" sortKey="state" sort={sort} onSort={sortBy} />
                </th>
              </tr>
            </thead>
            <tbody key={`${page}-${sort.key}-${sort.dir}`}>
              {pageRows.map((r, i) => {
                const isReady = r.state === 'ready';
                const on = isReady && !excluded.has(r.row);
                const editable = !locked && r.state !== 'skip';
                const open = editing === r.row;
                return [
                  <tr
                    key={r.row}
                    className={cx(
                      styles.row,
                      (!isReady || !on) && styles.rowOff,
                      isError(r) && styles.rowError,
                      sel.has(r.row) && styles.rowSelected,
                      !editable && styles.rowLocked,
                      open && styles.rowOpen,
                    )}
                    style={{ animationDelay: `${Math.min(i, 14) * 18}ms` }}
                    title={editable ? 'Click to change this person’s details' : undefined}
                    aria-expanded={editable ? open : undefined}
                    onClick={(e) => {
                      if (!editable || (e.target as HTMLElement).closest('button, a, input, select, label, [role="dialog"]')) return;
                      setEditing(open ? null : r.row);
                    }}
                  >
                    <td className={styles.check}>
                      <Checkbox label={`Select ${r.name || `row ${r.row}`}`} checked={sel.has(r.row)} disabled={locked || r.state === 'skip'} onChange={(v) => select([r], v)} />
                    </td>
                    <td className={styles.index}>{r.row}</td>
                    <td>
                      <div className={styles.stack}>
                        <span className={cx(styles.name, !r.name && styles.missing)}>{r.name || 'No name'}</span>
                        <span className={cx(styles.sub, styles.mono, !r.code && isStudents && styles.missing)}>
                          {r.code || (isStudents ? 'No roll number' : 'No employee ID')}
                          {r.edited.length > 0 && <span className={styles.editedTag}> · Changed here</span>}
                        </span>
                      </div>
                    </td>
                    {isStudents ? (
                      <td>
                        <div className={styles.stack} title={r.departmentName ?? undefined}>
                          <span className={cx(styles.strong, !r.department && styles.missing)}>{[r.degree, r.department].filter(Boolean).join(' · ') || 'No department'}</span>
                          <span className={cx(styles.sub, 'num')}>{[r.batch ?? (r.year || 'No year'), r.section ? `Section ${r.section}` : 'no section'].join(' · ')}</span>
                        </div>
                      </td>
                    ) : (
                      <>
                        <td>
                          <div className={styles.stack}>
                            <span className={styles.strong}>{r.department || '—'}</span>
                            <span className={styles.sub}>{r.designation || 'No designation'}</span>
                          </div>
                        </td>
                        <td>
                          <div className={styles.stack}>
                            <span className={cx(styles.strong, !r.type && styles.missing)}>{r.type || 'No type'}</span>
                            <span className={cx(styles.sub, !r.employment && styles.missing)}>{r.employment || 'No employment'}</span>
                          </div>
                        </td>
                      </>
                    )}
                    <td>
                      <div className={styles.stack}>
                        <span className={cx(styles.strong, !r.email && styles.missing)} title={r.email}>
                          {r.email || 'No email'}
                        </span>
                        <span className={cx(styles.sub, 'num')}>{r.mobile || 'No mobile'}</span>
                      </div>
                    </td>
                    <td>
                      <div className={styles.stack} title={r.notes.join('\n') || undefined}>
                        <span className={cx(styles.status, on ? styles.statusReady : isError(r) ? styles.statusFix : styles.statusSkip)}>
                          {on ? <Icon name="check" size={12} strokeWidth={2.6} /> : isError(r) ? <Icon name="warn" size={12} strokeWidth={2.2} /> : <i className={cx(styles.dot, styles.dotSkip)} />}
                          {r.state === 'ready' && !on ? 'Left out by you' : r.state === 'skip' ? skipLabel(r) : STATE_LABEL[r.state]}
                        </span>
                        <span className={cx(styles.sub, isError(r) && styles.subBad)}>
                          {r.state === 'fix' && r.keys.length > 0 && r.keys.every((k) => MISSING_FIELD[k])
                            ? `Give ${r.keys.map((k) => FIELD_LABEL[MISSING_FIELD[k]!]!.toLowerCase()).join(', ')} above`
                            : r.notes.length > 1
                              ? `${r.notes[0]} +${r.notes.length - 1} more`
                              : (r.notes[0] ??
                                (!on && isReady ? 'Add back from the bar or the row' : r.filled.length ? `${r.filled.map((f) => FIELD_LABEL[f]).join(', ')} set for all` : 'Will be added'))}
                        </span>
                      </div>
                    </td>
                  </tr>,
                  open ? (
                    <tr key={`${r.row}-edit`} className={styles.editRow}>
                      <td colSpan={columns}>
                        <RowEditor
                          r={r}
                          s={s}
                          fields={fillFields}
                          isStudents={isStudents}
                          edited={!!cells[String(r.row)]}
                          busy={stale}
                          onCancel={() => setEditing(null)}
                          onReset={() => (onRowValues(r.row, null), setEditing(null))}
                          included={isReady ? on : null}
                          onInclude={(v) => (include([r], v), setEditing(null))}
                          onSave={(changes) => {
                            if (Object.keys(changes).length) onRowValues(r.row, { ...(cells[String(r.row)] ?? {}), ...changes });
                            setEditing(null);
                          }}
                        />
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
          {!pageRows.length && <p className={styles.empty}>No rows match — try another search or filter.</p>}
        </div>
        {shown.length > 0 && <ListPager total={shown.length} page={page} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="row" many="rows" />}
      </Group>

      {/* Ticked rows: change them together, leave them out or add them back (the bar sits on the window, not the page). */}
      {chosenRows.length > 0 &&
        !locked &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className={styles.barLift}>
            <BulkBar count={chosenRows.length} onClear={() => setSel(new Set())}>
              <BulkButton icon="edit" onClick={() => setBulkEdit(true)}>
                {isStudents ? 'Change batch, department, section…' : 'Change type, employment, department…'}
              </BulkButton>
              {chosenRows.some((r) => r.state === 'ready' && !excluded.has(r.row)) && (
                <BulkButton icon="x" onClick={() => include(chosenRows, false)}>
                  Leave out
                </BulkButton>
              )}
              {chosenRows.some((r) => r.state === 'ready' && excluded.has(r.row)) && (
                <BulkButton icon="plus" onClick={() => include(chosenRows, true)}>
                  Add back
                </BulkButton>
              )}
            </BulkBar>
          </div>,
          document.body,
        )}
      {bulkEdit && (
        <BulkEditDialog
          rows={chosenRows}
          s={s}
          fields={isStudents ? ['admissionYear', 'department', 'section', 'gender'] : ['type', 'employment', 'department', 'designation', 'gender']}
          noun={isStudents ? 'students' : 'staff'}
          onClose={() => setBulkEdit(false)}
          onApply={(values) => {
            onManyValues(
              chosenRows.map((r) => r.row),
              values,
            );
            setBulkEdit(false);
          }}
        />
      )}
    </>
  );
}

/** Change the ticked rows together: each field "Keep as it is" unless picked; a department brings its degree. */
function BulkEditDialog({
  rows,
  s,
  fields,
  noun,
  onApply,
  onClose,
}: {
  rows: Row[];
  s: Structure | undefined;
  fields: string[];
  noun: string;
  onApply: (values: Values) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Values>({});
  const common = (f: string) => {
    const vals = new Set(rows.map((r) => valueOf(r, f)));
    return vals.size === 1 ? [...vals][0]! : null;
  };
  // Where the rows will be: the picked value, or the one they all share.
  const at = (d: Values): Values => ({
    degree: d.degree ?? common('degree') ?? '',
    department: d.department ?? common('department') ?? '',
    admissionYear: d.admissionYear ?? common('admissionYear') ?? '',
  });
  const set = (f: string, v: string) =>
    setDraft((d) => {
      const next = { ...d };
      if (v) next[f] = v;
      else delete next[f];
      if (f === 'department') {
        const deg = s?.degrees.find((g) => g.id === s?.departments.find((x) => x.code === v)?.degreeId);
        if (v && deg) next.degree = deg.shortName;
        else delete next.degree;
      }
      if ((f === 'department' || f === 'admissionYear') && next.section && next.section !== '__none' && !fillOptions(s, 'section', at(next)).some((o) => o.value === next.section)) delete next.section;
      return next;
    });
  const now = (f: string) => {
    const c = common(f);
    return c === null ? 'Now: a mix' : c ? `Now: ${f === 'admissionYear' ? `joined ${c}` : f === 'section' ? `section ${c}` : c}` : 'Now: empty';
  };
  const picked = fields.filter((f) => draft[f] !== undefined);
  const values = Object.fromEntries([...picked.map((f) => [f, draft[f] === '__none' ? '' : draft[f]!]), ...(draft.degree ? [['degree', draft.degree]] : [])]);
  const what = picked.map((f) => `${FIELD_LABEL[f]} → ${draft[f] === '__none' ? 'none' : f === 'admissionYear' ? `joined ${draft[f]}` : draft[f]}`).join(' · ');
  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={`Change ${fmt.plural(rows.length, noun === 'students' ? 'student' : 'staff member', noun)}`}
      description="Pick what to change — everything else stays as it is. Each person can still be changed on their own afterwards."
      footer={
        <>
          <span className="mr-auto truncate text-12 text-ink-4">{what || 'Nothing picked yet'}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" disabled={!picked.length} onClick={() => onApply(values)} className={cx(picked.length > 0 && 'save-due')}>
            Change {fmt.int(rows.length)}
          </Button>
        </>
      }
    >
      <div className={styles.bulkFields}>
        {fields.map((f) => {
          const options = fillOptions(s, f, at(draft));
          return (
            <label key={f} className={styles.editField}>
              <span>
                {FIELD_LABEL[f]}
                <em className={styles.bulkNow}> · {now(f)}</em>
              </span>
              {f === 'designation' ? (
                <Input value={draft[f] ?? ''} onChange={(e) => set(f, e.target.value)} placeholder="Keep as it is" className="h-[32px]! text-125!" />
              ) : (
                <Select value={draft[f] ?? ''} onChange={(e) => set(f, e.target.value)} aria-label={`${FIELD_LABEL[f]} for the selected rows`}>
                  <option value="">Keep as it is</option>
                  {f === 'section' && <option value="__none">No section</option>}
                  <OptionList options={options} />
                </Select>
              )}
            </label>
          );
        })}
      </div>
    </Dialog>
  );
}

// ── One person's details, set on the page ──

function RowEditor({
  r,
  s,
  fields,
  isStudents,
  edited,
  busy,
  onSave,
  onCancel,
  onReset,
  included,
  onInclude,
}: {
  r: Row;
  s: Structure | undefined;
  fields: string[];
  isStudents: boolean;
  edited: boolean;
  busy: boolean;
  onSave: (changes: Values) => void;
  onCancel: () => void;
  onReset: () => void;
  /** Ready rows: whether they're being added (null = not ready yet). */
  included: boolean | null;
  onInclude: (on: boolean) => void;
}) {
  const [draft, setDraft] = useState<Values>(() => Object.fromEntries(fields.map((f) => [f, valueOf(r, f)])));
  const set = (f: string, v: string) =>
    setDraft((d) => {
      const next = { ...d, [f]: v };
      // A department brings its degree; a new degree or department clears a section that no longer fits.
      if (f === 'department' && v) {
        const dept = s?.departments.find((x) => x.code === v && (!next.degree || s.degrees.find((g) => g.id === x.degreeId)?.shortName === next.degree)) ?? s?.departments.find((x) => x.code === v);
        const deg = s?.degrees.find((g) => g.id === dept?.degreeId);
        if (deg) next.degree = deg.shortName;
      }
      if (f === 'degree' && next.department && !fillOptions(s, 'department', next).some((o) => o.value === next.department)) next.department = '';
      if ((f === 'degree' || f === 'department' || f === 'admissionYear') && next.section && !fillOptions(s, 'section', next).some((o) => o.value === next.section)) next.section = '';
      return next;
    });
  const changes = Object.fromEntries(fields.filter((f) => (draft[f] ?? '') !== valueOf(r, f)).map((f) => [f, draft[f] ?? '']));
  const count = Object.keys(changes).length;
  return (
    <div className={styles.editor}>
      <span className={styles.editHead}>
        <b>{r.name || `Row ${r.row}`}</b> — for this person only{r.state === 'fix' && r.notes.length ? <span className={styles.editIssue}> · {r.notes.join(' · ')}</span> : null}
      </span>
      <div className={styles.editFields}>
        {fields.map((f) => {
          const options = fillOptions(s, f, draft);
          const v = draft[f] ?? '';
          const missing = !v && isStudents && f !== 'section';
          return (
            <label key={f} className={styles.editField}>
              <span>{FIELD_LABEL[f]}</span>
              {f === 'designation' ? (
                <Input value={v} onChange={(e) => set(f, e.target.value)} placeholder="Assistant Professor" className="h-[30px]! text-125!" />
              ) : (
                <Select
                  value={options.some((o) => o.value === v) || !v ? v : `__raw`}
                  onChange={(e) => set(f, e.target.value === '__raw' ? v : e.target.value)}
                  invalid={missing}
                  aria-label={`${FIELD_LABEL[f]} for ${r.name}`}
                >
                  <option value="">{f === 'section' ? 'No section' : `Pick ${FIELD_LABEL[f]!.toLowerCase()}`}</option>
                  {v && !options.some((o) => o.value === v) && <option value="__raw">{v} (from the file)</option>}
                  <OptionList options={options} />
                </Select>
              )}
            </label>
          );
        })}
      </div>
      <div className={styles.editActions}>
        <Button size="sm" variant="primary" disabled={!count || busy} onClick={() => onSave(changes)} className={cx(count > 0 && 'save-due')}>
          {count ? `Save ${fmt.plural(count, 'change', 'changes')}` : 'No changes'}
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
        {edited && (
          <button type="button" className={styles.linkButton} onClick={onReset}>
            Use the file’s values again
          </button>
        )}
        {included !== null && (
          <button type="button" className={cx(styles.linkButton, included && styles.linkMuted)} onClick={() => onInclude(!included)}>
            {included ? 'Leave this person out' : 'Add this person back'}
          </button>
        )}
      </div>
    </div>
  );
}

/** A typed value for everyone (designation): Set applies it, Clear removes it. */
function TextFill({ value, onSet, placeholder, disabled }: { value: string; onSet: (v: string) => void; placeholder: string; disabled?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <span className={styles.textFill}>
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="h-[30px]! text-125!"
        onKeyDown={(e) => e.key === 'Enter' && text.trim() && onSet(text.trim())}
      />
      <Button size="sm" disabled={disabled || !text.trim() || text.trim() === value} onClick={() => onSet(text.trim())}>
        Set
      </Button>
      {value && (
        <button type="button" className={styles.linkButton} onClick={() => onSet('')}>
          Clear
        </button>
      )}
    </span>
  );
}

// ── Pieces ──

function Step({
  id,
  no,
  title,
  hint,
  state,
  stateText,
  closed,
  onToggle,
  flash,
  children,
}: {
  id: StepId;
  no: number;
  title: string;
  hint: string;
  state: 'done' | 'todo' | 'bad' | 'wait' | 'optional';
  stateText: string;
  closed: boolean;
  onToggle: () => void;
  flash: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={`step-${id}`}
      className={cx(styles.section, !closed && styles.sectionOpen, state === 'wait' && styles.sectionWait, flash && styles.flash)}
      aria-labelledby={`step-${id}-title`}
      style={{ animationDelay: `${(no - 1) * 50}ms` }}
    >
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionHeading}>
          <button type="button" id={`step-${id}-title`} aria-expanded={!closed} aria-controls={`step-${id}-body`} onClick={onToggle} className={styles.sectionToggle}>
            <span className={cx(styles.sectionNo, state === 'done' && styles.sectionNoDone, state === 'bad' && styles.sectionNoBad, state === 'wait' && styles.sectionNoWait)}>
              {state === 'done' && closed ? <Icon name="check" size={13} strokeWidth={2.4} /> : no}
            </span>
            <span className={styles.sectionTitle}>
              <span className={styles.sectionName}>{title}</span>
              <span className={styles.sectionHint}>{hint}</span>
            </span>
            <span className={cx(styles.state, state === 'done' && styles.stateDone, state === 'todo' && styles.stateTodo, state === 'bad' && styles.stateBad)}>{stateText}</span>
            <Icon name="chevDown" size={15} className={cx(styles.chev, !closed && styles.chevOpen)} />
          </button>
        </h2>
      </div>
      {!closed && (
        <div id={`step-${id}-body`} className={styles.sectionBody}>
          {children}
        </div>
      )}
    </section>
  );
}

function Group({ title, meta, right, children }: { title: string; meta?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.group}>
      {(title || right) && (
        <div className={styles.groupHead}>
          <div className={styles.groupTitle}>
            {title && <h3>{title}</h3>}
            {meta && <span>{meta}</span>}
          </div>
          {right && <div className={styles.groupRight}>{right}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

function FileBadge({ kind }: { kind: 'xlsx' | 'pdf' | 'csv' }) {
  return <span className={cx(styles.badge, kind === 'xlsx' ? styles.badgeXlsx : kind === 'pdf' ? styles.badgePdf : styles.badgeCsv)}>{kind === 'xlsx' ? 'XLSX' : kind.toUpperCase()}</span>;
}

function Stage({ label, state }: { label: string; state: 'done' | 'now' | 'todo' }) {
  return (
    <li className={cx(styles.stage, state === 'done' && styles.stageDone, state === 'now' && styles.stageNow)}>
      <span className={styles.stageDot}>{state === 'done' ? <Icon name="check" size={10} strokeWidth={3} /> : state === 'now' ? <Spinner size={14} /> : null}</span>
      {label}
    </li>
  );
}

/** The file being read: its name, a bar, and the three stages ticking off. */
function Reading({ file, phase }: { file: { name: string; size: number }; phase: Phase }) {
  const at = phase === 'reading' ? 0 : phase === 'matching' ? 1 : 2;
  const kind = typeOf(file.name);
  const stages = [kind === 'pdf' ? 'Reading the PDF’s table' : 'Reading the file', 'Matching the columns', 'Checking every row'];
  return (
    <div className={styles.loader} aria-live="polite" aria-busy="true">
      <div className={styles.loaderTop}>
        <FileBadge kind={kind} />
        <span className={styles.loaderName}>
          <b>{file.name}</b>
          <span>
            {kb(file.size)} · {stages[at]}…
          </span>
        </span>
      </div>
      <div className={styles.bar}>
        <span className={styles.barFill} style={{ width: `${[28, 60, 88][at]}%` }} />
      </div>
      <ol className={styles.stages}>
        {stages.map((s, i) => (
          <Stage key={s} label={s} state={i < at ? 'done' : i === at ? 'now' : 'todo'} />
        ))}
      </ol>
    </div>
  );
}

function NoteRow({ on, onChange, title, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; title: string; hint: string; disabled?: boolean }) {
  return (
    <div
      className={styles.note}
      onClick={(e) => {
        if (disabled || (e.target as HTMLElement).closest('button')) return;
        onChange(!on);
      }}
    >
      <Toggle checked={on} onChange={onChange} label={title} disabled={disabled} />
      <span className={styles.noteText}>
        <span className={styles.noteTitle}>{title}</span>
        <span className={styles.noteHint}>{hint}</span>
      </span>
    </div>
  );
}

function SumFigure({ label, value, bad }: { label: string; value: number | null; bad?: boolean }) {
  return (
    <div className={styles.sumFigure}>
      <span className={styles.sumLabel}>{label}</span>
      <span className={cx(styles.sumValue, value == null && styles.sumValueMuted, bad && !!value && styles.sumValueBad)}>{value == null ? '–' : fmt.int(value)}</span>
    </div>
  );
}

function DoneStep({ label, what, next }: { label: string; what: ReactNode; next?: boolean }) {
  return (
    <li className={styles.doneStep}>
      {!next && <span aria-hidden="true" className={styles.doneLine} />}
      <span className={cx(styles.doneNo, next && styles.doneNoNext)}>{next ? <Icon name="chevRight" size={13} strokeWidth={2.4} /> : <Icon name="check" size={12} strokeWidth={2.6} />}</span>
      <span className={styles.doneText}>
        <span className={styles.doneName}>
          {label}
          {next && <em>Next</em>}
        </span>
        <span className={styles.doneWhat}>{what}</span>
      </span>
    </li>
  );
}
