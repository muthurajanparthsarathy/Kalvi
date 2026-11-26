'use client';

/**
 * Placement → Analytics → Compare: two to four students, drives or companies side by side — the ones picked in the
 * Student / Drive / Company filter. Each keeps one colour throughout (its card, the chart, the table headings).
 *   Students  — who they are; head to head (eligible, accepted, attended, rounds cleared, offers); drive by drive,
 *               the same drive's result for each (different results first, with why); and why they weren't selected.
 *   Drives    — what each was; eligible to selected; round by round pass rates and where most went out; the same
 *               students in more than one (selected in one, out in another — and why); and why students weren't
 *               selected.
 *   Companies — the same over all of each company's drives (a student's best result in each).
 */
import type { ReactNode } from 'react';
import { Status } from '@/components/ui';
import { ChartCard, ChartEmpty, GroupedColumns, RowTable, SERIES } from '@/components/ui/charts';
import { rankOf, reasonOf, REASONS, resultOf, whyNot } from '@/components/placement/reports/Candidates';
import { lpa, packages, STATUS_LABEL, STATUS_TONE, type Drive, type DriveEntry, type Pair, type Student } from '@/components/placement/reports/data';
import { cx, fmt } from '@/lib/format';

export type CompareKind = 'students' | 'drives' | 'companies';
export const COMPARE_MAX = 4;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const deptOf = (x: Student) => x.departmentName || x.department;
const driveName = (d: Drive) => d.roles.join(', ') || 'Drive';
const color = (i: number) => SERIES[i % SERIES.length]!;
const cleared = (e: DriveEntry) => (e.attended ? e.cells.filter((c) => c === 'SELECTED').length : 0);
const took = (e: DriveEntry) => (e.attended ? e.cells.filter((c) => c && c !== 'NOT_PARTICIPATED').length : 0);
const Dot = ({ i }: { i: number }) => <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color(i) }} aria-hidden="true" />;
/** A column heading with its colour. */
const Head = ({ i, children }: { i: number; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5">
    <Dot i={i} />
    {children}
  </span>
);

/** One student's result in one drive: the pill, then why (or the offer). */
function ResultCell({ e, empty = 'Not in this drive' }: { e: DriveEntry | undefined; empty?: string }) {
  if (!e) return <span className="text-12 text-ink-4">{empty}</span>;
  const r = resultOf(e);
  const why = whyNot(e);
  return (
    <span className="flex flex-col items-start gap-0.5">
      <Status tone={r.tone}>{r.label}</Status>
      {e.offer ? (
        <span className="text-12 text-ink-3">
          {e.offer.role || '—'}
          {e.offer.ctc != null ? ` · ${lpa(e.offer.ctc)}` : ''}
        </span>
      ) : (
        why && why.toLowerCase() !== r.label.toLowerCase() && <span className="max-w-[240px] text-12 text-ink-3">{why}</span>
      )}
    </span>
  );
}

/** Side-by-side cards, one per compared thing. */
function Cards({ children, n }: { children: ReactNode; n: number }) {
  return (
    <div className="grid gap-3 max-[1000px]:grid-cols-1!" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {children}
    </div>
  );
}
function Card({ i, title, sub, children }: { i: number; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-12 border border-card bg-white p-4" style={{ borderTop: `3px solid ${color(i)}` }} aria-label={title}>
      <span className="flex flex-col">
        <b className="truncate text-14 font-semibold text-ink">{title}</b>
        <span className="truncate text-12 text-ink-3">{sub}</span>
      </span>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">{children}</dl>
    </section>
  );
}
const Stat = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex min-w-0 flex-col">
    <dt className="text-11 text-ink-4">{label}</dt>
    <dd className="truncate text-13 font-semibold text-ink">{value}</dd>
  </div>
);

