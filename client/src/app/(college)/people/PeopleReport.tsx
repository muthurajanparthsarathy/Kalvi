'use client';

/**
 * People → Reports. Pick students or staff; the same filters as the directory are always shown, in its order — Batch, Degree,
 * Department, Section, Roll number for students; Role, Degree, Department, Employee ID for staff — then Generate
 * report: only then are people fetched and the report shown, grouped by the "Group by" choice (last in the filter row:
 * department by default; degree, batch or section for students; degree, role or designation for staff — each group's
 * cells merged — or No grouping, one list). Group by applies at once; filters changed afterwards wait for the next
 * Generate. Preview opens the print
 * preview, which prints and exports PDF / Excel with the chosen columns and layout.
 */
import { useQuery } from '@tanstack/react-query';
import { facetCounts, narrow, optionsFrom } from '@/components/reports/facets';
import { useEffect, useMemo, useState } from 'react';
import { Avatar, Button, ErrorState, MultiSelect, Select, Skeleton, Status, type MultiGroup, type MultiOption } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import styles from '@/components/reports/report.module.css';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { STATUS_META, type PeoplePage, type PersonRow } from '@/lib/people';
import { useMe, useTerm } from '@/lib/session';
import { isCurrentSection, type Structure } from '@/lib/structure';

type Who = 'students' | 'staff';
/** Batches are ids; sections are sectionKey()s (one section across its semester rows); codes are roll numbers / employee IDs. */
type Filters = { who: Who; batch: string[]; degree: string[]; department: string[]; section: string[]; code: string[]; role: string[] };
type Group = { key: string; label: string; name: string; badge: string; people: PersonRow[] };
type Term = ReturnType<typeof useTerm>;
type GroupBy = 'department' | 'degree' | 'batch' | 'section' | 'role' | 'designation' | 'none';
/** What a report can be grouped by, in order; "none" = one plain list (user, 2026-10-12). */
const GROUP_BY: Record<Who, GroupBy[]> = { students: ['department', 'degree', 'batch', 'section', 'none'], staff: ['department', 'degree', 'role', 'designation', 'none'] };
/** "Group" column title and nouns for a grouping. */
function groupWords(by: GroupBy, t: Term): { title: string; one: string; many: string } {
  if (by === 'none') return { title: '', one: 'group', many: 'groups' };
  if (by === 'role') return { title: 'Role', one: 'role', many: 'roles' };
  if (by === 'designation') return { title: 'Designation', one: 'designation', many: 'designations' };
  const key = `label.${by}`;
  return { title: t(key), one: t(key, { lower: true }), many: t(key, { plural: true, lower: true }) };
}
/** Up to three initials for a badge: "Assistant Professor" → "AP". */
const initialsOf = (v: string) => v.split(/[\s.]+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).join('').slice(0, 3) || '—';

const PAGE_SIZES = [25, 50, 100];
const BATCH_GROUPS: MultiGroup[] = [
  { key: 'current', label: 'Current batches', empty: 'No current batches' },
  { key: 'passed', label: 'Passed out batches', empty: 'No passed-out batches yet' },
];
const empty = (who: Who): Filters => ({ who, batch: [], degree: [], department: [], section: [], code: [], role: [] });
const csv = (v: string[]) => (v.length ? v.join(',') : undefined);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const sectionKey = (x: { departmentId: string; batchId: string; name: string }) => `${x.departmentId}|${x.batchId}|${x.name}`;
/** Two account states, as in the directory: Active = not switched off. */
const isActive = (p: PersonRow) => p.status !== 'DISABLED';
/** "All degrees" · "B.E." · "B.E., M.E." · "B.E., M.E. +2". */
function summary(values: string[], all: string, labelOf: (v: string) => string = (v) => v) {
  if (!values.length) return all;
  const names = values.map(labelOf);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
}

