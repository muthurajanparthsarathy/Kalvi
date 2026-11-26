'use client';

/**
 * Add / edit a drive on one compact page (requirements §7–8): Drive details · Eligibility · Selection rounds.
 * A sticky side panel counts who matches the criteria right now (with the shortfall against a target), lists
 * what is still required — each item jumps to its field — and holds the save action. Saving evaluates the
 * approved pool; the server re-checks everything. Edit drive shows the same form in a side panel on the drive's page.
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, ComboSelect, CreatedStamp, Field, Input, MultiSelect, Popover, Segmented, Select, Skeleton, Textarea, useToast } from '@/components/ui';
import type { InputProps } from '@/components/ui/Input';
import { CompanyDrawer, CompanyLogo } from '@/components/placement/companies/CompanyDrawer';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { newUid, type Catalog } from '@/lib/placementHub';
import { emptyDrive, type DriveDetail, type DriveForm as Form, type Options, type Preview, type Range, type Test, lpaOk, packageForm, packageOf, packageText } from '@/lib/placementDrives';
import { metricLabel, metricShort, PLATFORM_METRICS, platformOf } from '@/lib/coding';
import type { CompanyOption } from '@/lib/placementCompanies';
import { useCan } from '@/lib/session';
import { useCountUp } from '@/lib/useCountUp';
import styles from './DriveForm.module.css';

type Saved = { drive: DriveDetail; result: { evaluated: number; eligible: number; flagged: number }; criteriaChanged?: boolean };
type PreviewState = { status: 'loading' | 'ready' | 'error'; data: Preview | null };

const SECTION_IDS = ['drive-details', 'drive-eligibility', 'drive-rounds'] as const;
/** Same limit as the server: rounds are numbered 1–20. */
const MAX_ROUNDS = 20;
const sizeOf = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Where an error lives on the page — failed saves and checklist items scroll there. */
const anchorOf = (path: string) =>
  path === 'basic.companyId'
    ? 'drive-company'
    : path === 'basic.driveMode' || path === 'basic.driveType'
      ? 'drive-mode'
      : path === 'basic.location'
        ? 'drive-location'
        : path.startsWith('basic.held')
          ? 'drive-dates'
          : path === 'basic.jd'
            ? 'drive-jd'
            : path.startsWith('basic.ctc')
              ? 'drive-package'
              : path.startsWith('basic')
              ? 'drive-details'
              : path === 'criteria.degreeIds'
                ? 'drive-degrees'
                : path === 'targetCount'
                  ? 'drive-target'
                  : path.startsWith('criteria')
                    ? 'drive-eligibility'
                    : 'drive-rounds';

/** Picking degrees drops departments and batches that belong to other degrees. */
const pruneToDegrees = (cr: Form['criteria'], degreeIds: string[], o: Options): Form['criteria'] => {
  if (!degreeIds.length) return { ...cr, degreeIds };
  const under = (degreeId: string | undefined) => !!degreeId && degreeIds.includes(degreeId);
  return {
    ...cr,
    degreeIds,
    departmentIds: cr.departmentIds.filter((id) => under(o.departments.find((x) => x.id === id)?.degreeId)),
    batchIds: cr.batchIds.filter((id) => under(o.batches.find((x) => x.id === id)?.degreeId)),
  };
};

/** The number after the highest round, or the first free one when that would pass the limit. */
const nextRoundNo = (rounds: Array<{ no: number }>) => {
  const next = Math.max(0, ...rounds.map((x) => x.no || 0)) + 1;
  if (next <= MAX_ROUNDS) return next;
  const used = new Set(rounds.map((x) => x.no));
  return Array.from({ length: MAX_ROUNDS }, (_, i) => i + 1).find((n) => !used.has(n)) ?? MAX_ROUNDS;
};

/** What must be in place before the drive can be saved. `whenFailing` items only show while they fail. */
type SectionId = (typeof SECTION_IDS)[number];
const CHECKS: Array<{ label: string; match: (key: string) => boolean; anchor: string; section: SectionId; whenFailing?: boolean }> = [
  { label: 'Company', match: (k) => k === 'basic.companyId', anchor: 'drive-company', section: 'drive-details' },
  { label: 'Mode and type', match: (k) => k === 'basic.driveMode' || k === 'basic.driveType', anchor: 'drive-mode', section: 'drive-details' },
  { label: 'Location', match: (k) => k === 'basic.location', anchor: 'drive-location', section: 'drive-details' },
  { label: 'Drive dates', match: (k) => k.startsWith('basic.held'), anchor: 'drive-dates', section: 'drive-details' },
  { label: 'Package', match: (k) => k.startsWith('basic.ctc'), anchor: 'drive-package', section: 'drive-details', whenFailing: true },
  { label: 'Job description', match: (k) => k === 'basic.jd', anchor: 'drive-jd', section: 'drive-details' },
  { label: 'Eligible degree', match: (k) => k === 'criteria.degreeIds', anchor: 'drive-degrees', section: 'drive-eligibility' },
  { label: 'Criteria values', match: (k) => k.startsWith('criteria.') && k !== 'criteria.degreeIds', anchor: 'drive-eligibility', section: 'drive-eligibility', whenFailing: true },
  { label: 'Selection rounds', match: (k) => k.startsWith('rounds'), anchor: 'drive-rounds', section: 'drive-rounds' },
];

/**
 * `lockCompany`: the drive is being added from a company (Companies → Add drive) — its company is fixed.
 * `panel`: it's in Edit drive's side panel: one narrow column with `startStep`'s section open, and `onPreview` is told what
 * the unsaved criteria would do, for the list beside it (null once they match what's saved). `onSaving` says when a save
 * is running, so the panel stays open until it's done. Started on Eligibility (Edit eligibility), the panel holds that
 * section alone and saves only that.
 */
