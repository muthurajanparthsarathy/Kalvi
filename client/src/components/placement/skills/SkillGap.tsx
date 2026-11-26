'use client';

/**
 * Placement → Skill gap. Demand: the skills drives need (each drive's own "Skills needed", else its job roles' skill
 * sets). Supply: what students list on their placement registration — skills, tools, soft skills, project
 * technologies and courses — matched by key on the server ("JS" = JavaScript).
 *   Overview — demand vs students who have it, by department, which skills went with being selected, what students know.
 *   Students — each student's in-demand skills, what's missing, and how many drives they fully match.
 *   Drives — each drive's skills and how many of its eligible students have them all.
 *   Skills by job role — set once per role; drives with the role start with them.
 * Filters (class, which drives, job role) are always shown; tables print and export like every Reports tab.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Button, Drawer, ErrorState, MultiSelect, SearchInput, Select, Skeleton, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { PageTabs } from '@/components/placement/PageTabs';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { BATCH_GROUPS, classOptions, classText, NO_CLASS, useReportOptions, useStructure, type ClassFilters } from '@/components/placement/reports/data';
import { facetCounts, narrow } from '@/components/reports/facets';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { RoleSkills } from './RoleSkills';
import styles from './skills.module.css';

// ───────────── Data ─────────────
export type Named = { key: string; label: string };
type Source = 'skill' | 'project' | 'certification' | 'coding';
type AStudent = {
  userId: string;
  name: string;
  roll: string;
  batchId: string;
  batch: string;
  degreeId: string;
  degree: string;
  departmentId: string;
  department: string;
  departmentName: string;
  sectionId: string;
  section: string;
  registered: boolean;
  submitted: boolean;
  skills: Array<Named & { from: Source[] }>;
  drives: Array<{ driveId: string; eligible: boolean; attended: boolean; outcome: string | null }>;
};
type ADrive = {
  id: string;
  code: string;
  company: string;
  roles: string[];
  type: string | null;
  status: 'UPCOMING' | 'ONGOING' | 'COMPLETED';
  date: string;
  when: string;
  targetCount: number | null;
  skills: Named[];
  fromRoles: boolean;
};
export type ARole = { role: string; skills: Named[]; drives: number };
export type Analysis = { canEdit: boolean; vocabulary: Named[]; roles: ARole[]; drives: ADrive[]; students: AStudent[] };

type Tab = 'overview' | 'students' | 'drives' | 'roles';
type Scope = 'coming' | 'all' | 'done';
const SCOPES: Array<[Scope, string]> = [
  ['all', 'All drives'],
  ['coming', 'Upcoming & ongoing drives'],
  ['done', 'Completed drives'],
];
const SOURCE: Record<Source, string> = { skill: 'profile', project: 'project', certification: 'course', coding: 'coding profile' };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const inClassOf = (f: ClassFilters, x: AStudent) =>
  (!f.batches.length || f.batches.includes(x.batchId)) &&
  (!f.degrees.length || f.degrees.includes(x.degreeId)) &&
  (!f.departments.length || f.departments.includes(x.departmentId)) &&
  (!f.sections.length || f.sections.includes(x.sectionId));

/** Everything the views need, worked out once for the filters. */
function useGap(data: Analysis | undefined, f: ClassFilters, scope: Scope, roles: string[]) {
  return useMemo(() => {
    const students = (data?.students ?? []).filter((x) => inClassOf(f, x));
    const drives = (data?.drives ?? []).filter(
      (d) => (scope === 'all' || (scope === 'coming' ? d.status !== 'COMPLETED' : d.status === 'COMPLETED')) && (!roles.length || d.roles.some((r) => roles.includes(r))),
    );
    const withSkills = drives.filter((d) => d.skills.length);
    const keys = new Map(students.map((x) => [x.userId, new Set(x.skills.map((s) => s.key))]));
    const has = (x: AStudent, key: string) => keys.get(x.userId)!.has(key);
    const profiled = students.filter((x) => x.skills.length);

    // Demand: each skill the drives need — how many drives, which companies, how many openings.
    const demand = new Map<string, { key: string; label: string; drives: ADrive[]; openings: number; companies: Set<string> }>();
    for (const d of withSkills)
      for (const s of d.skills) {
        const cur = demand.get(s.key) ?? { key: s.key, label: s.label, drives: [], openings: 0, companies: new Set<string>() };
        cur.drives.push(d);
        cur.openings += d.targetCount ?? 0;
        cur.companies.add(d.company);
        demand.set(s.key, cur);
      }
    // Which skills went with being selected (every drive with skills, finished results).
    const lift = new Map<string, { withN: number; withSel: number; withoutN: number; withoutSel: number }>();
    const driveOf = new Map((data?.drives ?? []).map((d) => [d.id, d]));
    for (const x of data?.students ?? [])
      for (const e of x.drives) {
        if (!e.attended || (e.outcome !== 'FINAL_SELECTED' && e.outcome !== 'NOT_SELECTED')) continue;
        const d = driveOf.get(e.driveId);
        if (!d) continue;
        const mine = new Set(x.skills.map((s) => s.key));
        for (const s of d.skills) {
          const cur = lift.get(s.key) ?? { withN: 0, withSel: 0, withoutN: 0, withoutSel: 0 };
          const sel = e.outcome === 'FINAL_SELECTED' ? 1 : 0;
          if (mine.has(s.key)) (cur.withN++, (cur.withSel += sel));
          else (cur.withoutN++, (cur.withoutSel += sel));
          lift.set(s.key, cur);
        }
      }
    const rows = [...demand.values()]
      .map((s) => {
        const n = students.filter((x) => has(x, s.key)).length;
        return { ...s, have: n, lack: students.length - n, share: pct(n, students.length), lift: lift.get(s.key) };
      })
      // The biggest gaps first: needed by more drives, and fewer students have it.
      .sort((a, b) => b.drives.length * (100 - b.share) - a.drives.length * (100 - a.share) || a.label.localeCompare(b.label));

    // Each student: in-demand skills they have and miss, and the drives they fully match.
    const perStudent = students.map((x) => {
      const missing = rows.filter((s) => !has(x, s.key));
      const ready = withSkills.filter((d) => d.skills.every((s) => has(x, s.key)));
      return { x, haveDemand: rows.filter((s) => has(x, s.key)), missing, ready };
    });
    // Each drive: its eligible students (or everyone in the filters, before eligibility is worked out), and who has every skill.
    const perDrive = drives.map((d) => {
      const pool = students.filter((x) => x.drives.some((e) => e.driveId === d.id && e.eligible));
      const base = pool.length ? pool : students;
      const full = base.filter((x) => d.skills.length && d.skills.every((s) => has(x, s.key)));
      const miss = d.skills.map((s) => ({ ...s, n: base.filter((x) => !has(x, s.key)).length })).sort((a, b) => b.n - a.n);
      return { d, pool: base, eligibleKnown: pool.length > 0, full, miss };
    });
    // What students know, whatever drives need.
    const known = new Map<string, { label: string; n: number }>();
    for (const x of students) for (const s of x.skills) known.set(s.key, { label: known.get(s.key)?.label ?? s.label, n: (known.get(s.key)?.n ?? 0) + 1 });
    return { students, profiled, drives, withSkills, rows, perStudent, perDrive, known: [...known.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.n - a.n), has };
  }, [data, f, scope, roles]);
}
type Gap = ReturnType<typeof useGap>;

