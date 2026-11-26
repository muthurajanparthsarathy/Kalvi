'use client';

/**
 * Settings → Dynamic fields: the dropdown values used across the app, one tab per field.
 *   Industries → company form (several per company)   ·   Job roles → drive form   ·   Role names → Roles & access → New role
 *   Role categories → each module's own, built in (Placement, Hall booking, LMS …), and the college's own for the whole
 *   college — only those are added, renamed or removed
 *   Degrees & departments → each degree: full and short name, code (made from the short name), level, semesters and departments ·
 *   Other departments → staff's, with no degree
 *   Hall → Hall booking: hall names, types, facilities, and what a booking can ask for (getting it ready, equipment) —
 *   one list at a time, picked in the "List" select (no tabs inside a tab).
 * Remove hides a value from dropdowns (companies / drives / halls keep it); Rename updates them too.
 * `only` (Hall booking → Halls & settings → Types & facilities): just those Hall lists, as tabs, without the page around
 * them — editable with Halls & settings → Edit too.
 */
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Button, CreatedStamp, Dialog, EmptyState, ErrorState, Field, Input, MultiSelect, SearchInput, Select, SkeletonLines, Status, Tabs, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useCan } from '@/lib/session';
import { ToolbarSelect } from '@/components/placement/ListControls';

export type HallKind = 'hall_name' | 'hall_type' | 'hall_facility' | 'hall_ready' | 'hall_equipment';
type Kind = 'industry' | 'job_role' | 'skill' | 'role_name' | 'role_category' | 'degree_name' | 'department_name' | HallKind;
type TabKey = Exclude<Kind, HallKind> | 'hall';
type FieldList = {
  kind: Kind;
  label: string;
  usedBy: string;
  /** module: role categories — the module it's for (null = the whole college); builtIn: a module's own (fixed). */
  /** departments: a degree's department names. */
  items: Array<{ id: string; label: string; categories?: string[]; quantity?: number | null; module?: string | null; builtIn?: boolean; departments?: string[]; semesters?: number | null; shortName?: string | null; degreeCode?: string | null; level?: string | null; years?: number | null; inStructure?: boolean; archived: boolean; used: number; updatedAt: string }>;
  custom: Array<{ label: string; used: number }>;
  /** Role names: the modules a name can belong to (its categories — one or several). */
  categories?: Array<{ key: string; name: string }>;
  /** Role categories: the modules theirs are for. */
  modules?: Array<{ key: string; name: string }>;
};

