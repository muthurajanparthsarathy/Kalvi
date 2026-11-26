'use client';

/**
 * Academic structure "places" of a person: set in People (Add / Edit → Permissions → Institution → Academic structure →
 * Where). The whole hierarchy — degree › department › batch › section, with their names — and on each row No access /
 * View only / Edit. Picking a level covers everything under it (the rows below say "from B.E."). With places they see
 * only those (their role's wider reach doesn't apply to the structure) and change them where it's Edit; with none, their
 * role's data scope and ticks decide. ReachBanner tells the person what they reach on Academic structure / Semesters /
 * Enrollment (and shows the "View as" preview).
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Input, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useTerm } from '@/lib/session';
import { areaLabel, covers, reachOf, type AreaNode, type Structure } from '@/lib/structure';

export type Access = 'MANAGE' | 'VIEW';
export type Place = { degreeId: string; departmentId: string | null; batchId: string | null; sectionId: string | null; access: Access; label?: string };
type Term = ReturnType<typeof useTerm>;
type Level = 'degree' | 'department' | 'batch' | 'section';
type Row = { key: string; node: AreaNode; level: Level; label: string; sub: string; muted?: boolean; children: Row[] };

const keyOf = (p: AreaNode) => [p.degreeId, p.departmentId ?? '', p.batchId ?? '', p.sectionId ?? ''].join('|');
const same = (a: AreaNode, b: AreaNode) => keyOf(a) === keyOf(b);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const LEVEL_ICON: Record<Level, IconName> = { degree: 'tree', department: 'building', batch: 'calendar', section: 'columns' };

/** Where a role's data scope reaches, in words. */
export function scopeWords(scope: string | null | undefined, t: Term) {
  switch (scope) {
    case 'COLLEGE':
      return 'the whole college';
    case 'DEGREE':
      return `their ${t('label.degree', { lower: true })}`;
    case 'DEPARTMENT':
      return `their ${t('label.department', { lower: true })}`;
    case 'SECTION':
      return `the ${t('label.section', { plural: true, lower: true })} they handle`;
    default:
      return `only their own ${t('label.department', { lower: true })}`;
  }
}

/** Degree › Department › Batch (running first, completed last) › Section — with names and what's in each. */
function buildRows(s: Structure, t: Term): Row[] {
  const n = (count: number, key: string) => `${fmt.int(count)} ${count === 1 ? t(key, { lower: true }) : t(key, { plural: true, lower: true })}`;
  const studentsIn = (deptId: string, batchId: string) =>
    s.sections.filter((x) => x.departmentId === deptId && x.batchId === batchId).reduce((a, x) => a + x.current, 0) +
    (s.unsectioned.find((u) => u.departmentId === deptId && u.batchId === batchId)?.count ?? 0);
  return s.degrees.map((d) => {
    const depts = s.departments.filter((x) => x.degreeId === d.id);
    return {
      key: keyOf({ degreeId: d.id }),
      node: { degreeId: d.id },
      level: 'degree' as const,
      label: d.shortName,
      sub: `${d.name} · ${n(depts.length, 'label.department')}`,
      children: depts.map((dep) => {
        const batches = s.batches
          .filter((b) => s.departmentBatches.some((l) => l.departmentId === dep.id && l.batchId === b.id))
          .sort((a, b) => Number(a.status === 'GRADUATED') - Number(b.status === 'GRADUATED') || b.admissionYear - a.admissionYear);
        return {
          key: keyOf({ degreeId: d.id, departmentId: dep.id }),
          node: { degreeId: d.id, departmentId: dep.id },
          level: 'department' as const,
          label: `${dep.code} · ${dep.name}`,
          sub: `${n(batches.length, 'label.batch')}${dep.hod ? ` · ${t('label.hod')} ${dep.hod.name}` : ''}`,
          children: batches.map((b) => {
            const secs = s.sections.filter((x) => x.departmentId === dep.id && x.batchId === b.id).sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
            return {
              key: keyOf({ degreeId: d.id, departmentId: dep.id, batchId: b.id }),
              node: { degreeId: d.id, departmentId: dep.id, batchId: b.id },
              level: 'batch' as const,
              label: `${t('label.batch')} ${b.label}`,
              sub: [
                b.status === 'ACTIVE' ? `${t('label.semester')} ${b.semester} now` : b.status === 'UPCOMING' ? 'Not started' : 'Completed',
                n(studentsIn(dep.id, b.id), 'label.student'),
                n(secs.length, 'label.section'),
              ].join(' · '),
              muted: b.status === 'GRADUATED',
              children: secs.map((x) => ({
                key: keyOf({ degreeId: d.id, departmentId: dep.id, batchId: b.id, sectionId: x.id }),
                node: { degreeId: d.id, departmentId: dep.id, batchId: b.id, sectionId: x.id },
                level: 'section' as const,
                label: `${t('label.section')} ${x.name}`,
                sub: `${n(x.students, 'label.student')}${x.advisor ? ` · advisor ${x.advisor.name}` : ''}`,
                children: [],
              })),
            };
          }),
        };
      }),
    };
  });
}
function flatten(rows: Row[], path: Row[] = []): Array<{ row: Row; path: Row[] }> {
  return rows.flatMap((r) => [{ row: r, path }, ...flatten(r.children, [...path, r])]);
}