// ───────────── Page ─────────────
export function SkillGap() {
  const { data: me } = useMe();
  const [tab, setTab] = useState<Tab>('overview');
  const [f, setF] = useState<ClassFilters>(NO_CLASS);
  const [scope, setScope] = useState<Scope>('all');
  const [roles, setRoles] = useState<string[]>([]);
  const q = useQuery({ queryKey: ['placement', 'skills', 'analysis'], queryFn: () => api.get<Analysis>('/placement/skills/analysis'), staleTime: 30_000 });
  const structure = useStructure();
  const options = useReportOptions();
  const gap = useGap(q.data, f, scope, roles);

  // Class filters list only what goes with the others (with the students they'd leave).
  const facets = useMemo(
    () =>
      q.data
        ? facetCounts(
            q.data.students,
            { batches: (x) => x.batchId, degrees: (x) => x.degreeId, departments: (x) => x.departmentId, sections: (x) => x.sectionId },
            { batches: f.batches, degrees: f.degrees, departments: f.departments, sections: f.sections },
          )
        : null,
    [q.data, f],
  );
  const o = classOptions(structure.data, options.data, f);
  const opt = {
    batches: narrow(o.batches, facets?.batches, f.batches),
    degrees: narrow(o.degrees, facets?.degrees, f.degrees),
    departments: narrow(o.departments, facets?.departments, f.departments),
    sections: narrow(o.sections, facets?.sections, f.sections),
  };
  const roleOptions: MultiOption[] = [...new Set((q.data?.drives ?? []).flatMap((d) => d.roles))]
    .sort((a, b) => a.localeCompare(b))
    .map((r) => ({ value: r, label: r, count: (q.data?.drives ?? []).filter((d) => d.roles.includes(r)).length }));
  const set = (k: keyof ClassFilters) => (v: string[]) => setF((cur) => ({ ...cur, [k]: v }));
  const filtering = !!(f.batches.length || f.degrees.length || f.departments.length || f.sections.length || roles.length || scope !== 'all');
  const reset = () => (setF(NO_CLASS), setRoles([]), setScope('all'));
  const filterLine = [...classText(structure.data, f), SCOPES.find(([v]) => v === scope)![1], roles.length ? `Job role: ${roles.join(', ')}` : ''].filter(Boolean).join(' · ');

  return (
    <div className={styles.wrap}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, 'Skill gap']} />
      <PageTabs
        label="Skill gap"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'overview', label: 'Overview', icon: 'chart' },
          { value: 'students', label: 'Students', icon: 'user', count: q.data && gap.students.length },
          { value: 'drives', label: 'Drives', icon: 'bag', count: q.data && gap.drives.length },
          { value: 'roles', label: 'Skills by job role', icon: 'tag', count: q.data?.roles.filter((r) => r.skills.length).length },
        ]}
      />
      <div className={styles.content} role="tabpanel" aria-label={tab}>
        {tab !== 'roles' && (
          <div className={styles.toolbar}>
            <div className={styles.filters} role="group" aria-label="Filters">
              <MultiSelect
                icon="calendar"
                label="Batch"
                allLabel="All batches"
                options={opt.batches}
                groups={BATCH_GROUPS}
                value={f.batches}
                onChange={set('batches')}
                searchable
                panelWidth={280}
                className={styles.filter}
              />
              <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={opt.degrees} value={f.degrees} onChange={set('degrees')} panelWidth={240} className={styles.filter} />
              <MultiSelect
                icon="building"
                label="Department"
                allLabel="All departments"
                options={opt.departments}
                value={f.departments}
                onChange={set('departments')}
                searchable
                panelWidth={280}
                className={styles.filter}
              />
              <MultiSelect
                icon="columns"
                label="Section"
                allLabel="All sections"
                options={opt.sections}
                value={f.sections}
                onChange={set('sections')}
                searchable
                panelWidth={260}
                className={styles.filter}
                empty="No sections here"
              />
              <ToolbarSelect icon="bag" label="Which drives" value={scope} onChange={(v) => setScope(v as Scope)} active={scope !== 'all'} className={styles.filterWide}>
                {SCOPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </ToolbarSelect>
              <MultiSelect
                icon="tag"
                label="Job role"
                allLabel="All job roles"
                options={roleOptions}
                value={roles}
                onChange={setRoles}
                searchable
                panelWidth={260}
                className={styles.filterWide}
                empty="No job roles on drives yet"
              />
              {filtering && (
                <button type="button" onClick={reset} className={styles.reset}>
                  <Icon name="history" size={12} />
                  Reset filters
                </button>
              )}
            </div>
          </div>
        )}
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} h={14} w={['70%', '52%', '61%'][i % 3]} />
            ))}
          </div>
        ) : tab === 'overview' ? (
          <Overview gap={gap} data={q.data} onRoles={() => setTab('roles')} filterLine={filterLine} college={me?.college} />
        ) : tab === 'students' ? (
          <Students gap={gap} filterLine={filterLine} college={me?.college} />
        ) : tab === 'drives' ? (
          <Drives gap={gap} onRoles={() => setTab('roles')} />
        ) : (
          <RoleSkills data={q.data} />
        )}
      </div>
    </div>
  );
}