/**
 * Columns a people report can carry; the group's cells (department by default) merge down its people. Without
 * grouping there's no group column, and the column choices are remembered apart (so hiding it there never hides
 * it in the grouped reports).
 */
function peopleSpec(who: Who, t: Term, by: GroupBy = 'department'): ReportSpec {
  const students = who === 'students';
  const g = groupWords(by, t);
  const grouped = by !== 'none';
  const fields: ReportSpec['fields'] = [
    { key: 'sno', label: 'S.No', section: 'Person', level: 'line', num: true, on: true },
    { key: 'department', label: g.title, section: 'Group', level: 'group', on: true },
    { key: 'name', label: 'Name', section: 'Person', level: 'line', on: true },
    { key: 'code', label: students ? 'Roll no.' : 'Employee ID', section: 'Person', level: 'line', on: true },
    ...(students
      ? [
          { key: 'degree', label: t('label.degree'), section: 'Academic', level: 'line' as const },
          { key: 'batch', label: t('label.batch'), section: 'Academic', level: 'line' as const, on: true },
          { key: 'section', label: t('label.section'), section: 'Academic', level: 'line' as const, on: true },
        ]
      : [
          { key: 'role', label: 'Role', section: 'Work', level: 'line' as const, on: true },
          { key: 'designation', label: 'Designation', section: 'Work', level: 'line' as const },
        ]),
    { key: 'email', label: 'Email', section: 'Contact', level: 'line', on: true },
    { key: 'mobile', label: 'Mobile', section: 'Contact', level: 'line', on: true },
    { key: 'status', label: 'Status', section: 'Account', level: 'line', on: true },
    { key: 'lastActive', label: 'Last active', section: 'Account', level: 'line' },
  ];
  return {
    id: grouped ? `people.${who}` : `people.${who}.list`,
    filename: students ? 'student-report' : 'staff-report',
    groupNoun: [g.one, g.many],
    empty: 'No one matches these filters.',
    nameKey: grouped ? 'department' : undefined,
    statusKey: 'status',
    fields: grouped ? fields : fields.filter((x) => x.level !== 'group'),
    layout: { title: students ? `${t('label.student')} report` : 'Staff report', signatory: 'Principal' },
    lineNoun: students ? [t('label.student', { lower: true }), t('label.student', { plural: true, lower: true })] : ['staff member', 'staff'],
  };
}