/** "Where" under Academic structure in a person's permissions: their role's reach, or only the places chosen in the hierarchy. */
export function PlacesField({
  value,
  onChange,
  editable,
  roleScope,
}: {
  value: Place[];
  onChange: (v: Place[]) => void;
  editable: boolean;
  /** The widest data scope of their role(s). */ roleScope: string | null;
}) {
  const t = useTerm();
  const q = useQuery({ queryKey: ['structure'], queryFn: () => api.get<Structure>('/structure') });
  const s = q.data;
  const [mode, setMode] = useState<'role' | 'places'>(value.length ? 'places' : 'role');
  // The person's places arrive with them, after the form opens.
  const any = value.length > 0;
  useEffect(() => {
    if (any) setMode('places');
  }, [any]);
  // Switching back to the role keeps what was chosen, in case they switch again.
  const [kept, setKept] = useState<Place[]>([]);
  const pick = (m: 'role' | 'places') => {
    if (!editable || m === mode) return;
    if (m === 'role') {
      setKept(value);
      onChange([]);
    } else if (kept.length) onChange(kept);
    setMode(m);
  };
  const choice = (m: 'role' | 'places', title: string, hint: ReactNode) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === m}
      disabled={!editable}
      onClick={() => pick(m)}
      className={cx(
        'flex items-start gap-2.5 rounded-10 border px-3.5 py-2.5 text-left transition-colors disabled:cursor-default',
        mode === m ? 'border-accent bg-accent-row/70 shadow-[inset_0_0_0_1px_var(--color-accent)]' : 'border-control bg-white hover:border-control-hover',
      )}
    >
      <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', mode === m ? 'border-accent bg-accent' : 'border-check bg-white')} aria-hidden="true">
        {mode === m && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cx('text-13 font-medium', mode === m ? 'text-accent-ink' : 'text-ink')}>{title}</span>
        <span className="text-12 text-ink-3">{hint}</span>
      </span>
    </button>
  );
  return (
    <section className="flex flex-col gap-3.5 rounded-12 border border-hairline bg-white p-4" aria-label="Where in Academic structure">
      <div className="flex flex-col gap-0.5">
        <h4 className="text-14 font-semibold text-ink">Where in Academic structure</h4>
        <p className="text-12 text-ink-3">
          Which {t('label.degree', { plural: true, lower: true })}, {t('label.department', { plural: true, lower: true })}, {t('label.batch', { plural: true, lower: true })} and{' '}
          {t('label.section', { plural: true, lower: true })} they look after — and on each, whether they can only view it or also edit it.
        </p>
      </div>
      <div role="radiogroup" aria-label="Where" className="grid grid-cols-2 gap-2 max-[700px]:grid-cols-1">
        {choice('role', 'Where their role reaches', `${cap(scopeWords(roleScope, t))} — with the ticks above`)}
        {choice('places', 'Only the places chosen below', 'Pick them in the structure — View only or Edit on each')}
      </div>
      {mode === 'places' && (!s ? <SkeletonLines rows={6} /> : <PlaceTree s={s} value={value} onChange={onChange} editable={editable} />)}
    </section>
  );
}