type College = { name?: string; initials?: string; brandColor?: string; code?: string; academicYear?: string | null } | null | undefined;
const collegeOf = (c: College) => ({
  name: c?.name ?? 'Kalvi',
  initials: c?.initials ?? 'K',
  brandColor: c?.brandColor ?? '#17181b',
  code: c?.code ?? '',
  meta: ['Training & Placement', c?.academicYear && `AY ${c.academicYear}`].filter(Boolean).join(' · '),
});

// ───────────── Overview ─────────────
function Overview({ gap, data, onRoles, filterLine, college }: { gap: Gap; data: Analysis; onRoles: () => void; filterLine: string; college: College }) {
  const [preview, setPreview] = useState(false);
  const total = gap.students.length;
  const readyAny = gap.perStudent.filter((s) => s.ready.length > 0).length;
  const short = gap.rows.filter((r) => r.share < 50);
  const noDemand = !gap.rows.length;
  const top = gap.rows.slice(0, 8);
  const depts = [...new Map(gap.students.map((x) => [x.departmentId || '—', { code: x.department, name: x.departmentName }])).entries()].sort((a, b) => a[1].code.localeCompare(b[1].code));
  const spec: ReportSpec = {
    id: 'placement.skillgap.skills',
    filename: 'skill-gap-report',
    groupNoun: ['group', 'groups'],
    lineNoun: ['skill', 'skills'],
    empty: 'No skills in demand for these filters.',
    fields: [
      { key: 'sno', label: 'S.No', section: 'Skill', level: 'line', num: true, on: true },
      { key: 'skill', label: 'Skill', section: 'Skill', level: 'line', on: true },
      { key: 'drives', label: 'Needed by drives', section: 'Demand', level: 'line', num: true, on: true },
      { key: 'companies', label: 'Companies', section: 'Demand', level: 'line', on: true },
      { key: 'openings', label: 'Openings', section: 'Demand', level: 'line', num: true, on: false },
      { key: 'have', label: 'Students who have it', section: 'Students', level: 'line', num: true, on: true },
      { key: 'share', label: 'Share', section: 'Students', level: 'line', on: true },
      { key: 'lack', label: 'Students without it', section: 'Students', level: 'line', num: true, on: true },
      { key: 'withSel', label: 'Selected with it', section: 'Results', level: 'line', on: true },
      { key: 'withoutSel', label: 'Selected without it', section: 'Results', level: 'line', on: true },
    ],
    layout: { title: 'Skill gap report', signatory: 'Training & Placement Officer' },
  };
  const rate = (n: number, of: number) => (of >= 5 ? `${pct(n, of)}% (${n}/${of})` : null);
  const reportData: ReportData = {
    title: spec.layout.title,
    filters: filterLine,
    counts: `${plural(gap.rows.length, 'skill', 'skills')} in demand · ${plural(total, 'student', 'students')}`,
    generated: fmt.dayTime(new Date()),
    college: collegeOf(college),
    summary: [
      ['Students', total],
      ['With skills on profile', gap.profiled.length],
      ['Skills in demand', gap.rows.length],
      ['Ready for a drive', readyAny],
    ],
    groups: [
      {
        key: 'all',
        head: {},
        lines: gap.rows.map((r, i) => ({
          sno: i + 1,
          skill: r.label,
          drives: r.drives.length,
          companies: [...r.companies].join(', '),
          openings: r.openings || null,
          have: r.have,
          share: `${r.share}%`,
          lack: r.lack,
          withSel: r.lift ? rate(r.lift.withSel, r.lift.withN) : null,
          withoutSel: r.lift ? rate(r.lift.withoutSel, r.lift.withoutN) : null,
        })),
      },
    ],
  };
  return (
    <>
      <StatTiles label="Skill gap at a glance">
        <StatTile
          index={0}
          label="Skills on profile"
          tone="indigo"
          icon="user"
          value={gap.profiled.length}
          ratio={total ? gap.profiled.length / total : 0}
          ratioLabel={`${pct(gap.profiled.length, total)}% of ${plural(total, 'student', 'students')} have listed skills`}
          meta={`of ${fmt.int(total)}`}
        />
        <StatTile index={1} label="Skills in demand" tone="orange" icon="tag" value={gap.rows.length} meta={plural(gap.withSkills.length, 'drive', 'drives')} />
        <StatTile
          index={2}
          label="Short skills"
          tone="cyan"
          icon="warn"
          value={short.length}
          meta={short[0] ? `most: ${short[0].label}` : undefined}
          title="Skills in demand that fewer than half the students have"
        />
        <StatTile
          index={3}
          label="Ready for a drive"
          tone="green"
          icon="check"
          value={readyAny}
          ratio={total ? readyAny / total : 0}
          ratioLabel={`${pct(readyAny, total)}% have every skill of at least one drive`}
        />
      </StatTiles>

      {noDemand ? (
        <section className={styles.card}>
          <div className={styles.note}>
            <span className={styles.noteIcon} aria-hidden="true">
              <Icon name="tag" size={20} />
            </span>
            <b>No skills in demand yet</b>
            <p>
              {gap.drives.length
                ? `${plural(gap.drives.length, 'drive', 'drives')} here, but none says which skills it needs. Set the skills each job role needs once — drives with the role pick them up — or add "Skills needed" on a drive.`
                : 'No drives match these filters. Pick "All drives" above, or add drives with their skills.'}
            </p>
            {data.canEdit && (
              <Button variant="primary" icon="tag" onClick={onRoles}>
                Set skills by job role
              </Button>
            )}
          </div>
        </section>
      ) : (
        <section className={styles.card} aria-label="Skills in demand">
          <div className={styles.cardHead}>
            <span className={styles.cardTitle}>
              <b>Skills in demand vs students who have them</b>
              <span>Biggest gaps first — needed by more drives, and fewer students have it. “Selected with it” comes from past drive results.</span>
            </span>
            <span className={styles.cardActions}>
              <Button size="sm" icon="eye" onClick={() => setPreview(true)}>
                Preview
              </Button>
            </span>
          </div>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.sno}>S.No</th>
                  <th>Skill</th>
                  <th>Needed by</th>
                  <th>Students who have it</th>
                  <th className={styles.num}>Without it</th>
                  <th>Selected with it · without</th>
                </tr>
              </thead>
              <tbody>
                {gap.rows.map((r, i) => (
                  <tr key={r.key}>
                    <td className={styles.sno}>{i + 1}</td>
                    <td className={styles.name}>{r.label}</td>
                    <td>
                      <span className={styles.name}>{plural(r.drives.length, 'drive', 'drives')}</span>
                      <span className={styles.sub}>
                        {[...r.companies].slice(0, 3).join(', ')}
                        {r.companies.size > 3 ? ` +${r.companies.size - 3}` : ''}
                        {r.openings ? ` · ${fmt.int(r.openings)} openings` : ''}
                      </span>
                    </td>
                    <td>
                      <ShareBar n={r.have} of={total} />
                    </td>
                    <td className={cx(styles.num, r.lack > total / 2 && 'font-semibold text-danger')}>{fmt.int(r.lack)}</td>
                    <td>
                      <Lift l={r.lift} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className={styles.grid2}>
        {!noDemand && depts.length > 0 && (
          <section className={styles.card} aria-label="By department">
            <div className={styles.cardHead}>
              <span className={styles.cardTitle}>
                <b>By department</b>
                <span>Share of each department’s students who have the most needed skills</span>
              </span>
            </div>
            <div className={styles.scroll}>
              <table className={cx(styles.table, styles.heat)}>
                <thead>
                  <tr>
                    <th>Department</th>
                    <th className={styles.num}>Students</th>
                    {top.map((s) => (
                      <th key={s.key} className={styles.heatHead} title={s.label}>
                        {s.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {depts.map(([id, d]) => {
                    const mine = gap.students.filter((x) => (x.departmentId || '—') === id);
                    return (
                      <tr key={id}>
                        <td>
                          <span className={styles.name}>{d.code}</span>
                          <span className={styles.sub}>{d.name}</span>
                        </td>
                        <td className={styles.num}>{fmt.int(mine.length)}</td>
                        {top.map((s) => {
                          const p = pct(mine.filter((x) => gap.has(x, s.key)).length, mine.length);
                          return (
                            <td key={s.key} className={styles.cell}>
                              <span className={cx(styles.heatCell, p < 25 ? styles.h0 : p < 50 ? styles.h1 : p < 75 ? styles.h2 : styles.h3)} title={`${d.code} · ${s.label}: ${p}%`}>
                                {p}%
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className={styles.legend}>
              <span>
                <i className={styles.h0} />
                Under 25%
              </span>
              <span>
                <i className={styles.h1} />
                25–50%
              </span>
              <span>
                <i className={styles.h2} />
                50–75%
              </span>
              <span>
                <i className={styles.h3} />
                75% and over
              </span>
            </div>
          </section>
        )}
        <section className={styles.card} aria-label="What students know">
          <div className={styles.cardHead}>
            <span className={styles.cardTitle}>
              <b>What students know</b>
              <span>
                Skills students list on their placement registration (with project technologies and courses) · {plural(total - gap.profiled.length, 'student has', 'students have')} no skills listed
              </span>
            </span>
          </div>
          {gap.known.length ? (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <tbody>
                  {gap.known.slice(0, 15).map((k) => (
                    <tr key={k.key}>
                      <td className={styles.name}>{k.label}</td>
                      <td>
                        <ShareBar n={k.n} of={total} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={styles.note}>
              <b>No skills listed yet</b>
              <p>Students add skills in their placement registration (step 3 — Skills, projects and courses).</p>
            </div>
          )}
        </section>
      </div>
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={reportData} spec={spec} />
    </>
  );
}

function ShareBar({ n, of }: { n: number; of: number }) {
  const p = pct(n, of);
  return (
    <span className={styles.bar}>
      <span className={styles.track}>
        <span className={cx(styles.fill, p < 25 ? styles.fillLow : p < 50 ? styles.fillMid : undefined)} style={{ width: `${p}%` }} />
      </span>
      <span className={styles.barText}>
        {fmt.int(n)} · {p}%
      </span>
    </span>
  );
}

/** Selected with the skill vs without it — when both sides have at least 5 students. */
function Lift({ l }: { l?: { withN: number; withSel: number; withoutN: number; withoutSel: number } }) {
  if (!l || l.withN < 5 || l.withoutN < 5) return <span className={styles.none}>Not enough results yet</span>;
  const a = pct(l.withSel, l.withN);
  const b = pct(l.withoutSel, l.withoutN);
  return (
    <span className={styles.lift} title={`${l.withSel} of ${l.withN} with it were selected · ${l.withoutSel} of ${l.withoutN} without`}>
      <b>{a}%</b>
      <span className={styles.none}>·</span>
      <span>{b}%</span>
      {a !== b && <span className={a > b ? styles.up : styles.down}>{a > b ? `+${a - b}` : a - b} pts</span>}
    </span>
  );
}

// ───────────── Students ─────────────
type Show = 'all' | 'missing' | 'ready' | 'none';
function Students({ gap, filterLine, college }: { gap: Gap; filterLine: string; college: College }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [open, setOpen] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const needle = find.trim().toLowerCase();
  const rows = gap.perStudent
    .filter((s) => !needle || `${s.x.name} ${s.x.roll}`.toLowerCase().includes(needle))
    .filter((s) => (show === 'missing' ? s.missing.length > 0 : show === 'ready' ? s.ready.length > 0 : show === 'none' ? !s.x.skills.length : true))
    // The least ready first: fewest drives matched, then most missing.
    .sort((a, b) => a.ready.length - b.ready.length || b.missing.length - a.missing.length || a.x.roll.localeCompare(b.x.roll, undefined, { numeric: true }));
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const visible = rows.slice((current - 1) * size, current * size);
  const driveCount = gap.withSkills.length;
  const picked = open ? gap.perStudent.find((s) => s.x.userId === open) : undefined;
  const spec: ReportSpec = {
    id: 'placement.skillgap.students',
    filename: 'student-skill-gap',
    groupNoun: ['group', 'groups'],
    lineNoun: ['student', 'students'],
    empty: 'No students match these filters.',
    fields: [
      { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
      { key: 'name', label: 'Name', section: 'Student', level: 'line', on: true },
      { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
      { key: 'class', label: 'Class', section: 'Student', level: 'line', on: true },
      { key: 'skills', label: 'Skills listed', section: 'Skills', level: 'line', num: true, on: true },
      { key: 'have', label: 'In-demand skills they have', section: 'Skills', level: 'line', on: true },
      { key: 'missing', label: 'Missing', section: 'Skills', level: 'line', on: true },
      { key: 'ready', label: 'Ready for', section: 'Drives', level: 'line', on: true },
    ],
    layout: { title: 'Student skill gap report', signatory: 'Training & Placement Officer' },
  };
  const reportData: ReportData = {
    title: spec.layout.title,
    filters: [filterLine, show !== 'all' ? { missing: 'Missing skills', ready: 'Ready for a drive', none: 'No skills listed', all: '' }[show] : ''].filter(Boolean).join(' · '),
    counts: plural(rows.length, 'student', 'students'),
    generated: fmt.dayTime(new Date()),
    college: collegeOf(college),
    summary: [
      ['Students', rows.length],
      ['Missing a skill', rows.filter((s) => s.missing.length).length],
      ['Ready for a drive', rows.filter((s) => s.ready.length).length],
      ['No skills listed', rows.filter((s) => !s.x.skills.length).length],
    ],
    groups: [
      {
        key: 'all',
        head: {},
        lines: rows.map((s, i) => ({
          sno: i + 1,
          name: s.x.name,
          roll: s.x.roll,
          class: [s.x.department, s.x.batch, s.x.section !== '—' ? `Sec ${s.x.section}` : ''].filter(Boolean).join(' · '),
          skills: s.x.skills.length,
          have: s.haveDemand.map((r) => r.label).join(', ') || null,
          missing: s.missing.map((r) => r.label).join(', ') || null,
          ready: driveCount ? `${s.ready.length} of ${driveCount} drives` : null,
        })),
      },
    ],
  };
  return (
    <section className={styles.card} aria-label="Students">
      <div className={styles.cardHead}>
        <span className="flex flex-wrap items-center gap-2">
          <SearchInput value={find} onChange={(v) => (setFind(v), setPage(1))} label="Find a student" placeholder="Name or roll number" className={styles.search} />
          <ToolbarSelect icon="filter" label="Show" value={show} onChange={(v) => (setShow(v as Show), setPage(1))} active={show !== 'all'} className={styles.filterWide}>
            <option value="all">All students</option>
            <option value="missing">Missing a needed skill</option>
            <option value="ready">Ready for a drive</option>
            <option value="none">No skills listed</option>
          </ToolbarSelect>
        </span>
        <span className={styles.cardActions}>
          <span className="text-12 text-ink-3">Least ready first</span>
          <Button size="sm" icon="eye" onClick={() => setPreview(true)}>
            Preview
          </Button>
        </span>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table} style={{ minWidth: 900 }}>
          <thead>
            <tr>
              <th className={styles.sno}>S.No</th>
              <th>Student</th>
              <th>Class</th>
              <th>In-demand skills they have</th>
              <th>Missing</th>
              <th>Ready for</th>
            </tr>
          </thead>
          <tbody>
            {visible.length ? (
              visible.map((s, i) => (
                <tr key={s.x.userId} className={styles.clickRow} onClick={() => setOpen(s.x.userId)}>
                  <td className={styles.sno}>{(current - 1) * size + i + 1}</td>
                  <td>
                    <span className={styles.name}>{s.x.name}</span>
                    <span className={cx(styles.sub, styles.mono)}>{s.x.roll || '—'}</span>
                  </td>
                  <td>
                    <span>{s.x.department}</span>
                    <span className={styles.sub}>
                      {s.x.batch}
                      {s.x.section !== '—' ? ` · Sec ${s.x.section}` : ''}
                    </span>
                  </td>
                  <td>{s.x.skills.length ? <Chips items={s.haveDemand} tone="have" max={4} empty="None of the needed ones" /> : <span className="text-12 text-warn-text">No skills listed</span>}</td>
                  <td>
                    <Chips items={s.missing} tone="miss" max={4} empty="Nothing missing" />
                  </td>
                  <td>{driveCount ? <ShareBar n={s.ready.length} of={driveCount} /> : <span className={styles.none}>—</span>}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-10 text-center text-13 text-ink-3">
                  No students match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <footer className={styles.pager}>
        <label className="flex items-center gap-2">
          Rows per page
          <Select aria-label="Rows per page" value={String(size)} onChange={(e) => (setSize(Number(e.target.value)), setPage(1))} className="h-7! w-16!">
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </label>
        <span>{rows.length ? `${fmt.int((current - 1) * size + 1)}–${fmt.int(Math.min(current * size, rows.length))} of ${plural(rows.length, 'student', 'students')}` : '0 students'}</span>
        <span className={styles.pages}>
          <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}>
            <Icon name="chevLeft" size={14} />
          </button>
          <span>
            {current} / {pages}
          </span>
          <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}>
            <Icon name="chevRight" size={14} />
          </button>
        </span>
      </footer>
      {picked && <StudentFit s={picked} gap={gap} onClose={() => setOpen(null)} />}
      <PrintPreview open={preview} onClose={() => setPreview(false)} data={reportData} spec={spec} />
    </section>
  );
}

function Chips({ items, tone, max, empty }: { items: Named[]; tone: 'have' | 'miss' | 'plain'; max: number; empty: string }) {
  if (!items.length) return <span className={styles.none}>{empty}</span>;
  return (
    <span className={styles.chips}>
      {items.slice(0, max).map((s) => (
        <span key={s.key} className={cx(styles.chip, tone === 'have' && styles.have, tone === 'miss' && styles.miss)}>
          {s.label}
        </span>
      ))}
      {items.length > max && <span className={styles.more}>+{items.length - max}</span>}
    </span>
  );
}

/** One student: what they know (and from where), and how they fit each drive. */
function StudentFit({ s, gap, onClose }: { s: Gap['perStudent'][number]; gap: Gap; onClose: () => void }) {
  return (
    <Drawer open onClose={onClose} width={640} title={s.x.name} subtitle={[s.x.roll, s.x.department, s.x.batch, s.x.section !== '—' ? `Section ${s.x.section}` : ''].filter(Boolean).join(' · ')}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-6 pb-10 pt-5">
          <section className="flex flex-col gap-2">
            <h3 className="text-135 font-semibold text-ink">What they know</h3>
            {s.x.skills.length ? (
              <span className={styles.chips}>
                {s.x.skills.map((k) => (
                  <span key={k.key} className={cx(styles.chip, gap.rows.some((r) => r.key === k.key) && styles.have)} title={`From their ${k.from.map((x) => SOURCE[x]).join(', ')}`}>
                    {k.label}
                    {!k.from.includes('skill') && <span className={styles.src}>{k.from.map((x) => SOURCE[x]).join(', ')}</span>}
                  </span>
                ))}
              </span>
            ) : (
              <p className="text-13 text-warn-text">{s.x.registered ? 'No skills listed on their placement registration yet.' : 'Not registered for placement yet.'}</p>
            )}
          </section>
          {s.missing.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-135 font-semibold text-ink">To learn — needed by drives</h3>
              <span className={styles.chips}>
                {s.missing.map((r) => (
                  <span key={r.key} className={cx(styles.chip, styles.miss)} title={`Needed by ${plural(r.drives.length, 'drive', 'drives')}`}>
                    {r.label} · {r.drives.length}
                  </span>
                ))}
              </span>
            </section>
          )}
          <section className="flex flex-col gap-1">
            <h3 className="text-135 font-semibold text-ink">Drives</h3>
            {gap.withSkills.length ? (
              <div className={styles.fitList}>
                {gap.withSkills.map((d) => {
                  const hit = d.skills.filter((k) => gap.has(s.x, k.key)).length;
                  const e = s.x.drives.find((x) => x.driveId === d.id);
                  return (
                    <div key={d.id} className={styles.fit}>
                      <span className={styles.fitHead}>
                        <b>
                          {d.company}
                          <span className="ml-1.5 font-normal text-ink-3">{d.roles.join(', ')}</span>
                        </b>
                        <span className="text-12 text-ink-3">
                          {d.when}
                          {e ? ` · ${e.eligible ? 'eligible' : 'not eligible'}` : ''}
                        </span>
                      </span>
                      <ShareBar n={hit} of={d.skills.length} />
                      <span className={styles.chips}>
                        {d.skills.map((k) => (
                          <span key={k.key} className={cx(styles.chip, gap.has(s.x, k.key) ? styles.have : styles.miss)}>
                            {gap.has(s.x, k.key) ? '✓' : '✗'} {k.label}
                          </span>
                        ))}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-13 text-ink-3">No drive here says which skills it needs yet.</p>
            )}
          </section>
        </div>
      </div>
    </Drawer>
  );
}

// ───────────── Drives ─────────────
function Drives({ gap, onRoles }: { gap: Gap; onRoles: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const picked = open ? gap.perDrive.find((x) => x.d.id === open) : undefined;
  const notSet = gap.perDrive.filter((x) => !x.d.skills.length).length;
  return (
    <section className={styles.card} aria-label="Drives">
      <div className={styles.cardHead}>
        <span className={styles.cardTitle}>
          <b>Drives and their skills</b>
          <span>How many of each drive’s eligible students have every skill it needs{notSet ? ` · ${plural(notSet, 'drive says', 'drives say')} no skills yet` : ''}</span>
        </span>
        {notSet > 0 && (
          <Button size="sm" icon="tag" onClick={onRoles}>
            Set skills by job role
          </Button>
        )}
      </div>
      <div className={styles.scroll}>
        <table className={styles.table} style={{ minWidth: 920 }}>
          <thead>
            <tr>
              <th className={styles.sno}>S.No</th>
              <th>Drive</th>
              <th>Skills needed</th>
              <th className={styles.num}>Students</th>
              <th>Have every skill</th>
              <th>Missing most</th>
            </tr>
          </thead>
          <tbody>
            {gap.perDrive.length ? (
              gap.perDrive.map((x, i) => (
                <tr key={x.d.id} className={cx(x.d.skills.length > 0 && styles.clickRow)} onClick={() => x.d.skills.length && setOpen(x.d.id)}>
                  <td className={styles.sno}>{i + 1}</td>
                  <td>
                    <span className={styles.name}>{x.d.company}</span>
                    <span className={styles.sub}>
                      {[x.d.roles.join(', '), x.d.when, x.d.status === 'COMPLETED' ? 'Completed' : x.d.status === 'ONGOING' ? 'Ongoing' : 'Upcoming'].filter(Boolean).join(' · ')}
                    </span>
                  </td>
                  <td>
                    {x.d.skills.length ? (
                      <>
                        <Chips items={x.d.skills} tone="plain" max={5} empty="" />
                        {x.d.fromRoles && <span className={styles.sub}>From its job roles</span>}
                      </>
                    ) : (
                      <span className="text-12 text-warn-text">Not set</span>
                    )}
                  </td>
                  <td className={styles.num}>
                    {fmt.int(x.pool.length)}
                    <span className={styles.sub}>{x.eligibleKnown ? 'eligible' : 'in filters'}</span>
                  </td>
                  <td>{x.d.skills.length ? <ShareBar n={x.full.length} of={x.pool.length} /> : <span className={styles.none}>—</span>}</td>
                  <td>{x.miss[0]?.n ? <span className={cx(styles.chip, styles.miss)}>{`${x.miss[0].label} · ${x.miss[0].n} lack it`}</span> : <span className={styles.none}>—</span>}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-10 text-center text-13 text-ink-3">
                  No drives match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {picked && <DriveFit x={picked} gap={gap} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** One drive: each skill and who lacks it; its students by how many of its skills they have. */
function DriveFit({ x, gap, onClose }: { x: Gap['perDrive'][number]; gap: Gap; onClose: () => void }) {
  const ranked = x.pool.map((s) => ({ s, hit: x.d.skills.filter((k) => gap.has(s, k.key)).length })).sort((a, b) => b.hit - a.hit || a.s.name.localeCompare(b.s.name));
  return (
    <Drawer open onClose={onClose} width={680} title={x.d.company} subtitle={[x.d.roles.join(', '), x.d.when].filter(Boolean).join(' · ')}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-6 pb-10 pt-5">
          <section className="flex flex-col gap-2">
            <h3 className="text-135 font-semibold text-ink">Skills it needs</h3>
            <table className={styles.table}>
              <tbody>
                {x.miss.map((k) => (
                  <tr key={k.key}>
                    <td className={styles.name}>{k.label}</td>
                    <td>
                      <ShareBar n={x.pool.length - k.n} of={x.pool.length} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-135 font-semibold text-ink">
              {x.eligibleKnown ? 'Eligible students' : 'Students'} · {fmt.int(x.full.length)} have every skill
            </h3>
            <table className={styles.table}>
              <tbody>
                {ranked.map(({ s, hit }) => (
                  <tr key={s.userId}>
                    <td>
                      <span className={styles.name}>{s.name}</span>
                      <span className={styles.sub}>{[s.roll, s.department].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td className="w-[110px] text-12 text-ink-3">
                      {hit} of {x.d.skills.length}
                    </td>
                    <td>
                      <Chips items={x.d.skills.filter((k) => !gap.has(s, k.key))} tone="miss" max={4} empty="Has them all" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </Drawer>
  );
}
