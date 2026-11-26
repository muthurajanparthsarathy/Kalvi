'use client';

/**
 * LMS → Question bank: the college's own questions, kept outside every course.
 *
 * Two tabs, because those are the only two kinds the bank keeps — MCQ and Programming. Create question asks which of
 * the two, then opens the form (BankQuestionForm). Each question is filed under a degree and a department, or General:
 * the whole college — never a course or a subject, so the same question serves every course that wants it. Everything
 * here is the college's own: there is no outside platform's bank to switch to.
 *
 * The rail above the table filters by where it applies (General / Degree / Department, and which), its type,
 * difficulty, category, problem type, and whether it's offered to exercises at all; search looks in the question's own
 * words and the way it's labelled. Rows are ticked to switch several off or remove them together.
 */
import { useMemo, useState } from 'react';
import { Button, EmptyState, ErrorState, Menu, MenuItem, Notice, Pager, SearchInput, Segmented, Select, Status, Table, Tabs, useConfirm, useToast, type Column } from '@/components/ui';
import { BulkBar, BulkButton } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DIFFICULTY, QTYPE, useLmsMe, type Difficulty, type QuestionType } from '@/lib/lms';
import { BANK_TYPES, GROUP, SCOPE, useBankActions, useBankOptions, useBankQuestions, type BankFilters, type BankGroup, type BankQuestion, type BankScope } from '@/lib/lmsBank';
import { plainText } from '@/lib/richText';
import { LmsFrame } from './Bits';
import { BankQuestionDialog, BankTypeChooser } from './BankQuestionForm';

const DIFF_TONE: Record<Difficulty, string> = {
  EASY: 'bg-accent-row text-accent-ink',
  MEDIUM: 'bg-warn-wash text-warn-text',
  HARD: 'bg-danger-wash text-danger',
};
const DIFFS: Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const PER_PAGE = 25;

/** A question's first line, for the table — the prompt's words, with a program's title in front of them. */
function headline(q: BankQuestion): string {
  const words = plainText(q.prompt).replace(/\s+/g, ' ').trim();
  const title = q.type === 'CODE' ? (q.config?.title ?? '').trim() : '';
  return title && !words.toLowerCase().startsWith(title.toLowerCase()) ? `${title} — ${words}` : words || title || 'Untitled question';
}

