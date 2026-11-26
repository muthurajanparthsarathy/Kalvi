'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, CreatedStamp, Dialog, ErrorState, Field, Input, Menu, MenuItem, Notice, OptionCard, Select, SkeletonLines, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CodeTile, NextStep, Starter } from '@/components/regulations/parts';
import { useCan } from '@/lib/session';
import { creditCheck, fmtCredits, joinedLabel, levelLabel, SOURCE_LABEL, type OfficialListing, type OfficialRegulation, type Regulation, type RegulationsData } from '@/lib/regulations';

/**
 * Institution → Regulations: the regulations the college's students follow (Anna University's or the college's own),
 * newest first on the left; the open one shows its curricula, one per department. The story: add a regulation → add each
 * department's curriculum (from Anna University's site, a PDF, Excel, a copy or by hand) → Kalvi watches the university.
 */
export default function RegulationsPage() {
  return (
    <Suspense>
      <Regulations />
    </Suspense>
  );
}

function Regulations() {
  const q = useQuery({ queryKey: ['regulations'], queryFn: () => api.get<RegulationsData>('/regulations') });
  const can = useCan();
  const canCreate = can('core.regulations.create');
  const canEdit = can('core.regulations.edit');
  const canDelete = can('core.regulations.delete');
  const params = useSearchParams();
  const router = useRouter();
  const [picked, setPicked] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'add'; official?: string } | { kind: 'edit'; reg: Regulation } | { kind: 'remove'; reg: Regulation } | { kind: 'added'; reg: { id: string; code: string } }>(null);

  const d = q.data;
  const reg = d?.items.find((r) => r.id === (picked ?? params.get('r'))) ?? d?.items[0];
  // From a notification ("Anna University published …") or a link: open Add with that regulation picked.
  useEffect(() => {
    const official = params.get('official');
    if (official && canCreate) setDialog({ kind: 'add', official });
    else if (params.get('add') === '1' && canCreate) setDialog({ kind: 'add' });
  }, [params, canCreate]);
  const pick = (id: string) => {
    setPicked(id);
    router.replace(`/regulations?r=${id}`, { scroll: false });
  };

  return (
    <>
      <PageBar
        crumbs={['Institution', 'Regulations', ...(reg ? [reg.code] : [])]}
        actions={
          canCreate && d && d.items.length > 0 ? (
            <Button size="sm" icon="plus" onClick={() => setDialog({ kind: 'add' })}>
              Add regulation
            </Button>
          ) : undefined
        }
      />
      <div className="flex min-h-0 flex-col min-[901px]:h-[calc(var(--app-h)-70px)]">
        {q.isError ? (
          <div className="p-6">
            <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
          </div>
        ) : !d ? (
          <div className="p-6">
            <SkeletonLines rows={10} />
          </div>
        ) : d.items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center bg-field p-6">
            <Starter
              icon="file"
              title="Add your first regulation"
              body={`A regulation is the rulebook students follow from the year they join — like Anna University’s R2021 or R2025. Add it, then each department’s curriculum: Kalvi reads it from ${/anna/i.test(d.college.affiliation ?? '') ? 'Anna University’s site' : 'the university’s site, a PDF or Excel'} and tells you when it changes.`}
              action={canCreate && <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'add' })}>Add regulation</Button>}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 max-[1000px]:flex-col max-[1000px]:overflow-y-auto">
            <aside className="flex w-[280px] shrink-0 flex-col border-r border-line max-[1000px]:w-full max-[1000px]:border-b max-[1000px]:border-r-0">
              <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2.5 pt-4">
                <span className="flex items-baseline gap-1.5 text-12 font-medium text-ink-3">
                  Regulations
                  <span className="num font-normal text-ink-4">{d.items.length}</span>
                </span>
              </div>
              <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 pb-4 max-[1000px]:max-h-[280px]">
                {d.items.map((r) => {
                  const on = r.id === reg?.id;
                  const updates = r.curricula.filter((c) => c.pending).length;
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        aria-current={on ? 'true' : undefined}
                        onClick={() => pick(r.id)}
                        className={cx(
                          'relative flex w-full items-center gap-3 rounded-10 border px-2.5 py-2 text-left transition-all duration-150 outline-none focus-visible:shadow-focus',
                          on ? 'border-card bg-white shadow-[0_1px_2px_rgba(23,24,27,.06),0_8px_20px_-16px_rgba(23,24,27,.35)]' : 'border-transparent hover:bg-hover',
                        )}
                      >
                        {on && <span aria-hidden="true" className="absolute bottom-2.5 left-0 top-2.5 w-[2px] rounded-full bg-accent" />}
                        <CodeTile code={r.code} body={r.body} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-13 font-medium text-ink">{r.name}</span>
                          <span className="num truncate text-12 text-ink-3">
                            {levelLabel(r)} · {joinedLabel(r)}
                          </span>
                          {updates > 0 && (
                            <span className="text-12 font-medium text-warn-text">
                              {updates} {updates === 1 ? 'update' : 'updates'} from the university
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>
            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              {reg && <RegulationView key={reg.id} reg={reg} data={d} canCreate={canCreate} canEdit={canEdit} canDelete={canDelete} onEdit={() => setDialog({ kind: 'edit', reg })} onRemove={() => setDialog({ kind: 'remove', reg })} />}
            </section>
          </div>
        )}
      </div>

      {d && dialog?.kind === 'add' && (
        <RegulationDialog
          data={d}
          official={dialog.official}
          onClose={() => {
            setDialog(null);
            if (params.get('official') || params.get('add')) router.replace('/regulations', { scroll: false });
          }}
          onSaved={(r) => {
            pick(r.id);
            setDialog({ kind: 'added', reg: r });
          }}
        />
      )}
      {d && dialog?.kind === 'edit' && <RegulationDialog data={d} reg={dialog.reg} onClose={() => setDialog(null)} onSaved={() => setDialog(null)} />}
      {dialog?.kind === 'remove' && <RemoveDialog reg={dialog.reg} onClose={() => setDialog(null)} onDone={() => (setPicked(null), router.replace('/regulations'), setDialog(null))} />}
      {dialog?.kind === 'added' && (
        <NextStep
          title={`${dialog.reg.code} added`}
          description="Next, add the curriculum for each department — now or later."
          steps={[
            { label: 'Regulation', detail: dialog.reg.code, done: true },
            { label: 'Curriculum for each department', detail: 'Read from Anna University’s site, a PDF or Excel — you check the list before it’s saved' },
            { label: 'Kalvi keeps it up to date', detail: 'Every night it checks the university and tells you what changed' },
          ]}
          onLater={() => setDialog(null)}
          primary={{ label: 'Add a curriculum now', run: () => router.push(`/regulations/${dialog.reg.id}/add`) }}
        />
      )}
    </>
  );
}

function RegulationView({ reg, data, canCreate, canEdit, canDelete, onEdit, onRemove }: { reg: Regulation; data: RegulationsData; canCreate: boolean; canEdit: boolean; canDelete: boolean; onEdit: () => void; onRemove: () => void }) {
  const router = useRouter();
  const deptOf = (id: string | null) => data.departments.find((x) => x.id === id);
  const level = reg.level === 'UG' ? ['UG', 'Integrated'] : ['PG'];
  // Departments of this level that don't have this regulation's curriculum yet.
  const missing = data.departments.filter((x) => level.includes(x.degree.level) && !reg.curricula.some((c) => c.departmentId === x.id));
  return (
    <div className="min-h-0 flex-1 animate-up overflow-y-auto">
      <div className="flex flex-col gap-5 px-7 pb-10 pt-6 max-[900px]:px-4">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <CodeTile code={reg.code} body={reg.body} large />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="text-[17px] font-semibold leading-snug tracking-[-.01em] text-ink">{reg.name}</h2>
              <p className="num flex flex-wrap items-center gap-x-2 text-12 text-ink-3">
                <span>{reg.authority}</span>
                <span className="text-ink-5">·</span>
                <span>{levelLabel(reg)}</span>
                <span className="text-ink-5">·</span>
                <span>{joinedLabel(reg)}</span>
                {reg.sourceUrl && (
                  <>
                    <span className="text-ink-5">·</span>
                    <a href={reg.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-link hover:underline underline-offset-2">
                      Official page
                      <Icon name="external" size={12} />
                    </a>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <Button size="icon" variant="ghost" aria-label="Edit regulation" title="Edit regulation" onClick={onEdit} className="h-8! w-8!">
                <Icon name="edit" size={15} />
              </Button>
            )}
            {canDelete && (
              <Menu
                align="right"
                trigger={({ toggle }) => (
                  <Button size="icon" variant="ghost" aria-label={`${reg.code} options`} onClick={toggle} className="h-8! w-8!">
                    <Icon name="dots" size={15} />
                  </Button>
                )}
              >
                {(close) => (
                  <MenuItem icon="trash" danger onClick={() => (close(), onRemove())}>
                    Remove regulation
                  </MenuItem>
                )}
              </Menu>
            )}
            {canCreate && (
              <Button variant="primary" icon="plus" onClick={() => router.push(`/regulations/${reg.id}/add`)}>
                Add curriculum
              </Button>
            )}
          </div>
        </header>
        {reg.notes && <p className="-mt-2 max-w-[760px] text-12 text-ink-3">{reg.notes}</p>}

        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2.5">
          <h3 className="flex items-baseline gap-1.5 text-135 font-semibold text-ink">
            Curricula
            <span className="num text-12 font-normal text-ink-4">{reg.curricula.length}</span>
          </h3>
          {reg.curricula.length > 0 && <span className="text-12 text-ink-3">One for each department — open one to see its semesters and elective lists</span>}
        </div>

        {reg.curricula.length === 0 ? (
          <div className="flex min-h-[260px] items-center justify-center rounded-12 border border-dashed border-control-hover">
            <Starter
              icon="building"
              title={`No curricula under ${reg.code} yet`}
              body={`Add each department’s ${reg.code} curriculum — ${reg.body === 'UNIVERSITY' ? 'pick the programme on Anna University’s site and Kalvi reads the PDF' : 'upload your PDF or Excel, copy one or type it in'}. You check the list before it’s saved.`}
              action={canCreate && <Button variant="primary" icon="plus" onClick={() => router.push(`/regulations/${reg.id}/add`)}>Add the first curriculum</Button>}
            />
          </div>
        ) : (
          <div className="@container overflow-x-auto rounded-12 border border-hairline bg-white">
            <div className="min-w-[620px]">
              <div className={cx(ROW, 'h-[34px] bg-subtle text-115 font-medium text-group')}>
                <span>S.No</span>
                <span>Department · programme</span>
                <span className="text-right">Courses</span>
                <span className="text-right">Credits</span>
                <span>Source & updates</span>
              </div>
              {reg.curricula.map((c, i) => {
                const dept = deptOf(c.departmentId);
                const check = creditCheck(c.credits, c.statedCredits, c.statedSum);
                return (
                  <Link key={c.id} href={`/regulations/curricula/${c.id}`} className={cx(ROW, 'group/row min-h-[52px] border-t border-line-soft py-2 text-13 transition-colors hover:bg-hover hover:shadow-[inset_2px_0_0_#1D5D52]')}>
                    <span className="num text-12 text-ink-4">{i + 1}</span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate font-medium text-ink">{dept ? `${dept.code} · ${dept.name}` : 'No department linked'}</span>
                      <span className="truncate text-12 text-ink-3">{c.programme}</span>
                    </span>
                    <span className="num text-right text-ink-2">
                      {c.courses}
                      {c.electives > 0 && <span className="block text-12 text-ink-4">+{c.electives} electives</span>}
                    </span>
                    <span className="num text-right">
                      <b className="font-semibold text-ink">{fmtCredits(c.credits)}</b>
                      {check && (
                        <span className={cx('block text-12', check.tone === 'off' ? 'font-medium text-danger' : 'text-ink-4')} title={check.tone === 'pdf' ? `${check.text} — its semester totals add up to ${fmtCredits(c.statedSum)}` : undefined}>
                          {check.tone === 'ok' ? 'matches the PDF' : check.tone === 'pdf' ? `PDF total: ${fmtCredits(c.statedCredits)}` : `PDF says ${fmtCredits(c.statedCredits)}`}
                        </span>
                      )}
                    </span>
                    <CheckState c={c} />
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {missing.length > 0 && reg.curricula.length > 0 && canCreate && (
          <p className="text-12 text-ink-3">
            Still to add ({missing.length}):{' '}
            {missing.map((m, i) => (
              <span key={m.id}>
                {i > 0 && ', '}
                <Link href={`/regulations/${reg.id}/add?dept=${m.id}`} className="font-medium text-link hover:underline underline-offset-2">
                  {m.code}
                </Link>
              </span>
            ))}{' '}
            — now or later.
          </p>
        )}
      </div>
    </div>
  );
}

const ROW = 'grid grid-cols-[36px_minmax(200px,2fr)_72px_100px_minmax(170px,1.2fr)] items-center gap-4 px-4';

function CheckState({ c }: { c: Regulation['curricula'][number] }) {
  if (c.source !== 'OFFICIAL')
    return (
      <span className="flex flex-col gap-0.5">
        <span className="text-12 text-ink-2">{SOURCE_LABEL[c.source]}</span>
        <span className="text-12 text-ink-4">Your own list — not watched</span>
      </span>
    );
  if (c.pending)
    return (
      <span className="flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1.5 text-12 font-medium text-warn-text">
          <span className="h-1.5 w-1.5 rounded-full bg-warn" />
          {c.pending.count} {c.pending.count === 1 ? 'change' : 'changes'} to review
        </span>
        <span className="text-12 text-ink-4">Open it to see what changed</span>
      </span>
    );
  if (c.checkState === 'FAILED')
    return (
      <span className="flex flex-col gap-0.5">
        <span className="inline-flex items-center gap-1.5 text-12 font-medium text-danger">
          <Icon name="warn" size={12} />
          Couldn’t check
        </span>
        <span className="truncate text-12 text-ink-4" title={c.checkNote ?? undefined}>
          {c.checkNote ?? 'Check it yourself today'}
        </span>
      </span>
    );
  return (
    <span className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5 text-12 text-ink-2">
        <Icon name="check" size={12} strokeWidth={2.6} className="text-accent" />
        Anna University · no changes
      </span>
      <span className="text-12 text-ink-4">{c.checkedAt ? `Checked ${fmt.dayTime(c.checkedAt)}` : 'Not checked yet'}</span>
    </span>
  );
}

// ───────────────────────────── add / edit a regulation ─────────────────────────────

type Draft = { body: Regulation['body']; authority: string; code: string; name: string; level: 'UG' | 'PG'; mode: 'FT' | 'PT'; fromYear: string; toYear: string; sourceUrl: string; notes: string };

function RegulationDialog({ data, reg, official, onClose, onSaved }: { data: RegulationsData; reg?: Regulation; official?: string; onClose: () => void; onSaved: (r: { id: string; code: string }) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const now = new Date().getFullYear();
  const au = /anna/i.test(data.college.affiliation ?? 'Anna University');
  const [v, setV] = useState<Draft>(
    reg
      ? { body: reg.body, authority: reg.authority, code: reg.code, name: reg.name, level: reg.level, mode: reg.mode, fromYear: String(reg.fromYear), toYear: reg.toYear ? String(reg.toYear) : '', sourceUrl: reg.sourceUrl ?? '', notes: reg.notes ?? '' }
      : { body: 'UNIVERSITY', authority: au ? 'Anna University' : (data.college.affiliation ?? ''), code: '', name: '', level: 'UG', mode: 'FT', fromYear: String(now), toYear: '', sourceUrl: '', notes: '' },
  );
  const [err, setErr] = useState<Record<string, string>>({});
  const [pickedKey, setPickedKey] = useState(official ?? '');
  const set = (k: keyof Draft, val: string) => setV((x) => ({ ...x, [k]: val }));
  const isAU = v.body === 'UNIVERSITY' && /anna/i.test(v.authority);
  const officialQ = useQuery({ queryKey: ['regulations', 'official'], queryFn: () => api.get<{ items: OfficialRegulation[] }>('/regulations/official'), enabled: !reg && isAU, staleTime: 3600_000, retry: 1 });
  const taken = new Set(data.items.map((r) => r.sourceUrl).filter(Boolean));

  // Picking Anna University's regulation fills in the rest (a revision starts with the batch it names).
  const fill = useMutation({
    mutationFn: async (o: OfficialRegulation) => {
      const l = o.revision ? await api.get<OfficialListing>('/regulations/official/listing', { url: o.url }) : null;
      return { o, l };
    },
    onSuccess: ({ o, l }) => {
      const rev = l?.revision;
      setV((x) => ({
        ...x,
        code: rev ? `R${o.year} Rev ${rev.number}` : `R${o.year}`,
        name: rev ? `Regulations ${o.year} · Revision ${rev.number}` : `Regulations ${o.year}`,
        level: o.level,
        mode: o.mode,
        fromYear: String(l?.batchFrom ?? rev?.year ?? o.year),
        sourceUrl: o.url,
      }));
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  useEffect(() => {
    if (!pickedKey || !officialQ.data || reg) return;
    const o = officialQ.data.items.find((x) => x.key === pickedKey);
    if (o) fill.mutate(o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedKey, officialQ.data]);

  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, fromYear: Number(v.fromYear), toYear: v.toYear ? Number(v.toYear) : null, sourceUrl: v.sourceUrl || null, notes: v.notes || null, authority: v.body === 'COLLEGE' && !v.authority ? data.college.name : v.authority };
      return reg ? api.patch<{ id: string; code: string }>(`/regulations/${reg.id}`, body) : api.post<{ id: string; code: string }>('/regulations', body);
    },
    onSuccess: (r) => {
      toast({ message: reg ? `${r.code} saved` : `${r.code} added` });
      void qc.invalidateQueries({ queryKey: ['regulations'] });
      onSaved(r);
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        const field = (e.details as { field?: string } | null)?.field;
        setErr(Object.keys(fe).length ? fe : field ? { [field]: e.message } : { _: e.message });
      } else setErr({ _: e.message });
    },
  });
  const submit = () => {
    const e: Record<string, string> = {};
    if (v.code.trim().length < 2) e.code = 'Give it a short code like R2025';
    if (v.name.trim().length < 2) e.name = 'Give it a name';
    if (v.body === 'UNIVERSITY' && v.authority.trim().length < 2) e.authority = 'Which university?';
    if (v.toYear && Number(v.toYear) < Number(v.fromYear)) e.toYear = 'Must be the same as or after the first year';
    setErr(e);
    if (!Object.keys(e).length) save.mutate();
  };
  const years = Array.from({ length: 22 }, (_, i) => now + 3 - i);
  const ug = officialQ.data?.items.filter((o) => o.level === 'UG') ?? [];
  const pg = officialQ.data?.items.filter((o) => o.level === 'PG') ?? [];

  return (
    <Dialog
      open
      onClose={onClose}
      width={600}
      title={reg ? `Edit ${reg.code}` : 'Add a regulation'}
      stamp={reg ? <CreatedStamp entity={{ type: 'regulation', id: reg.id }} /> : <CreatedStamp live />}
      description={reg ? undefined : 'The rulebook students follow from the year they join. Its curricula are added next.'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            {reg ? 'Save' : 'Add regulation'}
          </Button>
        </>
      }
    >
      {err._ && <Notice tone="danger">{err._}</Notice>}
      {!reg && (
        <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1" role="radiogroup" aria-label="Who made it">
          <OptionCard selected={v.body === 'UNIVERSITY'} onSelect={() => setV((x) => ({ ...x, body: 'UNIVERSITY', authority: au ? 'Anna University' : x.authority }))}>
            <span className="flex flex-col">
              <span className="text-13 font-medium text-ink">The university’s</span>
              <span className="text-12 text-ink-3">Affiliated — the university sets it</span>
            </span>
          </OptionCard>
          <OptionCard selected={v.body === 'COLLEGE'} onSelect={() => setV((x) => ({ ...x, body: 'COLLEGE', authority: data.college.name, sourceUrl: '' }))}>
            <span className="flex flex-col">
              <span className="text-13 font-medium text-ink">Our college’s own</span>
              <span className="text-12 text-ink-3">Autonomous — your Board of Studies sets it</span>
            </span>
          </OptionCard>
        </div>
      )}
      {v.body === 'UNIVERSITY' && (
        <Field label="University" required error={err.authority}>
          {(id) => <Input id={id} value={v.authority} onChange={(e) => set('authority', e.target.value)} placeholder="Anna University" invalid={!!err.authority} />}
        </Field>
      )}
      {!reg && isAU && (
        <Field label="Pick it on Anna University’s site" help={fill.isPending ? 'Reading the official page…' : 'Fills in the code, name and the year it starts — change them if needed'}>
          {(id) =>
            officialQ.isError ? (
              <p className="text-12 text-danger">Anna University’s site isn’t answering — fill in the details below instead.</p>
            ) : (
              <Select id={id} value={pickedKey} disabled={!officialQ.data} onChange={(e) => setPickedKey(e.target.value)}>
                <option value="">{officialQ.data ? 'Choose a regulation' : 'Loading the official list…'}</option>
                {[
                  ['Undergraduate (B.E. / B.Tech.)', ug],
                  ['Postgraduate (M.E. / M.Tech. / MBA / MCA)', pg],
                ].map(([label, items]) => (
                  <optgroup key={label as string} label={label as string}>
                    {(items as OfficialRegulation[]).map((o) => (
                      <option key={o.key} value={o.key} disabled={taken.has(o.url)}>
                        {`Regulations ${o.year}${o.revision ? ' · revisions' : ''}${o.mode === 'PT' ? ' · part time' : ''}${taken.has(o.url) ? ' · already added' : ''}`}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )
          }
        </Field>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <Field label="Code" required error={err.code}>
          {(id) => <Input id={id} value={v.code} onChange={(e) => set('code', e.target.value)} placeholder="R2025" invalid={!!err.code} />}
        </Field>
        <Field label="Name" required error={err.name}>
          {(id) => <Input id={id} value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Regulations 2025" invalid={!!err.name} />}
        </Field>
        <Field label="Programmes">
          {(id) => (
            <Select id={id} value={v.level} onChange={(e) => set('level', e.target.value)}>
              <option value="UG">Undergraduate (UG)</option>
              <option value="PG">Postgraduate (PG)</option>
            </Select>
          )}
        </Field>
        <Field label="Study mode">
          {(id) => (
            <Select id={id} value={v.mode} onChange={(e) => set('mode', e.target.value)}>
              <option value="FT">Full time</option>
              <option value="PT">Part time</option>
            </Select>
          )}
        </Field>
        <Field label="Students joining from" required help="Their batch follows it to the end">
          {(id) => (
            <Select id={id} value={v.fromYear} onChange={(e) => set('fromYear', e.target.value)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Up to" optional error={err.toYear} help="Empty = until the next regulation starts">
          {(id) => (
            <Select id={id} value={v.toYear} onChange={(e) => set('toYear', e.target.value)}>
              <option value="">Until the next one</option>
              {years
                .filter((y) => y >= Number(v.fromYear))
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label="Notes" optional className="col-span-2">
          {(id) => <Input id={id} value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Approved by the Academic Council on …" />}
        </Field>
      </div>
    </Dialog>
  );
}

function RemoveDialog({ reg, onClose, onDone }: { reg: Regulation; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const n = reg.curricula.length;
  const ok = n === 0 || typed.trim().toLowerCase() === reg.code.toLowerCase();
  const m = useMutation({
    mutationFn: () => api.del(`/regulations/${reg.id}`),
    onSuccess: () => {
      toast({ message: `${reg.code} removed` });
      void qc.invalidateQueries({ queryKey: ['regulations'] });
      onDone();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Remove ${reg.code}?`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!ok} loading={m.isPending} onClick={() => m.mutate()}>
            Remove{n ? ` with ${n} ${n === 1 ? 'curriculum' : 'curricula'}` : ''}
          </Button>
        </>
      }
    >
      <p className="text-13 text-ink-2">{n ? `Its ${n} ${n === 1 ? 'curriculum goes' : 'curricula go'} too. This can’t be undone.` : 'It has no curricula yet.'}</p>
      {n > 0 && (
        <Field label={`Type ${reg.code} to confirm`}>
          {(id) => <Input id={id} data-autofocus value={typed} onChange={(e) => setTyped(e.target.value)} />}
        </Field>
      )}
    </Dialog>
  );
}