const TABS: Array<{ value: TabKey; label: string; hint: string }> = [
  { value: 'industry', label: 'Industries', hint: 'Shown in the company form’s Industry dropdown — a company can have several. Anything else can be typed as Custom.' },
  { value: 'job_role', label: 'Job roles', hint: 'Shown in the drive form’s Job role dropdown. Anything else can be typed as Custom.' },
  {
    value: 'role_category',
    label: 'Role categories',
    hint: 'Picked for each role in Roles & access — a category holds several roles and a role can be in several. Each module has its own, built in — Placement, Hall booking, LMS (its roles see that module’s people and add people only with its roles). Add the college’s other categories here — they’re for the whole college (their roles see everyone in People).',
  },
  {
    value: 'role_name',
    label: 'Role names',
    hint: 'Shown when you create a role in Roles & access (Principal, HOD, Placement Officer …). Give a name one or more of the college’s role categories to list it under them. A name that isn’t listed can be typed when the role is created — it joins this list.',
  },
  {
    value: 'degree_name',
    label: 'Degrees & departments',
    hint: 'Each degree and its departments (CSE, EEE …) — the Add student / Add staff forms and bulk upload offer a degree’s own departments. A department can be in several degrees. Renaming one here renames it everywhere.',
  },
  { value: 'skill', label: 'Skills', hint: 'The skills job roles and drives need (Placement → Skill gap, drive form). Students’ own spellings are matched to these — JS counts as JavaScript. Skills students list that aren’t here show below.' },
  { value: 'department_name', label: 'Other departments', hint: 'Departments with no degree — for non-teaching staff (Office, Library, Security …). A degree’s departments are in Degrees & departments.' },
  { value: 'hall', label: 'Hall', hint: '' },
];
/** The Hall tab's lists (Hall booking), one at a time. */
const HALL_LISTS: Array<{ value: HallKind; label: string; hint: string }> = [
  { value: 'hall_name', label: 'Hall names', hint: 'Shown when you add a hall in Hall booking → Halls & settings. A new name typed there joins this list; renaming one here renames the hall.' },
  { value: 'hall_type', label: 'Hall types', hint: 'The hall form’s Type dropdown, and the Type filter people book by. Removing one hides it from the form — halls that have it keep it.' },
  {
    value: 'hall_facility',
    label: 'Facilities',
    hint: 'What a hall has, ticked in the hall form — people filter halls by these. Each hall says how many it has; “In college” is what the halls add up to. A facility added in the hall form joins this list. Removing one keeps it on halls that have it.',
  },
  {
    value: 'hall_ready',
    label: 'Getting it ready',
    hint: 'What a booking can ask for to get the hall ready. Each is also something a hall’s team member can look after — they’re told when a booking asks for it.',
  },
  {
    value: 'hall_equipment',
    label: 'Equipment',
    hint: 'Equipment a booking can ask for. Each is also something a hall’s team member can look after (e.g. the electrician) — they set it up and test it before the event.',
  },
];
const isHall = (k: string): k is HallKind => HALL_LISTS.some((x) => x.value === k);
const KIND_KEYS: Kind[] = [...TABS.filter((t) => t.value !== 'hall').map((t) => t.value as Kind), ...HALL_LISTS.map((x) => x.value)];
/** Per list: the column heading, the add placeholder and what uses it. */
const WORDS: Record<Kind, { one: string; add: string; used: [string, string] }> = {
  industry: { one: 'Industry', add: 'Add an industry, e.g. Aerospace & Defence', used: ['company', 'companies'] },
  job_role: { one: 'Job role', add: 'Add a job role, e.g. Cloud Engineer', used: ['drive', 'drives'] },
  role_name: { one: 'Role name', add: 'Add a role name, e.g. Training Coordinator', used: ['role', 'roles'] },
  role_category: { one: 'Category', add: 'Add a category for the whole college, e.g. Administrative', used: ['role', 'roles'] },
  degree_name: { one: 'Degree', add: 'Add a degree, e.g. B.E', used: ['degree', 'degrees'] },
  skill: { one: 'Skill', add: 'Add a skill, e.g. Flutter', used: ['student', 'students'] },
  department_name: { one: 'Department', add: 'Add a department, e.g. Security', used: ['department', 'departments'] },
  hall_name: { one: 'Hall name', add: 'Add a hall name, e.g. Mechanical Seminar Hall', used: ['hall', 'halls'] },
  hall_type: { one: 'Hall type', add: 'Add a hall type, e.g. Drawing hall', used: ['hall', 'halls'] },
  hall_facility: { one: 'Facility', add: 'Add a facility, e.g. Generator backup', used: ['hall', 'halls'] },
  hall_ready: { one: 'Item', add: 'Add an item, e.g. Flower decoration', used: ['booking', 'bookings'] },
  hall_equipment: { one: 'Equipment', add: 'Add equipment, e.g. Generator', used: ['booking', 'bookings'] },
};

