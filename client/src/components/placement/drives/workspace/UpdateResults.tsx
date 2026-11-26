'use client';

/**
 * Update round results: a tab per round; mark each participant Selected, Not selected or Not attended (one by one or
 * in bulk) — students still without one are listed first — add
 * a score and remarks, then save as a draft or publish. Publishing needs a result for every participant and tells
 * each of them; a round opens only once the round before is finished (everyone there has a published result).
 * One toolbar row: search, Result, Batch, Degree, Department, Section, sort, Save. Filters only change what shows —
 * saving always covers the whole round.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BulkBar, BulkButton, Button, Checkbox, Dialog, EmptyState, ErrorState, Input, MultiSelect, Notice, Popover, Select, useToast } from '@/components/ui';
import { ClearFilters, ListPager, SearchField, ToolbarSelect } from '@/components/placement/ListControls';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { CELL_LABEL, type DriveDetail } from '@/lib/placementDrives';
import { byName, byRoll, FiltersToggle, invalidateDrive, matchesPerson, optionsOf, PAGE_SIZES, pass, ProgrammeCell, ProgrammeHead, sectionOf, sectionOptions, StudentCell, StudentHead, TableLoading } from './shared';
import { Icon } from '@/lib/icons';
import styles from './workspace.module.css';

type Result = 'SELECTED' | 'NOT_SELECTED' | 'NOT_ATTENDED' | 'NOT_UPDATED';
/** `role` / `ctc` — an offer recorded earlier for a Selected student in the last round (kept as it is; no longer asked for). */
type Participant = { userId: string; name: string; image?: string | null; roll: string | null; degree: string; department: string; batch: string; section: string; result: Result; score: string; remarks: string; role?: string; ctc?: string; notified: boolean };
type RoundResults = {
  round: { no: number; name: string; publishedAt: string | null; complete?: boolean; open?: boolean; last?: boolean; roles?: string[] };
  previous?: { no: number; name: string; participants: number; decided: number; complete: boolean } | null;
  items: Participant[];
};
type Sort = 'roll' | 'name' | 'result';
const RESULTS: Result[] = ['NOT_UPDATED', 'SELECTED', 'NOT_SELECTED', 'NOT_ATTENDED'];
/** What can be marked: a decision. "Not updated" is only where every student starts. */
const CHOICES: Result[] = ['SELECTED', 'NOT_SELECTED', 'NOT_ATTENDED'];
const RESULT_CLASS: Record<Result, string> = { SELECTED: styles.segOk!, NOT_SELECTED: styles.segNo!, NOT_ATTENDED: styles.segAbsent!, NOT_UPDATED: styles.segOpen! };
const RESULT_LABEL = Object.fromEntries(RESULTS.map((r) => [r, CELL_LABEL[r]!])) as Record<Result, string>;
const differs = (a: Participant, b: Participant | undefined) => !b || a.result !== b.result || a.score !== b.score || a.remarks !== b.remarks || (a.role ?? '') !== (b.role ?? '') || (a.ctc ?? '') !== (b.ctc ?? '');
/** A package in lakhs a year: up to 3 digits, 2 decimals. */

