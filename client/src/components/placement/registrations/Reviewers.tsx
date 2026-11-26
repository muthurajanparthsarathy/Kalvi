'use client';

/**
 * Registrations → Reviewers: who does DPC verification and who does PC confirmation, for which classes.
 * By reviewer — each person, their step and what they cover. By section — every section of the season with the
 * DPC and PC who handle it (the most specific assignment), gaps in red. The Placement Officer adds and changes
 * reviewers; anyone else sees it read-only.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Button, Dialog, EmptyState, ErrorState, MultiSelect, PersonPhoto, Status, useToast, type MultiOption } from '@/components/ui';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { ClearFilters, RowMenu, RowMenuButton, SearchField } from '@/components/placement/ListControls';
import { HeadPair, TableLoading } from '@/components/placement/drives/workspace/shared';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Options } from '@/lib/placementDrives';
import { ReviewerDialog, type DialogStart } from './ReviewerDialog';
import { coverLabel, STAGE_COLOR, STAGE_LABEL, type ClassRow, type ReviewerRow, type ReviewersData, type Stage } from './model';
import styles from './reviewers.module.css';

type View = 'people' | 'sections';
const pctOf = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const sectionName = (c: ClassRow) => (c.section === '—' ? `${c.department} · no section` : `${c.department}-${c.section}`);

export function Reviewers({ options }: { options: Options | undefined }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['placement', 'reviewers'], queryFn: () => api.get<ReviewersData>('/placement/reviewers') });
  const [view, setView] = useState<View>('people');
  const [search, setSearch] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [batches, setBatches] = useState<string[]>([]);
  const [degrees, setDegrees] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogStart | null>(null);
  const [removing, setRemoving] = useState<ReviewerRow | null>(null);
  const d = q.data;
  const remove = useMutation({
    mutationFn: (id: string) => api.del<ReviewersData>(`/placement/reviewers/${id}`),
    onSuccess: (r) => {
      qc.setQueryData(['placement', 'reviewers'], r);
      void qc.invalidateQueries({ queryKey: ['placement', 'registrations'] });
      toast({ message: `${removing?.name ?? 'Reviewer'} removed` });
      setRemoving(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  const classes = useMemo(() => d?.classes ?? [], [d]);
  const reviewers = useMemo(() => d?.reviewers ?? [], [d]);
  const noDpc = classes.filter((c) => !c.dpc.length);
  const noPc = classes.filter((c) => !c.pc.length);
  const dpcCount = reviewers.filter((r) => r.stage === 'DPC').length;
  const pcCount = reviewers.filter((r) => r.stage === 'PC').length;
  const ready = !!d;

  // ── Filters ──
  const t = search.trim().toLowerCase();
  const stateOf = (c: ClassRow) => [!c.dpc.length && 'noDpc', !c.pc.length && 'noPc', c.dpc.length && c.pc.length && 'full'].filter(Boolean) as string[];
  const inClass = (c: ClassRow, skip?: string) =>
    (skip === 'state' || !states.length || stateOf(c).some((s) => states.includes(s))) &&
    (skip === 'batch' || !batches.length || batches.includes(c.batchId ?? '—')) &&
    (skip === 'degree' || !degrees.length || degrees.includes(c.degreeId ?? '—')) &&
    (skip === 'department' || !departments.length || departments.includes(c.departmentId ?? '—'));
  const shownClasses = classes
    .filter((c) => inClass(c) && (!t || `${sectionName(c)} ${c.departmentName} ${c.batch} ${c.degree} ${c.dpc.map((p) => p.name).join(' ')} ${c.pc.map((p) => p.name).join(' ')}`.toLowerCase().includes(t)))
    .sort((a, b) => a.batch.localeCompare(b.batch, undefined, { numeric: true }) || a.degree.localeCompare(b.degree) || a.department.localeCompare(b.department) || a.section.localeCompare(b.section));
  const coversDept = (r: ReviewerRow, ids: string[]) => r.scopes.some((s) => ids.includes(s.departmentId));
  const shownPeople = reviewers
    .filter((r) => (!steps.length || steps.includes(r.stage)) && (!departments.length || coversDept(r, departments)) && (!t || `${r.name} ${r.designation ?? ''} ${r.department ?? ''} ${r.scopes.map((s) => coverLabel(s, options)).join(' ')}`.toLowerCase().includes(t)))
    .sort((a, b) => a.stage.localeCompare(b.stage) || a.name.localeCompare(b.name));
  const uniq = (get: (c: ClassRow) => [string, string, string?]) => [...new Map(classes.map((c) => { const [v, l, h] = get(c); return [v, { value: v, label: l, hint: h }] as const; })).values()];
  const countClasses = (skip: string, pred: (c: ClassRow) => boolean) => classes.filter((c) => inClass(c, skip) && pred(c)).length;
  const stateOptions: MultiOption[] = [
    { value: 'noDpc', label: 'No DPC assigned', count: countClasses('state', (c) => !c.dpc.length) },
    { value: 'noPc', label: 'No PC assigned', count: countClasses('state', (c) => !c.pc.length) },
    { value: 'full', label: 'DPC and PC assigned', count: countClasses('state', (c) => !!c.dpc.length && !!c.pc.length) },
  ];
  const stepOptions: MultiOption[] = (['DPC', 'PC'] as const).map((s) => ({ value: s, label: STAGE_LABEL[s], count: reviewers.filter((r) => r.stage === s).length }));
  const batchOptions: MultiOption[] = uniq((c) => [c.batchId ?? '—', c.batch, c.degree]).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })).map((o) => ({ ...o, count: countClasses('batch', (c) => (c.batchId ?? '—') === o.value) }));
  const degreeOptions: MultiOption[] = uniq((c) => [c.degreeId ?? '—', c.degree]).map((o) => ({ ...o, count: countClasses('degree', (c) => (c.degreeId ?? '—') === o.value) }));
  const departmentOptions: MultiOption[] = uniq((c) => [c.departmentId ?? '—', c.department, c.degree])
    .filter((o) => !degrees.length || classes.some((c) => c.departmentId === o.value && degrees.includes(c.degreeId ?? '—')))
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((o) => ({ ...o, count: view === 'people' ? reviewers.filter((r) => coversDept(r, [o.value])).length : countClasses('department', (c) => (c.departmentId ?? '—') === o.value) }));
  const filtering = !!t || steps.length + states.length + batches.length + degrees.length + departments.length > 0;
  const clearAll = () => (setSearch(''), setSteps([]), setStates([]), setBatches([]), setDegrees([]), setDepartments([]));
  const showGaps = (k: 'noDpc' | 'noPc') => (setView('sections'), setStates((cur) => (cur.length === 1 && cur[0] === k ? [] : [k])));
  const showStep = (s: Stage) => (setView('people'), setSteps((cur) => (cur.length === 1 && cur[0] === s ? [] : [s])));

  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;

  return (
    <>
      <StatTiles label="Reviewers">
        <StatTile index={0} label="DPC reviewers" tone="indigo" icon="eye" value={ready ? dpcCount : undefined} meta={ready ? `${fmt.int(classes.length - noDpc.length)} of ${fmt.int(classes.length)} sections` : undefined} ratio={ready ? (classes.length ? (classes.length - noDpc.length) / classes.length : 0) : undefined} ratioLabel={`${pctOf(classes.length - noDpc.length, classes.length)}% of sections have a DPC`} onClick={() => showStep('DPC')} active={view === 'people' && steps.length === 1 && steps[0] === 'DPC'} />
        <StatTile index={1} label="PC reviewers" tone="green" icon="check" value={ready ? pcCount : undefined} meta={ready ? `${fmt.int(classes.length - noPc.length)} of ${fmt.int(classes.length)} sections` : undefined} ratio={ready ? (classes.length ? (classes.length - noPc.length) / classes.length : 0) : undefined} ratioLabel={`${pctOf(classes.length - noPc.length, classes.length)}% of sections have a PC`} onClick={() => showStep('PC')} active={view === 'people' && steps.length === 1 && steps[0] === 'PC'} />
        <StatTile index={2} label="Sections without DPC" tone="orange" icon="warn" value={ready ? noDpc.length : undefined} meta={ready ? `${fmt.int(noDpc.reduce((n, c) => n + c.students, 0))} students` : undefined} ratio={ready ? (classes.length ? noDpc.length / classes.length : 0) : undefined} ratioLabel="Only the Placement Officer can verify these" onClick={() => showGaps('noDpc')} active={view === 'sections' && states.length === 1 && states[0] === 'noDpc'} />
        <StatTile index={3} label="Sections without PC" tone="slate" icon="warn" value={ready ? noPc.length : undefined} meta={ready ? `${fmt.int(noPc.reduce((n, c) => n + c.students, 0))} students` : undefined} ratio={ready ? (classes.length ? noPc.length / classes.length : 0) : undefined} ratioLabel="Only the Placement Officer can confirm these" onClick={() => showGaps('noPc')} active={view === 'sections' && states.length === 1 && states[0] === 'noPc'} />
      </StatTiles>

      <div className={styles.viewTabs} role="tablist" aria-label="Show reviewers">
        {(
          [
            ['people', 'By reviewer', reviewers.length],
            ['sections', 'By section', classes.length],
          ] as const
        ).map(([k, label, n]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cx(styles.viewTab, view === k && styles.viewTabOn)}>
            {label}
            {ready && <span className={styles.viewCount}>{fmt.int(n)}</span>}
          </button>
        ))}
      </div>

      {/* Status-type filter first, then batch, degree, department. */}
      <div className={styles.toolbar}>
        <SearchField value={search} onChange={setSearch} label="Search reviewers" placeholder={view === 'people' ? 'Search by name, department or section' : 'Search by section, department or reviewer'} className={styles.search} />
        {view === 'people' ? (
          <MultiSelect icon="check" label="Step" allLabel="All steps" options={stepOptions} value={steps} onChange={setSteps} className={styles.filter} />
        ) : (
          <>
            <MultiSelect icon="warn" label="Assignment" allLabel="All assignment states" options={stateOptions} value={states} onChange={setStates} panelWidth={240} className={styles.filter} />
            <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={batchOptions} value={batches} onChange={setBatches} className={styles.filter} />
            <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={degrees} onChange={setDegrees} className={styles.filter} />
          </>
        )}
        <MultiSelect icon="building" label="Department" allLabel="All departments" options={departmentOptions} value={departments} onChange={setDepartments} searchable panelWidth={280} className={styles.filter} />
        {filtering && <ClearFilters onClick={clearAll} />}
        {d?.canEdit && (
          <Button variant="primary" icon="plus" onClick={() => setDialog({})} className={styles.primary}>
            Add reviewer
          </Button>
        )}
      </div>

      {!d ? (
        <TableLoading label="Loading reviewers" rows={6} />
      ) : view === 'people' ? (
        !shownPeople.length ? (
          <EmptyState
            title={reviewers.length ? 'No reviewers match' : 'No DPC or PC reviewers yet'}
            className={styles.empty}
            actions={reviewers.length ? <Button icon="x" onClick={clearAll}>Clear filters</Button> : d.canEdit ? <Button variant="primary" icon="plus" onClick={() => setDialog({})}>Add the first reviewer</Button> : undefined}
          >
            {reviewers.length ? 'Try another search or change the filters.' : 'Until someone is assigned, only the Placement Officer can verify and confirm registrations.'}
          </EmptyState>
        ) : (
          <div className={styles.scroll} role="region" aria-label="Reviewers table" tabIndex={0}>
            <table className={styles.table}>
              <caption className="sr-only">DPC and PC reviewers with what they cover</caption>
              <colgroup>
                <col className={styles.colIndex} />
                <col style={{ width: '25%' }} />
                <col style={{ width: 150 }} />
                <col />
                <col style={{ width: 96 }} />
                <col className={styles.colMenu} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={styles.index}>S.No</th>
                  <th scope="col"><HeadPair top="Reviewer" sub="Designation · Dept" /></th>
                  <th scope="col">Step</th>
                  <th scope="col">Covers</th>
                  <th scope="col" className={styles.num}><HeadPair top="Students" sub="this season" /></th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {shownPeople.map((r, i) => (
                  <tr
                    key={r.id}
                    className={cx(styles.row, d.canEdit && styles.rowClickable)}
                    style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}
                    onClick={(e) => {
                      if (!d.canEdit || (e.target as HTMLElement).closest('a, button, [role="dialog"], [role="menu"]')) return;
                      setDialog({ userId: r.userId, stage: r.stage });
                    }}
                  >
                    <td className={styles.index}>{i + 1}</td>
                    <td>
                      <div className={styles.personCell}>
                        <PersonPhoto name={r.name} src={r.image} size={30} />
                        <div className={styles.stack}>
                          <b className={styles.name}>{r.name}</b>
                          {r.active ? (
                            <span className={styles.sub}>{[r.designation, r.department].filter(Boolean).join(' · ') || 'Staff'}</span>
                          ) : (
                            <span className={styles.subWarn} title="Their role no longer has this permission — they can't act until it's given back">
                              <Icon name="warn" size={11} />No longer has the permission
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td><Status color={STAGE_COLOR[r.stage]}>{STAGE_LABEL[r.stage]}</Status></td>
                    <td>
                      <span className={styles.chips} title={r.scopes.map((s) => coverLabel(s, options)).join('\n')}>
                        {r.scopes.slice(0, 3).map((s, j) => (
                          <span key={j} className={cx(styles.chip, !s.batchId && !s.sectionId && styles.chipDept)}>{coverLabel(s, options).replace(' · whole department', '')}</span>
                        ))}
                        {r.scopes.length > 3 && <span className={styles.more}>+{r.scopes.length - 3} more</span>}
                      </span>
                    </td>
                    <td className={styles.num} title={r.students ? undefined : 'More specific assignments take all the students here'}>
                      {r.students ? fmt.int(r.students) : <span className={styles.none}>0</span>}
                    </td>
                    <td>
                      {d.canEdit && (
                        <div className={styles.actionsCell}>
                          <RowMenu label={`Actions for ${r.name}`}>
                            {(close) => (
                              <>
                                <RowMenuButton icon="edit" onClick={() => (close(), setDialog({ userId: r.userId, stage: r.stage }))}>Change what they cover</RowMenuButton>
                                <RowMenuButton icon="trash" danger onClick={() => (close(), setRemoving(r))}>Remove as {r.stage}</RowMenuButton>
                              </>
                            )}
                          </RowMenu>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : !shownClasses.length ? (
        <EmptyState title={classes.length ? 'No sections match' : 'No students in this season yet'} className={styles.empty} actions={filtering ? <Button icon="x" onClick={clearAll}>Clear filters</Button> : undefined}>
          {classes.length ? 'Try another search or change the filters.' : 'Sections appear here once the season has students.'}
        </EmptyState>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Sections table" tabIndex={0}>
          <table className={styles.table}>
            <caption className="sr-only">Each section of the season with its DPC and PC reviewers</caption>
            <colgroup>
              <col className={styles.colIndex} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: 86 }} />
              <col />
              <col />
              <col className={styles.colMenu} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={styles.index}>S.No</th>
                <th scope="col"><HeadPair top="Section" sub="Batch" /></th>
                <th scope="col"><HeadPair top="Degree · Dept" sub="Department name" /></th>
                <th scope="col" className={styles.num}>Students</th>
                <th scope="col">DPC verification</th>
                <th scope="col">PC confirmation</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shownClasses.map((c, i) => {
                const here = c.departmentId ? { departmentId: c.departmentId, batchId: c.batchId, sectionId: c.sectionId } : null;
                const add = here ? [c.sectionId ? here : { departmentId: here.departmentId, batchId: here.batchId }] : [];
                return (
                  <tr key={c.key} className={styles.row} style={{ animationDelay: `${Math.min(i, 14) * 18}ms` }}>
                    <td className={styles.index}>{i + 1}</td>
                    <td>
                      <div className={styles.stack}>
                        <b className={styles.name}>{c.section === '—' ? 'No section' : `Section ${c.section}`}</b>
                        <span className={styles.sub}>{c.batch}{c.batchStatus === 'GRADUATED' ? ' · passed out' : ''}</span>
                      </div>
                    </td>
                    <td>
                      <div className={styles.stack}>
                        <span>{c.degree} · {c.department}</span>
                        <span className={styles.sub}>{c.departmentName}</span>
                      </div>
                    </td>
                    <td className={styles.num}>{fmt.int(c.students)}</td>
                    <td><Holders people={c.dpc} missing="Placement Officer verifies" /></td>
                    <td><Holders people={c.pc} missing="Placement Officer confirms" /></td>
                    <td>
                      {d.canEdit && here && (
                        <div className={styles.actionsCell}>
                          <RowMenu label={`Assign reviewers for ${sectionName(c)}`}>
                            {(close) => (
                              <>
                                <RowMenuButton icon="plus" onClick={() => (close(), setDialog({ stage: 'DPC', add }))}>Assign a DPC here…</RowMenuButton>
                                <RowMenuButton icon="plus" onClick={() => (close(), setDialog({ stage: 'PC', add }))}>Assign a PC here…</RowMenuButton>
                              </>
                            )}
                          </RowMenu>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className={styles.note}>
        <Icon name="info" size={12} />
        The most specific assignment wins — a section given to someone stays with them even if another person has the whole department. DPC and PC are always different people; the Placement Officer can do either step for anyone. PC can confirm only after DPC has verified.
      </p>

      {dialog && d && <ReviewerDialog start={dialog} data={d} options={options} onClose={() => setDialog(null)} />}
      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? ''} as ${removing ? STAGE_LABEL[removing.stage] : ''} reviewer?`}
        description={removing ? `Their ${fmt.int(removing.students)} student${removing.students === 1 ? '' : 's'} go to the next reviewer covering them (a department-level one), or to the Placement Officer if nobody else covers them.` : undefined}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={remove.isPending} onClick={() => removing && remove.mutate(removing.id)}>Remove</Button>
          </>
        }
      />
    </>
  );
}

/** Names of whoever holds the step here, or "Not assigned" in red with who covers instead. */
function Holders({ people, missing }: { people: Array<{ userId: string; name: string }>; missing: string }) {
  if (!people.length) {
    return (
      <div className={styles.stack}>
        <span className={styles.missing}>Not assigned</span>
        <span className={styles.sub}>{missing}</span>
      </div>
    );
  }
  return (
    <span className={styles.holders} title={people.map((p) => p.name).join(', ')}>
      {people.slice(0, 2).map((p) => p.name).join(', ')}
      {people.length > 2 && <span className={styles.more}> +{people.length - 2}</span>}
    </span>
  );
}