export function QuestionBank() {
  const me = useLmsMe();
  const toast = useToast();
  const confirm = useConfirm();
  const opts = useBankOptions();
  const { setActive, remove } = useBankActions();

  const [group, setGroup] = useState<BankGroup>('MCQ');
  const [scope, setScope] = useState<BankScope | ''>('');
  const [degreeId, setDegreeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [type, setType] = useState<QuestionType | ''>('');
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [category, setCategory] = useState('');
  const [problemType, setProblemType] = useState('');
  const [active, setActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  // Which form is open: picking the kind, or writing one (a new question, or `editing`).
  const [choosing, setChoosing] = useState(false);
  const [writing, setWriting] = useState<{ group: BankGroup; question: BankQuestion | null } | null>(null);

  const filters: BankFilters = {
    group,
    scope: scope || undefined,
    degreeId: degreeId || undefined,
    departmentId: departmentId || undefined,
    type: type || undefined,
    difficulty: difficulty || undefined,
    category: category || undefined,
    problemType: problemType || undefined,
    active,
    mine: mine ? 'true' : 'false',
    q: q.trim() || undefined,
    page,
    limit: PER_PAGE,
  };
  const bank = useBankQuestions(filters);
  const rows = bank.data?.questions ?? [];
  const total = bank.data?.total ?? 0;
  const facets = bank.data?.facets;

  const depts = (opts.data?.departments ?? []).filter((d) => !degreeId || d.degreeId === degreeId);
  const categories = useMemo(() => Object.keys(facets?.category ?? {}).sort((a, b) => a.localeCompare(b)), [facets]);
  const problemTypes = useMemo(() => Object.keys(facets?.problemType ?? {}).sort((a, b) => a.localeCompare(b)), [facets]);
  const filtered = !!(scope || degreeId || departmentId || type || difficulty || category || problemType || mine || q.trim() || active !== 'all');

  const reset = () => {
    setScope('');
    setDegreeId('');
    setDepartmentId('');
    setType('');
    setDifficulty('');
    setCategory('');
    setProblemType('');
    setActiveFilter('all');
    setMine(false);
    setQ('');
    setPage(1);
  };
  /** A filter changing starts the list again at its first page. */
  const on = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
    setTicked(new Set());
  };

  const switchGroup = (g: BankGroup) => {
    setGroup(g);
    // The type filter belongs to the kind being looked at.
    setType('');
    setProblemType('');
    setPage(1);
    setTicked(new Set());
  };

  const toggleOne = async (row: BankQuestion) => {
    try {
      await setActive.mutateAsync({ id: row.id, isActive: !row.isActive });
      toast({ message: row.isActive ? 'Question deactivated — no exercise is offered it now' : 'Question activated' });
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };

  const removeMany = async (ids: string[]) => {
    const ok = await confirm({
      title: ids.length === 1 ? 'Remove this question?' : `Remove ${ids.length} questions?`,
      body: 'It goes from the question bank for good. Exercises that already copied it keep their own copy.',
      action: 'Remove',
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(ids);
      toast({ message: ids.length === 1 ? 'Question removed' : `${ids.length} questions removed` });
      setTicked(new Set());
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };

  const canWrite = me.data?.createBank ?? false;
  const canEdit = me.data?.editBank ?? false;
  const canDelete = me.data?.deleteBank ?? false;

  const columns: Column<BankQuestion>[] = [
    {
      key: 'question',
      header: 'Question',
      width: 'minmax(0,2.4fr)',
      render: (r, { open }) => (
        <button type="button" onClick={open} className="flex min-w-0 flex-col items-start text-left">
          <span className="line-clamp-1 text-13 font-medium text-ink">{headline(r)}</span>
          <span className="flex items-center gap-1.5 text-11 text-ink-4">
            <span>{QTYPE[r.type].label}</span>
            {r.category && (
              <>
                <span aria-hidden>·</span>
                <span>{r.category}</span>
              </>
            )}
            {r.topics.length > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="truncate">{r.topics.join(', ')}</span>
              </>
            )}
          </span>
        </button>
      ),
    },
    {
      key: 'place',
      header: 'Applies to',
      width: 'minmax(0,1fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-125 text-ink-2">{r.place}</span>
          {r.scope !== 'GENERAL' && <span className="text-11 text-ink-4">{SCOPE[r.scope].label}</span>}
        </span>
      ),
    },
    {
      key: 'difficulty',
      header: 'Difficulty',
      width: '110px',
      hideOnMobile: true,
      render: (r) =>
        r.difficulty ? <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-11 font-medium', DIFF_TONE[r.difficulty])}>{DIFFICULTY[r.difficulty]}</span> : <span className="text-12 text-ink-4">—</span>,
    },
    { key: 'marks', header: 'Marks', width: '70px', align: 'right', hideOnMobile: true, render: (r) => <span className="num text-125 text-ink-2">{fmt.int(r.marks)}</span> },
    {
      key: 'by',
      header: 'Added by',
      width: 'minmax(0,0.9fr)',
      hideOnMobile: true,
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-125 text-ink-2">{r.createdBy ?? '—'}</span>
          <span className="text-11 text-ink-4">{new Date(r.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
        </span>
      ),
    },
    { key: 'state', header: 'Status', width: '100px', render: (r) => <Status tone={r.isActive ? 'ok' : 'neutral'}>{r.isActive ? 'Active' : 'Deactive'}</Status> },
    {
      key: 'actions',
      header: '',
      width: '44px',
      render: (r) => (
        <Menu
          align="right"
          trigger={({ toggle }) => (
            <Button size="icon" variant="ghost" aria-label="More for this question" onClick={toggle}>
              <Icon name="dots" size={14} />
            </Button>
          )}
        >
          {(close) => (
            <div className="flex flex-col p-1">
              {canEdit && (
                <MenuItem icon="edit" onClick={() => (close(), setWriting({ group: r.group, question: r }))}>
                  Edit
                </MenuItem>
              )}
              {canEdit && (
                <MenuItem icon={r.isActive ? 'x' : 'check'} onClick={() => (close(), void toggleOne(r))}>
                  {r.isActive ? 'Deactivate' : 'Activate'}
                </MenuItem>
              )}
              {canDelete && (
                <MenuItem icon="trash" danger onClick={() => (close(), void removeMany([r.id]))}>
                  Remove
                </MenuItem>
              )}
            </div>
          )}
        </Menu>
      ),
    },
  ];

  if (me.data && !me.data.bank)
    return (
      <LmsFrame crumbs={['Question bank']} title="Question bank">
        <Notice tone="info">You don’t have access to the question bank. Ask whoever runs LMS for it.</Notice>
      </LmsFrame>
    );

  return (
    <LmsFrame
      crumbs={['Question bank']}
      title="Question bank"
      intro="The college’s own MCQ and programming questions, by degree and department — or General, for the whole college. They belong to no course, and any exercise can pick them up."
      wide
      actions={
        canWrite ? (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setChoosing(true)}>
            Create question
          </Button>
        ) : undefined
      }
    >
      <div className="overflow-hidden rounded-12 border border-card bg-white">
        <Tabs
          label="Question kind"
          value={group}
          onChange={switchGroup}
          items={(Object.keys(GROUP) as BankGroup[]).map((g) => ({ value: g, label: GROUP[g].label, count: bank.data ? fmt.int(bank.data.counts[g]) : undefined }))}
        />

        {/* ── The filter rail ── */}
        <div className="flex flex-col gap-2.5 border-b border-line px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput label="Search the question bank" value={q} onChange={on(setQ)} placeholder="Search the questions, categories, topics and tags" className="min-w-[260px] flex-1" />
            <Segmented
              label="Status"
              size="sm"
              value={active}
              onChange={on(setActiveFilter)}
              options={[
                { value: 'all', label: 'All' },
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Deactive' },
              ]}
            />
            <Button size="sm" variant={mine ? 'primary' : 'default'} icon="user" onClick={() => on(setMine)(!mine)}>
              Mine
            </Button>
            {filtered && (
              <Button size="sm" variant="ghost" icon="x" onClick={reset}>
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Where it applies"
              className="w-[150px]"
              value={scope}
              onChange={(e) => {
                const v = e.target.value as BankScope | '';
                on(setScope)(v);
                if (v === 'GENERAL') {
                  setDegreeId('');
                  setDepartmentId('');
                }
              }}
            >
              <option value="">Anywhere</option>
              {(Object.keys(SCOPE) as BankScope[]).map((s) => (
                <option key={s} value={s}>
                  {SCOPE[s].label}
                  {facets?.scope[s] != null ? ` (${facets.scope[s]})` : ''}
                </option>
              ))}
            </Select>
            {scope !== 'GENERAL' && (
              <>
                <Select
                  aria-label="Degree"
                  className="w-[170px]"
                  value={degreeId}
                  onChange={(e) => {
                    on(setDegreeId)(e.target.value);
                    setDepartmentId('');
                  }}
                >
                  <option value="">Every degree</option>
                  {(opts.data?.degrees ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.shortName}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Department" className="w-[170px]" value={departmentId} onChange={(e) => on(setDepartmentId)(e.target.value)}>
                  <option value="">Every department</option>
                  {depts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </Select>
              </>
            )}
            {group === 'MCQ' && (
              <Select aria-label="Question type" className="w-[210px]" value={type} onChange={(e) => on(setType)(e.target.value as QuestionType | '')}>
                <option value="">Every type</option>
                {BANK_TYPES.MCQ.map((t) => (
                  <option key={t} value={t}>
                    {QTYPE[t].label}
                    {facets?.type[t] != null ? ` (${facets.type[t]})` : ''}
                  </option>
                ))}
              </Select>
            )}
            {group === 'PROGRAM' && problemTypes.length > 0 && (
              <Select aria-label="Problem type" className="w-[190px]" value={problemType} onChange={(e) => on(setProblemType)(e.target.value)}>
                <option value="">Every problem type</option>
                {problemTypes.map((p) => (
                  <option key={p} value={p}>
                    {p} ({facets?.problemType[p]})
                  </option>
                ))}
              </Select>
            )}
            <Select aria-label="Difficulty" className="w-[140px]" value={difficulty} onChange={(e) => on(setDifficulty)(e.target.value as Difficulty | '')}>
              <option value="">Any difficulty</option>
              {DIFFS.map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY[d]}
                  {facets?.difficulty[d] != null ? ` (${facets.difficulty[d]})` : ''}
                </option>
              ))}
            </Select>
            {categories.length > 0 && (
              <Select aria-label="Category" className="w-[170px]" value={category} onChange={(e) => on(setCategory)(e.target.value)}>
                <option value="">Every category</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c} ({facets?.category[c]})
                  </option>
                ))}
              </Select>
            )}
          </div>
        </div>

        {bank.isError ? (
          <ErrorState message={(bank.error as Error).message} onRetry={() => void bank.refetch()} />
        ) : (
          <>
            <Table
              label="Question bank"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              loading={bank.isLoading}
              selected={canEdit || canDelete ? ticked : undefined}
              onSelectedChange={canEdit || canDelete ? setTicked : undefined}
              onOpenRow={canEdit ? (r) => setWriting({ group: r.group, question: r }) : undefined}
              empty={
                <EmptyState
                  title={filtered ? 'No question matches' : `No ${GROUP[group].label} questions yet`}
                  actions={
                    filtered ? (
                      <Button onClick={reset}>Clear filters</Button>
                    ) : canWrite ? (
                      <Button variant="primary" icon="plus" onClick={() => setChoosing(true)}>
                        Create question
                      </Button>
                    ) : undefined
                  }
                >
                  {filtered ? 'Clear the filters to see the whole bank.' : `${GROUP[group].hint}. Create question writes the first one — it needs no course.`}
                </EmptyState>
              }
            />
            {total > 0 && (
              <Pager
                page={page}
                pageCount={Math.max(1, Math.ceil(total / PER_PAGE))}
                total={total}
                shown={rows.length}
                from={(page - 1) * PER_PAGE + 1}
                onPage={(p) => {
                  setPage(p);
                  setTicked(new Set());
                }}
                hint={`${GROUP[group].label} questions`}
              />
            )}
          </>
        )}
      </div>

      <BulkBar count={ticked.size} onClear={() => setTicked(new Set())} noun="questions">
        {canEdit && (
          <>
            <BulkButton
              icon="check"
              onClick={() => {
                const ids = [...ticked];
                void Promise.all(ids.map((id) => setActive.mutateAsync({ id, isActive: true }))).then(
                  () => (toast({ message: `${ids.length} activated` }), setTicked(new Set())),
                  (e) => toast({ message: (e as Error).message, tone: 'error' }),
                );
              }}
            >
              Activate
            </BulkButton>
            <BulkButton
              icon="x"
              onClick={() => {
                const ids = [...ticked];
                void Promise.all(ids.map((id) => setActive.mutateAsync({ id, isActive: false }))).then(
                  () => (toast({ message: `${ids.length} deactivated` }), setTicked(new Set())),
                  (e) => toast({ message: (e as Error).message, tone: 'error' }),
                );
              }}
            >
              Deactivate
            </BulkButton>
          </>
        )}
        {canDelete && (
          <BulkButton icon="trash" danger onClick={() => void removeMany([...ticked])}>
            Remove
          </BulkButton>
        )}
      </BulkBar>

      {choosing && (
        <BankTypeChooser
          onClose={() => setChoosing(false)}
          onPick={(g) => {
            setChoosing(false);
            setGroup(g);
            setWriting({ group: g, question: null });
          }}
        />
      )}
      {writing && <BankQuestionDialog group={writing.group} question={writing.question} options={opts.data} onClose={() => setWriting(null)} />}
    </LmsFrame>
  );
}
