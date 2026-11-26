'use client';

/**
 * Settings → Roles & access → New role / a role. One scrolling form with numbered sections that open and close:
 *   1 Role details — the name (Settings → Dynamic fields → Role names, or a new one), what it's for, what it starts with;
 *   2 Modules & access — whose records it reaches (data scope), then one permissions table: a row per module with its
 *     switch and access level, its permissions under it with View · Create · Edit · Delete · Approve · Export ticks;
 *   3 People — who holds it.
 * A fixed side panel sums up what the role adds up to, compares it with another role and holds Save. Name, access and
 * people all save together; the server checks everything again.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, CreatedStamp, Dialog, ErrorState, Field, Input, ModuleGlyph, MultiSelect, NamePicker, PersonPhoto, SearchInput, Segmented, Select, SkeletonLines, Textarea, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator } from '@/components/placement/ListControls';
import { SortButton, useTableSort } from '@/components/placement/drives/workspace/shared';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import {
  type Action,
  type Catalog,
  type Grants,
  joinWords,
  type Level,
  LEVEL_LABEL,
  type Lookup,
  type Member,
  nameKey,
  type Role,
  type RoleRow,
  sameGrants,
  type Scope,
  SCOPE_LABEL,
  deleteBlock,
  VERB,
} from '@/lib/roles';
import { ME_KEY, useCan } from '@/lib/session';
import styles from './RoleForm.module.css';
import { PermissionsTable } from './PermissionsTable';

type SectionId = 'details' | 'access' | 'people';
const SECTIONS: SectionId[] = ['details', 'access', 'people'];
const MEMBERS_SHOWN = 50;

/** `copyFrom`: a new role that starts with the access of this role (Roles → ⋯ → New role with this access). */
export function RoleForm({ roleId, copyFrom }: { roleId?: string; copyFrom?: string }) {
  const isNew = !roleId;
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const catalog = useQuery({
    queryKey: ['roles', 'catalog'],
    queryFn: () => api.get<Catalog>('/roles/catalog'),
  });
  const list = useQuery({
    queryKey: ['roles', 'list'],
    queryFn: () => api.get<{ items: RoleRow[] }>('/roles'),
  });
  const role = useQuery({
    queryKey: ['roles', 'one', roleId],
    queryFn: () => api.get<Role>(`/roles/${roleId}`),
    enabled: !!roleId,
  });
  const members = useQuery({
    queryKey: ['roles', 'members', roleId],
    queryFn: () => api.get<{ items: Member[] }>(`/roles/${roleId}/members`),
    enabled: !!roleId,
  });
  const r = role.data;
  const cat = catalog.data;

  // ── The form ──
  const [name, setName] = useState('');
  // The modules the role belongs to (Hall booking, Placement …); none = no category.
  const [categories, setCategories] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<Scope>('OWN');
  const [grants, setGrants] = useState<Grants>({});
  // Duplicating a role starts from its access (no picker in the form).
  const [startFrom, setStartFrom] = useState(copyFrom ?? '');
  const [added, setAdded] = useState<Lookup[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [errors, setErrors] = useState<{
    name?: string;
    description?: string;
    _?: string;
  }>({});
  const [closed, setClosed] = useState<Set<SectionId>>(new Set());
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  const [compare, setCompare] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // New role: a summary to confirm before it's created.
  const [confirming, setConfirming] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  // An existing role fills the form (and refills it after each save).
  useEffect(() => {
    if (!r || !cat) return;
    setName(r.name);
    setCategories(r.categories ?? (r.moduleKey ? [r.moduleKey] : []));
    setDescription(r.description);
    setScope(r.scope);
    setGrants(structuredClone(r.grants));
    setOpen(Object.fromEntries(cat.modules.map((m) => [m.key, m.resources.some((res) => (r.grants[m.key]?.[res.key] ?? []).length > 0)])));
  }, [r, cat]);

  // A new role starting with another role's access: copy its scope and permissions once each time the choice changes.
  const source = useQuery({
    queryKey: ['roles', 'one', startFrom],
    queryFn: () => api.get<Role>(`/roles/${startFrom}`),
    enabled: isNew && !!startFrom,
  });
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!isNew || !cat) return;
    if (!startFrom) {
      if (applied.current) {
        setGrants({});
        setScope('OWN');
        setOpen({});
      }
      applied.current = null;
      return;
    }
    if (!source.data || source.data.id !== startFrom || applied.current === startFrom) return;
    applied.current = startFrom;
    setGrants(structuredClone(source.data.grants));
    setScope(source.data.scope);
    setOpen(Object.fromEntries(cat.modules.map((m) => [m.key, m.resources.some((res) => (source.data!.grants[m.key]?.[res.key] ?? []).length > 0)])));
  }, [isNew, startFrom, source.data, cat]);

  // Roles → People (#people) opens straight at the People section, once the form is on the page.
  const formReady = !!cat && !!list.data && (isNew || !!r);
  const jumped = useRef(false);
  useEffect(() => {
    if (!formReady || jumped.current || window.location.hash !== '#people') return;
    const t = window.setTimeout(() => {
      jumped.current = true;
      document.getElementById('role-people')?.scrollIntoView({ block: 'start' });
    }, 200);
    return () => window.clearTimeout(t);
  }, [formReady]);

  const editAllowed = isNew ? can('core.roles.create') : can('core.roles.edit');
  const editable = editAllowed && (isNew || (!!r && !r.locked));
  const membersEditable = can('core.roles.edit') && (isNew || (!!r && r.key !== 'student'));
  // Every role can be renamed (College Admin aside — it isn't editable at all).
  const nameEditable = editable;
  // A role that comes with a module always keeps that one; the others can be ticked on or off.
  const categoryEditable = editable;
  const roleCats = useQuery({ queryKey: ['fields', 'role-categories'], queryFn: () => api.get<{ items: Array<{ key: string; name: string }> }>('/fields/role-categories'), staleTime: 30_000 });
  const categoryOptions = (roleCats.data?.items ?? []).map((c) => {
    const m = cat?.modules.find((x) => x.key === c.key && !x.core);
    return { value: c.key, label: c.name, hint: m && !m.enabled ? 'Module not on yet' : undefined };
  });
  // Role → People: only people who hold a role in this role's categories or in the modules it has access to
  // (a whole-college category — one that isn't a module's — or nothing picked yet → everyone).
  const peopleCategories = useMemo(() => {
    const modules = Object.entries(grants)
      .filter(([m, g]) => m !== 'core' && Object.values(g ?? {}).some((acts) => (acts ?? []).length > 0))
      .map(([m]) => m);
    const all = [...new Set([...categories, ...modules])];
    return all.some((k) => !cat?.modules.some((m) => m.key === k && !m.core)) ? [] : all;
  }, [categories, grants, cat]);
  const categoryLabel = (k: string) => categoryOptions.find((o) => o.value === k)?.label ?? cat?.modules.find((m) => m.key === k)?.name ?? k;
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const categoryChanged = !isNew && !!r && !sameSet(categories, r.categories ?? (r.moduleKey ? [r.moduleKey] : []));
  const has = (m: string, res: string, a: Action) => !!grants[m]?.[res]?.includes(a);
  // Roles that came with the app mark what changed from their defaults.
  const marks = !isNew && !!r?.templateKey && !r.locked;
  const inTemplate = (m: string, res: string, a: Action) => (marks ? !!r!.template[m]?.[res]?.includes(a) : has(m, res, a));

  const liveModules = useMemo(() => cat?.modules.filter((m) => m.enabled) ?? [], [cat]);
  const waitingModules = cat?.modules.filter((m) => !m.enabled) ?? [];
  const totalPerms = liveModules.reduce((n, m) => n + m.resources.reduce((k, res) => k + res.actions.length, 0), 0);
  const grantedIn = (mKey: string) => cat!.modules.find((m) => m.key === mKey)!.resources.reduce((k, res) => k + res.actions.filter((a) => has(mKey, res.key, a)).length, 0);
  const grantedPerms = cat ? liveModules.reduce((n, m) => n + grantedIn(m.key), 0) : 0;
  const modulesOn = cat ? liveModules.filter((m) => grantedIn(m.key) > 0) : [];
  // The "Changed from the role’s defaults" note only when something actually differs.
  const anyChanged = marks && liveModules.some((m) => m.resources.some((res) => res.actions.some((a) => has(m.key, res.key, a) !== inTemplate(m.key, res.key, a))));

  const setLevel = (mKey: string, level: Level) => {
    const m = cat!.modules.find((x) => x.key === mKey)!;
    const acts = cat!.levels.find((l) => l.key === level)!.actions;
    setGrants((g) => ({
      ...g,
      [mKey]: Object.fromEntries(m.resources.map((res) => [res.key, res.actions.filter((a) => acts.includes(a))])),
    }));
  };
  const toggle = (mKey: string, res: string, a: Action) =>
    setGrants((g) => {
      const cur = g[mKey]?.[res] ?? [];
      return {
        ...g,
        [mKey]: {
          ...(g[mKey] ?? {}),
          [res]: cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a],
        },
      };
    });
  const levelOf = (mKey: string): Level | null => {
    const m = cat!.modules.find((x) => x.key === mKey)!;
    // Only the quick levels count: Manage = every permission; a set short of that (e.g. without Approve) is a custom mix.
    for (const l of cat!.levels.filter((x) => x.key !== 'MANAGE')) if (m.resources.every((res) => res.actions.every((a) => has(mKey, res.key, a) === l.actions.includes(a)))) return l.key;
    return null;
  };

  // ── People: who holds it now, plus the ones added or taken off in this form ──
  const current = useMemo(() => members.data?.items ?? [], [members.data]);
  const holders = current.filter((m) => !removed.includes(m.id)).length + added.length;

  // ── What changed ──
  const taken = useMemo(() => new Set((list.data?.items ?? []).filter((x) => x.id !== roleId).map((x) => nameKey(x.name))), [list.data, roleId]);
  const takenWhy = useMemo(() => new Map([...taken].map((n) => [n, 'Already a role'])), [taken]);
  const permDiff = useMemo(() => {
    if (!cat) return 0;
    const base = isNew ? {} : (r?.grants ?? {});
    let n = 0;
    for (const m of cat.modules) for (const res of m.resources) for (const a of res.actions) if (!!grants[m.key]?.[res.key]?.includes(a) !== !!base[m.key]?.[res.key]?.includes(a)) n++;
    return n;
  }, [cat, grants, r, isNew]);
  const changes = isNew
    ? (name.trim() ? 1 : 0) + (categories.length ? 1 : 0) + (description.trim() ? 1 : 0) + permDiff + added.length
    : !r
      ? 0
      : (name.trim() !== r.name ? 1 : 0) + (categoryChanged ? 1 : 0) + (description.trim() !== r.description ? 1 : 0) + (scope !== r.scope ? 1 : 0) + permDiff + added.length + removed.length;
  const dirty = changes > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // ── Checks (the server repeats them) ──
  const check = () => {
    const e: typeof errors = {};
    const n = name.trim();
    if (nameEditable) {
      if (n.length < 2) e.name = 'Give the role a name — pick one from the list or type a new one.';
      else if (n.length > 60) e.name = 'Keep the role name under 60 letters.';
      else if (taken.has(nameKey(n))) e.name = `There’s already a role called “${n}” — pick another name.`;
    }
    if (description.trim().length > 300) e.description = 'Keep “What it’s for” under 300 letters.';
    return e;
  };
  const goTo = (anchor: string, section: SectionId) => {
    setClosed((c) => {
      const next = new Set(c);
      next.delete(section);
      return next;
    });
    window.setTimeout(() => {
      const el = document.getElementById(anchor);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el?.matches('button, input, textarea, select') ? el : el?.querySelector<HTMLElement>('button, input, textarea, select'))?.focus({ preventScroll: true });
      setFlash(anchor);
      window.setTimeout(() => setFlash(null), 1400);
    }, 60);
  };

  // ⋯ → Edit …: open that section, bring it to the top and put the cursor in its first field.
  const editSection = (section: SectionId) => {
    setClosed((c) => {
      const next = new Set(c);
      next.delete(section);
      return next;
    });
    window.setTimeout(() => {
      const box = document.getElementById(`role-${section}`);
      box?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (section === 'people') return box?.querySelector<HTMLElement>('[data-add-people]')?.click();
      const first =
        section === 'details' ? document.getElementById(nameEditable ? 'role-name' : 'role-description') : box?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:not(:disabled)');
      first?.focus({ preventScroll: true });
    }, 60);
  };

  const save = useMutation({
    mutationFn: async () => {
      if (isNew) {
        return api.post<Role>('/roles', {
          name: name.trim(),
          categories,
          description: description.trim(),
          scope,
          grants,
        });
      }
      const body: Record<string, unknown> = {};
      if (editable) {
        if (nameEditable && name.trim() !== r!.name) body.name = name.trim();
        if (categoryEditable && categoryChanged) body.categories = categories;
        if (description.trim() !== r!.description) body.description = description.trim();
        if (scope !== r!.scope) body.scope = scope;
        if (!sameGrants(grants, r!.grants)) body.grants = grants;
      }
      if (added.length) body.addUserIds = added.map((p) => p.id);
      if (removed.length) body.removeUserIds = removed;
      return api.put<Role>(`/roles/${roleId}`, body);
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['roles', 'list'] });
      void qc.invalidateQueries({ queryKey: ['roles', 'members', saved.id] });
      void qc.invalidateQueries({ queryKey: ME_KEY });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      if (isNew) {
        void qc.invalidateQueries({ queryKey: ['fields'] });
        toast({
          message: `${saved.name} created${added.length ? ` · given to ${fmt.plural(added.length, 'person', 'people')}` : ''}`,
        });
        router.push('/roles');
        return;
      }
      qc.setQueryData(['roles', 'one', roleId], saved);
      setAdded([]);
      setRemoved([]);
      toast({
        message: `${saved.name} saved — access changes apply on each person’s next request`,
      });
    },
    onError: (e: Error) => {
      setConfirming(false);
      const fe = e instanceof ApiError ? (e.fieldErrors ?? {}) : {};
      if (fe.name || (e instanceof ApiError && e.status === 409 && /role called/i.test(e.message))) {
        setErrors({ name: fe.name ?? e.message });
        goTo('role-name', 'details');
      } else if (fe.description) {
        setErrors({ description: fe.description });
        goTo('role-description', 'details');
      } else {
        setErrors({ _: e.message });
        toast({ message: e.message, tone: 'error' });
      }
    },
  });
  const submit = () => {
    const e = check();
    setErrors(e);
    if (e.name) return goTo('role-name', 'details');
    if (e.description) return goTo('role-description', 'details');
    if (isNew) return setConfirming(true);
    save.mutate();
  };
  const discard = () => {
    if (isNew) {
      setName('');
      setDescription('');
      setStartFrom('');
      setGrants({});
      setScope('OWN');
    } else if (r) {
      setName(r.name);
      setDescription(r.description);
      setScope(r.scope);
      setGrants(structuredClone(r.grants));
      if (cat) setOpen(Object.fromEntries(cat.modules.map((m) => [m.key, m.resources.some((res) => (r.grants[m.key]?.[res.key] ?? []).length > 0)])));
    }
    setAdded([]);
    setRemoved([]);
    setErrors({});
  };

  const del = useMutation({
    mutationFn: () => api.del(`/roles/${roleId}`),
    onSuccess: () => {
      toast({ message: `${r?.name ?? 'Role'} deleted` });
      void qc.invalidateQueries({ queryKey: ['roles'] });
      router.push('/roles');
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  // ── Side panel: compare with another role ──
  const other = useQuery({
    queryKey: ['roles', 'one', compare],
    queryFn: () => api.get<Role>(`/roles/${compare}`),
    enabled: !!compare,
  });
  // In sentences ("What … can do") a role without a name yet is "this role".
  const shownName = name.trim() || (isNew ? 'this role' : (r?.name ?? 'this role'));
  const diffs = useMemo(() => {
    if (!other.data || !cat) return [];
    const out: string[] = [];
    if (other.data.scope !== scope) out.push(`${other.data.name} works at ${SCOPE_LABEL[other.data.scope].toLowerCase()} scope`);
    for (const m of liveModules) {
      for (const res of m.resources) {
        const mine = res.actions.filter((a) => has(m.key, res.key, a));
        const theirs = (other.data.grants[m.key]?.[res.key] ?? []) as Action[];
        const onlyThem = theirs.filter((a) => !mine.includes(a));
        const onlyMe = mine.filter((a) => !theirs.includes(a));
        if (onlyThem.length) out.push(`${other.data.name} can also ${joinWords(onlyThem.map((a) => VERB[a]))} ${res.label.toLowerCase()}`);
        if (onlyMe.length) out.push(`Only ${shownName} can ${joinWords(onlyMe.map((a) => VERB[a]))} ${res.label.toLowerCase()}`);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [other.data, grants, scope, cat, shownName]);

  const loading = !cat || !list.data || (!isNew && !r);
  const failed = role.isError || catalog.isError;
  const toggleSection = (id: SectionId) =>
    setClosed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // A new role has no People section — people are added once it exists.
  const sections = isNew ? SECTIONS.filter((x) => x !== 'people') : SECTIONS;
  const allClosed = sections.every((s) => closed.has(s));
  const leave = () => (dirty ? setLeaving(true) : router.push('/roles'));
  const title = isNew ? 'New role' : (r?.name ?? '…');

  return (
    <div className={styles.screen}>
      <PageBar
        crumbs={['Settings', { label: 'Roles & access', href: '/roles' }, title]}
        actions={
          !isNew && r ? (
            <RowMenu label={`More actions for ${r.name}`}>
              {(close) => (
                <>
                  {editable && (
                    <>
                      <RowMenuButton icon="edit" onClick={() => (close(), editSection('details'))}>
                        Edit details
                      </RowMenuButton>
                      <RowMenuButton icon="edit" onClick={() => (close(), editSection('access'))}>
                        Edit modules & access
                      </RowMenuButton>
                    </>
                  )}
                  {membersEditable && (
                    <RowMenuButton icon="person" onClick={() => (close(), editSection('people'))}>
                      Edit people
                    </RowMenuButton>
                  )}
                  {(editable || membersEditable) && can('core.roles.create') && !r.locked && <RowMenuSeparator />}
                  {can('core.roles.create') && !r.locked && (
                    <RowMenuLink href={`/roles/new?from=${r.id}`} icon="circlePlus" onClick={close}>
                      New role with this access
                    </RowMenuLink>
                  )}
                  {/* Always listed; greyed with the reason when the role has to stay. */}
                  {can('core.roles.delete') && (
                    <>
                      <RowMenuSeparator />
                      <RowMenuButton icon="trash" danger disabled={!!deleteBlock(r)} hint={deleteBlock(r)?.hint} title={deleteBlock(r)?.title} onClick={() => (close(), setDeleting(true))}>
                        Delete role
                      </RowMenuButton>
                    </>
                  )}
                </>
              )}
            </RowMenu>
          ) : undefined
        }
      />

      {failed ? (
        <div className="p-8">
          <ErrorState message={((role.error ?? catalog.error) as Error).message} onRetry={() => (role.refetch(), catalog.refetch())} />
        </div>
      ) : (
        <div className={styles.layout}>
          <div className={styles.formPane}>
            {loading ? (
              <div className={styles.form}>
                <SkeletonLines rows={12} />
              </div>
            ) : (
              <form
                className={styles.form}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <div className={styles.formTools}>
                  <span>
                    {isNew
                      ? 'Name the role, then give it access.'
                      : r!.locked
                        ? 'Always has full access — only its people can change.'
                        : r!.waiting
                          ? 'Starts working when its module is enabled.'
                          : 'Change its name, access or people — everything saves together.'}
                  </span>
                  {isNew ? <CreatedStamp live className="ml-auto mr-3" /> : <CreatedStamp entity={{ type: 'role', id: roleId! }} className="ml-auto mr-3" />}
                  <button type="button" onClick={() => setClosed(allClosed ? new Set() : new Set(sections))}>
                    <Icon name="chevUpDown" size={13} />
                    {allClosed ? 'Expand all' : 'Collapse all'}
                  </button>
                </div>

                {/* 1 · Role details */}
                <Section
                  no={1}
                  id="role-details"
                  title="Role details"
                  hint={closed.has('details') ? [name.trim() || 'No name yet', description.trim()].filter(Boolean).join(' · ') : 'Its name and what it’s for'}
                  state={errors.name || errors.description ? 'bad' : name.trim().length >= 2 ? 'done' : 'todo'}
                  stateText={errors.name || errors.description ? 'Check this' : name.trim().length >= 2 ? 'Complete' : 'Name needed'}
                  closed={closed.has('details')}
                  onToggle={() => toggleSection('details')}
                >
                  {/* No sub-heading: the section title says it all. */}
                  <div className={styles.group}>
                    <div className={styles.g2}>
                      <Field
                        label="Category"
                        optional
                        help={
                          r?.moduleKey
                            ? `Always includes ${categoryOptions.find((o) => o.value === r.moduleKey)?.label ?? r.moduleKey} (it comes with that module). Its People access reaches people with a role in any of these.`
                            : 'One or more modules. Its People access reaches only people with a role in any of these.'
                        }
                      >
                        {(id) =>
                          categoryEditable ? (
                            <MultiSelect
                              id={id}
                              label="Category"
                              allLabel="No category"
                              icon="tag"
                              size="lg"
                              options={categoryOptions}
                              value={categories}
                              // The role's own module can't be taken off.
                              onChange={(v) => setCategories(r?.moduleKey && !v.includes(r.moduleKey) ? [r.moduleKey, ...v] : v)}
                            />
                          ) : (
                            <Input id={id} value={categories.map((k) => categoryOptions.find((o) => o.value === k)?.label ?? k).join(', ') || 'No category'} disabled readOnly />
                          )
                        }
                      </Field>
                      <Field label="Role name" required={nameEditable} error={errors.name} help={!nameEditable && r?.locked ? 'College Admin can’t be renamed.' : undefined}>
                        {(id) =>
                          nameEditable ? (
                            <NamePicker
                              id="role-name"
                              labelId={id}
                              kind="role_name"
                              category={categories.join(',') || undefined}
                              noun="role name"
                              placeholder="Select role name"
                              value={name}
                              onChange={(v) => {
                                setName(v);
                                setErrors((x) => ({ ...x, name: undefined }));
                              }}
                              taken={takenWhy}
                              invalid={!!errors.name}
                              className={flash === 'role-name' ? styles.flash : undefined}
                            />
                          ) : (
                            <Input id={id} value={name} disabled readOnly />
                          )
                        }
                      </Field>
                      <Field label="What it’s for" optional className={styles.full} error={errors.description}>
                        {(id) => (
                          <div className={styles.descWrap}>
                            <Textarea
                              id="role-description"
                              aria-labelledby={id}
                              rows={2}
                              value={description}
                              disabled={!editable}
                              invalid={!!errors.description}
                              onChange={(e) => {
                                setDescription(e.target.value);
                                setErrors((x) => ({
                                  ...x,
                                  description: undefined,
                                }));
                              }}
                              placeholder="Who holds it and what they do — e.g. Runs placement drives for the Mechanical department"
                              className={cx(styles.desc, flash === 'role-description' && styles.flash)}
                            />
                            <span className={cx(styles.counter, description.trim().length > 300 && styles.counterBad)}>{description.trim().length}/300</span>
                          </div>
                        )}
                      </Field>
                    </div>
                    {!isNew && r!.waiting && <p className={styles.line}>Starts working when its module is enabled — people can be added now.</p>}
                  </div>
                </Section>

                {/* 2 · Modules & access */}
                <Section
                  no={2}
                  id="role-access"
                  title="Modules & access"
                  hint={
                    closed.has('access')
                      ? `${SCOPE_LABEL[scope]} scope · ${modulesOn.length} of ${liveModules.length} modules · ${fmt.int(grantedPerms)} of ${fmt.int(totalPerms)} permissions`
                      : 'Whose records it reaches, and what it can do in each module'
                  }
                  state={modulesOn.length ? 'done' : 'todo'}
                  stateText={modulesOn.length ? fmt.plural(modulesOn.length, 'module', 'modules') : 'No access yet'}
                  closed={closed.has('access')}
                  onToggle={() => toggleSection('access')}
                >
                  {!isNew && r!.locked && (
                    <p className={cx(styles.line, styles.lockLine)}>
                      <Icon name="lock" size={12} />
                      College Admin always has full access, so the college can never be locked out — it can’t be changed.
                    </p>
                  )}
                  <Group title="Data scope" meta={cat!.scopes.find((s) => s.key === scope)?.text}>
                    <Segmented
                      size="sm"
                      label="Data scope"
                      value={scope}
                      disabled={!editable}
                      onChange={setScope}
                      options={cat!.scopes.map((s) => ({
                        value: s.key,
                        label: SCOPE_LABEL[s.key],
                      }))}
                    />
                  </Group>
                  <Group
                    title="Modules"
                    meta={`${modulesOn.length} of ${liveModules.length} on · ${fmt.int(grantedPerms)} of ${fmt.int(totalPerms)} permissions`}
                    right={
                      <>
                        <SearchInput value={q} onChange={setQ} label="Search permissions" placeholder={`Search ${totalPerms} permissions`} className={styles.permSearch} />
                        <button type="button" className={styles.linkButton} onClick={() => setOpen(Object.fromEntries(liveModules.map((m) => [m.key, !liveModules.every((x) => open[x.key])])))}>
                          {liveModules.every((m) => open[m.key]) ? 'Collapse all' : 'Expand all'}
                        </button>
                      </>
                    }
                  >
                    <PermissionsTable
                      cat={cat!}
                      modules={liveModules}
                      q={q}
                      open={open}
                      setOpen={setOpen}
                      editable={editable}
                      marks={marks}
                      has={has}
                      inTemplate={inTemplate}
                      levelOf={levelOf}
                      setLevel={setLevel}
                      toggle={toggle}
                      flash={flash}
                      roleName={shownName}
                    />
                    {(anyChanged || waitingModules.length > 0) && (
                      <div className={styles.legend}>
                        {anyChanged && (
                          <span>
                            <span className={styles.legendDot} aria-hidden="true" />
                            Changed from the role’s defaults
                          </span>
                        )}
                        {waitingModules.length > 0 && <span>{joinWords(waitingModules.map((m) => m.name))} will appear here when enabled — new permissions start off.</span>}
                      </div>
                    )}
                  </Group>
                </Section>

                {/* 3 · People (an existing role only) */}
                {!isNew && (
                  <Section
                    no={3}
                    id="role-people"
                    title="People"
                    hint={
                      closed.has('people')
                        ? fmt.plural(holders, 'person', 'people')
                        : isNew
                          ? 'Who gets this role when you save — you can add people later too'
                          : membersEditable
                            ? 'Add or take people off — saved with the rest of the form'
                            : 'Who holds this role'
                    }
                    state={holders ? 'done' : 'optional'}
                    stateText={holders ? fmt.plural(holders, 'person', 'people') : 'Optional'}
                    closed={closed.has('people')}
                    onToggle={() => toggleSection('people')}
                  >
                    <People
                      roleKey={r?.key ?? null}
                      // A student role made earlier: students get it when they're added in People.
                      forStudents={r?.personKind === 'STUDENT'}
                      roleName={shownName}
                      categories={peopleCategories}
                      categoryLabel={categoryLabel}
                      current={current}
                      loading={!isNew && !members.data}
                      added={added}
                      removed={removed}
                      editable={membersEditable}
                      lastAdmin={r?.key === 'college_admin'}
                      onAdd={(p) => (removed.includes(p.id) ? setRemoved((x) => x.filter((id) => id !== p.id)) : setAdded((x) => (x.some((y) => y.id === p.id) ? x : [...x, p])))}
                      onRemove={(id) => (added.some((p) => p.id === id) ? setAdded((x) => x.filter((p) => p.id !== id)) : setRemoved((x) => [...x, id]))}
                      onUndo={(id) => setRemoved((x) => x.filter((y) => y !== id))}
                    />
                  </Section>
                )}
              </form>
            )}
          </div>

          {/* ── Side panel: what it adds up to, and Save ── */}
          <aside className={styles.rail} aria-label="Role summary">
            <div className={styles.railBody}>
              <div className={styles.sumHead}>
                <span className={cx(styles.sumName, isNew && !name.trim() && styles.sumNameEmpty)}>{loading ? '…' : name.trim() || (isNew ? 'Select role' : r?.name)}</span>
                <span className={styles.sumSub}>
                  {isNew
                    ? startFrom && source.data
                      ? `Starts with the access of ${source.data.name}`
                      : 'Not created yet'
                    : r?.locked
                      ? 'Always has full access'
                      : r?.waiting
                        ? 'Waits for its module'
                        : `${SCOPE_LABEL[scope]} scope`}
                </span>
              </div>
              <div className={styles.figures}>
                <Figure label="Modules" value={loading ? null : modulesOn.length} of={liveModules.length} />
                <Figure label="Permissions" value={loading ? null : grantedPerms} of={totalPerms} />
                {!isNew && <Figure label="People" value={loading || !members.data ? null : holders} />}
              </div>

              <div className={styles.block}>
                <span className={styles.blockTitle}>
                  What {shownName} can do
                  <span>{SCOPE_LABEL[scope]} scope</span>
                </span>
                {loading ? (
                  <SkeletonLines rows={3} className="pt-1" />
                ) : (
                  liveModules.map((m) => {
                    const n = grantedIn(m.key);
                    const total = m.resources.reduce((k, res) => k + res.actions.length, 0);
                    const level = n ? levelOf(m.key) : 'NONE';
                    const reached = m.resources.filter((res) => res.actions.some((a) => has(m.key, res.key, a)));
                    const lines = reached.map((res) => `Can ${joinWords(res.actions.filter((a) => has(m.key, res.key, a)).map((a) => VERB[a]))} ${res.label.toLowerCase()}`);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        className={cx(styles.reach, !n && styles.reachOff)}
                        title={lines.length ? lines.join('\n') : `No access to ${m.name}`}
                        onClick={() => {
                          setOpen((o) => ({ ...o, [m.key]: true }));
                          goTo(`mod-${m.key}`, 'access');
                        }}
                      >
                        <ModuleGlyph color={m.color} icon={m.icon} size={16} className={n ? undefined : 'opacity-40'} />
                        <span className={styles.reachText}>
                          <span className={styles.reachName}>{m.name}</span>
                          {n > 0 && <span className={styles.reachWhat}>{reached.map((res) => res.label).join(' · ')}</span>}
                        </span>
                        <span className={styles.reachLevel}>{level ? LEVEL_LABEL[level] : `Custom · ${n} of ${total}`}</span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className={styles.block}>
                <span className={styles.blockTitle}>Compare with</span>
                <Select aria-label="Compare with role" value={compare} onChange={(e) => setCompare(e.target.value)} className={styles.compare}>
                  <option value="">Pick a role</option>
                  {list.data?.items
                    .filter((x) => x.id !== roleId)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </Select>
                {compare &&
                  (other.isLoading ? (
                    <SkeletonLines rows={2} className="pt-1" />
                  ) : diffs.length === 0 ? (
                    <span className={styles.diff}>Same access.</span>
                  ) : (
                    <>
                      {diffs.slice(0, 5).map((d) => (
                        <span key={d} className={styles.diff}>
                          {d}
                        </span>
                      ))}
                      {diffs.length > 5 && <span className={styles.diffMore}>and {diffs.length - 5} more differences</span>}
                    </>
                  ))}
              </div>
              {!isNew && r?.lastChanged && (
                <span className={styles.changedBy}>
                  Last changed by {r.lastChanged.by ?? 'system'} · {fmt.day(r.lastChanged.at)}
                </span>
              )}
            </div>

            <div className={styles.actions}>
              <div className={styles.actionRow}>
                <Button onClick={leave}>{dirty ? 'Cancel' : 'Back to roles'}</Button>
                {(editAllowed || membersEditable) && (
                  <Button variant="primary" icon="check" loading={save.isPending} disabled={loading || (!isNew && !dirty)} onClick={submit} className={cx(styles.saveButton, dirty && 'save-due')}>
                    {isNew ? 'Create role' : 'Save changes'}
                    {!isNew && dirty && (
                      <span key={changes} className={cx(styles.saveCount, 'save-bump')}>
                        {fmt.int(changes)}
                      </span>
                    )}
                  </Button>
                )}
              </div>
              <p>
                {dirty && !isNew ? (
                  <>
                    {fmt.plural(changes, 'unsaved change', 'unsaved changes')} ·{' '}
                    <button type="button" className={styles.inlineLink} onClick={discard}>
                      Undo all
                    </button>
                  </>
                ) : isNew ? (
                  'People can be added once the role is created.'
                ) : (
                  'Access changes apply on each person’s next request.'
                )}
              </p>
            </div>
          </aside>
        </div>
      )}

      <Dialog
        open={leaving}
        onClose={() => setLeaving(false)}
        title="Leave without saving?"
        description={
          isNew
            ? 'This role hasn’t been created yet — what you entered will be lost.'
            : `${fmt.plural(changes, 'change', 'changes')} to ${r?.name ?? 'this role'} ${changes === 1 ? 'hasn’t' : 'haven’t'} been saved.`
        }
        footer={
          <>
            <Button onClick={() => setLeaving(false)}>Keep editing</Button>
            <Button variant="primary" onClick={() => (setLeaving(false), router.push('/roles'))}>
              Leave
            </Button>
          </>
        }
      />
      {/* Create role: a last look at what's being created. */}
      <Dialog
        open={confirming}
        onClose={() => !save.isPending && setConfirming(false)}
        title={`Create “${name.trim()}”?`}
        description="Check what it gets — any of it can be changed later."
        width={520}
        footer={
          <>
            <Button onClick={() => setConfirming(false)} disabled={save.isPending}>
              Go back
            </Button>
            <Button variant="primary" icon="check" loading={save.isPending} onClick={() => save.mutate()}>
              Create role
            </Button>
          </>
        }
      >
        {cat && (
          <div className={styles.confirm}>
            <dl className={styles.confirmList}>
              <div>
                <dt>Role name</dt>
                <dd>{name.trim()}</dd>
              </div>
              <div>
                <dt>What it’s for</dt>
                <dd>{description.trim() || <span className={styles.confirmNone}>Not given</span>}</dd>
              </div>
              {startFrom && source.data && (
                <div>
                  <dt>Started from</dt>
                  <dd>Same access as {source.data.name}</dd>
                </div>
              )}
              <div>
                <dt>Data scope</dt>
                <dd>
                  {SCOPE_LABEL[scope]} <span className={styles.confirmNone}>· {cat.scopes.find((x) => x.key === scope)?.text}</span>
                </dd>
              </div>
              <div>
                <dt>Access</dt>
                <dd>
                  {fmt.plural(modulesOn.length, 'module', 'modules')} · {fmt.int(grantedPerms)} of {fmt.int(totalPerms)} permissions
                </dd>
              </div>
            </dl>
            {modulesOn.length ? (
              <ul className={styles.confirmModules} aria-label="Modules it gets">
                {modulesOn.map((m) => {
                  const n = grantedIn(m.key);
                  const total = m.resources.reduce((k, res) => k + res.actions.length, 0);
                  const level = levelOf(m.key);
                  return (
                    <li key={m.key}>
                      <ModuleGlyph color={m.color} icon={m.icon} size={16} />
                      <span>{m.name}</span>
                      <b className={level ? undefined : styles.confirmCustom}>{level ? LEVEL_LABEL[level] : `Custom · ${n} of ${total}`}</b>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.confirmWarn}>No module is on yet — people with this role won’t see anything until it’s given access.</p>
            )}
            <p className={styles.confirmNote}>People can be added once the role is created.</p>
          </div>
        )}
      </Dialog>
      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${r?.name ?? 'role'}?`}
        description="The role and its permissions are removed. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setDeleting(false)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={del.isPending} onClick={() => del.mutate()}>
              Delete role
            </Button>
          </>
        }
      />
    </div>
  );
}

// ── Layout pieces ──

function Section({
  no,
  id,
  title,
  hint,
  state,
  stateText,
  closed,
  onToggle,
  children,
}: {
  no: number;
  id: string;
  title: string;
  hint: string;
  state: 'done' | 'todo' | 'bad' | 'optional';
  stateText: string;
  closed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cx(styles.section, !closed && styles.sectionOpen)} aria-labelledby={`${id}-title`} style={{ animationDelay: `${(no - 1) * 50}ms` }}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionHeading}>
          <button type="button" id={`${id}-title`} aria-expanded={!closed} aria-controls={`${id}-body`} onClick={onToggle} className={styles.sectionToggle}>
            <span className={cx(styles.sectionNo, state === 'done' && styles.sectionNoDone, state === 'bad' && styles.sectionNoBad)}>
              {state === 'done' && closed ? <Icon name="check" size={13} strokeWidth={2.4} /> : no}
            </span>
            <span className={styles.sectionTitle}>
              <span className={styles.sectionName}>{title}</span>
              <span className={styles.sectionHint}>{hint}</span>
            </span>
            <span className={cx(styles.state, state === 'done' && styles.stateDone, state === 'todo' && styles.stateTodo, state === 'bad' && styles.stateBad)}>{stateText}</span>
            <Icon name="chevDown" size={15} className={cx(styles.chev, !closed && styles.chevOpen)} />
          </button>
        </h2>
      </div>
      {!closed && (
        <div id={`${id}-body`} className={styles.sectionBody}>
          {children}
        </div>
      )}
    </section>
  );
}

function Group({ title, meta, right, children }: { title: string; meta?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <div className={styles.groupTitle}>
          <h3>{title}</h3>
          {meta && <span>{meta}</span>}
        </div>
        {right && <div className={styles.groupRight}>{right}</div>}
      </div>
      {children}
    </div>
  );
}

function Figure({ label, value, of }: { label: string; value: number | null; of?: number }) {
  return (
    <div className={styles.figure}>
      <span className={styles.figureLabel}>{label}</span>
      <span className={styles.figureValue}>
        {value == null ? '–' : fmt.int(value)}
        {of != null && value != null && <small> of {fmt.int(of)}</small>}
      </span>
    </div>
  );
}

// ── 3 · People ──

type PersonRow = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  kind: string | null;
  rollNumber: string | null;
  designation: string | null;
  department: string | null;
  since: string | null;
  state: 'kept' | 'added' | 'removed';
  /** Their other roles — what they may do is everything their roles allow together. */
  otherRoles: string[];
};

function People({
  roleKey,
  forStudents,
  roleName,
  categories,
  categoryLabel,
  current,
  loading,
  added,
  removed,
  editable,
  lastAdmin,
  onAdd,
  onRemove,
  onUndo,
}: {
  roleKey: string | null;
  /** A student role: students get it when they're added in People. */
  forStudents: boolean;
  roleName: string;
  /** Only people holding a role in these categories / modules can be added (empty = everyone). */
  categories: string[];
  categoryLabel: (key: string) => string;
  current: Member[];
  loading: boolean;
  added: Lookup[];
  removed: string[];
  editable: boolean;
  lastAdmin: boolean;
  onAdd: (p: Lookup) => void;
  onRemove: (id: string) => void;
  onUndo: (id: string) => void;
}) {
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  // The person search only shows after "+ Add people".
  const [adding, setAdding] = useState(false);
  const { sort, toggle: onSort, ariaSort } = useTableSort({ key: 'state', dir: 'asc' });
  const students = roleKey === 'student' || forStudents;

  const rows: PersonRow[] = [
    ...added.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      image: p.image,
      kind: p.kind,
      rollNumber: p.rollNumber,
      designation: p.designation,
      department: p.department?.code ?? null,
      since: null,
      state: 'added' as const,
      otherRoles: [],
    })),
    ...current.map((m) => ({
      ...m,
      since: m.since ?? null,
      state: removed.includes(m.id) ? ('removed' as const) : ('kept' as const),
      otherRoles: m.otherRoles ?? [],
    })),
  ];
  const kept = rows.filter((x) => x.state !== 'removed').length;
  const alsoCount = rows.filter((x) => x.state !== 'removed' && x.otherRoles.length).length;
  const f = find.trim().toLowerCase();
  const order = { added: 0, kept: 1, removed: 2 };
  const shown = rows
    .filter((x) => !f || `${x.name} ${x.email} ${x.rollNumber ?? ''} ${x.designation ?? ''} ${x.department ?? ''}`.toLowerCase().includes(f))
    .sort((a, b) => {
      const dir = sort.dir === 'asc' ? 1 : -1;
      const by = (x: PersonRow) =>
        sort.key === 'name'
          ? x.name.toLowerCase()
          : sort.key === 'role'
            ? `${x.designation ?? x.rollNumber ?? ''} ${x.department ?? ''}`.toLowerCase()
            : sort.key === 'since'
              ? (x.since ?? '9999')
              : `${order[x.state]}${x.name.toLowerCase()}`;
      return by(a).localeCompare(by(b), undefined, { numeric: true }) * dir;
    });
  const visible = all ? shown : shown.slice(0, MEMBERS_SHOWN);
  const ids = new Set(rows.filter((x) => x.state !== 'removed').map((x) => x.id));

  return (
    <Group
      title="People with this role"
      meta={loading ? undefined : fmt.plural(kept, 'person', 'people')}
      right={
        <>
          {rows.length > 8 && (
            <SearchInput value={find} onChange={setFind} label={`Find in ${roleName}`} placeholder={`Find in ${fmt.plural(rows.length, 'person', 'people')}`} className={styles.permSearch} />
          )}
          {editable && !students && !adding && (
            <button type="button" data-add-people className={styles.headAdd} onClick={() => setAdding(true)}>
              <Icon name="plus" size={13} />
              Add people
            </button>
          )}
        </>
      }
    >
      {students && <p className={styles.line}>Students get this role when they’re added in People — it can’t be given or taken here.</p>}
      {alsoCount > 0 && (
        <p className={styles.line}>
          {alsoCount === 1 ? 'One of them holds' : `${alsoCount} of them hold`} another role as well (under their name below). What a person may do is everything their roles allow together, so unticking something
          here leaves it open if one of their other roles still has it.
        </p>
      )}
      {editable && !students && adding && categories.length > 0 && (
        <p className={styles.line}>Showing people who hold a {categories.map(categoryLabel).join(' / ')} role.</p>
      )}
      {editable && !students && adding && <PersonSearch exclude={ids} allowStudents={roleKey === 'placement_coordinator'} categories={categories} onPick={onAdd} onDone={() => setAdding(false)} />}
      {loading ? (
        <SkeletonLines rows={4} className="pt-3" />
      ) : !rows.length ? (
        !adding && <p className={styles.emptyPeople}>Nobody holds this role yet.</p>
      ) : (
        <>
          <div className={styles.peopleScroll} role="region" aria-label={`People with ${roleName}`} tabIndex={0}>
            <table className={styles.peopleTable}>
              <colgroup>
                <col style={{ width: 50 }} />
                <col />
                <col style={{ width: '25%' }} />
                <col style={{ width: 92 }} />
                <col style={{ width: 128 }} />
                {editable && !students && <col style={{ width: 70 }} />}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">S.No</th>
                  <th scope="col" aria-sort={ariaSort('name')}>
                    <span className={styles.headPair}>
                      <SortButton label="Person" sortKey="name" sort={sort} onSort={onSort} />
                      <small>Email</small>
                    </span>
                  </th>
                  <th scope="col" aria-sort={ariaSort('role')}>
                    <span className={styles.headPair}>
                      <SortButton label="Designation" sortKey="role" sort={sort} onSort={onSort} />
                      <small>Department</small>
                    </span>
                  </th>
                  <th scope="col" aria-sort={ariaSort('since')}>
                    <SortButton label="Since" title="When they got this role — click to sort" sortKey="since" sort={sort} onSort={onSort} />
                  </th>
                  <th scope="col" aria-sort={ariaSort('state')}>
                    <SortButton label="Status" sortKey="state" sort={sort} onSort={onSort} />
                  </th>
                  {editable && !students && (
                    <th scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {visible.map((p, i) => {
                  const lastOne = lastAdmin && p.state === 'kept' && kept <= 1;
                  return (
                    <tr key={p.id} className={cx(styles.personRow, p.state === 'removed' && styles.personRemoved, p.state === 'added' && styles.personAdded)}>
                      <td className={styles.index}>{i + 1}</td>
                      <td>
                        <div className={styles.person}>
                          <PersonPhoto name={p.name} src={p.image} size={28} />
                          <span className={styles.personText}>
                            <span className={styles.personName}>{p.name}</span>
                            <span className={styles.personSub}>{p.email}</span>
                            {p.otherRoles.length > 0 && (
                              <span className={styles.alsoIn} title={`Also holds ${p.otherRoles.join(', ')} — what they may do is everything their roles allow together`}>
                                Also {p.otherRoles.join(' · ')}
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.personText}>
                          <span className={styles.personMain}>{p.designation ?? (p.rollNumber ? <code>{p.rollNumber}</code> : <span className={styles.na}>—</span>)}</span>
                          <span className={styles.personSub}>{p.department ?? '—'}</span>
                        </div>
                      </td>
                      <td className={styles.personSub}>{p.since ? fmt.day(p.since) : '—'}</td>
                      <td>
                        {p.state === 'added' ? (
                          <span className={styles.tagAdd}>Will be added</span>
                        ) : p.state === 'removed' ? (
                          <span className={styles.tagRemove}>Will be removed</span>
                        ) : (
                          <span className={styles.tagKept}>Current</span>
                        )}
                      </td>
                      {editable && !students && (
                        <td className={styles.rowAction}>
                          <button
                            type="button"
                            className={cx(styles.rowLink, p.state !== 'removed' && styles.rowLinkDanger)}
                            disabled={lastOne}
                            title={lastOne ? 'A college always needs at least one College Admin' : undefined}
                            aria-label={p.state === 'removed' ? `Keep ${p.name}` : `Remove ${p.name}`}
                            onClick={() => (p.state === 'removed' ? onUndo(p.id) : onRemove(p.id))}
                          >
                            {p.state === 'removed' ? 'Undo' : p.state === 'added' ? 'Cancel' : 'Remove'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length > MEMBERS_SHOWN && (
            <button type="button" className={styles.linkButton} onClick={() => setAll((x) => !x)}>
              {all ? `Show the first ${MEMBERS_SHOWN}` : `Show all ${fmt.int(shown.length)}`}
            </button>
          )}
        </>
      )}
    </Group>
  );
}

/** Search the college's people by name, email or ID and add them; people who already hold the role don't show. */
function PersonSearch({ exclude, allowStudents, categories, onPick, onDone }: { exclude: Set<string>; allowStudents: boolean; categories: string[]; onPick: (p: Lookup) => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [focus, setFocus] = useState(false);
  const term = text.trim();
  const look = useQuery({
    queryKey: ['people', 'lookup', term, categories.join(',')],
    queryFn: () => api.get<{ items: Lookup[] }>('/people/lookup', categories.length ? { q: term, categories: categories.join(',') } : { q: term }),
    enabled: term.length >= 2,
    staleTime: 15_000,
  });
  const found = (look.data?.items ?? []).filter((p) => !exclude.has(p.id) && (allowStudents || p.kind !== 'STUDENT'));
  const students = (look.data?.items ?? []).filter((p) => !exclude.has(p.id) && !allowStudents && p.kind === 'STUDENT').length;
  const showList = focus && term.length >= 2;
  return (
    <div className={styles.addPerson} onFocus={() => setFocus(true)} onBlur={() => window.setTimeout(() => setFocus(false), 150)}>
      <div className={styles.addRow}>
        <SearchInput autoFocus value={text} onChange={setText} label="Add someone to this role" placeholder="Search name, email or staff ID" className={styles.addInput} />
        <Button size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
      {showList && (
        <div className={styles.results} role="listbox" aria-label="People found">
          {look.isLoading ? (
            <div className={styles.resultsEmpty}>Searching…</div>
          ) : !found.length ? (
            <div className={styles.resultsEmpty}>{students ? 'Only students match — students can only hold the Student role.' : categories.length ? `Nobody in these categories matches “${term}”, or they already hold this role.` : `Nobody matches “${term}”, or they already hold this role.`}</div>
          ) : (
            found.map((p) => (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={false}
                className={styles.result}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(p);
                  setText('');
                }}
              >
                <PersonPhoto name={p.name} src={p.image} size={26} />
                <span className={styles.personText}>
                  <span className={styles.personName}>{p.name}</span>
                  <span className={styles.personSub}>{[p.designation ?? p.rollNumber ?? p.email, p.department?.code].filter(Boolean).join(' · ')}</span>
                </span>
                <span className={styles.resultAdd}>
                  <Icon name="plus" size={13} />
                  Add
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
