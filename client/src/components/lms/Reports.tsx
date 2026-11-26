'use client';

/**
 * LMS → Reports: the college's courses read across, rather than one course at a time. Four readings, picked at the top:
 *  - **Courses** — a row per course: where it sits, who teaches it, how many are enrolled, its exercises, the average
 *    mark on marked work, how many passed, and attendance.
 *  - **Enrolment** — a row per person in a course: roll number, section, their course role, standing and when they joined.
 *  - **Marks** — a row per student in a course: handed in, marked, score out of its total, passed, failed, attendance.
 *  - **Consolidated** — one line per student across every course of theirs the report covers.
 *
 * Print opens the college's own print preview (components/reports) — the same one Placement and People use, with its
 * column chooser, page layout, branding and watermark, and its Print and Export. So a printed LMS report comes out on
 * the college's letterhead like every other report, and the settings it keeps are the college's.
 *
 * Courses is read down rather than filtered: click a course for the teaching elements it uses, an element for what is
 * in it, and one of those for every student's standing on it — Completed, Started or Not started. The trail above the
 * table says where you are and takes you back up.
 *
 * Narrow it by degree, department, batch, section, course and status — the picks are held until Generate report (Update
 * report, once something is shown), so the table doesn't move under the reader while they set it up. The dropdowns still
 * narrow each other as they are picked, and the button says when there are picks the table hasn't been read with yet;
 * with nothing changed it reads the report again. Clear puts everything back to every course in reach and reads it at
 * once, without a second click. Search filters what is already shown, as it is typed.
 * The server sends the columns with the rows, so one table draws all four, and the CSV and the preview follow the same shape.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Button, ErrorState, SearchInput, Segmented, Select, SkeletonLines } from '@/components/ui';
import { PrintPreview } from '@/components/reports/PrintPreview';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { useLmsMe } from '@/lib/lms';
import { useMe } from '@/lib/session';
import { LmsFrame } from './Bits';

type Kind = 'courses' | 'enrolment' | 'marks' | 'consolidated';
const KINDS: Array<{ value: Kind; label: string; hint: string }> = [
  { value: 'courses', label: 'Courses', hint: 'A row per course — click one to read it element by element, down to every student' },
  { value: 'enrolment', label: 'Enrolment', hint: 'A row per person in a course — who is enrolled, and since when' },
  { value: 'marks', label: 'Marks', hint: 'A row per student in a course — what they handed in and what it came to' },
  { value: 'consolidated', label: 'Consolidated', hint: 'One line per student, across every course of theirs below' },
];
type Column = { key: string; label: string; kind?: 'num' | 'pct' };
type Row = Record<string, string | number | null>;
type Report = { kind: Kind; columns: Column[]; rows: Row[] };
type Choice = { id: string; label: string };
type Options = { degrees: Choice[]; departments: Choice[]; batches: Choice[]; sections: Choice[]; courses: Choice[] };

const STATES = ['ALL', 'PUBLISHED', 'DRAFT', 'ARCHIVED'] as const;
/** What the filter row holds. Picked into `draft`, read into the table on Generate report as `applied`. */
type Filters = { degreeId: string; departmentId: string; batchId: string; sectionId: string; courseId: string; status: (typeof STATES)[number] };
const NO_FILTERS: Filters = { degreeId: '', departmentId: '', batchId: '', sectionId: '', courseId: '', status: 'ALL' };
/** A share from 0 to 1 reads as a whole percentage; a number keeps at most two decimals; nothing reads as a dash. */
const show = (v: Row[string] | undefined, kind?: Column['kind']) =>
  v === null || v === undefined || v === '' ? '' : kind === 'pct' ? `${Math.round(Number(v) * 100)}%` : kind === 'num' ? String(Math.round(Number(v) * 100) / 100) : String(v);