/** Why they weren't selected: each result as a row, a column per compared thing (count and share of its drives). */
function ReasonTable({ columns }: { columns: Array<{ key: string; label: string; entries: DriveEntry[] }> }) {
  const rows = REASONS.filter((r) => columns.some((c) => c.entries.some((e) => reasonOf(e) === r)));
  if (!rows.length) return <ChartEmpty>No drives to compare.</ChartEmpty>;
  return (
    <RowTable
      heads={['Result', ...columns.map((c) => c.label)]}
      nums={columns.map((_, i) => i + 1)}
      minWidth={520}
      rows={rows.map((r) => ({
        key: r,
        cells: [
          <span key="r" className={cx(r === 'Selected' ? 'font-semibold text-accent-ink' : 'text-ink-2')}>{r}</span>,
          ...columns.map((c) => {
            const n = c.entries.filter((e) => reasonOf(e) === r).length;
            return n ? (
              <span key={c.key}>
                <b className="font-semibold text-ink">{n}</b> <span className="text-12 text-ink-4">{pct(n, c.entries.length)}%</span>
              </span>
            ) : (
              <span key={c.key} className="text-ink-5">—</span>
            );
          }),
        ],
      }))}
    />
  );
}

/** Students in more than one of the compared (drives or companies): the result in each — different results first. */
function SameStudents({ columns, entryOf, students }: { columns: Array<{ key: string; label: string }>; entryOf: (x: Student, col: string) => DriveEntry | undefined; students: Student[] }) {
  const rows = students
    .map((x) => ({ x, es: columns.map((c) => entryOf(x, c.key)) }))
    .filter((v) => v.es.filter(Boolean).length >= 2)
    .map((v) => {
      const sel = v.es.filter((e) => e?.offer).length;
      const inBoth = v.es.filter(Boolean).length;
      return { ...v, mixed: sel > 0 && sel < inBoth, sel, inBoth };
    })
    .sort((a, b) => Number(b.mixed) - Number(a.mixed) || b.sel - a.sel || a.x.name.localeCompare(b.x.name));
  if (!rows.length) return <ChartEmpty>No student is in more than one of these.</ChartEmpty>;
  const mixed = rows.filter((r) => r.mixed).length;
  const all = rows.filter((r) => r.sel === r.inBoth).length;
  const none = rows.filter((r) => !r.sel).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-13 text-ink-2">
        <b className="font-semibold text-ink">{fmt.int(rows.length)}</b> students are in more than one —{' '}
        <b className="font-semibold text-accent-ink">{fmt.int(mixed)}</b> selected in one but not another, <b className="font-semibold text-ink">{fmt.int(all)}</b> selected in every one,{' '}
        <b className="font-semibold text-ink">{fmt.int(none)}</b> in none.
      </p>
      <RowTable
        heads={['Student', ...columns.map((c) => c.label)]}
        minWidth={300 + columns.length * 220}
        rows={rows.map(({ x, es, mixed: m }) => ({
          key: x.userId,
          cells: [
            <span key="s" className="flex flex-col">
              <b className="font-medium text-ink">{x.name}</b>
              <span className="text-12 text-ink-4">
                <span className="font-mono">{x.roll}</span> · {deptOf(x)}
                {x.cgpa != null ? ` · CGPA ${x.cgpa.toFixed(2)}` : ''}
              </span>
              {m && <span className="mt-0.5 w-fit rounded-full bg-accent-row px-2 text-11 font-medium text-accent-ink">Different results</span>}
            </span>,
            ...es.map((e, i) => <ResultCell key={columns[i]!.key} e={e} empty="Not in it" />),
          ],
        }))}
      />
    </div>
  );
}

// ───────────────────────────── Students ─────────────────────────────