/** The structure as a tree: No access / View only / Edit on every row; a level covers everything under it. */
function PlaceTree({ s, value, onChange, editable }: { s: Structure; value: Place[]; onChange: (v: Place[]) => void; editable: boolean }) {
  const t = useTerm();
  const rows = useMemo(() => buildRows(s, t), [s, t]);
  const flat = useMemo(() => flatten(rows), [rows]);
  const label = (n: AreaNode) => areaLabel(s, n, t('label.section'));
  // Open the way to what's chosen (or the first degree).
  const [open, setOpen] = useState<Set<string>>(() => {
    const keys = new Set<string>();
    for (const f of flat) if (value.some((p) => covers(f.row.node, p) && !same(f.row.node, p))) keys.add(f.row.key);
    if (!keys.size && rows[0]) keys.add(rows[0].key);
    return keys;
  });
  const [find, setFind] = useState('');
  const needle = find.trim().toLowerCase();
  const hits = useMemo(() => {
    if (!needle) return null;
    const keep = new Set<string>();
    for (const f of flat)
      if (`${f.row.label} ${f.row.sub}`.toLowerCase().includes(needle)) {
        keep.add(f.row.key);
        for (const p of f.path) keep.add(p.key);
      }
    return keep;
  }, [flat, needle]);
  const parents = flat.filter((f) => f.row.children.length).map((f) => f.row.key);
  const allOpen = parents.every((k) => open.has(k));
  const toggle = (k: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  // Set (or clear) a row's own access; places under it that add nothing go (all under Edit, View only ones under View only).
  const set = (n: AreaNode, a: Access | null) => {
    let next = value.filter((p) => !same(p, n));
    if (a) {
      next = next.filter((p) => !(covers(n, p) && (a === 'MANAGE' || p.access === 'VIEW')));
      next.push({ degreeId: n.degreeId, departmentId: n.departmentId ?? null, batchId: n.batchId ?? null, sectionId: n.sectionId ?? null, access: a });
    }
    onChange(next);
  };
  // What a row gets from above: Edit if any place above is Edit, else View only — and from where (the nearest).
  const fromAbove = (n: AreaNode) => {
    const above = value.filter((p) => !same(p, n) && covers(p, n));
    if (!above.length) return null;
    const access: Access = above.some((p) => p.access === 'MANAGE') ? 'MANAGE' : 'VIEW';
    const by = above.filter((p) => p.access === access).sort((a, b) => keyOf(b).length - keyOf(a).length)[0]!;
    return { access, from: label(by) };
  };

  const row = (r: Row, depth: number): ReactNode => {
    if (hits && !hits.has(r.key)) return null;
    const isOpen = hits ? true : open.has(r.key);
    const own = value.find((p) => same(p, r.node))?.access ?? null;
    const up = fromAbove(r.node);
    const inside = isOpen ? 0 : value.filter((p) => !same(p, r.node) && covers(r.node, p)).length;
    return (
      <li key={r.key} role="treeitem" aria-expanded={r.children.length ? isOpen : undefined} aria-selected={!!own}>
        <div
          className={cx(
            'flex items-center gap-2.5 border-b border-line-soft py-2 pr-3 transition-colors',
            own === 'MANAGE' ? 'bg-accent-row/60' : own === 'VIEW' ? 'bg-subtle' : up ? 'bg-subtle/40' : 'hover:bg-hover',
            r.muted && !own && 'opacity-70',
          )}
          style={{ paddingLeft: 10 + depth * 24 }}
        >
          {r.children.length ? (
            <button
              type="button"
              aria-label={`${isOpen ? 'Close' : 'Open'} ${r.label}`}
              onClick={() => toggle(r.key)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-6 text-ink-4 hover:bg-shell hover:text-ink"
            >
              <Icon name="chevRight" size={14} className={cx('transition-transform duration-200', isOpen && 'rotate-90')} />
            </button>
          ) : (
            <span className="w-6 shrink-0" aria-hidden="true" />
          )}
          <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8', own ? 'bg-accent-soft text-accent-ink' : 'bg-shell text-ink-3')}>
            <Icon name={LEVEL_ICON[r.level]} size={15} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="flex min-w-0 items-baseline gap-2">
              <b className={cx('truncate text-13', r.level === 'degree' ? 'font-semibold' : 'font-medium', 'text-ink')}>{r.label}</b>
              {inside > 0 && <span className="shrink-0 rounded-full bg-accent-row px-1.5 text-115 font-medium text-accent-ink">{inside} inside</span>}
            </span>
            <span className="truncate text-12 text-ink-3">{r.sub}</span>
          </span>
          <AccessPick name={r.label} own={own} up={up} disabled={!editable} onChange={(a) => set(r.node, a)} />
        </div>
        {r.children.length > 0 && isOpen && <ul role="group">{r.children.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/* What's chosen, in words */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-12 font-medium text-ink-3">Chosen</span>
        {value.length ? (
          value.map((p) => (
            <span
              key={keyOf(p)}
              className={cx(
                'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border pl-2.5 text-12 font-medium',
                p.access === 'MANAGE' ? 'border-accent-soft bg-accent-row/70 text-accent-ink' : 'border-line bg-subtle text-ink-2',
                editable ? 'pr-0.5' : 'pr-2.5',
              )}
            >
              <span className="truncate">{label(p)}</span>
              <span className="shrink-0 font-normal opacity-80">· {p.access === 'MANAGE' ? 'Edit' : 'View only'}</span>
              {editable && (
                <button
                  type="button"
                  aria-label={`Remove ${label(p)}`}
                  onClick={() => set(p, null)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full opacity-70 hover:bg-white hover:opacity-100"
                >
                  <Icon name="x" size={12} />
                </button>
              )}
            </span>
          ))
        ) : (
          <span className="text-12 text-warn-text">Nothing yet — pick View only or Edit on a row below. Until then they keep their role’s reach.</span>
        )}
      </div>
      <div className="overflow-hidden rounded-10 border border-line">
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-subtle px-3 py-2">
          <div className="relative min-w-[220px] flex-1">
            <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
            <Input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder={`Find a ${t('label.degree', { lower: true })}, ${t('label.department', { lower: true })}, ${t('label.batch', { lower: true })} or ${t('label.section', { lower: true })}`}
              aria-label="Find in the structure"
              className="h-8! bg-white! pl-8! text-13!"
            />
          </div>
          <Button size="sm" variant="ghost" icon="chevDown" onClick={() => setOpen(allOpen ? new Set() : new Set(parents))}>
            {allOpen ? 'Close all' : 'Open all'}
          </Button>
          <span className="ml-auto text-115 font-medium text-group max-[700px]:hidden">Access</span>
        </div>
        <ul role="tree" aria-label="Academic structure" className="max-h-[440px] overflow-y-auto">
          {rows.map((r) => row(r, 0))}
          {hits && hits.size === 0 && <li className="px-4 py-3 text-12 text-ink-3">Nothing matches “{find}”.</li>}
        </ul>
      </div>
      <p className="text-12 text-ink-3">
        A level covers everything under it. <b className="font-medium text-ink-2">View only</b> — they see it in Academic structure and {t('label.semester', { plural: true })}.{' '}
        <b className="font-medium text-ink-2">Edit</b> — they can also add and change what that level allows ({t('label.department', { plural: true, lower: true })} under a{' '}
        {t('label.degree', { lower: true })}, {t('label.batch', { plural: true, lower: true })} and {t('label.course', { plural: true, lower: true })} in a {t('label.department', { lower: true })},{' '}
        {t('label.section', { plural: true, lower: true })} in a {t('label.batch', { lower: true })}, enrollment in a {t('label.section', { lower: true })}).
      </p>
    </div>
  );
}

/** No access / View only / Edit for one row — or what it already gets from above. */
function AccessPick({ name, own, up, disabled, onChange }: { name: string; own: Access | null; up: { access: Access; from: string } | null; disabled: boolean; onChange: (a: Access | null) => void }) {
  if (up?.access === 'MANAGE')
    return (
      <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-8 bg-accent-row px-2.5 text-12 font-medium text-accent-ink" title={`Edit, from ${up.from}`}>
        <Icon name="check" size={12} />
        Edit · from {up.from.split(' › ').pop()}
      </span>
    );
  const opts: Array<{ v: Access | 'NONE'; label: string }> = up
    ? [
        { v: 'VIEW', label: `View only · from ${up.from.split(' › ').pop()}` },
        { v: 'MANAGE', label: 'Edit' },
      ]
    : [
        { v: 'NONE', label: 'No access' },
        { v: 'VIEW', label: 'View only' },
        { v: 'MANAGE', label: 'Edit' },
      ];
  const cur: Access | 'NONE' = own ?? (up ? 'VIEW' : 'NONE');
  return (
    <div role="radiogroup" aria-label={`${name} access`} className="inline-flex shrink-0 rounded-8 bg-shell p-0.5">
      {opts.map((o) => {
        const on = cur === o.v;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.v === 'NONE' || (up && o.v === 'VIEW') ? null : o.v)}
            className={cx(
              'h-7 rounded-6 px-2.5 text-12 whitespace-nowrap transition-colors disabled:cursor-default',
              on ? (o.v === 'MANAGE' ? 'bg-accent font-medium text-white shadow-sm' : 'bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.1)]') : 'text-ink-3 hover:text-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** At the top of Academic structure / Semesters / Enrollment: what this person reaches, or the "View as" preview. */
export function ReachBanner({ s, onExitPreview }: { s: Structure; onExitPreview?: () => void }) {
  const t = useTerm();
  if (s.previewOf)
    return (
      <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-warn-wash px-5 py-2.5 text-13 text-warn-text max-[900px]:px-3">
        <Icon name="eye" size={15} />
        <span>
          Previewing as <b className="font-semibold">{s.previewOf.name}</b> — this is exactly what they see. Nothing can be changed here.
        </span>
        {onExitPreview && (
          <Button size="sm" onClick={onExitPreview} className="ml-auto">
            Exit preview
          </Button>
        )}
      </div>
    );
  const r = reachOf(s);
  if (!r || (!r.manage.length && !r.view.length)) return null;
  const label = (a: AreaNode) => areaLabel(s, a, t('label.section'));
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-accent-row/70 px-5 py-2.5 text-13 text-accent-ink max-[900px]:px-3">
      <Icon name="lock" size={14} />
      {r.manage.length > 0 && (
        <span>
          You manage{' '}
          {r.manage.map((a, i) => (
            <span key={i}>
              {i > 0 && (i === r.manage.length - 1 ? ' and ' : ', ')}
              <b className="font-semibold">{label(a)}</b>
            </span>
          ))}
        </span>
      )}
      {r.view.length > 0 && (
        <span>
          {r.manage.length ? '· you can view ' : 'You can view '}
          {r.view.map((a, i) => (
            <span key={i}>
              {i > 0 && ', '}
              <b className="font-semibold">{label(a)}</b>
            </span>
          ))}
        </span>
      )}
      <span className="text-12 text-ink-3">· only {r.manage.length + r.view.length === 1 ? 'that' : 'those'} show here — ask your college admin for more</span>
    </div>
  );
}
