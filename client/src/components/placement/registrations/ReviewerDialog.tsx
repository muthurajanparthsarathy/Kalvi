'use client';

/**
 * Add DPC / PC reviewers, or change what one covers. 1 · the step and the people — several at once, found by search,
 * degree and department; 2 · what they cover — tick whole departments, one batch of a department, or single sections,
 * in any mix. Adding puts the ticked classes on top of what each person already covers for that step; changing one
 * reviewer replaces their coverage. The most specific assignment wins, so a section given here stays with them.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Button, Checkbox, CreatedStamp, Dialog, MultiSelect, Notice, PersonPhoto, Popover, useToast, type MultiOption } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Options } from '@/lib/placementDrives';
import { coverKey, coverLabel, coversClass, STAGE_LABEL, type Cover, type ReviewersData, type Stage } from './model';
import styles from './reviewers.module.css';

export type DialogStart = { userId?: string; stage?: Stage; add?: Cover[] };

export function ReviewerDialog({ start, data, options, onClose }: { start: DialogStart; data: ReviewersData; options: Options | undefined; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  // Opened on one reviewer ("Change what they cover"): that person and step, their coverage replaced on save.
  const editing = start.userId ? data.reviewers.find((r) => r.userId === start.userId && r.stage === (start.stage ?? 'DPC')) : undefined;
  const [stage, setStage] = useState<Stage>(start.stage ?? 'DPC');
  const [userIds, setUserIds] = useState<string[]>(() => (start.userId ? [start.userId] : []));
  const [scopes, setScopes] = useState<Cover[]>(() => {
    const base = editing?.scopes ?? [];
    return [...base, ...(start.add ?? []).filter((c) => !base.some((b) => coverKey(b) === coverKey(c)))];
  });
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set((start.add ?? []).map((c) => c.departmentId)));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const personRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLInputElement>(null);

  const people = data.candidates.filter((c) => (stage === 'DPC' ? c.dpc : c.pc));
  const chosen = userIds.map((id) => data.candidates.find((c) => c.userId === id)).filter((c): c is ReviewersData['candidates'][number] => !!c);
  // Switching the step keeps only the people who can do it.
  const pickStage = (s: Stage) => {
    setStage(s);
    setUserIds((cur) => cur.filter((id) => data.candidates.some((c) => c.userId === id && (s === 'DPC' ? c.dpc : c.pc))));
    setError(null);
  };
  const save = useMutation({
    mutationFn: () => api.post<ReviewersData>('/placement/reviewers', { userIds, stage, scopes, merge: !editing }),
    onSuccess: (r) => {
      qc.setQueryData(['placement', 'reviewers'], r);
      void qc.invalidateQueries({ queryKey: ['placement', 'registrations'] });
      toast({ message: editing ? `${editing.name} updated — ${STAGE_LABEL[stage]}` : `${chosen.length === 1 ? chosen[0]!.name : `${chosen.length} people`} added — ${STAGE_LABEL[stage]}` });
      onClose();
    },
    onError: (e: Error) => {
      const msg = e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message;
      setError(msg);
      body.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
  const missing = !userIds.length ? 'Choose at least one person' : !scopes.length ? 'Tick at least one department, batch or section' : null;
  const submit = () => {
    setTried(true);
    if (missing) {
      // Scroll to the first field that needs attention and put the cursor there.
      const target = !userIds.length ? personRef.current?.querySelector('button') : treeRef.current;
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target?.focus({ preventScroll: true });
      return;
    }
    save.mutate();
  };

  // ── Coverage tree: degree → department → current batches → sections ──
  const o = options;
  const studentsOf = (x: { departmentId: string | null; batchId?: string | null; sectionId?: string | null }) =>
    data.classes.filter((c) => c.departmentId === x.departmentId && (!x.batchId || c.batchId === x.batchId) && (!x.sectionId || c.sectionId === x.sectionId)).reduce((n, c) => n + c.students, 0);
  /** Who holds this step in a department now (other people), for the hint beside it. */
  const nowIn = (departmentId: string) => {
    const names = new Set<string>();
    for (const c of data.classes) if (c.departmentId === departmentId) for (const p of stage === 'DPC' ? c.dpc : c.pc) if (!userIds.includes(p.userId)) names.add(p.name);
    return [...names];
  };
  const t = q.trim().toLowerCase();
  const tree = useMemo(() => {
    if (!o) return [];
    return o.degrees
      .map((g) => ({
        degree: g,
        departments: o.departments
          .filter((d) => d.degreeId === g.id)
          .map((d) => {
            const batches = o.batches
              .filter((b) => b.degreeId === g.id && b.status !== 'GRADUATED')
              .sort((a, b) => a.admissionYear - b.admissionYear)
              .map((b) => ({ batch: b, sections: o.sections.filter((s) => s.departmentId === d.id && s.batchId === b.id).sort((x, y) => x.name.localeCompare(y.name)) }))
              .filter((b) => b.sections.length || studentsOf({ departmentId: d.id, batchId: b.batch.id }));
            return { dept: d, batches };
          })
          .filter(({ dept, batches }) => !t || `${dept.code} ${dept.name} ${g.shortName}`.toLowerCase().includes(t) || batches.some((b) => b.sections.some((s) => `${dept.code}-${s.name}`.toLowerCase().includes(t)))),
      }))
      .filter((g) => g.departments.length);
    // `studentsOf` reads data.classes, which is stable while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o, t]);

  const has = (c: Cover) => scopes.some((s) => coverKey(s) === coverKey(c));
  const wholeDept = (d: string) => has({ departmentId: d });
  const wholeBatch = (d: string, b: string) => has({ departmentId: d, batchId: b });
  const toggleDept = (d: string, on: boolean) => setScopes((cur) => (on ? [...cur.filter((c) => c.departmentId !== d), { departmentId: d }] : cur.filter((c) => c.departmentId !== d)));
  const toggleBatch = (d: string, b: string, on: boolean) =>
    setScopes((cur) => (on ? [...cur.filter((c) => !(c.departmentId === d && c.batchId === b)), { departmentId: d, batchId: b }] : cur.filter((c) => !(c.departmentId === d && c.batchId === b && !c.sectionId))));
  const toggleSection = (d: string, b: string, s: string, on: boolean) =>
    setScopes((cur) => (on ? [...cur, { departmentId: d, batchId: b, sectionId: s }] : cur.filter((c) => c.sectionId !== s)));
  const partial = (d: string) => !wholeDept(d) && scopes.some((c) => c.departmentId === d);
  const expand = (d: string) => setOpen((cur) => {
    const next = new Set(cur);
    if (next.has(d)) next.delete(d); else next.add(d);
    return next;
  });

  const covered = data.classes.filter((c) => coversClass(scopes, c)).reduce((n, c) => n + c.students, 0);
  const counts = { dept: scopes.filter((c) => !c.batchId && !c.sectionId).length, batch: scopes.filter((c) => c.batchId && !c.sectionId).length, section: scopes.filter((c) => c.sectionId).length };
  const summary = [counts.dept && `${counts.dept} department${counts.dept === 1 ? '' : 's'}`, counts.batch && `${counts.batch} batch${counts.batch === 1 ? '' : 'es'}`, counts.section && `${counts.section} section${counts.section === 1 ? '' : 's'}`].filter(Boolean).join(', ');

  return (
    <Dialog
      open
      onClose={onClose}
      width={640}
      title={editing ? `Change what ${editing.name} covers` : 'Add reviewers'}
      stamp={editing ? undefined : <CreatedStamp live />}
      description="DPC verification checks the documents and details; PC confirmation approves the registration for drives. The two steps need different people."
      footer={
        <>
          <span className={styles.footSummary}>{scopes.length ? `Covers ${summary} · ${fmt.int(covered)} student${covered === 1 ? '' : 's'} this season` : 'Nothing ticked yet'}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>{editing ? 'Save changes' : chosen.length > 1 ? `Add ${chosen.length} reviewers` : 'Add reviewer'}</Button>
        </>
      }
    >
      <div ref={body} className={styles.dialogBody}>
        {error && <Notice tone="danger">{error}</Notice>}
        <section className={styles.formSection}>
          <h3><span>1</span>{editing ? 'Person and step' : 'Step and people'}</h3>
          <div role="radiogroup" aria-label="Step" className={styles.stagePick}>
            {(['DPC', 'PC'] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={stage === s} disabled={!!editing && stage !== s} onClick={() => pickStage(s)} className={cx(styles.stageOption, stage === s && styles.stageOn)}>
                <span className={styles.radio} aria-hidden="true" />
                <span className={styles.stageText}>
                  <b>{STAGE_LABEL[s]}</b>
                  <small>{s === 'DPC' ? 'Approves each document and checks the details' : 'Confirms verified registrations — students enter drives'}</small>
                </span>
              </button>
            ))}
          </div>
          {editing ? (
            <div className={styles.personFixed}>
              <PersonPhoto name={editing.name} src={editing.image} size={28} />
              <span className={styles.personText}><b>{editing.name}</b><small>{[editing.designation, editing.department].filter(Boolean).join(' · ') || 'Staff'}</small></span>
            </div>
          ) : (
            <>
              <div ref={personRef}>
                <PeoplePicker people={people} value={userIds} onChange={(v) => (setUserIds(v), setError(null))} invalid={tried && !userIds.length} stage={stage} data={data} options={options} />
              </div>
              {tried && !userIds.length ? (
                <span className={styles.fieldError}>Choose at least one person</span>
              ) : (
                <span className={styles.help}>Choose one or several people. The classes you tick below are added to what each of them already covers for this step.</span>
              )}
            </>
          )}
        </section>

        <section className={styles.formSection}>
          <h3><span>2</span>What they cover</h3>
          <p className={styles.help}>Tick a whole department, one batch, or single sections — any mix. The most specific assignment wins: a section given to someone stays with them even if another person has the whole department.</p>
          <label className={styles.treeSearch}>
            <Icon name="search" size={13} />
            <input ref={treeRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a department or section" aria-label="Find a department or section" />
          </label>
          <div className={cx(styles.tree, tried && !scopes.length && styles.treeInvalid)}>
            {!o ? (
              <p className={styles.help}>Loading departments…</p>
            ) : !tree.length ? (
              <p className={styles.help}>No department matches “{q}”.</p>
            ) : (
              tree.map(({ degree, departments }) => (
                <div key={degree.id} className={styles.treeGroup}>
                  <span className={styles.treeHeading}>{degree.shortName}</span>
                  {departments.map(({ dept, batches }) => {
                    const whole = wholeDept(dept.id);
                    const now = nowIn(dept.id);
                    const expanded = open.has(dept.id) || (!!t && !`${dept.code} ${dept.name}`.toLowerCase().includes(t));
                    return (
                      <div key={dept.id} className={styles.treeDept}>
                        <div className={styles.deptRow}>
                          <Checkbox label={`${dept.name} — whole department`} checked={whole} indeterminate={partial(dept.id)} onChange={(v) => toggleDept(dept.id, v)} />
                          <button type="button" className={styles.deptName} onClick={() => expand(dept.id)} aria-expanded={expanded}>
                            <b>{dept.name}</b>
                          </button>
                          {now.length > 0 && <span className={styles.now} title={`${STAGE_LABEL[stage]} here now`}>Now: {now.slice(0, 2).join(', ')}{now.length > 2 ? ` +${now.length - 2}` : ''}</span>}
                          <span className={styles.deptCount}>{fmt.int(studentsOf({ departmentId: dept.id }))}</span>
                          <button type="button" className={styles.chev} onClick={() => expand(dept.id)} aria-label={expanded ? `Hide ${dept.name} batches` : `Show ${dept.name} batches and sections`}>
                            <Icon name="chevDown" size={14} className={cx(expanded && 'rotate-180')} />
                          </button>
                        </div>
                        {expanded && (
                          <div className={styles.batches}>
                            {batches.length ? (
                              batches.map(({ batch, sections }) => {
                                const allBatch = whole || wholeBatch(dept.id, batch.id);
                                return (
                                  <div key={batch.id} className={styles.batchRow}>
                                    <span className={styles.batchHead}>
                                      <Checkbox label={`${dept.name} ${batch.label}`} checked={allBatch} disabled={whole} onChange={(v) => toggleBatch(dept.id, batch.id, v)} />
                                      <b>{batch.label}</b>
                                      <small>{fmt.int(studentsOf({ departmentId: dept.id, batchId: batch.id }))}</small>
                                    </span>
                                    <span className={styles.sections}>
                                      {sections.map((s) => {
                                        const on = allBatch || has({ departmentId: dept.id, batchId: batch.id, sectionId: s.id });
                                        return (
                                          <button
                                            key={s.id}
                                            type="button"
                                            role="checkbox"
                                            aria-checked={on}
                                            disabled={allBatch}
                                            onClick={() => toggleSection(dept.id, batch.id, s.id, !on)}
                                            className={cx(styles.sectionChip, on && styles.sectionOn)}
                                            title={allBatch ? 'Included — the whole batch or department is ticked' : `${dept.name}-${s.name}`}
                                          >
                                            {on && <Icon name="check" size={10} strokeWidth={3} />}
                                            {s.name}
                                            <small>{fmt.int(studentsOf({ departmentId: dept.id, batchId: batch.id, sectionId: s.id }))}</small>
                                          </button>
                                        );
                                      })}
                                      {!sections.length && <small className={styles.none}>No sections</small>}
                                    </span>
                                  </div>
                                );
                              })
                            ) : (
                              <p className={styles.help}>No current batches.</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          {tried && !scopes.length && <span className={styles.fieldError}>Tick at least one department, batch or section</span>}
          {scopes.length > 0 && (
            <div className={styles.picked}>
              {scopes.map((c) => (
                <span key={coverKey(c)} className={styles.pickedChip}>
                  {coverLabel(c, o)}
                  <button type="button" aria-label={`Remove ${coverLabel(c, o)}`} onClick={() => setScopes((cur) => cur.filter((x) => coverKey(x) !== coverKey(c)))}><Icon name="x" size={10} /></button>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </Dialog>
  );
}

/**
 * People picker: search, Degree and Department filters, tick several; shows if someone already has this step.
 * The field is highlighted while the list is open and tinted once people are chosen.
 */
function PeoplePicker({ people, value, onChange, invalid, stage, data, options }: { people: ReviewersData['candidates']; value: string[]; onChange: (v: string[]) => void; invalid: boolean; stage: Stage; data: ReviewersData; options: Options | undefined }) {
  const [q, setQ] = useState('');
  const [degrees, setDegrees] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const picked = value.map((id) => data.candidates.find((p) => p.userId === id)).filter((p): p is ReviewersData['candidates'][number] => !!p);
  const t = q.trim().toLowerCase();
  const inDegree = (p: ReviewersData['candidates'][number]) => !degrees.length || degrees.includes(p.degreeId ?? '');
  const shown = people.filter((p) => inDegree(p) && (!departments.length || departments.includes(p.departmentId ?? '')) && (!t || `${p.name} ${p.designation ?? ''} ${p.department ?? ''}`.toLowerCase().includes(t)));
  const already = (id: string) => data.reviewers.find((r) => r.userId === id && r.stage === stage);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  // Filters list only the degrees and departments these people belong to.
  const degreeOptions: MultiOption[] = (options?.degrees ?? []).filter((g) => people.some((p) => p.degreeId === g.id)).map((g) => ({ value: g.id, label: g.shortName, hint: g.name, count: people.filter((p) => p.degreeId === g.id).length }));
  const departmentOptions: MultiOption[] = (options?.departments ?? [])
    .filter((d) => people.some((p) => p.departmentId === d.id) && (!degrees.length || degrees.includes(d.degreeId)))
    .map((d) => ({ value: d.id, label: d.name, hint: options?.degrees.find((g) => g.id === d.degreeId)?.shortName, count: people.filter((p) => p.departmentId === d.id).length }));
  return (
    <Popover
      label="People"
      role="dialog"
      width={480}
      trigger={({ open, toggle: flip, ref }) => (
        <button
          ref={ref}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          onClick={() => (setQ(''), flip())}
          className={cx(styles.personTrigger, picked.length > 0 && styles.personFilled, invalid && !open && styles.invalid, open && styles.personOpen)}
        >
          {picked.length ? (
            <span className={styles.personChips}>
              {picked.slice(0, 3).map((p) => (
                <span key={p.userId} className={styles.personChip}>
                  <PersonPhoto name={p.name} src={p.image} size={18} />
                  {p.name}
                </span>
              ))}
              {picked.length > 3 && <span className={styles.personMore}>+{picked.length - 3} more</span>}
            </span>
          ) : (
            <span className={styles.placeholder}>Choose people who can do {STAGE_LABEL[stage]}</span>
          )}
          {picked.length > 0 && <span className={styles.personCount}>{picked.length}</span>}
          <Icon name="chevDown" size={14} className={cx(styles.personChev, open && 'rotate-180')} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className={styles.pickerTools}>
            <label className={styles.pickerSearch}>
              <Icon name="search" size={13} />
              <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff by name, designation or department" aria-label="Search staff" />
            </label>
            <div className={styles.pickerFilters}>
              <MultiSelect icon="tree" label="Degree" allLabel="All degrees" options={degreeOptions} value={degrees} onChange={(v) => (setDegrees(v), setDepartments((cur) => cur.filter((id) => !v.length || v.includes(options?.departments.find((d) => d.id === id)?.degreeId ?? ''))))} panelWidth={240} className={styles.pickerFilter} />
              <MultiSelect icon="building" label="Department" allLabel="All departments" options={departmentOptions} value={departments} onChange={setDepartments} searchable panelWidth={260} className={styles.pickerFilter} />
            </div>
          </div>
          <div role="listbox" aria-multiselectable="true" aria-label="People" className={styles.pickerList}>
            {shown.length ? (
              shown.map((p) => {
                const on = value.includes(p.userId);
                const a = already(p.userId);
                return (
                  <button key={p.userId} type="button" role="option" aria-selected={on} onClick={() => toggle(p.userId)} className={cx(styles.personOption, on && styles.personOptionOn)}>
                    <span className={cx(styles.box, on && styles.boxOn)} aria-hidden="true"><Icon name="check" size={10} strokeWidth={3} /></span>
                    <PersonPhoto name={p.name} src={p.image} size={26} />
                    <span className={styles.personText}><b>{p.name}</b><small>{[p.designation, p.department].filter(Boolean).join(' · ') || 'Staff'}</small></span>
                    {a && <span className={styles.optionTag} title="The classes you tick are added to what they already cover">Already {stage} · {a.scopes.length} class{a.scopes.length === 1 ? '' : 'es'}</span>}
                  </button>
                );
              })
            ) : (
              <p className="px-2.5 py-6 text-center text-12 text-ink-4">{people.length ? 'No one matches — change the search or filters' : `Nobody can do ${STAGE_LABEL[stage]} yet — give someone the Placement Coordinator role first`}</p>
            )}
          </div>
          <div className={styles.pickerFoot}>
            <button type="button" disabled={!shown.length} onClick={() => onChange([...new Set([...value, ...shown.map((p) => p.userId)])])}>Select all shown</button>
            <button type="button" disabled={!value.length} onClick={() => onChange([])}>Clear</button>
            <span>{value.length ? `${value.length} selected` : stage === 'DPC' ? 'HOD, Placement Coordinator or Officer' : 'Placement Coordinator or Officer'}</span>
            <button type="button" className={styles.pickerDone} onClick={close}>Done</button>
          </div>
        </>
      )}
    </Popover>
  );
}