export function Fields({ only }: { only?: HallKind[] } = {}) {
  const params = useSearchParams();
  const router = useRouter();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  // Inside Hall booking: its own lists as tabs (no address bar).
  const [onlyKind, setOnlyKind] = useState<HallKind | undefined>(only?.[0]);
  const tabKey: TabKey = only ? 'hall' : TABS.some((t) => t.value === params.get('tab')) ? (params.get('tab') as TabKey) : 'industry';
  const list = params.get('list') ?? '';
  const kind: Kind = onlyKind ?? (tabKey !== 'hall' ? tabKey : isHall(list) ? list : 'hall_name');
  const [search, setSearch] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  // Role names: the categories a new name gets, and the category shown ('' all, 'none' no category).
  const [newCategories, setNewCategories] = useState<string[]>([]);
  // Degrees: the departments of a new one, and of one being changed.
  const [degreeForm, setDegreeForm] = useState<FieldList['items'][number] | 'new' | null>(null);
  const [deptsDraft, setDeptsDraft] = useState<{ id: string; names: string[] } | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('');
  const key = ['fields', 'list', kind];
  // Every list (for the counts); the Hall tab's only once it's open.
  const lists = useQueries({
    queries: KIND_KEYS.map((k) => ({ queryKey: ['fields', 'list', k], queryFn: () => api.get<FieldList>('/fields', { kind: k }), enabled: only ? only.includes(k as HallKind) : !isHall(k) || tabKey === 'hall' })),
  });
  const q = lists[KIND_KEYS.indexOf(kind)]!;
  const counts = Object.fromEntries(KIND_KEYS.map((k, i) => [k, lists[i]!.data])) as Partial<Record<Kind, FieldList>>;
  const w = WORDS[kind];
  const editable = can('core.settings.edit') || (!!only && can('hall.manage.edit'));
  const done = (r: FieldList, msg: string) => {
    qc.setQueryData(key, r);
    void qc.invalidateQueries({ queryKey: ['fields', 'options', kind] });
    void qc.invalidateQueries({ queryKey: ['placement', 'companies'] });
    if (kind === 'role_name' || kind === 'role_category') void qc.invalidateQueries({ queryKey: ['roles'] });
    // A category added, renamed or removed shows in the Role names tab and the role form.
    if (kind === 'role_category') (void qc.invalidateQueries({ queryKey: ['fields', 'list', 'role_name'] }), void qc.invalidateQueries({ queryKey: ['fields', 'role-categories'] }));
    if (kind === 'degree_name' || kind === 'department_name') {
      void qc.invalidateQueries({ queryKey: ['structure'] });
      // A degree's departments change both lists (and the forms' dropdowns).
      void qc.invalidateQueries({ queryKey: ['fields', 'list', kind === 'degree_name' ? 'department_name' : 'degree_name'] });
      void qc.invalidateQueries({ queryKey: ['fields', 'options'] });
    }
    if (isHall(kind)) void qc.invalidateQueries({ queryKey: ['hall'] });
    toast({ message: msg });
  };
  const fail = (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' });
  const isRoles = kind === 'role_name';
  const isFacility = kind === 'hall_facility';
  const isCategories = kind === 'role_category';
  const isDegrees = kind === 'degree_name';
  const add = useMutation({
    mutationFn: (label: string) =>
      api.post<FieldList>(
        '/fields',
        isRoles ? { kind, label, categories: newCategories } : { kind, label },
      ),
    onSuccess: (r, l) => (done(r, `Added “${l.trim()}”`), setNewLabel(''), setNewCategories([])),
    onError: fail,
  });
  const patch = useMutation({
    mutationFn: (v: { id: string; label?: string; archived?: boolean; categories?: string[]; quantity?: number | null; departments?: string[]; semesters?: number | null }) =>
      api.patch<FieldList>(`/fields/${v.id}`, { label: v.label, archived: v.archived, categories: v.categories, quantity: v.quantity, departments: v.departments, semesters: v.semesters }),
    // Categories (saved on Done in the picker) show straight away, then the server's list replaces it.
    onMutate: (v) => {
      if (v.categories) qc.setQueryData<FieldList>(key, (old) => (old ? { ...old, items: old.items.map((x) => (x.id === v.id ? { ...x, categories: v.categories } : x)) } : old));
    },
    onSuccess: (r, v) =>
      (done(r, v.semesters !== undefined ? (v.semesters ? `${v.semesters} semester${v.semesters === 1 ? '' : 's'}` : 'Semesters cleared') : v.departments ? 'Departments saved' : v.label ? `Renamed to “${v.label}”` : v.quantity !== undefined ? (v.quantity === null ? 'Not counted' : `${fmt.int(v.quantity)} in college`) : v.categories !== undefined ? `Categories: ${categoryNames(v.categories) || 'none'}` : v.archived ? 'Removed from the dropdown' : 'Restored'), setEditing(null), v.departments && setDeptsDraft(null)),
    onError: fail,
  });
  // Delete for good — only values nothing uses.
  const del = useMutation({
    mutationFn: (v: { id: string; label: string }) => api.del<FieldList>(`/fields/${v.id}`),
    onSuccess: (r, v) => done(r, `Deleted “${v.label}”`),
    onError: fail,
  });

  const d = q.data;
  // Every department name — suggested while typing a degree's departments.
  const deptNames = (counts.department_name?.items ?? []).filter((x) => !x.archived).map((x) => x.label);
  const categories = d?.categories ?? [];
  const categoryNames = (keys: string[] | undefined) => (keys ?? []).map((k) => categories.find((c) => c.key === k)?.name ?? k).join(', ');
  const categoryOptions = categories.map((c) => ({ value: c.key, label: c.name }));
  const moduleName = (k: string | null | undefined) => (k ? (d?.modules?.find((m) => m.key === k)?.name ?? k) : 'Whole college');
  const tab = isHall(kind) ? HALL_LISTS.find((x) => x.value === kind)! : TABS.find((t) => t.value === kind)!;
  const rows = useMemo(() => {
    const t = search.trim().toLowerCase();
    const inCategory = (c: string[] = []) => !isRoles || !categoryFilter || (categoryFilter === 'none' ? !c.length : c.includes(categoryFilter));
    // Other departments: those with no degree (a degree's are under Degrees & departments).
    const other = (x: { categories?: string[] }) => kind !== 'department_name' || !x.categories?.length;
    return (d?.items ?? []).filter((x) => (showRemoved || !x.archived) && (!t || x.label.toLowerCase().includes(t)) && inCategory(x.categories) && other(x));
  }, [d, search, showRemoved, isRoles, categoryFilter, kind]);
  const removedCount = (d?.items ?? []).filter((x) => x.archived).length;
  const activeCount = (k: Kind) => counts[k]?.items.filter((x) => !x.archived && (k !== 'department_name' || !x.categories?.length)).length;

  return (
    <div className={cx('flex flex-col', !only && 'min-h-full')}>
      {!only && <PageBar crumbs={['Settings', 'Dynamic fields']} />}
      <div className={cx('flex w-full flex-col gap-4', !only && 'px-6 py-6 max-[900px]:px-3')}>
        {!only && (
          <div className="flex flex-col gap-1">
            <h1 className="text-22 font-semibold tracking-[-.012em]">Dynamic fields</h1>
            <p className="text-13 text-ink-3">The dropdown values people pick from across Kalvi. Add, rename or remove them here — changes show up in the forms straight away.</p>
          </div>
        )}
        {only ? (
          <Tabs
            label="Hall lists"
            value={kind as HallKind}
            onChange={(v) => (setOnlyKind(v), setSearch(''), setEditing(null))}
            items={HALL_LISTS.filter((x) => only.includes(x.value)).map((x) => ({ value: x.value, label: x.label, count: activeCount(x.value) }))}
          />
        ) : (
          <Tabs
            label="Dynamic fields"
            className="no-scrollbar px-0!"
            value={tabKey}
            onChange={(v) => (router.replace(`/fields?tab=${v}`), setSearch(''), setEditing(null))}
            items={TABS.map((t) => ({ value: t.value, label: t.label, count: t.value === 'hall' ? undefined : activeCount(t.value) }))}
          />
        )}
        <p className="text-13 text-ink-3">
          {tab.hint}
          {(kind === 'hall_ready' || kind === 'hall_equipment') && ' Hall in-charge, Cleaning, Security and Every booking are built in — every hall’s team has them, so they aren’t listed here.'}
        </p>

        {editable && !isDegrees && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newLabel.trim().length >= 2) add.mutate(newLabel.trim());
            }}
          >
            <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder={w.add} maxLength={80} className="w-auto! min-w-[200px] max-w-[420px] flex-1" />
            {isRoles && (
              // Its own width box — the picker fills whatever holds it, so it sits on the name's line.
              <div className="w-[240px] shrink-0 max-[560px]:w-full">
                <MultiSelect label="Categories of the new role name" allLabel="No category" icon="tag" size="lg" options={categoryOptions} value={newCategories} onChange={setNewCategories} />
              </div>
            )}
            <Button type="submit" variant="primary" icon="plus" loading={add.isPending} disabled={newLabel.trim().length < 2}>
              Add
            </Button>
            <CreatedStamp live className="ml-2" />
          </form>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {tabKey === 'hall' && !only && (
            <ToolbarSelect icon="building" label="List" value={kind} onChange={(v) => (router.replace(`/fields?tab=hall&list=${v}`), setSearch(''), setEditing(null))} active>
              {HALL_LISTS.map((x) => (
                <option key={x.value} value={x.value}>
                  {`${x.label}${activeCount(x.value) !== undefined ? ` · ${activeCount(x.value)}` : ''}`}
                </option>
              ))}
            </ToolbarSelect>
          )}
          {isRoles && (
            <ToolbarSelect icon="tag" label="Category" value={categoryFilter} onChange={setCategoryFilter} active={!!categoryFilter}>
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {`${c.name} · ${(d?.items ?? []).filter((x) => !x.archived && x.categories?.includes(c.key)).length}`}
                </option>
              ))}
              <option value="none">No category</option>
            </ToolbarSelect>
          )}
          <SearchInput value={search} onChange={setSearch} label={`Search ${tab.label.toLowerCase()}`} placeholder={`Search ${tab.label.toLowerCase()}`} className="h-[30px] w-[260px]" />
          {removedCount > 0 && (
            <label className="flex cursor-pointer items-center gap-2 text-13 text-ink-3">
              <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />
              Show removed ({removedCount})
            </label>
          )}
          <span className="ml-auto text-12 text-ink-3">{d ? `${fmt.int(rows.length)} shown` : ''}</span>
          {/* A degree has more to it than a name: the button opens its form. */}
          {editable && isDegrees && (
            <Button variant="primary" icon="plus" onClick={() => setDegreeForm('new')}>
              Add degree
            </Button>
          )}
        </div>

        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !d ? (
          <SkeletonLines rows={8} />
        ) : !rows.length ? (
          <EmptyState title="Nothing here">{search ? 'No value matches your search.' : `Add the first ${w.one.toLowerCase()} above.`}</EmptyState>
        ) : (
          <div className="overflow-hidden rounded-12 border border-card bg-white">
            <table className="w-full text-13">
              <thead className="bg-subtle text-left text-12 text-ink-3">
                <tr>
                  <th className="px-4 py-2.5 font-medium">{w.one}</th>
                  {isRoles && <th className="w-[230px] px-3 py-2.5 font-medium">Category</th>}
                  {isCategories && <th className="w-[200px] px-3 py-2.5 font-medium">For</th>}
                  {isDegrees && <th className="w-[80px] px-3 py-2.5 font-medium">Level</th>}
                  {isDegrees && <th className="w-[120px] px-3 py-2.5 font-medium">Semesters</th>}
                  {isDegrees && <th className="px-3 py-2.5 font-medium">Departments</th>}
                  {isFacility && <th className="w-[150px] px-3 py-2.5 font-medium">In college</th>}
                  <th className="w-[160px] px-3 py-2.5 font-medium">Used by</th>
                  <th className="w-[110px] px-3 py-2.5 font-medium">Status</th>
                  {editable && <th className="w-[200px] px-4 py-2.5 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.id} className={cx('border-t border-line-soft', x.archived && 'bg-subtle/60 text-ink-3')}>
                    <td className="px-4 py-2">
                      {editing?.id === x.id ? (
                        <form
                          className="flex items-center gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (editing.label.trim().length >= 2) patch.mutate({ id: x.id, label: editing.label.trim() });
                          }}
                        >
                          <Input autoFocus value={editing.label} onChange={(e) => setEditing({ id: x.id, label: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} maxLength={80} className="h-8" />
                          <Button size="sm" type="submit" variant="primary" loading={patch.isPending}>
                            Save
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <span className="flex flex-col">
                          <span className="font-medium">{x.label}</span>
                          {isDegrees && (x.shortName || x.degreeCode) && <span className="num text-12 text-ink-3">{[x.shortName, x.degreeCode].filter(Boolean).join(' · ')}</span>}
                        </span>
                      )}
                    </td>
                    {isFacility && (
                      // What the halls add up to (each hall says how many it has).
                      <td className="px-3 py-2">
                        <span className={x.quantity ? 'num text-ink-2' : 'text-ink-4'}>{x.quantity ? fmt.int(x.quantity) : 'None in halls'}</span>
                      </td>
                    )}
                    {isCategories && <td className={cx('px-3 py-2', x.module ? 'text-ink-2' : 'text-ink-3')}>{moduleName(x.module)}</td>}
                    {isDegrees && <td className={cx('px-3 py-2', x.level ? 'text-ink-2' : 'text-ink-4')}>{x.level ?? 'Not set'}</td>}
                    {isDegrees && (
                      <td className="px-3 py-2">
                        <span className={x.years ? 'num text-ink-2' : 'text-ink-4'}>{x.years ? `${x.years * 2} semesters` : 'Not set'}</span>
                      </td>
                    )}
                    {isDegrees && (
                      <td className="px-3 py-2">
                        {deptsDraft?.id === x.id ? (
                          <span className="flex flex-col gap-1.5">
                            <NamesInput autoFocus value={deptsDraft.names} onChange={(names) => setDeptsDraft({ id: x.id, names })} suggestions={deptNames} placeholder="Type a department and press Enter" />
                            <span className="flex gap-2">
                              <Button size="sm" variant="primary" loading={patch.isPending} onClick={() => patch.mutate({ id: x.id, departments: deptsDraft.names })}>
                                Save
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setDeptsDraft(null)}>
                                Cancel
                              </Button>
                            </span>
                          </span>
                        ) : (
                          <span className="flex flex-wrap items-center gap-1.5">
                            {(x.departments ?? []).map((n) => (
                              <span key={n} className="rounded-6 bg-shell px-2 py-0.5 text-12 text-ink-2">
                                {n}
                              </span>
                            ))}
                            {!x.departments?.length && <span className="text-ink-4">No departments</span>}
                            {editable && !x.archived && (
                              <button type="button" className="text-12 font-medium text-link hover:underline" onClick={() => setDeptsDraft({ id: x.id, names: x.departments ?? [] })}>
                                {x.departments?.length ? 'Change' : 'Add departments'}
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    )}
                    {isRoles && (
                      <td className="px-3 py-2">
                        {editable && !x.archived ? (
                          <MultiSelect
                            label={`Categories of ${x.label}`}
                            allLabel="No category"
                            icon="tag"
                            options={categoryOptions}
                            value={x.categories ?? []}
                            onChange={(v) => patch.mutate({ id: x.id, categories: v })}
                            commitOnDone
                            className="w-[210px]"
                          />
                        ) : (
                          <span className={x.categories?.length ? 'text-ink-2' : 'text-ink-4'}>{categoryNames(x.categories) || 'No category'}</span>
                        )}
                      </td>
                    )}
                    <td className="px-3 py-2 text-ink-2">{x.used ? `${x.used} ${x.used === 1 ? w.used[0] : w.used[1]}` : <span className="text-ink-4">Not used</span>}</td>
                    <td className="px-3 py-2">
                      <Status tone={x.archived ? 'neutral' : 'ok'}>{x.archived ? 'Removed' : 'Active'}</Status>
                    </td>
                    {editable && (
                      <td className="px-4 py-2 text-right">
                        {x.builtIn ? (
                          // A module's own category: always there, under the module's name.
                          <span className="inline-flex items-center gap-1.5 text-12 text-ink-3" title="Each module’s category is built in — it can’t be renamed or removed">
                            <Icon name="lock" size={12} />
                            Built in
                          </span>
                        ) : editing?.id !== x.id && (
                          <span className="inline-flex gap-3 text-13">
                            {!x.archived && (
                              <button type="button" className="text-link hover:underline" onClick={() => (isDegrees ? setDegreeForm(x) : setEditing({ id: x.id, label: x.label }))}>
                                {isDegrees ? 'Edit' : 'Rename'}
                              </button>
                            )}
                            <button type="button" className={x.archived ? 'text-link hover:underline' : 'text-ink-3 hover:text-danger'} onClick={async () => {
                                // Removing asks first; Restore brings it straight back.
                                if (!x.archived && !(await confirm({ title: `Remove “${x.label}”?`, body: 'It leaves the dropdown, so it can’t be picked any more. What already uses it keeps it, and you can restore it from “Show removed”.', action: 'Remove' }))) return;
                                patch.mutate({ id: x.id, archived: !x.archived });
                              }}>
                              {x.archived ? 'Restore' : 'Remove'}
                            </button>
                            {!x.used && (
                              <button
                                type="button"
                                className="text-danger hover:underline disabled:opacity-50"
                                disabled={del.isPending}
                                onClick={async () => {
                                  if (!(await confirm({ title: `Delete “${x.label}”?`, body: 'Nothing uses it, so it’s deleted for good — it won’t be in the list or under “Show removed”. Add it again any time.', action: 'Delete' }))) return;
                                  del.mutate({ id: x.id, label: x.label });
                                }}
                              >
                                Delete
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {d && d.custom.length > 0 && (
          <section className="flex flex-col gap-2 rounded-12 border border-card bg-white p-4">
            <h2 className="flex items-center gap-2 text-14 font-semibold">
              <Icon name="info" size={14} className="text-ink-4" />
              {kind === 'skill' ? 'Listed by students — not in the list' : 'Typed as Custom — not in the list'}
            </h2>
            <p className="text-12 text-ink-3">{kind === 'skill' ? 'Students list these on their placement registration. Add the ones drives may need, so they can be picked.' : kind === 'role_name' || kind === 'degree_name' || kind === 'department_name' || kind === 'hall_name' ? `${w.used[1][0]!.toUpperCase()}${w.used[1].slice(1)} already use these names. Add them to the list so they can be picked.` : `These were entered on ${w.used[1]} with “Custom…”. Add them to the list so others can pick them.`}</p>
            <ul className="flex flex-wrap gap-2">
              {d.custom.map((c) => (
                <li key={c.label} className="inline-flex items-center gap-2 rounded-8 border border-line px-2.5 py-1 text-13">
                  <span>{c.label}</span>
                  <span className="text-12 text-ink-4">· {c.used}</span>
                  {editable && (
                    <button type="button" className="text-12 text-link hover:underline" onClick={() => add.mutate(c.label)}>
                      Add to list
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {degreeForm && (
        <DegreeForm
          degree={degreeForm === 'new' ? null : degreeForm}
          codes={(counts.degree_name?.items ?? []).flatMap((x) => (x.degreeCode ? [x.degreeCode] : []))}
          suggestions={deptNames}
          onClose={() => setDegreeForm(null)}
          onSaved={done}
        />
      )}
    </div>
  );
}

/** Add or edit a degree: full name, short name, level, semesters and departments. Its code is made from the short name. */
function DegreeForm({ degree, codes, suggestions, onClose, onSaved }: { degree: FieldList['items'][number] | null; codes: string[]; suggestions: string[]; onClose: () => void; onSaved: (r: FieldList, msg: string) => void }) {
  const toast = useToast();
  const [name, setName] = useState(degree?.label ?? '');
  const [shortName, setShortName] = useState(degree?.shortName ?? '');
  const [level, setLevel] = useState(degree?.level ?? '');
  // Asked as semesters; saved as years too (two a year), which Academic Structure's batches go by.
  const [semesters, setSemesters] = useState(degree?.years ? String(degree.years * 2) : '');
  const [departments, setDepartments] = useState(degree?.departments ?? []);
  const [err, setErr] = useState<Record<string, string>>({});
  // As the server will make it: letters and digits of the short name, numbered if another degree has it.
  const base = shortName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const made = () => {
    let code = base.padEnd(2, 'X');
    for (let i = 2; codes.includes(code); i++) code = `${base.padEnd(2, 'X')}${i}`;
    return code;
  };
  const code = degree?.degreeCode ?? (base ? made() : '');
  const ready = name.trim().length >= 2 && shortName.trim().length >= 2 && !!level && !!semesters;
  const save = useMutation({
    mutationFn: () => {
      const details = { label: name.trim(), shortName: shortName.trim(), level, years: Number(semesters) / 2, departments };
      return degree ? api.patch<FieldList>(`/fields/${degree.id}`, details) : api.post<FieldList>('/fields', { kind: 'degree_name', ...details });
    },
    onSuccess: (r) => (onSaved(r, degree ? `${name.trim()} saved` : `Added ${name.trim()}`), onClose()),
    onError: (e: Error) => {
      if (e instanceof ApiError) setErr(e.fieldErrors);
      toast({ message: e.message, tone: 'error' });
    },
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={620}
      title={degree ? `Edit ${degree.label}` : 'Add degree'}
      description="Add it here, then pick it in Academic Structure — these details come with it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>
            {degree ? 'Save' : 'Add degree'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4 max-[560px]:grid-cols-1">
        <Field label="Full name" required error={err.label} className="col-span-2 max-[560px]:col-span-1">
          {(id) => <Input id={id} data-autofocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Bachelor of Engineering" invalid={!!err.label} />}
        </Field>
        <Field label="Short name" required error={err.shortName}>
          {(id) => <Input id={id} value={shortName} maxLength={40} onChange={(e) => setShortName(e.target.value)} placeholder="B.E." invalid={!!err.shortName} />}
        </Field>
        <Field label="Degree code" help={degree?.degreeCode ? 'Stays as it is' : 'Made from the short name'}>
          {(id) => <Input id={id} value={code} readOnly disabled placeholder="Made automatically" />}
        </Field>
        <Field label="Level" required error={err.level}>
          {(id) => (
            <Select id={id} value={level} onChange={(e) => setLevel(e.target.value)} invalid={!!err.level}>
              <option value="" disabled>
                Choose
              </option>
              {['UG', 'PG', 'Integrated', 'Diploma', 'Doctoral'].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Semesters" required error={err.years} help={degree?.inStructure ? 'Set in Academic Structure' : undefined}>
          {(id) => (
            <Select id={id} value={semesters} onChange={(e) => setSemesters(e.target.value)} disabled={degree?.inStructure} invalid={!!err.years}>
              <option value="" disabled>
                Choose
              </option>
              {[2, 4, 6, 8, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n} semesters
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Departments" optional className="col-span-2 max-[560px]:col-span-1" help="Add as many as it has — type one and press Enter" error={err.departments}>
          {() => <NamesInput value={departments} onChange={setDepartments} suggestions={suggestions} placeholder="e.g. Computer Science & Engineering" />}
        </Field>
      </div>
    </Dialog>
  );
}

/** Names as chips: type one and press Enter (or a comma); Backspace on an empty box takes the last off. Known names are suggested. */
function NamesInput({ value, onChange, suggestions, placeholder, className, autoFocus }: { value: string[]; onChange: (v: string[]) => void; suggestions: string[]; placeholder: string; className?: string; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const listId = useId();
  const has = (n: string) => value.some((v) => v.toLowerCase() === n.toLowerCase());
  const add = (raw: string) => {
    const n = raw.trim();
    if (n.length >= 2 && !has(n)) onChange([...value, suggestions.find((x) => x.toLowerCase() === n.toLowerCase()) ?? n]);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(text);
    } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
  };
  return (
    <span className={cx('flex min-h-9 flex-wrap items-center gap-1.5 rounded-7 border border-control bg-white px-2 py-1 focus-within:border-accent', className)}>
      {value.map((n) => (
        <span key={n} className="inline-flex items-center gap-1 rounded-6 bg-accent-row px-2 py-0.5 text-12 font-medium text-accent-ink">
          {n}
          <button type="button" aria-label={`Take off ${n}`} onClick={() => onChange(value.filter((v) => v !== n))} className="text-accent-ink/70 hover:text-danger">
            <Icon name="x" size={11} />
          </button>
        </span>
      ))}
      <input
        list={listId}
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
        onKeyDown={onKey}
        onBlur={() => text.trim() && add(text)}
        placeholder={value.length ? '' : placeholder}
        aria-label={placeholder}
        className="min-w-[120px] flex-1 bg-transparent py-1 text-13 outline-none"
      />
      <datalist id={listId}>
        {suggestions.filter((n) => !has(n)).map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </span>
  );
}