export function CompareStudents({ students, drives, driveKept }: { students: Student[]; drives: Drive[]; driveKept: (d: Drive) => boolean }) {
  const xs = students.slice(0, COMPARE_MAX);
  const byId = new Map(drives.map((d) => [d.id, d]));
  const entries = xs.map((x) => x.drives.filter((e) => (e.eligible || e.invited) && byId.has(e.driveId) && driveKept(byId.get(e.driveId)!)));
  const metrics: Array<[string, (es: DriveEntry[]) => number]> = [
    ['Eligible', (es) => es.filter((e) => e.eligible).length],
    ['Accepted', (es) => es.filter((e) => e.response === 'ACCEPTED').length],
    ['Attended', (es) => es.filter((e) => e.attended).length],
    ['Rounds cleared', (es) => es.reduce((n, e) => n + cleared(e), 0)],
    ['Offers', (es) => es.filter((e) => e.offer).length],
  ];
  // Every drive any of them was in — the ones with different results first, then newest.
  const ids = [...new Set(entries.flat().map((e) => e.driveId))];
  const rows = ids
    .map((id) => {
      const es = entries.map((list) => list.find((e) => e.driveId === id));
      const ranks = new Set(es.filter(Boolean).map((e) => reasonOf(e!)));
      return { d: byId.get(id)!, es, differ: ranks.size > 1 };
    })
    .sort((a, b) => Number(b.differ) - Number(a.differ) || b.d.heldFrom.localeCompare(a.d.heldFrom));
  return (
    <>
      <Cards n={xs.length}>
        {xs.map((x, i) => {
          const es = entries[i]!;
          const best = packages(es.filter((e) => e.offer).map((e) => e.offer!)).high;
          return (
            <Card key={x.userId} i={i} title={x.name} sub={`${x.roll} · ${deptOf(x)} · ${x.batch}`}>
              <Stat label="CGPA" value={x.cgpa != null ? x.cgpa.toFixed(2) : '—'} />
              <Stat label="Arrears" value={x.arrears != null ? String(x.arrears) : '—'} />
              <Stat label="Drives eligible" value={fmt.int(es.filter((e) => e.eligible).length)} />
              <Stat label="Attended" value={fmt.int(es.filter((e) => e.attended).length)} />
              <Stat label="Rounds cleared" value={`${es.reduce((n, e) => n + cleared(e), 0)} of ${es.reduce((n, e) => n + took(e), 0)}`} />
              <Stat label="Offers" value={`${es.filter((e) => e.offer).length}${best != null ? ` · best ${lpa(best)}` : ''}`} />
              <div className="col-span-2">
                <Status tone={STATUS_TONE[x.status]}>{STATUS_LABEL[x.status]}</Status>
              </div>
            </Card>
          );
        })}
      </Cards>

      <ChartCard title="Head to head" sub="in the drives these filters cover">
        <GroupedColumns series={xs.map((x) => ({ key: x.userId, label: x.name }))} groups={metrics.map(([label, fn]) => ({ key: label, label, values: entries.map(fn) }))} />
      </ChartCard>

      <ChartCard title="Drive by drive" sub="the same drive's result for each — different results first, with why">
        {rows.length ? (
          <RowTable
            heads={['Drive', ...xs.map((x) => x.name)]}
            minWidth={300 + xs.length * 220}
            rows={rows.map(({ d, es, differ }) => ({
              key: d.id,
              cells: [
                <span key="d" className="flex flex-col">
                  <b className="font-medium text-ink">{d.company}</b>
                  <span className="text-12 text-ink-4">
                    {driveName(d)} · {d.duration}
                  </span>
                  {differ && <span className="mt-0.5 w-fit rounded-full bg-accent-row px-2 text-11 font-medium text-accent-ink">Different results</span>}
                </span>,
                ...es.map((e, i) => <ResultCell key={xs[i]!.userId} e={e} />),
              ],
            }))}
          />
        ) : (
          <ChartEmpty>None of them is in a drive these filters cover.</ChartEmpty>
        )}
      </ChartCard>

      <ChartCard title="Why not selected" sub="each one's drives, by result">
        <ReasonTable columns={xs.map((x, i) => ({ key: x.userId, label: x.name, entries: entries[i]! }))} />
      </ChartCard>
    </>
  );
}

// ───────────────────────────── Drives ─────────────────────────────