/** Everyone matching the filters, across the list endpoint's 200-row pages. `sectionIds` are the picked sections' rows. */
async function everyone(f: Filters, sectionIds: string[] = []) {
  const query = (page: number) =>
    api.get<PeoplePage>('/people', { group: f.who, batchIds: csv(f.batch), degreeIds: csv(f.degree), departmentIds: csv(f.department), sectionIds: f.section.length ? csv(sectionIds) ?? 'none' : undefined, codes: csv(f.code), roles: csv(f.role), sort: 'roll', dir: 'asc', page, pageSize: 200 });
  const first = await query(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => query(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}

export function PeopleReport({ initialWho, structure, roles }: { initialWho: Who; structure?: Structure; roles: Array<{ key: string; name: string; student: boolean }> }) {
  const t = useTerm();
  const { data: me } = useMe();
  const s = structure;
  // Draft filters (`f`) only take effect when the report is generated (`applied`).
  const [f, setF] = useState<Filters>(() => empty(initialWho));
  const [applied, setApplied] = useState<Filters | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);
  const sectionIdsOf = (keys: string[]) => (s?.sections ?? []).filter((x) => keys.includes(sectionKey(x))).map((x) => x.id);
  const people = useQuery({ queryKey: ['people', 'report', applied], queryFn: () => everyone(applied!, sectionIdsOf(applied!.section)), enabled: applied !== null, staleTime: 30_000 });
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupBy>('department');
  useEffect(() => setPage(1), [applied, pageSize, groupBy]);
  const set = <K extends keyof Filters>(key: K) => (v: Filters[K]) => setF((cur) => ({ ...cur, [key]: v }));
  const generate = () => {
    if (applied && JSON.stringify(applied) === JSON.stringify(f)) void people.refetch();
    setApplied(f);
    setGeneratedAt(new Date());
  };
  const a = applied ?? f;
  const students = a.who === 'students';
  const draftStudents = f.who === 'students';
  // The report on screen groups by the choice when it fits who it's on (department otherwise).
  const by: GroupBy = GROUP_BY[a.who].includes(groupBy) ? groupBy : 'department';
  const words = useMemo(() => groupWords(by, t), [by, t]);
  const spec = useMemo(() => peopleSpec(a.who, t, by), [a.who, t, by]);

  // ── Options (from the institution's structure), less what doesn't go with the other filters ──
  // Everyone in this group loads with the tab, so each filter lists only related values, counted.
  const everybody = useQuery({ queryKey: ['people', 'report', 'all', f.who], queryFn: () => everyone(empty(f.who)), staleTime: 60_000 });
  const keyOfSection = useMemo(() => new Map((s?.sections ?? []).map((x) => [x.id, sectionKey(x)])), [s]);
  const facets = useMemo(
    () =>
      everybody.data
        ? facetCounts(
            everybody.data,
            {
              batch: (p) => p.batchId,
              degree: (p) => p.degreeId,
              department: (p) => p.departmentId,
              section: (p) => (p.sectionId ? keyOfSection.get(p.sectionId) : null),
              code: (p) => p.code,
              role: (p) => p.roleKeys,
            },
            { batch: f.batch, degree: f.degree, department: f.department, section: f.section, code: f.code, role: f.role },
          )
        : undefined,
    [everybody.data, f, keyOfSection],
  );
  const degreeName = (id: string) => s?.degrees.find((d) => d.id === id)?.shortName ?? '…';
  const deptCode = (id: string) => s?.departments.find((d) => d.id === id)?.code ?? '…';
  const batchLabel = (id: string) => s?.batches.find((b) => b.id === id)?.label ?? '…';
  const under = (degreeId: string) => !f.degree.length || f.degree.includes(degreeId);
  const batchOptions = narrow(
    (s?.batches ?? [])
      .filter((b) => under(b.degreeId))
      .sort((x, y) => y.admissionYear - x.admissionYear || degreeName(x.degreeId).localeCompare(degreeName(y.degreeId)))
      .map((b) => ({ value: b.id, label: b.label, hint: degreeName(b.degreeId), group: b.status === 'GRADUATED' ? 'passed' : 'current' })),
    facets?.batch,
    f.batch,
  );
  const degreeOptions = narrow((s?.degrees ?? []).map((d) => ({ value: d.id, label: d.shortName, hint: d.name })), facets?.degree, f.degree);
  const departmentOptions = narrow((s?.departments ?? []).filter((d) => under(d.degreeId)).map((d) => ({ value: d.id, label: d.code, hint: `${degreeName(d.degreeId)} · ${d.name}` })), facets?.department, f.department);
  const sectionOptions = useMemo<MultiOption[]>(() => {
    if (!s) return [];
    const seen = new Map<string, MultiOption & { order: number }>();
    for (const x of s.sections) {
      const b = s.batches.find((y) => y.id === x.batchId);
      if (!b || !isCurrentSection(s, x)) continue;
      const key = sectionKey(x);
      if (!seen.has(key)) seen.set(key, { value: key, label: `${t('label.section')} ${x.name}`, hint: [s.departments.find((d) => d.id === x.departmentId)?.code, b.label].filter(Boolean).join(' · '), order: b.admissionYear });
    }
    const all = [...seen.values()].sort((x, y) => y.order - x.order || (x.hint ?? '').localeCompare(y.hint ?? '') || x.label.localeCompare(y.label)).map(({ order: _order, ...o }) => o);
    return narrow(all, facets?.section, f.section);
  }, [s, t, facets, f.section]);
  const nameOfCode = useMemo(() => new Map((everybody.data ?? []).filter((p) => p.code).map((p) => [p.code!, `${p.name}${p.department ? ` · ${p.department.code}` : ''}`])), [everybody.data]);
  const codeOptions = optionsFrom(facets?.code, (v) => v, (v) => nameOfCode.get(v));
  const roleChoices = roles.filter((r) => r.student === draftStudents);
  const roleOptions: MultiOption[] = narrow(roleChoices.map((r) => ({ value: r.key, label: r.name })), facets?.role, f.role);
  const roleLabel = (v: string) => roles.find((r) => r.key === v)?.name ?? v.replace(/_/g, ' ');
  const sectionLabel = (k: string) => sectionOptions.find((o) => o.value === k)?.label ?? t('label.section');
  const pickWho = (who: string) => {
    setF((cur) => ({ ...empty(who as Who), degree: cur.degree, department: cur.department }));
    setGroupBy((cur) => (GROUP_BY[who as Who].includes(cur) ? cur : 'department'));
  };
  // Narrowing a filter drops the values below it that no longer belong (degree → departments, batches, sections).
  const pickDegrees = (v: string[]) =>
    setF((cur) => ({
      ...cur,
      degree: v,
      department: v.length ? cur.department.filter((id) => v.includes(s?.departments.find((d) => d.id === id)?.degreeId ?? '')) : cur.department,
      batch: v.length ? cur.batch.filter((id) => v.includes(s?.batches.find((b) => b.id === id)?.degreeId ?? '')) : cur.batch,
      section: v.length ? [] : cur.section,
    }));

  // ── Groups (by the Group by choice) ──
  const groups = useMemo<Group[]>(() => {
    const degreeAt = (id?: string | null) => {
      const i = (s?.degrees ?? []).findIndex((d) => d.id === id);
      return i < 0 ? 999 : i;
    };
    const yearOf = (id?: string | null) => s?.batches.find((b) => b.id === id)?.admissionYear ?? 9999;
    const none = (what: string) => `No ${what}`;
    const groupOf = (p: PersonRow): Omit<Group, 'people'> & { order: Array<string | number> } => {
      const dept = p.department;
      switch (by) {
        case 'none':
          return { key: 'all', label: '', name: '', badge: '', order: [] };
        case 'degree':
          return p.degreeId || p.degree
            ? { key: p.degreeId ?? p.degree!, label: p.degree ?? '—', name: s?.degrees.find((d) => d.id === p.degreeId)?.name ?? '', badge: p.degree ?? '—', order: [degreeAt(p.degreeId)] }
            : { key: '—', label: none(words.one), name: '', badge: '—', order: [] };
        case 'batch':
          return p.batchId || p.batch
            ? { key: p.batchId ?? `${p.degree}|${p.batch}`, label: [p.degree, p.batch].filter(Boolean).join(' · '), name: '', badge: p.batch ? `${p.batch.slice(2, 4)}–${p.batch.slice(-2)}` : '—', order: [yearOf(p.batchId), degreeAt(p.degreeId)] }
            : { key: '—', label: none(words.one), name: '', badge: '—', order: [] };
        case 'section':
          return {
            key: [p.degreeId ?? p.degree, dept?.code, p.batchId ?? p.batch, p.section ?? '—'].join('|'),
            label: [dept?.code, p.section ? `${t('label.section')} ${p.section}` : none(words.one)].filter(Boolean).join(' · '),
            name: [p.degree, p.batch].filter(Boolean).join(' · '),
            badge: p.section ? p.section.slice(0, 2).toUpperCase() : '—',
            order: [degreeAt(p.degreeId), dept?.code ?? '~', yearOf(p.batchId), p.section ?? '~~'],
          };
        case 'role': {
          // Someone with several roles is listed under the first.
          const r = p.roles[0];
          return r ? { key: r, label: r, name: '', badge: initialsOf(r), order: [r] } : { key: '—', label: none(words.one), name: '', badge: '—', order: [] };
        }
        case 'designation':
          return p.designation ? { key: p.designation.toLowerCase(), label: p.designation, name: '', badge: initialsOf(p.designation), order: [p.designation] } : { key: '—', label: none(words.one), name: '', badge: '—', order: [] };
        default:
          return dept
            ? { key: `${p.degree ?? ''}|${dept.code}`, label: [p.degree, dept.code].filter(Boolean).join(' · '), name: dept.name ?? '', badge: dept.code, order: [degreeAt(p.degreeId), dept.code] }
            : { key: '—', label: none(words.one), name: '', badge: '—', order: [] };
      }
    };
    const map = new Map<string, Group & { order: Array<string | number> }>();
    for (const p of people.data ?? []) {
      const g = groupOf(p);
      const cur = map.get(g.key) ?? { ...g, people: [] };
      cur.people.push(p);
      map.set(g.key, cur);
    }
    const byCode = (x: PersonRow, y: PersonRow) => (x.code ?? x.name).localeCompare(y.code ?? y.name, undefined, { numeric: true });
    const cmp = (x: Array<string | number>, y: Array<string | number>) => {
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const u = x[i] ?? '';
        const v = y[i] ?? '';
        const d = typeof u === 'number' && typeof v === 'number' ? u - v : String(u).localeCompare(String(v), undefined, { numeric: true });
        if (d) return d;
      }
      return 0;
    };
    // Groups in their natural order (degree order, batch years, section letters…); "No …" last.
    return [...map.values()]
      .sort((x, y) => (x.key === '—' ? 1 : y.key === '—' ? -1 : cmp(x.order, y.order) || x.label.localeCompare(y.label)))
      .map(({ order: _order, ...g }) => ({ ...g, people: g.people.sort(byCode) }));
  }, [people.data, t, by, s, words.one]);
  const total = groups.reduce((n, g) => n + g.people.length, 0);
  const all = groups.flatMap((g) => g.people);
  const tally = { active: all.filter(isActive).length, inactive: all.filter((p) => !isActive(p)).length };
  const noun = students ? [t('label.student', { lower: true }), t('label.student', { plural: true, lower: true })] : ['staff member', 'staff'];
  const grouped = by !== 'none';

  // Rows on this page; a department that runs across pages repeats its cell with "contd.".
  const flat = groups.flatMap((g, gi) => g.people.map((p, i) => ({ gi, i, p })));
  const pages = Math.max(1, Math.ceil(flat.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const chunks: Array<{ gi: number; contd: boolean; rows: typeof flat }> = [];
  for (const row of flat.slice(first, first + pageSize)) {
    const last = chunks[chunks.length - 1];
    if (last && last.gi === row.gi) last.rows.push(row);
    else chunks.push({ gi: row.gi, contd: row.i > 0, rows: [row] });
  }

  // What the generated report covers — the printed Filters line lists only the filters actually applied.
  const chips = [
    { text: students ? t('label.student', { plural: true }) : 'Staff', on: true },
    ...(students ? [] : [{ text: summary(a.role, '', roleLabel), on: a.role.length > 0 }]),
    ...(students ? [{ text: summary(a.batch, '', batchLabel), on: a.batch.length > 0 }] : []),
    { text: summary(a.degree, '', degreeName), on: a.degree.length > 0 },
    { text: summary(a.department, '', deptCode), on: a.department.length > 0 },
    ...(students ? [{ text: summary(a.section, '', sectionLabel), on: a.section.length > 0 }] : []),
    { text: `${students ? 'Roll no.' : 'Employee ID'}: ${summary(a.code, '')}`, on: a.code.length > 0 },
  ];
  const activeFilters = [f.batch, f.degree, f.department, f.section, f.code, f.role].filter((v) => v.length > 0).length;
  const changed = applied !== null && JSON.stringify(f) !== JSON.stringify(applied);
  const ready = applied !== null && !people.isLoading;

  // What the preview and the exports print.
  const data = useMemo<ReportData>(() => {
    const college = me?.college;
    let n = 0;
    return {
      title: spec.layout.title,
      filters: chips.filter((c) => c.on).map((c) => c.text).join(' · '),
      counts: grouped ? `${plural(total, noun[0]!, noun[1]!)} · ${plural(groups.length, words.one, words.many)}` : plural(total, noun[0]!, noun[1]!),
      generated: fmt.dayTime(generatedAt ?? new Date()),
      college: {
        name: college?.name ?? 'Kalvi',
        initials: college?.initials ?? 'K',
        brandColor: college?.brandColor ?? '#17181b',
        code: college?.code ?? '',
        meta: ['Office of the Principal', college?.academicYear && `AY ${college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: [
        [students ? t('label.student', { plural: true }) : 'Staff', total],
        ...(grouped ? [[words.many.charAt(0).toUpperCase() + words.many.slice(1), groups.length] as [string, number]] : []),
        ['Active', tally.active],
        ['Inactive', tally.inactive],
      ],
      groups: groups.map((g) => ({
        key: g.key,
        head: (grouped ? { department: g.name ? `${g.label} — ${g.name}` : g.label } : {}) as Record<string, string>,
        lines: g.people.map((p) => ({
          sno: ++n,
          name: p.name,
          code: p.code,
          degree: p.degree,
          batch: p.batch,
          section: p.section,
          role: p.roles.join(', ') || null,
          designation: p.designation,
          email: p.email,
          mobile: p.mobile,
          status: isActive(p) ? 'Active' : 'Inactive',
          _status: isActive(p) ? 'ACTIVE' : 'DISABLED',
          lastActive: p.lastActiveAt ? fmt.date(p.lastActiveAt) : null,
        })),
      })),
    };
    // chips derive from `applied`; groups and tallies from the fetched people.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, me, applied, generatedAt, spec, words, grouped]);

  return (
    <section className={styles.card} aria-label="People report">
      {/* Who the report is on at the left, Preview / Generate on the right; every filter always shown below, in the directory's order, Group by last (user, 2026-10-12). */}
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Report on">
          <ToolbarSelect icon="user" label="Report on" value={f.who} onChange={pickWho} active className={styles.filterNarrow}>
            <option value="students">{t('label.student', { plural: true })}</option>
            <option value="staff">Staff</option>
          </ToolbarSelect>
          {/* Up here, so the filter row below holds only its dropdowns, evenly. */}
          {activeFilters > 0 && <button type="button" onClick={() => setF(empty(f.who))} className={styles.reset}><Icon name="history" size={12} />Reset filters</button>}
        </div>
        <div className={styles.actions}>
          {ready && <Button size="sm" icon="eye" onClick={() => setPreview(true)} className={styles.appear}>Preview</Button>}
          <Button size="sm" variant="primary" icon="chart" loading={applied !== null && people.isFetching} onClick={generate} className={cx(changed && styles.pulseButton)}>
            {changed ? 'Update report' : 'Generate report'}
          </Button>
        </div>
      </div>
      <div id="report-filters" className={cx(styles.filters, styles.filtersFill, draftStudents && 'max-[1219px]:grid! max-[1219px]:grid-cols-3')} role="group" aria-label="Report filters">
        {!draftStudents && roleChoices.length > 0 && <MultiSelect icon="person" label="Role" allLabel="All roles" options={roleOptions} value={f.role} onChange={set('role')} searchable panelWidth={260} className={styles.filter} />}
        {draftStudents && <MultiSelect icon="calendar" label={t('label.batch')} allLabel={`All ${t('label.batch', { plural: true, lower: true })}`} options={batchOptions} groups={BATCH_GROUPS} value={f.batch} onChange={set('batch')} searchable panelWidth={280} className={styles.filter} />}
        <MultiSelect icon="tree" label={t('label.degree')} allLabel={`All ${t('label.degree', { plural: true, lower: true })}`} options={degreeOptions} value={f.degree} onChange={pickDegrees} panelWidth={260} className={styles.filter} />
        <MultiSelect icon="building" label={t('label.department')} allLabel={`All ${t('label.department', { plural: true, lower: true })}`} options={departmentOptions} value={f.department} onChange={set('department')} searchable panelWidth={300} className={styles.filter} />
        {draftStudents && <MultiSelect icon="columns" label={t('label.section')} allLabel={`All ${t('label.section', { plural: true, lower: true })}`} options={sectionOptions} value={f.section} onChange={set('section')} searchable panelWidth={260} className={styles.filter} empty="No sections in these classes" />}
        <MultiSelect icon="tag" label={draftStudents ? 'Roll number' : 'Employee ID'} allLabel={draftStudents ? 'All roll numbers' : 'All employee IDs'} options={codeOptions} value={f.code} onChange={set('code')} searchable panelWidth={300} className={styles.filter} empty={everybody.data ? 'None for these filters' : 'Loading…'} />
        <ToolbarSelect icon="arrange" label="Group by" value={GROUP_BY[f.who].includes(groupBy) ? groupBy : 'department'} onChange={(v) => setGroupBy(v as GroupBy)} active={groupBy !== 'none'} className={styles.filter}>
          {GROUP_BY[f.who].map((g) => <option key={g} value={g}>{g === 'none' ? 'No grouping' : `Group by ${groupWords(g, t).one}`}</option>)}
        </ToolbarSelect>
      </div>

      {/* No summary of the filters here — they're right above. Only say so when they've changed since Generate. */}
      {changed && (
        <div className={styles.showing} role="status">
          <span className={styles.stale}><Icon name="info" size={12} />Filters changed. Click Update report to apply them.</span>
        </div>
      )}

      {!applied ? (
        <div className={styles.prompt}>
          <span className={styles.promptIcon} aria-hidden="true"><Icon name="chart" size={22} /></span>
          <b>Generate a {draftStudents ? t('label.student', { lower: true }) : 'staff'} report</b>
          <p>
            Use the filters above to pick {draftStudents ? `${t('label.batch', { plural: true, lower: true })}, ${t('label.degree', { plural: true, lower: true })}, ${t('label.department', { plural: true, lower: true })}, ${t('label.section', { plural: true, lower: true })} or roll numbers` : `roles, ${t('label.degree', { plural: true, lower: true })}, ${t('label.department', { plural: true, lower: true })} or employee IDs`}, or generate for everyone. The report appears here{groupBy === 'none' ? ' as one list' : `, grouped by ${groupWords(GROUP_BY[f.who].includes(groupBy) ? groupBy : 'department', t).one}`}.
          </p>
          <Button variant="primary" icon="chart" onClick={generate}>Generate report</Button>
        </div>
      ) : people.isError ? (
        <ErrorState message={(people.error as Error).message} onRetry={() => people.refetch()} />
      ) : !ready ? (
        <div className={styles.loading}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={12} w={['64%', '48%', '56%'][i % 3]} />)}</div>
      ) : (
        <div className={styles.scroll} role="region" aria-label="People report table" tabIndex={0}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.sno}>S.No</th>
                {grouped && <th>{words.title}</th>}
                <th>{students ? 'Name · Roll no.' : 'Name · Employee ID'}</th>
                <th>{students ? `${t('label.batch')} · ${t('label.section')}` : 'Role'}</th>
                <th>Contact</th>
                <th>Status</th>
              </tr>
            </thead>
            {chunks.length ? (
              chunks.map((chunk, ci) => {
                const g = groups[chunk.gi]!;
                const span = chunk.rows.length;
                return (
                  <tbody key={`${g.key}-${chunk.rows[0]!.i}`} className={cx(styles.group, grouped && span > 1 && styles.merged)} style={{ animationDelay: `${Math.min(ci, 12) * 28}ms` }}>
                    {chunk.rows.map(({ p }, ri) => (
                      <tr key={p.id}>
                        <td className={styles.sno}>{first + chunks.slice(0, ci).reduce((n, c) => n + c.rows.length, 0) + ri + 1}</td>
                        {grouped && ri === 0 && (
                          <td rowSpan={span}>
                            <div className={styles.company}>
                              <span className={styles.deptBadge} aria-hidden="true">{g.badge}</span>
                              <span className={styles.companyText}>
                                <span className={styles.companyName}>{g.label}</span>
                                <span>{chunk.contd ? 'contd.' : g.name ? `${g.name} · ${plural(g.people.length, noun[0]!, noun[1]!)}` : plural(g.people.length, noun[0]!, noun[1]!)}</span>
                              </span>
                            </div>
                          </td>
                        )}
                        <td>
                          <div className={styles.person}>
                            <Avatar initials={fmt.initials(p.name)} src={p.image} size={26} tone={isActive(p) ? 'accent' : 'neutral'} />
                            <span className={styles.companyText}>
                              <b className={styles.personName}>{p.name}</b>
                              <span className={styles.mono}>{p.code ?? '—'}</span>
                            </span>
                          </div>
                        </td>
                        <td>
                          {students ? (
                            <span className={styles.companyText}>
                              <b className={styles.plain}>{p.batch ?? '—'}</b>
                              <span>{p.section ? `${t('label.section')} ${p.section}` : 'No section'}</span>
                            </span>
                          ) : p.roles.length || p.designation ? (
                            <span className={styles.industry} title={[p.designation, ...p.roles].filter(Boolean).join(' · ')}>{p.roles.join(', ') || p.designation}</span>
                          ) : (
                            <span className={styles.none}>—</span>
                          )}
                        </td>
                        <td>
                          <span className={styles.companyText}>
                            <span className={styles.contact}>{p.email}</span>
                            <span className={styles.mono}>{p.mobile ?? '—'}</span>
                          </span>
                        </td>
                        <td><Status color={STATUS_META[isActive(p) ? 'ACTIVE' : 'DISABLED'].color}>{isActive(p) ? 'Active' : 'Inactive'}</Status></td>
                      </tr>
                    ))}
                  </tbody>
                );
              })
            ) : (
              <tbody>
                <tr>
                  <td colSpan={grouped ? 6 : 5} className={styles.empty}>
                    <b>No one matches these filters</b>
                    <span>Change a filter or reset to include everyone.</span>
                  </td>
                </tr>
              </tbody>
            )}
            {total > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={grouped ? 2 : 1}>{grouped ? `Total · ${plural(groups.length, words.one, words.many)}` : 'Total'}</td>
                  <td>{plural(total, noun[0]!, noun[1]!)}</td>
                  <td />
                  <td colSpan={2}>{fmt.int(tally.active)} active{tally.inactive ? ` · ${fmt.int(tally.inactive)} inactive` : ''}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {ready && !people.isError && (
        <footer className={styles.pager}>
          <label className={styles.perPage}>
            Rows per page
            <Select aria-label="People per page" value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
          <span className={styles.range}>{total ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, total))} of ${plural(total, noun[0]!, noun[1]!)}` : `0 ${noun[1]}`}</span>
          <span className={styles.pages}>
            <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}><Icon name="chevLeft" size={14} /></button>
            <span className={styles.pageOf}>{current} / {pages}</span>
            <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}><Icon name="chevRight" size={14} /></button>
          </span>
        </footer>
      )}

      <PrintPreview open={preview} onClose={() => setPreview(false)} data={data} spec={spec} />
    </section>
  );
}