export function LmsReports() {
  const me = useMe();
  const lms = useLmsMe();
  const [kind, setKind] = useState<Kind>('courses');
  /** What the dropdowns show (`draft`) and what the table was read with (`applied`) — Generate report moves one to the other. */
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [applied, setApplied] = useState<Filters>(NO_FILTERS);
  /** Those filters in words, kept from the moment they were applied, since the lists narrow as the draft changes. */
  const [appliedWhere, setAppliedWhere] = useState('');
  const set = (patch: Partial<Filters>) => setDraft((f) => ({ ...f, ...patch }));
  const { degreeId, departmentId, batchId, sectionId, courseId } = draft;
  /** How far into a course the reader has clicked: the course, then one of its elements, then one thing in it. */
  const [into, setInto] = useState<{ id: string; label: string } | null>(null);
  const [element, setElement] = useState<string | null>(null);
  const [item, setItem] = useState<{ id: string; label: string } | null>(null);
  const up = (to: 'top' | 'course' | 'element') => {
    if (to === 'top') setInto(null);
    if (to === 'top' || to === 'course') setElement(null);
    setItem(null);
  };
  const [search, setSearch] = useState('');
  const [printing, setPrinting] = useState(false);

  // The filters narrow each other: each list is read back for what is picked, so only what still applies is offered.
  const picked = { ...(degreeId ? { degreeId } : {}), ...(departmentId ? { departmentId } : {}), ...(batchId ? { batchId } : {}), ...(sectionId ? { sectionId } : {}), ...(courseId ? { courseId } : {}) };
  const o = useQuery({
    queryKey: ['lms', 'reports', 'options', picked],
    queryFn: () => api.get<Options>(`/lms/reports/options?${new URLSearchParams(picked).toString()}`),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });
  const params = {
    kind,
    ...(applied.degreeId ? { degreeId: applied.degreeId } : {}),
    ...(applied.departmentId ? { departmentId: applied.departmentId } : {}),
    ...(applied.batchId ? { batchId: applied.batchId } : {}),
    ...(applied.sectionId ? { sectionId: applied.sectionId } : {}),
    ...(applied.courseId ? { courseId: applied.courseId } : {}),
    ...(into ? { into: into.id } : {}),
    ...(element ? { element } : {}),
    ...(item ? { item: item.id } : {}),
    status: applied.status,
  };
  // How far down Courses is read: each click goes one deeper, and the student level is the end of it.
  const level = kind !== 'courses' ? null : item ? 'students' : element ? 'items' : into ? 'elements' : 'courses';
  const opens = level && level !== 'students';
  const q = useQuery({
    queryKey: ['lms', 'reports', params],
    queryFn: () => api.get<Report>(`/lms/reports?${new URLSearchParams(params as Record<string, string>).toString()}`),
    placeholderData: (prev) => prev,
  });

  // A choice the narrowed lists no longer offer is dropped from the draft, so what is picked is always on offer.
  useEffect(() => {
    const d = o.data;
    if (!d) return;
    setDraft((f) => {
      const gone = { ...(f.courseId && !d.courses.some((x) => x.id === f.courseId) ? { courseId: '' } : {}), ...(f.sectionId && !d.sections.some((x) => x.id === f.sectionId) ? { sectionId: '' } : {}) };
      return Object.keys(gone).length ? { ...f, ...gone } : f;
    });
  }, [o.data]);

  /** Those filters in words, for the line under the table and the printed page. */
  const wordsFor = (f: Filters) =>
    [o.data?.degrees.find((d) => d.id === f.degreeId)?.label, o.data?.departments.find((d) => d.id === f.departmentId)?.label, o.data?.batches.find((b) => b.id === f.batchId)?.label, o.data?.sections.find((x) => x.id === f.sectionId)?.label, o.data?.courses.find((c) => c.id === f.courseId)?.label, f.status === 'ALL' ? null : f.status.toLowerCase()]
      .filter(Boolean)
      .join(' · ');
  /** Picks the table hasn't been read with yet. */
  const dirty = (Object.keys(NO_FILTERS) as Array<keyof Filters>).some((k) => draft[k] !== applied[k]);
  /** Generate report: read the table with what is picked (and start again at the top of a drill-down). Nothing picked
   *  since last time — read it again, so the figures are fresh. */
  const generate = () => {
    if (!dirty) return void q.refetch();
    setApplied(draft);
    setAppliedWhere(wordsFor(draft));
    up('top');
  };
  /** Anything narrowing what is shown — the picks, the search, or how far a course has been read into. */
  const anyFilter = (Object.keys(NO_FILTERS) as Array<keyof Filters>).some((k) => draft[k] !== NO_FILTERS[k] || applied[k] !== NO_FILTERS[k]) || !!search.trim() || !!into;
  /** Clear: back to every course in reach, read again at once — no second click on Generate report. */
  const clear = () => {
    setDraft(NO_FILTERS);
    setApplied(NO_FILTERS);
    setAppliedWhere('');
    setSearch('');
    up('top');
  };

  const columns = q.data?.columns ?? [];
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    const all = q.data?.rows ?? [];
    return t ? all.filter((r) => columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(t))) : all;
  }, [q.data, columns, search]);

  const title = KINDS.find((k) => k.value === kind)!.label;
  const trail = [into?.label, element, item?.label].filter(Boolean).join(' › ');
  const where = [trail || null, appliedWhere || null].filter(Boolean).join(' · ');

  /** This report as the print preview reads it: its columns as fields, its rows as one group's lines. */
  const spec = useMemo<ReportSpec>(
    () => ({
      id: `lms-report-${kind}${level && level !== 'courses' ? `-${level}` : ''}`,
      fields: columns.map((c) => ({ key: c.key, label: c.label, section: 'Report', level: 'line' as const, num: c.kind === 'num' || c.kind === 'pct', on: true })),
      layout: { title: `${title} report`, signatory: 'Head of the department', orientation: columns.length > 8 ? 'landscape' : 'portrait' },
      filename: `lms-${kind}-report`,
      groupNoun: ['row', 'rows'],
      empty: 'No courses match — or they have no one on them.',
    }),
    [columns, kind, level, title],
  );
  const data = useMemo<ReportData>(
    () => ({
      title: `${title} report`,
      filters: where,
      counts: `${rows.length} row${rows.length === 1 ? '' : 's'}`,
      generated: fmt.dayTime(new Date()),
      college: {
        name: me.data?.college?.name ?? 'Kalvi',
        initials: me.data?.college?.initials ?? 'K',
        brandColor: me.data?.college?.brandColor ?? '#17181b',
        code: me.data?.college?.code ?? '',
        meta: ['LMS', me.data?.college?.academicYear && `AY ${me.data.college.academicYear}`].filter(Boolean).join(' · '),
      },
      summary: [['Rows', rows.length], ['Columns', columns.length]],
      // One group: an LMS report is a flat table, and the preview merges nothing when every column is a line column.
      groups: [{ key: kind, head: {}, lines: rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, show(r[c.key], c.kind) || null]))) }],
    }),
    [columns, rows, kind, title, where, me.data],
  );

  const download = () => {
    const lines = [columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => show(r[c.key], c.kind)))];
    const csv = lines.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `lms-${kind}-report.csv` }).click();
    URL.revokeObjectURL(url);
  };


  if (lms.data && !lms.data.reports) return <LmsFrame crumbs={['Reports']} title="Reports" intro="You don’t have access to the college’s reports." wide><ErrorState message="Ask an LMS admin for the Reports permission." /></LmsFrame>;

  return (
    <LmsFrame
      crumbs={['Reports']}
      title="Reports"
      intro="The college’s courses read across — who is enrolled, how their work is going, and one line per student over all of it. Print it, or export it."
      wide
    >
      <div className="flex flex-col gap-3">
        {/* Which reading, and what to do with it — Print and Export sit with the report they take, not up in the page's title. */}
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<Kind> label="Report" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k.value, label: k.label }))} />
          <span className="ml-auto flex items-center gap-2">
            <Button size="sm" icon="file" disabled={!rows.length} onClick={() => setPrinting(true)}>
              Print / PDF
            </Button>
            <Button size="sm" variant="primary" icon="download" disabled={!rows.length} onClick={download}>
              Export CSV
            </Button>
          </span>
        </div>
        <p className="text-12 text-ink-3">{KINDS.find((k) => k.value === kind)!.hint}</p>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search the report" placeholder="Search…" value={search} onChange={setSearch} className="h-9 min-w-[200px] flex-1" />
          <Select aria-label="Degree" value={degreeId} onChange={(e) => set({ degreeId: e.target.value })} className="h-9 w-[160px]">
            <option value="">All degrees</option>
            {(o.data?.degrees ?? []).map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </Select>
          <Select aria-label="Department" value={departmentId} onChange={(e) => set({ departmentId: e.target.value })} className="h-9 w-[200px]">
            <option value="">All departments</option>
            {(o.data?.departments ?? []).map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </Select>
          <Select aria-label="Batch" value={batchId} onChange={(e) => set({ batchId: e.target.value })} className="h-9 w-[150px]">
            <option value="">All batches</option>
            {(o.data?.batches ?? []).map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </Select>
          <Select aria-label="Section" value={sectionId} onChange={(e) => set({ sectionId: e.target.value })} className="h-9 w-[200px]">
            <option value="">All sections{o.data ? ` (${o.data.sections.length})` : ''}</option>
            {(o.data?.sections ?? []).map((x) => (
              <option key={x.id} value={x.id}>{x.label}</option>
            ))}
          </Select>
          <Select aria-label="Course" value={courseId} onChange={(e) => set({ courseId: e.target.value })} className="h-9 w-[220px]">
            <option value="">All courses{o.data ? ` (${o.data.courses.length})` : ''}</option>
            {(o.data?.courses ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </Select>
          <Select aria-label="Status" value={draft.status} onChange={(e) => set({ status: e.target.value as (typeof STATES)[number] })} className="h-9 w-[140px]">
            {STATES.map((x) => (
              <option key={x} value={x}>{x === 'ALL' ? 'Any status' : `${x[0]}${x.slice(1).toLowerCase()}`}</option>
            ))}
          </Select>
          <span className="ml-auto flex items-center gap-2">
            {dirty && (
              <button type="button" onClick={() => setDraft(applied)} className="mr-1 text-12 text-link hover:underline">
                Undo the changes
              </button>
            )}
            {anyFilter && (
              <Button icon="x" onClick={clear} className="h-9">
                Clear
              </Button>
            )}
            <Button icon="filter" variant="primary" onClick={generate} className="h-9">
              {dirty ? 'Update report' : 'Generate report'}
            </Button>
          </span>
        </div>
        {dirty && (
          <p className="rounded-8 bg-[#FFF8F2] px-3 py-2 text-12 text-[#8A4B0F]">
            The table below is still the last report. Update report reads it again with what is picked.
          </p>
        )}
        {into && (
          <nav aria-label="Where you are" className="flex flex-wrap items-center gap-1 text-13">
            <button type="button" onClick={() => up('top')} className="font-medium text-link hover:underline">
              Courses
            </button>
            <span className="text-ink-4">›</span>
            {element ? (
              <button type="button" onClick={() => up('course')} className="font-medium text-link hover:underline">
                {into.label}
              </button>
            ) : (
              <span className="font-semibold text-ink">{into.label}</span>
            )}
            {element && <span className="text-ink-4">›</span>}
            {element && (item ? (
              <button type="button" onClick={() => up('element')} className="font-medium text-link hover:underline">
                {element}
              </button>
            ) : (
              <span className="font-semibold text-ink">{element}</span>
            ))}
            {item && <span className="text-ink-4">›</span>}
            {item && <span className="font-semibold text-ink">{item.label}</span>}
          </nav>
        )}
        {level === 'courses' && !!rows.length && <span className="text-12 text-ink-3">Click a course to read it element by element, down to every student.</span>}
        <span className="num text-12 text-ink-3">
          {q.isFetching ? 'Reading…' : `${rows.length} row${rows.length === 1 ? '' : 's'}`}
          {where ? ` · ${where}` : ''}
          {!where && !q.isFetching ? ` · every course in reach` : ''}
        </span>
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <SkeletonLines rows={10} />
        ) : !rows.length ? (
          <p className="rounded-10 border border-dashed border-card px-4 py-10 text-center text-13 text-ink-3">Nothing to report yet — no courses match, or they have no one on them.</p>
        ) : (
          <div className={cx('overflow-auto rounded-10 border border-card bg-white transition-opacity', q.isFetching && 'opacity-70')}>
            <table className="w-full border-collapse text-13">
              <thead className="sticky top-0 z-[1]">
                <tr className="bg-[#F6F1EA] text-left text-12 text-ink-2">
                  <th className="w-10 border-b border-r border-line px-2 py-2 text-right font-semibold">#</th>
                  {columns.map((c) => (
                    <th key={c.key} className={cx('whitespace-nowrap border-b border-r border-line px-3 py-2 font-semibold text-ink last:border-r-0', c.kind && 'text-right')}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const open =
                    opens && r.id != null
                      ? () => {
                          if (level === 'courses') setInto({ id: String(r.id), label: `${r.code ?? ''} — ${r.title ?? ''}`.trim() });
                          else if (level === 'elements') setElement(String(r.id));
                          else setItem({ id: String(r.id), label: String(r.name ?? '') });
                        }
                      : null;
                  return (
                  <tr
                    key={i}
                    {...(open ? { onClick: open, tabIndex: 0, onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && open(), role: 'button' as const, title: 'Open' } : {})}
                    className={cx('border-b border-line-soft last:border-0', i % 2 === 1 && 'bg-[#FBFBFA]', open && 'cursor-pointer hover:bg-[#F1F5FF]')}
                  >
                    <td className="num border-r border-line px-2 py-2 text-right text-12 text-ink-4">{i + 1}</td>
                    {columns.map((c) => (
                      <td key={c.key} className={cx('border-r border-line px-3 py-2 last:border-r-0', c.kind ? 'num whitespace-nowrap text-right text-ink-2' : 'text-ink')}>
                        {show(r[c.key], c.kind) || <span className="text-ink-4">—</span>}
                      </td>
                    ))}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <PrintPreview open={printing} onClose={() => setPrinting(false)} data={data} spec={spec} />
    </LmsFrame>
  );
}