export function CompareDrives({ drives, pairs }: { drives: Drive[]; pairs: Pair[] }) {
  const ds = drives.slice(0, COMPARE_MAX);
  const of = (d: Drive) => pairs.filter((p) => p.d.id === d.id);
  const stages: Array<[string, (p: Pair) => boolean]> = [
    ['Eligible', (p) => p.e.eligible],
    ['Invited', (p) => p.e.invited],
    ['Accepted', (p) => p.e.response === 'ACCEPTED'],
    ['Attended', (p) => p.e.attended],
    ['Selected', (p) => !!p.e.offer],
  ];
  const maxRounds = Math.max(0, ...ds.map((d) => d.rounds.length));
  const students = [...new Map(pairs.filter((p) => ds.some((d) => d.id === p.d.id)).map((p) => [p.x.userId, p.x])).values()];
  return (
    <>
      <Cards n={ds.length}>
        {ds.map((d, i) => {
          const ps = of(d);
          const att = ps.filter((p) => p.e.attended).length;
          const sel = ps.filter((p) => p.e.offer).length;
          return (
            <Card key={d.id} i={i} title={d.company} sub={`${driveName(d)} · ${d.code}`}>
              <Stat label="Held" value={d.duration} />
              <Stat label="Type · mode" value={[d.type, d.mode].filter(Boolean).join(' · ') || '—'} />
              <Stat label="Package" value={d.package ?? 'Not disclosed'} />
              <Stat label="Rounds" value={d.rounds.length ? String(d.rounds.length) : 'None yet'} />
              <Stat label="Attended" value={`${att} of ${ps.filter((p) => p.e.eligible).length} eligible`} />
              <Stat label="Selected" value={`${sel} · ${pct(sel, att)}% of attended`} />
            </Card>
          );
        })}
      </Cards>

      <ChartCard title="From eligible to selected" sub="each drive">
        <GroupedColumns series={ds.map((d) => ({ key: d.id, label: `${d.company} · ${d.code}` }))} groups={stages.map(([label, fn]) => ({ key: label, label, values: ds.map((d) => of(d).filter(fn).length) }))} />
      </ChartCard>

      <ChartCard title="Round by round" sub="cleared of those who took part — where most went out">
        {maxRounds ? (
          <RowTable
            heads={['Drive', ...Array.from({ length: maxRounds }, (_, i) => `Round ${i + 1}`), 'Most went out in']}
            minWidth={320 + maxRounds * 150}
            rows={ds.map((d, i) => {
              const att = of(d).filter((p) => p.e.attended);
              const per = d.rounds.map((r, k) => {
                const cells = att.map((p) => p.e.cells[k]).filter((c) => c && c !== 'NOT_PARTICIPATED');
                return { r, took: cells.length, cleared: cells.filter((c) => c === 'SELECTED').length, out: cells.filter((c) => c === 'NOT_SELECTED' || c === 'NOT_ATTENDED').length };
              });
              const worst = [...per].sort((a, b) => b.out - a.out)[0];
              return {
                key: d.id,
                cells: [
                  <Head key="d" i={i}>
                    <span className="flex flex-col">
                      <b className="font-medium text-ink">{d.company}</b>
                      <span className="text-12 text-ink-4">{d.code}</span>
                    </span>
                  </Head>,
                  ...Array.from({ length: maxRounds }, (_, k) => {
                    const x = per[k];
                    return x ? (
                      <span key={k} className="flex flex-col" title={x.r.name}>
                        <b className="font-semibold text-ink">{x.took ? `${pct(x.cleared, x.took)}%` : '—'}</b>
                        <span className="text-12 text-ink-4">
                          {x.cleared} of {x.took} · {x.r.name}
                        </span>
                      </span>
                    ) : (
                      <span key={k} className="text-ink-5">—</span>
                    );
                  }),
                  worst && worst.out ? `Round ${worst.r.no} · ${worst.r.name} (${worst.out})` : '—',
                ],
              };
            })}
          />
        ) : (
          <ChartEmpty>No rounds recorded for these drives yet.</ChartEmpty>
        )}
      </ChartCard>

      <ChartCard title="Same students, different drives" sub="students in more than one of these — and how each went">
        <SameStudents
          columns={ds.map((d) => ({ key: d.id, label: `${d.company} · ${d.code}` }))}
          students={students}
          entryOf={(x, id) => x.drives.find((e) => e.driveId === id && (e.eligible || e.invited))}
        />
      </ChartCard>

      <ChartCard title="Why not selected" sub="each drive's students, by result">
        <ReasonTable columns={ds.map((d) => ({ key: d.id, label: `${d.company} · ${d.code}`, entries: of(d).map((p) => p.e) }))} />
      </ChartCard>
    </>
  );
}