export function DriveForm({ initial, startStep = 1, defaultCompanyId, lockCompany, panel, onPreview, onSaving, onSaved, onCancel }: { initial?: DriveDetail; startStep?: number; defaultCompanyId?: string; lockCompany?: boolean; panel?: boolean; onPreview?: (p: Preview | null) => void; onSaving?: (busy: boolean) => void; onSaved: (r: Saved) => void; onCancel: () => void }) {
  const toast = useToast();
  const eligibilityOnly = !!panel && !!initial && startStep === 2;
  const cat = useQuery({ queryKey: ['placement', 'catalog'], queryFn: () => api.get<Catalog>('/placement/catalog'), staleTime: Infinity });
  const opt = useQuery({ queryKey: ['placement', 'options'], queryFn: () => api.get<Options>('/placement/options'), staleTime: 60_000 });
  // Every drive belongs to a company from Placement → Companies.
  const companies = useQuery({ queryKey: ['placement', 'companies', 'options'], queryFn: () => api.get<CompanyOption[]>('/placement/companies/options'), staleTime: 30_000 });
  // Settings → Dynamic fields → Job roles.
  const roles = useQuery({ queryKey: ['fields', 'options', 'job_role'], queryFn: () => api.get<{ items: string[] }>('/fields/options', { kind: 'job_role' }), staleTime: 30_000 });
  // Settings → Dynamic fields → Skills, and each job role's skill set (Placement → Skill gap → Skills by job role).
  const skillNames = useQuery({ queryKey: ['fields', 'options', 'skill'], queryFn: () => api.get<{ items: string[] }>('/fields/options', { kind: 'skill' }), staleTime: 30_000 });
  const roleSkills = useQuery({ queryKey: ['placement', 'skills', 'roles'], queryFn: () => api.get<{ items: Array<{ role: string; skills: string[] }> }>('/placement/skills/roles'), staleTime: 30_000 });
  const qc = useQueryClient();
  const can = useCan();
  const [newCompany, setNewCompany] = useState(false);
  const [f, setF] = useState<Form>(() =>
    initial
      ? {
          basic: { companyId: initial.companyId ?? '', company: initial.company, roles: initial.roles?.length ? [...initial.roles] : initial.role ? [initial.role] : [], skills: [...(initial.skills ?? [])], driveMode: initial.mode ?? '', driveType: initial.type ?? '', location: initial.location ?? '', heldFrom: initial.heldFrom, heldUntil: initial.heldUntil, about: initial.about, ...packageForm(initial) },
          criteria: initial.criteria,
          rounds: initial.rounds.map((r) => ({ no: r.no, name: r.name, description: r.description, duration: r.duration })),
          targetCount: initial.targetCount ? String(initial.targetCount) : '',
        }
      : { ...emptyDrive(), basic: { ...emptyDrive().basic, companyId: defaultCompanyId ?? '' } },
  );
  const [jd, setJd] = useState<File | null>(null);
  // A job role added brings its skills (Skills by job role); skills already there stay, and removing a role leaves them.
  const pickRoles = (next: string[]) =>
    set((d) => {
      const added = next.filter((r) => !d.basic.roles.some((x) => x.toLowerCase() === r.toLowerCase()));
      const bring = added.flatMap((r) => roleSkills.data?.items.find((x) => x.role.toLowerCase() === r.toLowerCase())?.skills ?? []);
      d.basic.roles = next;
      d.basic.skills = [...d.basic.skills, ...bring.filter((s, i) => !d.basic.skills.some((x) => x.toLowerCase() === s.toLowerCase()) && bring.findIndex((y) => y.toLowerCase() === s.toLowerCase()) === i)];
    });
  // Sections are all open by default (in the panel, only the one it opened on); each one collapses to a one-line summary.
  const [closed, setClosed] = useState<Set<string>>(() => new Set(panel ? SECTION_IDS.filter((_, i) => i !== Math.min(startStep, 3) - 1) : []));
  const toggle = (id: string) => setClosed((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const c = cat.data;
  const o = opt.data;
  const set = (fn: (d: Form) => void) =>
    setF((cur) => {
      const n = structuredClone(cur);
      fn(n);
      return n;
    });

  // ── Client checks (the server re-checks everything) ──
  const local = useMemo(() => {
    const e: Record<string, string> = {};
    const b = f.basic;
    if (!b.companyId) e['basic.companyId'] = 'Choose the company';
    if (!b.driveMode) e['basic.driveMode'] = 'Choose the drive mode';
    if (!b.driveType) e['basic.driveType'] = 'Choose the drive type';
    if (b.location.trim().length < 2) e['basic.location'] = 'Add the drive location';
    if (!b.heldFrom) e['basic.heldFrom'] = 'Choose the start date';
    if (!b.heldUntil) e['basic.heldUntil'] = 'Choose the end date';
    else if (b.heldFrom && b.heldUntil < b.heldFrom) e['basic.heldUntil'] = 'Held until is on or after held from';
    // Package (optional): one figure, or both ends of a range with the upper end not below the lower.
    const lpaMsg = 'Enter the package in LPA, for example 4 or 4.5';
    if (!lpaOk(b.ctcMin)) e['basic.ctcMin'] = lpaMsg;
    if (b.ctcKind === 'range') {
      if (!lpaOk(b.ctcMax)) e['basic.ctcMax'] = lpaMsg;
      else if (b.ctcMin.trim() && !b.ctcMax.trim()) e['basic.ctcMax'] = 'Add the upper end of the range, for example 4 to 6 LPA';
      else if (!b.ctcMin.trim() && b.ctcMax.trim()) e['basic.ctcMin'] = 'Add the lower end of the range, for example 4 to 6 LPA';
      else if (lpaOk(b.ctcMin) && b.ctcMin.trim() && Number(b.ctcMax) < Number(b.ctcMin)) e['basic.ctcMax'] = 'The upper end is the same as or above the lower end';
    }
    if (!jd && !initial?.hasJd) e['basic.jd'] = 'Upload the job description PDF';
    const cr = f.criteria;
    if (!cr.degreeIds.length) e['criteria.degreeIds'] = 'Choose at least one eligible degree';
    for (const k of ['sslc', 'hsslc', 'diplomaCgpa', 'overallCgpa'] as const) {
      const r = cr[k];
      if (!r.op) continue;
      const op = c?.rangeOps.find((x) => x.value === r.op);
      if (op?.start && r.start === '') e[`criteria.${k}.start`] = 'Enter the start value';
      if (op?.end && r.end === '') e[`criteria.${k}.end`] = 'Enter the end value';
      if (r.op === 'between' && r.start !== '' && r.end !== '' && Number(r.end) < Number(r.start)) e[`criteria.${k}.end`] = 'End is below start';
    }
    cr.tests.forEach((t, i) => {
      if (!t.name.trim()) e[`criteria.tests.${i}.name`] = 'Add the test name';
      if (t.score === '' || Number.isNaN(Number(t.score))) e[`criteria.tests.${i}.score`] = 'Add the required score';
    });
    const seen = new Set<number>();
    f.rounds.forEach((r, i) => {
      if (!r.no || r.no < 1) e[`rounds.${i}.no`] = 'Round number starts at 1';
      else if (r.no > MAX_ROUNDS) e[`rounds.${i}.no`] = `Round numbers go up to ${MAX_ROUNDS}`;
      else if (seen.has(r.no)) e[`rounds.${i}.no`] = `Round ${r.no} is used twice`;
      seen.add(r.no);
      if (!r.name.trim()) e[`rounds.${i}.name`] = 'Add the round name';
      if (!r.description.trim()) e[`rounds.${i}.description`] = 'Add a short description';
      if (!r.duration.trim()) e[`rounds.${i}.duration`] = 'Add the duration';
    });
    if (!f.rounds.length) e.rounds = 'Add at least one round';
    else if (f.rounds.length > MAX_ROUNDS) e.rounds = `Up to ${MAX_ROUNDS} rounds`;
    return e;
  }, [f, jd, initial?.hasJd, c]);
  const err = (path: string) => (tried ? (errors[path] ?? local[path]) : errors[path]);

  // ── Who matches right now (debounced as the criteria change) ──
  const [preview, setPreview] = useState<PreviewState>({ status: 'loading', data: null });
  useEffect(() => {
    const edited = !!initial && JSON.stringify(f.criteria) !== JSON.stringify(initial.criteria);
    if (!edited) onPreview?.(null);
    setPreview((p) => ({ ...p, status: 'loading' }));
    // A slow answer to older criteria must not replace a newer one.
    let latest = true;
    const t = setTimeout(() => {
      api
        .post<Preview>('/placement/drives/preview', { criteria: f.criteria, targetCount: f.targetCount ? Number(f.targetCount) : null, driveId: initial?.id })
        .then((data) => {
          if (!latest) return;
          setPreview({ status: 'ready', data });
          if (edited) onPreview?.(data);
        })
        .catch(() => latest && setPreview((p) => ({ status: 'error', data: p.data })));
    }, 450);
    return () => {
      latest = false;
      clearTimeout(t);
    };
  }, [f.criteria, f.targetCount, initial, onPreview]);

  // Jump to a field: open its section if collapsed, scroll it into view, glow once, focus the first problem in it (else its first control).
  const jump = (anchor: string) => {
    const el = document.getElementById(anchor);
    if (!el) return;
    const section = el.closest('section[id]')?.id;
    if (section && closed.has(section)) {
      setClosed((cur) => { const n = new Set(cur); n.delete(section); return n; });
      window.setTimeout(() => reveal(el), 40);
    } else reveal(el);
  };
  const reveal = (el: HTMLElement) => {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const flash = styles.flash!;
    el.classList.remove(flash);
    void el.offsetWidth;
    el.classList.add(flash);
    window.setTimeout(() => el.classList.remove(flash), 1500);
    window.setTimeout(() => {
      const target = el.querySelector<HTMLElement>('[aria-invalid="true"]') ?? el.querySelector<HTMLElement>('input:not([type="file"]):not(:disabled), select, textarea, button');
      target?.focus({ preventScroll: true });
    }, 380);
  };

  const save = useMutation({
    mutationFn: () => {
      if (eligibilityOnly) return api.put<Saved>(`/placement/drives/${initial!.id}/eligibility`, { criteria: f.criteria, targetCount: f.targetCount ? Number(f.targetCount) : null });
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ ...f, basic: { ...f.basic, ...packageOf(f.basic) }, targetCount: f.targetCount ? Number(f.targetCount) : null }));
      if (jd) fd.append('jd', jd);
      return initial ? api.put<Saved>(`/placement/drives/${initial.id}`, fd) : api.upload<Saved>('/placement/drives', fd);
    },
    onSuccess: onSaved,
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        setErrors(fe);
        const first = Object.keys(fe)[0];
        if (first) jump(anchorOf(first));
        toast({ message: Object.values(fe)[0] ?? e.message, tone: 'error' });
      } else toast({ message: e.message, tone: 'error' });
    },
  });
  useEffect(() => onSaving?.(save.isPending), [save.isPending, onSaving]);
  const submit = () => {
    setTried(true);
    // Edit eligibility saves its own part, so only that part has to be complete.
    const first = Object.keys(local).find((k) => !eligibilityOnly || k.startsWith('criteria'));
    if (first) {
      jump(anchorOf(first));
      toast({ message: local[first]!, tone: 'error' });
      return;
    }
    save.mutate();
  };

  // Added from a company: take its name, and its "About" while the drive's is still empty (as picking it would).
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || initial || !defaultCompanyId || !companies.data) return;
    prefilled.current = true;
    const x = companies.data.find((v) => v.id === defaultCompanyId);
    if (x) set((d) => void ((d.basic.company = x.name), !d.basic.about.trim() && (d.basic.about = x.about)));
    // `set` only updates the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies.data, defaultCompanyId, initial]);

  // "Edit eligibility" opens the page at the eligibility section.
  const ready = !!(c && o && companies.data);
  const opened = useRef(false);
  useEffect(() => {
    if (!ready || opened.current) return;
    opened.current = true;
    if (startStep > 1) window.setTimeout(() => document.getElementById(SECTION_IDS[Math.min(startStep, 3) - 1]!)?.scrollIntoView({ block: 'start' }), 60);
  }, [ready, startStep]);

  if (!c || !o || !companies.data) return <FormSkeleton panel={panel} />;
  const b = f.basic;
  const company = companies.data.find((x) => x.id === b.companyId) ?? null;
  // Added from a company: that company, fixed (an unknown id falls back to the picker).
  const locked = !!lockCompany && !initial && !!company && company.id === defaultCompanyId;
  // Picking a company fills the drive's "About" from the company when it's still empty.
  const pickCompany = (x: CompanyOption | null) =>
    set((d) => {
      d.basic.companyId = x?.id ?? '';
      d.basic.company = x?.name ?? '';
      if (x && !d.basic.about.trim()) d.basic.about = x.about;
    });
  const cr = f.criteria;
  const degreeName = (id: string) => o.degrees.find((x) => x.id === id)?.shortName ?? '';
  const batches = o.batches.filter((x) => x.status !== 'GRADUATED' || cr.batchIds.includes(x.id)).filter((x) => !cr.degreeIds.length || cr.degreeIds.includes(x.degreeId));
  const depts = o.departments.filter((x) => !cr.degreeIds.length || cr.degreeIds.includes(x.degreeId));
  const days = b.heldFrom && b.heldUntil && b.heldUntil >= b.heldFrom ? Math.round((Date.parse(b.heldUntil) - Date.parse(b.heldFrom)) / 864e5) + 1 : 0;
  const failing = Object.keys(local);
  const checks = CHECKS.filter((x) => !x.whenFailing || failing.some(x.match)).map((x) => ({ ...x, done: !failing.some(x.match) }));
  const doneCount = checks.filter((x) => x.done).length;
  const pickJd = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf') return toast({ message: 'Job description: PDF only', tone: 'error' });
    if (file.size > c.jd.maxMB * 1024 * 1024) return toast({ message: `Job description: ${c.jd.label}`, tone: 'error' });
    setJd(file);
  };
  const saveLabel = initial ? 'Save changes' : 'Create drive';
  const missingIn = (id: SectionId) => checks.filter((x) => x.section === id && !x.done).length;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const listOr = (names: string[], one: string, many?: string) => (names.length <= 3 ? names.join(', ') : plural(names.length, one, many));
  const academic = (['sslc', 'hsslc', 'diplomaCgpa', 'overallCgpa'] as const).filter((k) => cr[k].op).length;
  // What a collapsed section shows instead of its fields.
  const summary: Record<SectionId, string> = {
    'drive-details':
      [company?.name, b.roles.join(', '), lpaOk(b.ctcMin) && lpaOk(b.ctcMax) && packageText(packageOf(b).ctcMin, packageOf(b).ctcMax), [b.driveMode, b.driveType].filter(Boolean).join(' · '), b.location, b.heldFrom && (b.heldUntil && b.heldUntil !== b.heldFrom ? `${fmt.day(b.heldFrom)} – ${fmt.date(b.heldUntil)}` : fmt.date(b.heldFrom)), (jd || initial?.hasJd) && 'JD added']
        .filter(Boolean)
        .join(' · ') || 'Nothing filled in yet',
    'drive-eligibility': [
      cr.degreeIds.length ? cr.degreeIds.map(degreeName).join(', ') : 'No degree chosen',
      cr.departmentIds.length ? listOr(cr.departmentIds.map((id) => o.departments.find((x) => x.id === id)?.code ?? ''), 'department') : 'All departments',
      cr.batchIds.length ? listOr(cr.batchIds.map((id) => o.batches.find((x) => x.id === id)?.label ?? ''), 'batch', 'batches') : 'All batches',
      academic ? plural(academic, 'academic criterion', 'academic criteria') : null,
      cr.arrears.notConcerned ? null : 'Arrear rules',
      cr.tests.length ? plural(cr.tests.length, 'test') : null,
    ]
      .filter(Boolean)
      .join(' · '),
    'drive-rounds': `${plural(f.rounds.length, 'round')}${f.rounds.some((r) => r.name.trim()) ? ` — ${f.rounds.map((r) => r.name.trim() || 'Untitled').join(', ')}` : ''}`,
  };
  const head = (id: SectionId, no: number, title: string, hint: string, children?: ReactNode) => (
    <SectionHead id={id} no={no} title={title} hint={hint} summary={summary[id]} missing={missingIn(id)} open={!closed.has(id)} onToggle={() => toggle(id)}>{children}</SectionHead>
  );
  const allClosed = SECTION_IDS.every((id) => closed.has(id));
  const sectionsDone = SECTION_IDS.filter((id) => !missingIn(id)).length;

  return (
    <div className={cx(styles.layout, panel && styles.inPanel)}>
      {panel && <LiveStrip state={preview} target={f.targetCount} setTarget={(v) => set((d) => void (d.targetCount = v))} />}
      <div className={styles.formPane} inert={panel && save.isPending}>
      <div className={cx(styles.form, eligibilityOnly && styles.formOnly)}>
        {!eligibilityOnly && <div className={styles.formTools}>
          <span>{sectionsDone} of {SECTION_IDS.length} sections complete</span>
          {initial ? <CreatedStamp entity={{ type: 'placement_drive', id: initial.id }} className="ml-auto mr-3" /> : <CreatedStamp live className="ml-auto mr-3" />}
          <button type="button" onClick={() => setClosed(allClosed ? new Set() : new Set(SECTION_IDS))}>
            <Icon name="chevUpDown" size={13} />
            {allClosed ? 'Expand all' : 'Collapse all'}
          </button>
        </div>}

        {/* 1 · Drive details */}
        {!eligibilityOnly && <section id="drive-details" className={cx(styles.section, closed.has('drive-details') && styles.sectionClosed)}>
          {head('drive-details', 1, 'Drive details', 'Company, roles, where and when — and the job description students will read.')}
          <div id="drive-details-body" className={styles.sectionBody} hidden={closed.has('drive-details')}>
          <div className={styles.grid2}>
            <div id="drive-company" className={styles.full}>
              <Field
                label={
                  <span className={styles.labelRow}>
                    <span>Company<span className="text-danger"> *</span></span>
                    {company && <Link href={`/placement/companies/${company.id}`} className={styles.labelLink}>View company</Link>}
                  </span>
                }
                error={err('basic.companyId')}
              >
                {(id) =>
                  locked && company ? (
                    <div id={id} className={cx(styles.companyTrigger, styles.companyLocked)} title="This drive is being added for this company">
                      <CompanyLogo name={company.name} url={company.logoUrl} size={32} className="rounded-8!" />
                      <span className={styles.companyText}>
                        <b>{company.name}</b>
                        <span>{[company.industries.join(', '), company.city, company.contactName].filter(Boolean).join(' · ') || 'No details yet'}</span>
                      </span>
                      <span className={styles.lockedNote}><Icon name="lock" size={12} />Adding a drive for this company</span>
                    </div>
                  ) : (
                    <CompanyPicker id={id} companies={companies.data} value={b.companyId} onPick={pickCompany} onNew={can('placement.companies.create') ? () => setNewCompany(true) : undefined} invalid={!!err('basic.companyId')} />
                  )
                }
              </Field>
              {!companies.data.length && <span className="mt-1.5 block text-12 text-warn-ink">No companies yet — add the company first, then its drive.</span>}
            </div>
            <Field label="Job roles" optional>
              {(id) => <ComboSelect id={id} multiple noun="job role" options={roles.data?.items ?? []} value={b.roles} onChange={pickRoles} placeholder="Select one or more job roles" />}
            </Field>
            <Field label="Skills needed" optional help={b.roles.length ? 'Filled from the job roles’ skills (Placement → Skill gap) — add or remove any' : 'Pick the job roles first to fill these, or add skills yourself'}>
              {(id) => <ComboSelect id={id} multiple noun="skill" options={skillNames.data?.items ?? []} value={b.skills} onChange={(x) => set((d) => void (d.basic.skills = x))} placeholder="Skills students need for this drive" />}
            </Field>
            <div id="drive-location">
              <Field label="Location" required error={err('basic.location')}>
                {(id, describedBy, invalid) => <IconInput icon="pin" id={id} value={b.location} onChange={(e) => set((d) => void (d.basic.location = e.target.value))} placeholder="Main auditorium, or the company office" aria-describedby={describedBy} invalid={invalid} />}
              </Field>
            </div>
            {/* Package: one figure (4 LPA) or a range (4 – 6 LPA); optional — blank reads "Not disclosed". */}
            <div id="drive-package" className={styles.full}>
              <Field label="Package (LPA)" optional error={err('basic.ctcMin') ?? err('basic.ctcMax')}>
                {(id, describedBy) => (
                  <div className={styles.package}>
                    <Segmented<'fixed' | 'range'>
                      label="Package"
                      value={b.ctcKind}
                      onChange={(v) => set((d) => void (d.basic.ctcKind = v))}
                      options={[
                        { value: 'fixed', label: 'Fixed' },
                        { value: 'range', label: 'Range' },
                      ]}
                    />
                    <Input id={id} inputMode="decimal" maxLength={6} value={b.ctcMin} onChange={(e) => set((d) => void (d.basic.ctcMin = e.target.value.trim()))} placeholder={b.ctcKind === 'range' ? 'From, e.g. 4' : 'e.g. 4.5'} aria-label={b.ctcKind === 'range' ? 'Package from (LPA)' : 'Package (LPA)'} aria-describedby={describedBy} invalid={!!err('basic.ctcMin')} className={styles.lpaInput} />
                    {b.ctcKind === 'range' && (
                      <>
                        <span className={styles.lpaWord}>to</span>
                        <Input inputMode="decimal" maxLength={6} value={b.ctcMax} onChange={(e) => set((d) => void (d.basic.ctcMax = e.target.value.trim()))} placeholder="e.g. 6" aria-label="Package up to (LPA)" invalid={!!err('basic.ctcMax')} className={styles.lpaInput} />
                      </>
                    )}
                    <span className={styles.lpaWord}>LPA</span>
                    {/* As you type: what students will see, or what's wrong with it. */}
                    {local['basic.ctcMin'] || local['basic.ctcMax'] ? (
                      <span className={cx(styles.lpaNote, styles.lpaNoteBad)} role="status">{local['basic.ctcMin'] ?? local['basic.ctcMax']}</span>
                    ) : (
                      <span className={styles.lpaNote}>{b.ctcMin.trim() ? `Students see ${packageText(packageOf(b).ctcMin, packageOf(b).ctcMax)}` : 'Leave blank if the company hasn’t shared it'}</span>
                    )}
                  </div>
                )}
              </Field>
            </div>
            <div id="drive-mode" className={cx(styles.full, styles.grid2)}>
              <Field label="Drive mode" required error={err('basic.driveMode')}>
                {() => <Segmented label="Drive mode" value={b.driveMode || null} onChange={(v) => set((d) => void (d.basic.driveMode = v))} options={c.driveModes.map((m) => ({ value: m, label: m }))} />}
              </Field>
              <Field label="Drive type" required error={err('basic.driveType')}>
                {() => <Segmented label="Drive type" value={b.driveType || null} onChange={(v) => set((d) => void (d.basic.driveType = v))} options={c.driveTypes.map((m) => ({ value: m, label: m }))} />}
              </Field>
            </div>
            <div id="drive-dates" className={cx(styles.full, styles.dates)}>
              <Field label="Held from" required error={err('basic.heldFrom')}>
                {(id, describedBy, invalid) => <Input id={id} type="date" value={b.heldFrom} onChange={(e) => set((d) => void (d.basic.heldFrom = e.target.value))} aria-describedby={describedBy} invalid={invalid} />}
              </Field>
              <span className={styles.datesArrow} aria-hidden="true"><Icon name="nav" size={15} /></span>
              <Field
                label={
                  <span className={styles.labelRow}>
                    <span>Held until<span className="text-danger"> *</span></span>
                    {days > 0 && <span key={days} className={styles.daysChip}>{days === 1 ? 'One-day drive' : `${days}-day drive`}</span>}
                  </span>
                }
                error={err('basic.heldUntil')}
              >
                {(id, describedBy, invalid) => <Input id={id} type="date" value={b.heldUntil} min={b.heldFrom || undefined} onChange={(e) => set((d) => void (d.basic.heldUntil = e.target.value))} aria-describedby={describedBy} invalid={invalid} />}
              </Field>
            </div>
            <div id="drive-jd" className={styles.full}>
              <JdDrop file={jd} existing={initial?.hasJd ? initial.jdName : null} rule={c.jd} onPick={pickJd} onClear={() => setJd(null)} error={err('basic.jd')} />
            </div>
            <Field label="About the company / drive" optional className={styles.full}>
              {(id) => <Textarea id={id} value={b.about} onChange={(e) => set((d) => void (d.basic.about = e.target.value))} placeholder="What the company does, the team hiring and anything students should know." maxLength={3000} className="min-h-[84px] resize-y" />}
            </Field>
          </div>
          </div>
        </section>}

        {/* 2 · Eligibility */}
        <section id="drive-eligibility" className={cx(styles.section, closed.has('drive-eligibility') && styles.sectionClosed)}>
          {!eligibilityOnly && head('drive-eligibility', 2, 'Eligibility', 'Who can apply. Choices inside one list mean any of them; different criteria must all be met.')}
          <div id="drive-eligibility-body" className={styles.sectionBody} hidden={closed.has('drive-eligibility')}>
          <div className={styles.grid3}>
            <div id="drive-degrees">
              <Field label="Eligible degree" required error={err('criteria.degreeIds')}>
                {(id, _, invalid) => (
                  <MultiSelect
                    id={id}
                    size="lg"
                    label="Eligible degree"
                    allLabel="Select degrees"
                    options={o.degrees.map((x) => ({ value: x.id, label: x.shortName, hint: x.name }))}
                    value={cr.degreeIds}
                    onChange={(v) => set((d) => void (d.criteria = pruneToDegrees(d.criteria, v, o)))}
                    searchable
                    invalid={invalid}
                  />
                )}
              </Field>
            </div>
            <Field label="Department" error={err('criteria.departmentIds')}>
              {(id, _, invalid) => (
                <MultiSelect
                  id={id}
                  size="lg"
                  label="Department"
                  allLabel="All departments"
                  options={depts.map((x) => ({ value: x.id, label: x.name, hint: degreeName(x.degreeId) }))}
                  value={cr.departmentIds}
                  onChange={(v) => set((d) => void (d.criteria.departmentIds = v))}
                  searchable
                  invalid={invalid}
                  panelWidth={300}
                  empty="Choose a degree first"
                />
              )}
            </Field>
            <Field label="Batch" error={err('criteria.batchIds')}>
              {(id, _, invalid) => (
                <MultiSelect
                  id={id}
                  size="lg"
                  label="Batch"
                  allLabel="All batches"
                  options={batches.map((x) => ({ value: x.id, label: x.label, hint: `${degreeName(x.degreeId)}${x.status === 'GRADUATED' ? ' · passed out' : ''}` }))}
                  value={cr.batchIds}
                  onChange={(v) => set((d) => void (d.criteria.batchIds = v))}
                  searchable
                  invalid={invalid}
                  panelWidth={280}
                  empty="Choose a degree first"
                />
              )}
            </Field>
          </div>
          <p className={styles.note}>No department or batch chosen means every department or batch of the chosen degrees.</p>

          <div className={styles.sub}><h3>Academic criteria</h3><span>Leave “No criterion” to skip one. Missing marks show as “Unable to assess”, never as passed.</span></div>
          <div className={styles.crit} role="table" aria-label="Academic criteria">
            <div className={cx(styles.critRow, styles.critHead)} role="row">
              <span role="columnheader">Criterion</span>
              <span role="columnheader">Condition</span>
              <span role="columnheader">From</span>
              <span role="columnheader">To</span>
            </div>
            <CritRow label="SSLC" unit="%" max={100} r={cr.sslc} ops={c.rangeOps} set={(r) => set((d) => void (d.criteria.sslc = r))} err={err} path="criteria.sslc" />
            <CritRow label="HSSLC" unit="%" max={100} r={cr.hsslc} ops={c.rangeOps} set={(r) => set((d) => void (d.criteria.hsslc = r))} err={err} path="criteria.hsslc" />
            <CritRow label="Diploma CGPA" max={c.gpaScale} r={cr.diplomaCgpa} ops={c.rangeOps} set={(r) => set((d) => void (d.criteria.diplomaCgpa = r))} err={err} path="criteria.diplomaCgpa" />
            <CritRow label="Overall CGPA" max={c.gpaScale} r={cr.overallCgpa} ops={c.rangeOps} set={(r) => set((d) => void (d.criteria.overallCgpa = r))} err={err} path="criteria.overallCgpa" />
          </div>

          <div className={styles.sub}><h3>Arrears</h3></div>
          <div className={styles.arrears}>
            <Segmented<'any' | 'rules'>
              label="Arrears"
              value={cr.arrears.notConcerned ? 'any' : 'rules'}
              onChange={(v) => set((d) => void (d.criteria.arrears.notConcerned = v === 'any'))}
              options={[
                { value: 'any', label: 'Not concerned about arrears' },
                { value: 'rules', label: 'Set arrear rules' },
              ]}
            />
            {!cr.arrears.notConcerned && (
              <div className={styles.arrearsRules}>
                <YN label="Consider students with arrears" v={cr.arrears.consider} on={(v) => set((d) => void (d.criteria.arrears.consider = v))} />
                {cr.arrears.consider ? (
                  <>
                    <YN label="Count current-semester arrears" v={cr.arrears.currentSem === 'Yes'} on={(v) => set((d) => void (d.criteria.arrears.currentSem = v ? 'Yes' : 'No'))} />
                    <YN label="Count arrear history" v={cr.arrears.history === 'Yes'} on={(v) => set((d) => void (d.criteria.arrears.history = v ? 'Yes' : 'No'))} />
                    <Field label="Max standing arrears" error={err('criteria.arrears.maxArrears')}>
                      {(id) => <Input id={id} mono inputMode="numeric" value={cr.arrears.maxArrears} placeholder="No limit" onChange={(e) => set((d) => void (d.criteria.arrears.maxArrears = e.target.value.replace(/\D/g, '').slice(0, 2)))} className="h-8!" />}
                    </Field>
                  </>
                ) : (
                  <p className={cx(styles.note, 'col-span-3 self-center')}>Students with any arrear — current or cleared — won’t be eligible.</p>
                )}
              </div>
            )}
          </div>

          <div className={styles.sub}><h3>Assessment tests</h3><span>Optional — LeetCode, Codeforces, CodeChef, HackerRank, Codewars and GeeksforGeeks are read from the students’ public profiles; other tests are matched by name against the scores students entered.</span></div>
          <div className={styles.tests}>
            {cr.tests.map((t, i) => {
              const platform = platformOf(t.name);
              return (
              <div key={t.uid} className={styles.test}>
                <span className={cx(styles.testKind, t.kind === 'coding' && styles.testKindCode)}>{t.kind === 'coding' ? 'Coding' : 'Other test'}</span>
                {t.kind === 'coding' ? (
                  <div className="flex min-w-0 gap-2">
                    <Select
                      aria-label="Test platform"
                      value={t.name}
                      invalid={!!err(`criteria.tests.${i}.name`)}
                      className="min-w-0 flex-1"
                      onChange={(e) =>
                        set((d) => {
                          const x = d.criteria.tests[i]!;
                          x.name = e.target.value;
                          const p = platformOf(x.name);
                          // A coding platform's number comes from the profile — start with its usual one.
                          x.metric = p ? PLATFORM_METRICS[p][0] : '';
                        })
                      }
                    >
                      <option value="">Select platform</option>
                      {[...c.codingPlatforms, ...c.assessmentPlatforms].map((p) => <option key={p}>{p}</option>)}
                    </Select>
                    {platform && (
                      <Select aria-label={`Which ${t.name} number counts`} value={t.metric ?? ''} invalid={!!err(`criteria.tests.${i}.metric`)} className="min-w-0 flex-1" title="Read from the student’s public profile" onChange={(e) => set((d) => void (d.criteria.tests[i]!.metric = e.target.value as Test['metric']))}>
                        {!t.metric && <option value="">Score the student typed</option>}
                        {PLATFORM_METRICS[platform].map((m) => (
                          <option key={m} value={m}>
                            {metricLabel(platform, m)} (from profile)
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>
                ) : (
                  <Input aria-label="Test name" value={t.name} invalid={!!err(`criteria.tests.${i}.name`)} onChange={(e) => set((d) => void (d.criteria.tests[i]!.name = e.target.value))} placeholder="AMCAT" />
                )}
                <Select aria-label="Operator" value={t.op} onChange={(e) => set((d) => void (d.criteria.tests[i]!.op = e.target.value as typeof t.op))}>
                  {c.scoreOps.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </Select>
                <Input aria-label="Required score" mono inputMode="decimal" placeholder={platform && t.metric ? metricShort(platform, t.metric) : 'Score'} value={t.score} invalid={!!err(`criteria.tests.${i}.score`)} onChange={(e) => set((d) => void (d.criteria.tests[i]!.score = e.target.value))} />
                <button type="button" aria-label="Remove test" onClick={() => set((d) => void d.criteria.tests.splice(i, 1))} className={styles.iconButton}><Icon name="trash" size={14} /></button>
                {(err(`criteria.tests.${i}.name`) || err(`criteria.tests.${i}.score`) || err(`criteria.tests.${i}.metric`)) && <span className={styles.testErrors}>{[err(`criteria.tests.${i}.name`), err(`criteria.tests.${i}.metric`), err(`criteria.tests.${i}.score`)].filter(Boolean).join(' · ')}</span>}
              </div>
              );
            })}
            <div className={styles.addRow}>
              <Button size="sm" icon="plus" onClick={() => set((d) => void d.criteria.tests.push({ uid: newUid(), kind: 'coding', name: '', op: 'gte', score: '', metric: '' }))}>Coding platform test</Button>
              <Button size="sm" icon="plus" onClick={() => set((d) => void d.criteria.tests.push({ uid: newUid(), kind: 'other', name: '', op: 'gte', score: '', metric: '' }))}>Other test</Button>
            </div>
          </div>
          </div>
        </section>

        {/* 3 · Selection rounds */}
        {!eligibilityOnly && <section id="drive-rounds" className={cx(styles.section, closed.has('drive-rounds') && styles.sectionClosed)}>
          {head(
            'drive-rounds',
            3,
            'Selection rounds',
            'Every round in order. Dates and venues are scheduled later, from the drive workspace.',
            <Button size="sm" icon="plus" disabled={f.rounds.length >= MAX_ROUNDS} title={f.rounds.length >= MAX_ROUNDS ? `A drive has up to ${MAX_ROUNDS} rounds` : undefined} onClick={() => set((d) => void d.rounds.push({ no: nextRoundNo(d.rounds), name: '', description: '', duration: '' }))}>Add round</Button>,
          )}
          <div id="drive-rounds-body" className={styles.sectionBody} hidden={closed.has('drive-rounds')}>
          {err('rounds') && <p className={cx(styles.fieldError, 'mb-2')}>{err('rounds')}</p>}
          <ol className={styles.rounds}>
            {f.rounds.map((r, i) => {
              const problems = ['no', 'name', 'duration', 'description'].map((k) => err(`rounds.${i}.${k}`)).filter(Boolean);
              return (
                <li key={i} className={styles.round}>
                  <span className={cx(styles.roundBadge, err(`rounds.${i}.no`) && styles.roundBadgeInvalid)}>
                    <Input aria-label={`Round ${i + 1} number`} title="Round number" inputMode="numeric" value={r.no ? String(r.no) : ''} onChange={(e) => set((d) => void (d.rounds[i]!.no = Number(e.target.value.replace(/\D/g, '').slice(0, 2)) || 0))} />
                  </span>
                  <div className={styles.roundCard}>
                    <div className={styles.roundTop}>
                      <Input aria-label={`Round ${i + 1} name`} value={r.name} invalid={!!err(`rounds.${i}.name`)} onChange={(e) => set((d) => void (d.rounds[i]!.name = e.target.value))} placeholder="Round name — e.g. Online assessment" />
                      <IconInput icon="history" aria-label={`Round ${i + 1} duration`} value={r.duration} invalid={!!err(`rounds.${i}.duration`)} onChange={(e) => set((d) => void (d.rounds[i]!.duration = e.target.value))} placeholder="90 minutes" />
                    </div>
                    <Input aria-label={`Round ${i + 1} description`} value={r.description} invalid={!!err(`rounds.${i}.description`)} onChange={(e) => set((d) => void (d.rounds[i]!.description = e.target.value))} placeholder="What happens — e.g. aptitude, reasoning and two coding questions" />
                    {problems.length > 0 && <span className={styles.roundErrors}>{problems.join(' · ')}</span>}
                  </div>
                  <button type="button" aria-label={`Remove round ${i + 1}`} disabled={f.rounds.length === 1} onClick={() => set((d) => void d.rounds.splice(i, 1))} className={cx(styles.iconButton, styles.roundRemove)}><Icon name="trash" size={14} /></button>
                </li>
              );
            })}
          </ol>
          </div>
        </section>}
      </div>
      </div>

      {panel ? (
        <div className={styles.panelActions}>
          {save.isPending && <span className={styles.panelSaving} role="status">Saving… please wait</span>}
          <Button variant="ghost" disabled={save.isPending} onClick={onCancel}>Cancel</Button>
          <Button variant="primary" icon="check" loading={save.isPending} onClick={submit}>{saveLabel}</Button>
        </div>
      ) : (
        <>
      {/* Side panel (fixed — only the form scrolls): live eligibility, what's required, save */}
      <aside className={styles.rail} aria-label="Drive summary">
        <div className={styles.railBody}>
        <LivePanel state={preview} target={f.targetCount} setTarget={(v) => set((d) => void (d.targetCount = v))} editing={!!initial} />
        <section className={styles.panel} aria-label="Required">
          <div className={styles.checkHead}>Required to save<span>{doneCount} / {checks.length}</span></div>
          <div className={styles.progress} aria-hidden="true"><span style={{ width: `${(doneCount / checks.length) * 100}%` }} /></div>
          <ul className={styles.checks}>
            {checks.map((x) => (
              <li key={x.label}>
                <button type="button" onClick={() => jump(x.anchor)} title={`${x.label} — ${x.done ? 'done' : 'needed'} · go to it`} className={cx(styles.check, x.done ? styles.checkDone : tried && styles.checkBad)}>
                  <span className={styles.checkIcon} aria-hidden="true"><Icon name="check" size={10} strokeWidth={3} /></span>
                  <span className={styles.checkLabel}>{x.label}</span>
                  <span className="sr-only">{x.done ? ' — done' : ' — needed'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        </div>
        <div className={styles.actions}>
          <div className={styles.actionRow}>
            <Button variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button size="lg" variant="primary" icon={initial ? 'check' : 'plus'} loading={save.isPending} onClick={submit} className="flex-1">{saveLabel}</Button>
          </div>
          <p>{initial ? 'Changed criteria re-check the approved pool when you save.' : 'Saving checks the approved pool. Nobody is mailed yet: you choose who gets the mail in All candidates.'}</p>
        </div>
      </aside>

      {/* Narrow screens: the save action stays at hand. */}
      <div className={styles.mobileBar}>
        <span>{doneCount} of {checks.length} required done</span>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="primary" icon={initial ? 'check' : 'plus'} loading={save.isPending} onClick={submit}>{saveLabel}</Button>
      </div>
        </>
      )}

      <CompanyDrawer
        open={newCompany}
        onClose={() => setNewCompany(false)}
        onSaved={(r) => {
          void qc.invalidateQueries({ queryKey: ['placement', 'companies', 'options'] });
          pickCompany({ id: r.id, name: r.name, about: r.about, industry: r.industry, industries: r.industries, website: r.website, contactName: r.contactName, primaryEmail: r.primaryEmail, primaryPhone: r.primaryPhone, city: r.city, logoUrl: r.logoUrl, createdAt: r.createdAt });
        }}
      />
    </div>
  );
}

// ───────────────────────────── Pieces ─────────────────────────────

/** Number (a tick once the section is complete), title, then the hint while open or a one-line summary while collapsed. */
function SectionHead({ id, no, title, hint, summary, missing, open, onToggle, children }: { id: string; no: number; title: string; hint: string; summary: string; missing: number; open: boolean; onToggle: () => void; children?: ReactNode }) {
  const done = missing === 0;
  return (
    <div className={cx(styles.sectionHead, !open && styles.sectionHeadClosed)}>
      <h2 className={styles.sectionHeading}>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`${id}-body`} title={open ? 'Collapse this section' : 'Expand this section'} className={styles.sectionToggle}>
          <span className={cx(styles.sectionNo, done && styles.sectionNoDone)}>{done ? <Icon name="check" size={13} strokeWidth={2.6} /> : no}</span>
          <span className={styles.sectionTitle}>
            <span className={styles.sectionName}>{title}</span>
            <span className={styles.sectionHint} title={open ? undefined : summary}>{open ? hint : summary}</span>
          </span>
          {!open && <span className={cx(styles.sectionState, done ? styles.stateDone : styles.stateTodo)}>{done ? 'Complete' : `${missing} to fill`}</span>}
          <Icon name="chevDown" size={15} className={cx(styles.sectionChev, open && styles.sectionChevOpen)} />
        </button>
      </h2>
      {open && children}
    </div>
  );
}

function IconInput({ icon, className, ...rest }: InputProps & { icon: IconName }) {
  return (
    <div className="relative">
      <Icon name={icon} size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
      <Input {...rest} className={cx('pl-8', className)} />
    </div>
  );
}

const yearOf = (iso: string) => String(new Date(iso).getFullYear());

/** Company list with logos: search, created-year and industry filters (same as Placement → Companies); "New company" opens the company form. */
function CompanyPicker({ id, companies, value, onPick, onNew, invalid }: { id: string; companies: CompanyOption[]; value: string; onPick: (c: CompanyOption) => void; onNew?: () => void; invalid?: boolean }) {
  const [q, setQ] = useState('');
  const [years, setYears] = useState<string[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const selected = companies.find((x) => x.id === value) ?? null;
  const t = q.trim().toLowerCase();
  const shown = companies.filter(
    (x) =>
      (!t || [x.name, x.city, ...x.industries].some((v) => v?.toLowerCase().includes(t))) &&
      (!years.length || years.includes(yearOf(x.createdAt))) &&
      (!industries.length || x.industries.some((name) => industries.includes(name))),
  );
  const filtering = !!t || years.length > 0 || industries.length > 0;
  const clear = () => (setQ(''), setYears([]), setIndustries([]));
  const yearOptions = [...new Set(companies.map((x) => yearOf(x.createdAt)))].sort((a, b) => b.localeCompare(a)).map((y) => ({ value: y, label: y, count: companies.filter((x) => yearOf(x.createdAt) === y).length }));
  const industryOptions = [...new Set(companies.flatMap((x) => x.industries))].sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name, count: companies.filter((x) => x.industries.includes(name)).length }));
  return (
    <Popover
      label="Choose company"
      role="dialog"
      trigger={({ open, toggle, ref }) => (
        <button ref={ref} id={id} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => (clear(), toggle())} className={cx(styles.companyTrigger, open && styles.companyOpen, invalid && styles.invalid)}>
          {selected ? <CompanyLogo name={selected.name} url={selected.logoUrl} size={32} className="rounded-8!" /> : <span className={styles.emptyLogo}><Icon name="building" size={15} /></span>}
          <span className={styles.companyText}>
            {selected ? (
              <>
                <b>{selected.name}</b>
                <span>{[selected.industries.join(', '), selected.city, selected.contactName].filter(Boolean).join(' · ') || 'No details yet'}</span>
              </>
            ) : (
              <b className={styles.companyPlaceholder}>Select the company</b>
            )}
          </span>
          <Icon name="chevDown" size={15} className={cx('shrink-0 text-ink-4 transition-transform duration-200', open && 'rotate-180')} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className={styles.pickerSearch}>
            <label>
              <Icon name="search" size={13} />
              <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies…" aria-label="Search companies" />
              {q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className={styles.pickerClear}><Icon name="x" size={11} /></button>}
            </label>
            <div className={styles.pickerFilters} role="group" aria-label="Filter companies">
              <MultiSelect icon="calendar" label="Created year" allLabel="All years" options={yearOptions} value={years} onChange={setYears} panelWidth={220} />
              <MultiSelect icon="tag" label="Industry" allLabel="All industries" options={industryOptions} value={industries} onChange={setIndustries} searchable={industryOptions.length > 6} panelWidth={260} empty="No industries added to companies yet" />
            </div>
          </div>
          <div role="listbox" aria-label="Companies" className={styles.pickerList}>
            {shown.map((x) => (
              <button key={x.id} type="button" role="option" aria-selected={x.id === value} onClick={() => (onPick(x), close())} className={styles.pickerOption}>
                <CompanyLogo name={x.name} url={x.logoUrl} size={28} className="rounded-7!" />
                <span>
                  <b>{x.name}</b>
                  <small>{[x.industries.join(', '), x.city].filter(Boolean).join(' · ') || 'No details yet'}</small>
                </span>
                <small className={styles.pickerYear} title={`Added ${fmt.date(x.createdAt)}`}>{yearOf(x.createdAt)}</small>
                {x.id === value && <Icon name="check" size={14} className={styles.pickerCheck} />}
              </button>
            ))}
            {!shown.length && (
              <div className={styles.pickerEmpty}>
                {companies.length ? 'No companies match' : 'No companies yet'}
                {filtering && <button type="button" onClick={clear}>Clear filters</button>}
              </div>
            )}
          </div>
          <div className={styles.pickerFooter}>
            {onNew && <button type="button" onClick={() => (close(), onNew())}><Icon name="plus" size={13} />New company</button>}
            <span className={styles.pickerCount}>
              {filtering ? `${shown.length} of ${companies.length}` : `${companies.length}`} {companies.length === 1 ? 'company' : 'companies'}
              {filtering && <button type="button" onClick={clear}>Clear</button>}
            </span>
          </div>
        </>
      )}
    </Popover>
  );
}

function JdDrop({ file, existing, rule, onPick, onClear, error }: { file: File | null; existing: string | null; rule: Catalog['jd']; onPick: (f: File | undefined) => void; onClear: () => void; error?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const ready = !!(file || existing);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-125 font-medium text-[#2B2D31]">Job description (PDF)<span className="text-danger"> *</span></span>
      <div
        role="button"
        tabIndex={0}
        aria-label={file ? `Job description ${file.name} — click to replace` : 'Upload the job description PDF'}
        onClick={(e) => !(e.target as HTMLElement).closest('[data-jd-action]') && ref.current?.click()}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), ref.current?.click())}
        onDragOver={(e) => (e.preventDefault(), setDragging(true))}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => (e.preventDefault(), setDragging(false), onPick(e.dataTransfer.files[0]))}
        className={cx(styles.jd, ready && styles.jdReady, dragging && styles.jdDrag, error && styles.invalid)}
      >
        <span className={cx(styles.pdfTile, !ready && styles.jdEmptyTile)} aria-hidden="true">{ready ? 'PDF' : <Icon name="upload" size={16} />}</span>
        <span className={styles.jdText}>
          {dragging ? (
            <b>Drop the PDF to use it</b>
          ) : file ? (
            <>
              <b>{file.name}</b>
              <span>{sizeOf(file.size)} · ready to upload · click or drop to replace</span>
            </>
          ) : existing ? (
            <>
              <b>{existing}</b>
              <span>Current job description · click or drop a new PDF to replace it</span>
            </>
          ) : (
            <>
              <b>Drag & drop the job description</b>
              <span>or <u>browse files</u> · {rule.label}</span>
            </>
          )}
        </span>
        {file && (
          <button type="button" data-jd-action aria-label="Remove the chosen PDF" onClick={onClear} className={styles.jdRemove}><Icon name="x" size={13} /></button>
        )}
      </div>
      <input ref={ref} type="file" accept={rule.accept} className="hidden" onChange={(e) => (onPick(e.target.files?.[0]), (e.target.value = ''))} />
      {error && <span className={styles.fieldError}>{error}</span>}
    </div>
  );
}

/** One academic criterion: condition, then only the values that condition needs. */
function CritRow({ label, unit = '', max, r, ops, set, err, path }: { label: string; unit?: string; max: number; r: Range; ops: Catalog['rangeOps']; set: (r: Range) => void; err: (p: string) => string | undefined; path: string }) {
  const op = ops.find((x) => x.value === r.op);
  const problem = [err(`${path}.start`), err(`${path}.end`)].filter(Boolean).join(' · ');
  return (
    <div className={cx(styles.critRow, r.op && styles.critOn)} role="row">
      <span className={styles.critName} role="rowheader">
        {label}
        <small>{unit ? `percentage · 0–${max}${unit}` : `out of ${max}`}</small>
      </span>
      <Select aria-label={`${label} condition`} value={r.op} onChange={(e) => set({ ...r, op: e.target.value as Range['op'] })}>
        <option value="">No criterion</option>
        {ops.map((x) => (
          <option key={x.value} value={x.value}>
            {x.symbol}  {x.label}
          </option>
        ))}
      </Select>
      <Input aria-label={`${label} from`} mono inputMode="decimal" disabled={!op?.start} value={op?.start ? r.start : ''} placeholder={op?.start ? `0–${max}` : '—'} invalid={!!err(`${path}.start`)} onChange={(e) => set({ ...r, start: e.target.value })} />
      <Input aria-label={`${label} to`} mono inputMode="decimal" disabled={!op?.end} value={op?.end ? r.end : ''} placeholder={op?.end ? `0–${max}` : '—'} invalid={!!err(`${path}.end`)} onChange={(e) => set({ ...r, end: e.target.value })} />
      {problem && <span className={styles.critError}>{problem}</span>}
    </div>
  );
}

function YN({ label, v, on }: { label: string; v: boolean; on: (v: boolean) => void }) {
  return (
    <div className={styles.yn}>
      <span>{label}</span>
      <Segmented<'y' | 'n'> label={label} size="sm" value={v ? 'y' : 'n'} onChange={(x) => on(x === 'y')} options={[{ value: 'y', label: 'Yes' }, { value: 'n', label: 'No' }]} />
    </div>
  );
}

/** The target's shortfall, and what saving will change. */
function LiveNotes({ p, editing }: { p: Preview | null; editing: boolean }) {
  return (
    <>
      {p && p.target != null && (
        <p className={cx(styles.targetNote, p.shortfall > 0 ? styles.targetWarn : styles.targetOk)}>
          {p.shortfall > 0 ? `Only ${fmt.int(p.eligible)} match the target of ${fmt.int(p.target)} — ${fmt.int(p.shortfall)} short. The target never relaxes the criteria.` : `Target of ${fmt.int(p.target)} met — ${fmt.int(p.eligible)} match.`}
        </p>
      )}
      {p && editing && (p.newlyEligible > 0 || p.noLongerEligible > 0) && (
        <p className={cx(styles.targetNote, styles.targetOk)}>
          Saving {[p.newlyEligible > 0 && `adds ${fmt.int(p.newlyEligible)} newly eligible student${p.newlyEligible === 1 ? '' : 's'}`, p.noLongerEligible > 0 && `flags ${fmt.int(p.noLongerEligible)} who no longer match`].filter(Boolean).join(' and ')}.
        </p>
      )}
    </>
  );
}

const liveWord = (s: PreviewState) => (s.status === 'loading' ? 'Counting…' : s.status === 'error' ? 'Paused' : 'Live');

/** Who matches, in the side panel: one short block above the form, with the target. */
function LiveStrip({ state, target, setTarget }: { state: PreviewState; target: string; setTarget: (v: string) => void }) {
  const p = state.data;
  const parts = [
    { label: 'Eligible', value: p?.eligible, color: 'var(--color-ok)' },
    { label: 'Ineligible', value: p?.ineligible, color: 'var(--color-danger)' },
    { label: 'Unable to assess', value: p?.unable, color: 'var(--color-warn)' },
  ];
  return (
    <section className={styles.strip} aria-label="Who matches now" aria-live="polite">
      <div className={styles.stripHead}>
        Who matches now
        <span className={cx(styles.live, state.status !== 'ready' && styles.liveIdle)}>{liveWord(state)}</span>
      </div>
      <div className={styles.stripRow}>
        {parts.map((x) => (
          <span key={x.label} className={styles.breakRow}><i className={styles.dot} style={{ background: x.color }} />{x.label}<b>{x.value === undefined ? '—' : fmt.int(x.value)}</b></span>
        ))}
        <label id="drive-target" className={styles.stripTarget}>
          Target count
          <Input mono inputMode="numeric" value={target} placeholder="—" onChange={(e) => setTarget(e.target.value.replace(/\D/g, '').slice(0, 5))} aria-label="Target count" />
        </label>
      </div>
      {state.status === 'error' && <p className={styles.stripNote}>Finish the criteria values to update the count.</p>}
      <LiveNotes p={p} editing />
    </section>
  );
}

/** Live count of the approved pool against the criteria, plus the target and what saving will change. */
function LivePanel({ state, target, setTarget, editing }: { state: PreviewState; target: string; setTarget: (v: string) => void; editing: boolean }) {
  const p = state.data;
  const eligible = useCountUp(p?.eligible);
  const share = p && p.pool ? p.eligible / p.pool : 0;
  const R = 38;
  const C = 2 * Math.PI * R;
  const part = (n: number) => (p && p.pool ? `${(n / p.pool) * 100}%` : '0%');
  return (
    <section className={styles.panel} aria-label="Who matches now" aria-live="polite">
      <div className={styles.panelHead}>
        Who matches now
        <span className={cx(styles.live, state.status !== 'ready' && styles.liveIdle)}>{liveWord(state)}</span>
      </div>
      <div className={styles.liveBody}>
        <span className={styles.bigRing}>
          <svg viewBox="0 0 88 88" aria-hidden="true">
            <circle cx="44" cy="44" r={R} className={styles.bigRingTrack} />
            <circle cx="44" cy="44" r={R} className={styles.bigRingFill} strokeDasharray={`${share * C} ${C}`} />
          </svg>
          <span className={styles.bigRingText}>
            {p ? <b>{fmt.int(eligible)}</b> : <Skeleton w={30} h={20} />}
            <span>eligible</span>
          </span>
        </span>
        <div className={styles.breakdown}>
          <span className={styles.breakRow}><i className={styles.dot} style={{ background: 'var(--color-ink-5)' }} />Approved pool<b>{p ? fmt.int(p.pool) : '—'}</b></span>
          <span className={styles.breakRow}><i className={styles.dot} style={{ background: 'var(--color-ok)' }} />Eligible<b>{p ? fmt.int(p.eligible) : '—'}</b></span>
          <span className={styles.breakRow}><i className={styles.dot} style={{ background: 'var(--color-danger)' }} />Ineligible<b>{p ? fmt.int(p.ineligible) : '—'}</b></span>
          <span className={styles.breakRow}><i className={styles.dot} style={{ background: 'var(--color-warn)' }} />Unable to assess<b>{p ? fmt.int(p.unable) : '—'}</b></span>
        </div>
      </div>
      <div className={styles.stack} aria-hidden="true">
        <span style={{ width: part(p?.eligible ?? 0), background: 'var(--color-ok)' }} />
        <span style={{ width: part(p?.unable ?? 0), background: 'var(--color-warn)' }} />
        <span style={{ width: part(p?.ineligible ?? 0), background: 'rgb(180 35 24 / .55)' }} />
      </div>
      <label id="drive-target" className={styles.target}>
        Target count <span className="text-ink-4">· optional</span>
        <Input mono inputMode="numeric" value={target} placeholder="—" onChange={(e) => setTarget(e.target.value.replace(/\D/g, '').slice(0, 5))} aria-label="Target count" />
      </label>
      <LiveNotes p={p} editing={editing} />
      <p className={styles.panelNote}>{state.status === 'error' ? 'Finish the criteria values to update the count.' : 'Counts students whose registration and documents are approved.'}</p>
    </section>
  );
}

function FormSkeleton({ panel }: { panel?: boolean }) {
  return (
    <div className={cx(styles.layout, panel && styles.inPanel)} aria-busy="true" aria-label="Loading the drive form">
      <div className={styles.formPane}>
        <div className={styles.form}>
          <div className="flex flex-col gap-4 pt-2">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={i % 3 === 0 ? 18 : 36} w={i % 3 === 0 ? '30%' : '100%'} />)}
          </div>
        </div>
      </div>
      {!panel && (
        <aside className={styles.rail}>
          <div className={styles.railBody}><Skeleton h={260} className="rounded-14!" /></div>
        </aside>
      )}
    </div>
  );
}