export function UpdateResults({ d, initialRound, onDirtyChange }: { d: DriveDetail; initialRound?: number; onDirtyChange: (unsaved: number) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [no, setNo] = useState(() => (initialRound && d.rounds.some((r) => r.no === initialRound) ? initialRound : (d.rounds[0]?.no ?? 1)));
  const key = ['placement', 'drives', 'round-results', d.id, no];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<RoundResults>(`/placement/drives/${d.id}/rounds/${no}/results`) });
  const [rows, setRows] = useState<Participant[]>([]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<string[]>([]);
  const [batches, setBatches] = useState<string[]>([]);
  const [degrees, setDegrees] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sections, setSections] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('roll');
  // A count above the table, clicked: just those students — the ones it counted then, so a row stays while it's marked.
  const [pin, setPin] = useState<{ result: Result; ids: Set<string> } | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  // Which rounds have published results (for the tab markers).
  const roundsQ = useQuery({ queryKey: ['placement', 'drives', 'rounds', d.id], queryFn: () => api.get<{ rounds: Array<{ no: number; name: string; resultsPublishedAt?: string | null; participants: number; decided?: number; complete?: boolean; open?: boolean }> }>(`/placement/drives/${d.id}/rounds`) });
  const progress = (n: number) => roundsQ.data?.rounds.find((r) => r.no === n);
  // Finished = every participant has a published result; a round opens once the one before is finished.
  const finished = (n: number) => !!progress(n)?.complete;
  const isOpen = (n: number) => progress(n)?.open !== false;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [switchTo, setSwitchTo] = useState<number | null>(null);
  useEffect(() => setRows(q.data?.items ?? []), [q.data]);
  useEffect(() => (setSel(new Set()), setPage(1), setPin(null)), [no]);
  useEffect(() => setPage(1), [search, results, batches, degrees, departments, sections, sort, pageSize, pin]);

  const saved = useMemo(() => new Map((q.data?.items ?? []).map((x) => [x.userId, x])), [q.data]);
  const changed = useMemo(() => rows.filter((r) => differs(r, saved.get(r.userId))), [rows, saved]);
  useEffect(() => onDirtyChange(changed.length), [changed.length, onDirtyChange]);
  useEffect(() => () => onDirtyChange(0), [onDirtyChange]);
  // Leaving the page with unsaved results asks first.
  useEffect(() => {
    if (!changed.length) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length]);

  const save = useMutation({
    mutationFn: (publish: boolean) => api.put<RoundResults & { saved: number; notified: number }>(`/placement/drives/${d.id}/rounds/${no}/results`, { entries: rows.map((r) => ({ userId: r.userId, result: r.result, score: r.score, remarks: r.remarks, role: r.result === 'SELECTED' ? r.role ?? '' : '', ctc: r.result === 'SELECTED' ? r.ctc ?? '' : '' })), publish }),
    onSuccess: (r, publish) => {
      qc.setQueryData(key, { round: r.round, items: r.items });
      invalidateDrive(qc, d.id);
      setConfirm(false);
      toast({ message: publish ? `Results published · ${fmt.int(r.notified)} student${r.notified === 1 ? '' : 's'} notified` : `Saved as draft · students aren’t told until you publish` });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  const set = (ids: Set<string> | string, patch: Partial<Participant>) => setRows((cur) => cur.map((r) => ((typeof ids === 'string' ? r.userId === ids : ids.has(r.userId)) ? { ...r, ...patch } : r)));
  // Filter and sort on the saved result, so a row doesn't jump or vanish the moment it's marked.
  const savedResult = (x: Participant) => (saved.get(x.userId) ?? x).result;
  const filtered = useMemo(
    () =>
      rows
        .filter((x) => (!pin || pin.ids.has(x.userId)) && matchesPerson(search, x) && pass(results, (saved.get(x.userId) ?? x).result) && pass(batches, x.batch) && pass(degrees, x.degree) && pass(departments, x.department) && pass(sections, sectionOf(x)))
        .sort((a, b) => {
          // Students still without a result come first — by their saved result, so a row doesn't jump while it's marked.
          const open = Number(savedResult(b) === 'NOT_UPDATED') - Number(savedResult(a) === 'NOT_UPDATED');
          return open || (sort === 'name' ? byName(a, b) : sort === 'result' ? RESULTS.indexOf(savedResult(a)) - RESULTS.indexOf(savedResult(b)) || byRoll(a, b) : byRoll(a, b));
        }),
    [rows, saved, search, results, batches, degrees, departments, sections, sort, pin],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageNo = Math.min(page, pages);
  const visible = filtered.slice((pageNo - 1) * pageSize, pageNo * pageSize);
  const drafts = (q.data?.items ?? []).filter((x) => x.result !== 'NOT_UPDATED' && !x.notified).length;
  const counts = { sel: rows.filter((r) => r.result === 'SELECTED').length, not: rows.filter((r) => r.result === 'NOT_SELECTED').length, absent: rows.filter((r) => r.result === 'NOT_ATTENDED').length, open: rows.filter((r) => r.result === 'NOT_UPDATED').length };
  const filtering = !!pin || !!search.trim() || results.length > 0 || batches.length > 0 || degrees.length > 0 || departments.length > 0 || sections.length > 0;
  const clearAll = () => (setSearch(''), setResults([]), setBatches([]), setDegrees([]), setDepartments([]), setSections([]), setPin(null));
  const pinTo = (result: Result) => setPin((cur) => (cur?.result === result ? null : { result, ids: new Set(rows.filter((r) => r.result === result).map((r) => r.userId)) }));
  const manage = d.can.manage;
  const allOnPage = visible.length > 0 && visible.every((x) => sel.has(x.userId));
  const someOnPage = visible.some((x) => sel.has(x.userId));
  const togglePage = (on: boolean) => setSel((cur) => { const n = new Set(cur); visible.forEach((x) => (on ? n.add(x.userId) : n.delete(x.userId))); return n; });
  const toggle = (id: string, on: boolean) => setSel((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const mark = (result: Result) => (set(sel, { result }), setSel(new Set()));
  const pickRound = (n: number) => (n === no || !isOpen(n) ? undefined : changed.length ? setSwitchTo(n) : setNo(n));
  const isLast = d.rounds[d.rounds.length - 1]?.no === no;
  const nextRound = d.rounds[d.rounds.findIndex((r) => r.no === no) + 1];
  // "Selected" says where it leads: on to the next round, or — in the last round — a final selection (every round cleared).
  const selLabel = nextRound ? `Selected → Round ${nextRound.no}` : 'Final selected';
  const selHint = nextRound ? `Selected — moves on to round ${nextRound.no} · ${nextRound.name}` : 'Final selected — cleared every round of the drive';
  const HINT: Partial<Record<Result, string>> = { SELECTED: selHint, NOT_SELECTED: 'Not selected — out of the drive', NOT_ATTENDED: 'Didn’t attend this round — out of the drive' };
  const locked = q.data?.round.open === false;
  const prev = q.data?.previous;
  const roundName = d.rounds.find((r) => r.no === no)?.name ?? q.data?.round.name ?? '';

  return (
    <div className={styles.content}>
      {/* A tab per round: a tick once it's finished, a lock until the round before is. */}
      {d.rounds.length > 0 && (
        <div className={styles.roundTabs} role="tablist" aria-label="Rounds">
          {d.rounds.map((r, i) => {
            const on = r.no === no;
            const done = finished(r.no);
            const shut = !isOpen(r.no) && !on;
            const before = d.rounds[i - 1];
            return (
              <button
                key={r.no}
                type="button"
                role="tab"
                aria-selected={on}
                aria-disabled={shut || undefined}
                onClick={() => pickRound(r.no)}
                className={cx(styles.roundTab, on && styles.roundTabOn, shut && styles.roundTabLocked)}
                title={shut && before ? `Opens once every round ${before.no} result is published` : done ? 'Finished — every student has a published result' : 'Not finished yet'}
              >
                Round {r.no} · {r.name}
                {shut ? <Icon name="lock" size={11} /> : done && <Icon name="check" size={12} strokeWidth={2.6} className={styles.roundTabDone} />}
              </button>
            );
          })}
        </div>
      )}

      {/* Row 1: search, Show / Hide filters, Save. Row 2 (when shown): Result, Batch, Degree, Department, Section, sort. */}
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <SearchField value={search} onChange={setSearch} label="Search participants" placeholder="Search by student name or roll number" className={styles.searchWide} />
        </div>
        <div className={styles.actions}>
          <FiltersToggle open={showFilters} onToggle={() => setShowFilters((v) => !v)} active={[results, batches, degrees, departments, sections].filter((v) => v.length).length} controls="result-filters" />
          {manage && !locked && (
            // One Save button; hover or click shows the two ways to save.
            <Popover
              label="Save results"
              role="menu"
              align="right"
              width={340}
              trigger={({ open, toggle, ref }) => (
                <Button ref={ref} variant="primary" icon="check" iconRight="chevDown" loading={save.isPending && !confirm} aria-haspopup="menu" aria-expanded={open} onClick={toggle} onMouseEnter={() => !open && toggle()} className={cx(styles.primary, changed.length > 0 && 'save-due')} title={changed.length ? `${fmt.int(changed.length)} unsaved change${changed.length === 1 ? '' : 's'}` : undefined}>
                  Save
                  {/* Re-keyed on every change, so the count gives a small bump each time. */}
                  {changed.length > 0 && <span key={changed.length} className={cx(styles.primaryCount, 'save-bump')}>{fmt.int(changed.length)}</span>}
                </Button>
              )}
            >
              {(close) => (
                <div className={styles.saveMenu}>
                  <button type="button" role="menuitem" disabled={!changed.length} onClick={() => (close(), save.mutate(false))} className={styles.saveOption}>
                    <span className={styles.saveIcon}><Icon name="file" size={15} /></span>
                    <span className={styles.saveText}>
                      <b>Save as draft{changed.length ? ` · ${fmt.int(changed.length)} change${changed.length === 1 ? '' : 's'}` : ''}</b>
                      <small>{changed.length ? 'Keeps your marks on this page only. Students aren’t told, and the next round, results and reports don’t change.' : 'No changes to save yet.'}</small>
                    </span>
                  </button>
                  <button type="button" role="menuitem" disabled={!rows.length || counts.open > 0} onClick={() => (close(), setConfirm(true))} className={styles.saveOption}>
                    <span className={cx(styles.saveIcon, styles.saveIconPublish)}><Icon name="mail" size={15} /></span>
                    <span className={styles.saveText}>
                      <b>Save and publish results</b>
                      <small>
                        {counts.open > 0
                          ? `Mark every student first — ${fmt.int(counts.open)} still ${counts.open === 1 ? 'has' : 'have'} no result. Publishing tells each student theirs.`
                          : 'Every student is told their result by email and in their inbox. Selected students move on to the next round, and results and reports update.'}
                      </small>
                    </span>
                  </button>
                </div>
              )}
            </Popover>
          )}
        </div>
      </div>
      {showFilters && (
        <div id="result-filters" className={styles.filterRow} role="group" aria-label="Filter participants">
          <MultiSelect icon="check" label="Saved result" allLabel="All results" options={optionsOf(rows, savedResult, RESULT_LABEL)} value={results} onChange={setResults} className={styles.filterGrow} />
          <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={optionsOf(rows, (x) => x.batch)} value={batches} onChange={setBatches} className={styles.filterGrow} />
          <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={optionsOf(rows, (x) => x.degree)} value={degrees} onChange={setDegrees} className={styles.filterGrow} />
          <MultiSelect icon="building" label="Department" allLabel="All departments" options={optionsOf(rows, (x) => x.department)} value={departments} onChange={setDepartments} searchable className={styles.filterGrow} />
          <MultiSelect icon="columns" label="Section" allLabel="All sections" options={sectionOptions(rows)} value={sections} onChange={setSections} className={styles.filterGrow} />
          <ToolbarSelect icon="arrange" label="Sort participants" value={sort} onChange={(v) => setSort(v as Sort)} className={styles.sortCompact}>
            <option value="roll">Roll number</option>
            <option value="name">Name: A–Z</option>
            <option value="result">Result</option>
          </ToolbarSelect>
          {filtering && <ClearFilters onClick={clearAll} />}
        </div>
      )}

      {q.data && rows.length > 0 && !locked && (
        <Notice
          tone={q.data.round.complete && !changed.length ? 'ok' : counts.open ? 'warn' : 'info'}
          action={q.data.round.complete && !changed.length && nextRound ? <Button size="sm" iconRight="chevRight" onClick={() => pickRound(nextRound.no)}>Open round {nextRound.no}</Button> : undefined}
        >
          {q.data.round.complete && !changed.length
            ? <><b className="font-semibold">Round {no} is finished</b> — all {fmt.int(rows.length)} students have their result.{nextRound ? ` Round ${nextRound.no} · ${nextRound.name} is open for its ${fmt.int(counts.sel)} selected student${counts.sel === 1 ? '' : 's'}.` : ` ${fmt.int(counts.sel)} final selected — they cleared every round.`}</>
            : counts.open
              ? <><b className="font-semibold">{fmt.int(counts.open)} of {fmt.int(rows.length)} students still need a result.</b> Mark each one Selected, Not selected or Not attended, then publish — everyone is told theirs{nextRound ? ` and round ${nextRound.no} opens` : ''}.</>
              : <><b className="font-semibold">Every student has a result.</b> Publish to tell them all{nextRound ? ` and open round ${nextRound.no}` : ''}.</>}
        </Notice>
      )}
      {q.data && rows.length > 0 && !locked && (
        <div className={styles.showing} aria-live="polite">
          {q.data.round.publishedAt ? <span className={cx(styles.badge, styles.badgeOk)}>Published {fmt.dayTime(q.data.round.publishedAt)}</span> : <span className={styles.badge}>Not published yet</span>}
          {drafts > 0 && <span className={cx(styles.badge, styles.badgeWarn)} title="Saved but not published — students haven’t been told">{fmt.int(drafts)} saved as draft</span>}
          <span className={styles.divider} aria-hidden="true" />
          {/* Each count shows its students; click it again for everyone. */}
          {([
            ['SELECTED', counts.sel, nextRound ? `selected → round ${nextRound.no}` : 'final selected', styles.badgeOk],
            ['NOT_SELECTED', counts.not, 'not selected', styles.badgeDanger],
            ['NOT_ATTENDED', counts.absent, 'not attended', styles.badgeMuted],
            ['NOT_UPDATED', counts.open, 'not updated', styles.badgeWarn],
          ] as const).map(([r, n, text, tone]) => {
            const on = pin?.result === r;
            return (
              <button
                key={r}
                type="button"
                aria-pressed={on}
                disabled={!n && !on}
                onClick={() => pinTo(r)}
                className={cx(styles.badge, tone, styles.badgeButton, on && styles.badgeOn)}
                title={on ? 'Show every student again' : `Show only these ${fmt.int(n)} student${n === 1 ? '' : 's'}`}
              >
                {fmt.int(n)} {text}
                {on && <Icon name="x" size={11} strokeWidth={2.4} />}
              </button>
            );
          })}
          {changed.length > 0 && <span className={cx(styles.badge, styles.badgeActive)}>{fmt.int(changed.length)} unsaved change{changed.length === 1 ? '' : 's'}</span>}
          <span className={styles.showingCount}>
            {filtering ? <><strong>{fmt.int(filtered.length)}</strong> of {fmt.int(rows.length)} participants · saving covers everyone</> : <><strong>{fmt.int(rows.length)}</strong> participants</>}
          </span>
        </div>
      )}

      {!d.rounds.length ? (
        <EmptyState title="No rounds yet" className={styles.empty}>Add the selection rounds from Edit drive.</EmptyState>
      ) : locked && prev ? (
        <EmptyState
          title={`Round ${no} opens once round ${prev.no} is finished`}
          className={styles.empty}
          actions={<Button variant="primary" iconRight="chevRight" onClick={() => setNo(prev.no)}>Go to round {prev.no}</Button>}
        >
          {prev.participants
            ? `${fmt.int(prev.decided)} of ${fmt.int(prev.participants)} round ${prev.no} · ${prev.name} students have a published result. Mark the rest Selected, Not selected or Not attended and publish round ${prev.no} — then its selected students come here.`
            : `Round ${prev.no} · ${prev.name} has no students yet. Approve candidates and publish its results first.`}
        </EmptyState>
      ) : q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <TableLoading label="Loading participants" />
      ) : !rows.length ? (
        <EmptyState title="No participants in this round yet" className={styles.empty}>
          {no === d.rounds[0]?.no ? 'Approve accepted students in Finalized candidates first.' : 'Mark students Selected in the round before, then save.'}
        </EmptyState>
      ) : !filtered.length ? (
        <EmptyState title="No participants match" className={styles.empty} actions={<Button icon="x" onClick={clearAll}>Clear filters</Button>}>Try another search or change the filters.</EmptyState>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Round results table" tabIndex={0}>
          <table className={cx(styles.table, 'min-w-[1040px]!')}>
            <caption className="sr-only">Results for round {no}, {roundName}</caption>
            <colgroup>
              {manage && <col className={styles.colCheck} />}
              <col className={styles.colIndex} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '17%' }} />
              <col style={{ width: 380 }} />
              <col style={{ width: 96 }} />
              <col />
            </colgroup>
            <thead>
              <tr>
                {manage && <th scope="col" className={styles.check}><Checkbox label="Select every participant on this page" checked={allOnPage} indeterminate={!allOnPage && someOnPage} onChange={togglePage} /></th>}
                <th scope="col" className={styles.index}>S.No</th>
                <th scope="col"><StudentHead /></th>
                <th scope="col"><ProgrammeHead /></th>
                <th scope="col">Result</th>
                <th scope="col">Score</th>
                <th scope="col">Remarks</th>
              </tr>
            </thead>
            <tbody key={`${no}-${pageNo}-${sort}`}>
              {visible.map((r, i) => {
                const dirty = differs(r, saved.get(r.userId));
                return (
                  <tr key={r.userId} className={cx(styles.row, sel.has(r.userId) && styles.rowOn, dirty && styles.rowDirty)} style={{ animationDelay: `${Math.min(i, 14) * 20}ms` }}>
                    {manage && <td className={styles.check}><Checkbox label={`Select ${r.name}`} checked={sel.has(r.userId)} onChange={(v) => toggle(r.userId, v)} /></td>}
                    <td className={styles.index}>{(pageNo - 1) * pageSize + i + 1}</td>
                    <td>
                      <StudentCell userId={r.userId} name={r.name} roll={r.roll} image={r.image}>
                        {r.notified && !dirty && <span className={styles.notified}><Icon name="check" size={10} strokeWidth={3} />Student notified</span>}
                      </StudentCell>
                    </td>
                    <td><ProgrammeCell x={r} /></td>
                    <td>
                      <div className={styles.resultCell}>
                        <div role="radiogroup" aria-label={`Result for ${r.name}`} className={styles.seg}>
                          {CHOICES.map((v) => (
                            <button key={v} type="button" role="radio" aria-checked={r.result === v} disabled={!manage} title={HINT[v]} onClick={() => set(r.userId, { result: v })} className={RESULT_CLASS[v]}>
                              {RESULT_LABEL[v]}
                            </button>
                          ))}
                        </div>
                        {r.result === 'NOT_UPDATED' && <span className={styles.toMark}>Not updated</span>}
                      </div>
                    </td>
                    <td><Input aria-label={`Score for ${r.name}`} mono inputMode="decimal" placeholder="—" maxLength={10} value={r.score} disabled={!manage} onChange={(e) => set(r.userId, { score: e.target.value })} className="h-8! w-[72px]! text-center" /></td>
                    <td><Input aria-label={`Remarks for ${r.name}`} placeholder="Optional" maxLength={300} value={r.remarks} disabled={!manage} onChange={(e) => set(r.userId, { remarks: e.target.value })} className="h-8! text-13" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {q.data && filtered.length > 0 && <ListPager total={filtered.length} page={pageNo} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="participant" many="participants" />}

      {/* Portalled so the tab's fade-in (a transform) can't pin the fixed bar to this panel. */}
      {sel.size > 0 && typeof document !== 'undefined' && createPortal(
        <BulkBar count={sel.size} onClear={() => setSel(new Set())} noun="selected">
          <BulkButton icon="check" onClick={() => mark('SELECTED')}>{nextRound ? `Select & move to Round ${nextRound.no}` : 'Select as final'}</BulkButton>
          <BulkButton icon="x" onClick={() => mark('NOT_SELECTED')}>Not selected</BulkButton>
          <BulkButton icon="person" onClick={() => mark('NOT_ATTENDED')}>Not attended</BulkButton>
        </BulkBar>,
        document.body,
      )}

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Save and publish round ${no} · ${roundName} results?`}
        description="Every student is told their result by email and in their inbox — once per result; unchanged results aren’t sent again. Results, reports and placement counts update."
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="primary" icon="mail" loading={save.isPending} onClick={() => save.mutate(true)}>Save and publish</Button>
          </>
        }
      >
        <div className={styles.tally}>
          <div><b className="text-ok">{fmt.int(counts.sel)}</b><span>{selLabel}</span></div>
          <div><b className="text-danger">{fmt.int(counts.not)}</b><span>Not selected</span></div>
          <div><b className="text-warn-ink">{fmt.int(counts.absent)}</b><span>Not attended</span></div>
        </div>
        <p className="text-13 text-ink-3">{isLast ? `This is the last round — the ${fmt.int(counts.sel)} final selected student${counts.sel === 1 ? ' has' : 's have'} cleared every round of the drive.` : `Round ${no} is then finished: its ${fmt.int(counts.sel)} selected student${counts.sel === 1 ? '' : 's'} move on and round ${nextRound?.no ?? no + 1} opens.`}</p>
      </Dialog>
      <Dialog
        open={switchTo !== null}
        onClose={() => setSwitchTo(null)}
        title={`Discard ${fmt.int(changed.length)} unsaved change${changed.length === 1 ? '' : 's'}?`}
        description={`Round ${no} has results you haven’t saved. Save them first, or discard them and open round ${switchTo ?? ''}.`}
        footer={
          <>
            <Button onClick={() => setSwitchTo(null)}>Keep editing</Button>
            <Button variant="danger" onClick={() => (setRows(q.data?.items ?? []), switchTo !== null && setNo(switchTo), setSwitchTo(null))}>Discard and switch</Button>
          </>
        }
      />
    </div>
  );
}