// ───────────────────────────── Companies ─────────────────────────────

export function CompareCompanies({ companies, pairs }: { companies: Array<{ id: string; name: string }>; pairs: Pair[] }) {
  const cs = companies.slice(0, COMPARE_MAX);
  const of = (id: string) => pairs.filter((p) => p.d.companyId === id);
  const stages: Array<[string, (p: Pair) => boolean]> = [
    ['Eligible', (p) => p.e.eligible],
    ['Accepted', (p) => p.e.response === 'ACCEPTED'],
    ['Attended', (p) => p.e.attended],
    ['Selected', (p) => !!p.e.offer],
  ];
  const students = [...new Map(pairs.filter((p) => cs.some((c) => c.id === p.d.companyId)).map((p) => [p.x.userId, p.x])).values()];
  // A student's best result in a company (over its drives).
  const bestIn = (x: Student, companyId: string) => {
    const ids = new Set(pairs.filter((p) => p.d.companyId === companyId).map((p) => p.d.id));
    return x.drives.filter((e) => ids.has(e.driveId) && (e.eligible || e.invited)).sort((a, b) => rankOf(b) - rankOf(a))[0];
  };
  return (
    <>
      <Cards n={cs.length}>
        {cs.map((c, i) => {
          const ps = of(c.id);
          const drives = [...new Map(ps.map((p) => [p.d.id, p.d])).values()];
          const att = ps.filter((p) => p.e.attended).length;
          const sel = ps.filter((p) => p.e.offer).length;
          const pk = packages(ps.filter((p) => p.e.offer).map((p) => p.e.offer!));
          const rounds = drives.length ? Math.round((drives.reduce((n, d) => n + d.rounds.length, 0) / drives.length) * 10) / 10 : 0;
          return (
            <Card key={c.id} i={i} title={c.name} sub={`${drives.length} ${drives.length === 1 ? 'drive' : 'drives'} · ${[...new Set(drives.flatMap((d) => d.roles))].slice(0, 3).join(', ') || '—'}`}>
              <Stat label="Eligible" value={fmt.int(ps.filter((p) => p.e.eligible).length)} />
              <Stat label="Attended" value={fmt.int(att)} />
              <Stat label="Selected" value={`${sel} · ${pct(sel, att)}% of attended`} />
              <Stat label="Rounds a drive" value={rounds ? String(rounds) : '—'} />
              <Stat label="Highest package" value={pk.high != null ? lpa(pk.high)! : '—'} />
              <Stat label="Average package" value={pk.avg != null ? lpa(pk.avg)! : '—'} />
            </Card>
          );
        })}
      </Cards>

      <ChartCard title="From eligible to selected" sub="all each company's drives">
        <GroupedColumns series={cs.map((c) => ({ key: c.id, label: c.name }))} groups={stages.map(([label, fn]) => ({ key: label, label, values: cs.map((c) => of(c.id).filter(fn).length) }))} />
      </ChartCard>

      <ChartCard title="Same students, different companies" sub="students in more than one of these — their best result in each">
        <SameStudents columns={cs.map((c) => ({ key: c.id, label: c.name }))} students={students} entryOf={bestIn} />
      </ChartCard>

      <ChartCard title="Why not selected" sub="each company's students, by result">
        <ReasonTable columns={cs.map((c) => ({ key: c.id, label: c.name, entries: of(c.id).map((p) => p.e) }))} />
      </ChartCard>
    </>
  );
}
