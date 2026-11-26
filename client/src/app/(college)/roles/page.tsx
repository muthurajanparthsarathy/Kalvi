'use client';

/**
 * Settings → Roles & access: every role in one table — what it's for, system or custom, its data scope, the modules it
 * reaches, how many permissions, who holds it and when it last changed. Search and related filters sit open above it;
 * a row opens the role's form (/roles/[id]); "New role" opens the same form empty (/roles/new).
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Button, ButtonLink, Dialog, EmptyState, ErrorState, ModuleGlyph, MultiSelect, SkeletonLines, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { ClearFilters, RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator, SearchField } from '@/components/placement/ListControls';
import { SortButton, TableLoading, useTableSort } from '@/components/placement/drives/workspace/shared';
import { facetCounts, narrow, type FacetDefs } from '@/components/reports/facets';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { type Catalog, deleteBlock, type RoleRow, SCOPE_LABEL, SCOPE_TEXT, type Scope } from '@/lib/roles';
import { useCan } from '@/lib/session';
import styles from './roles.module.css';

const SCOPES: Scope[] = ['OWN', 'SECTION', 'DEPARTMENT', 'DEGREE', 'COLLEGE'];
const changedAt = (r: RoleRow) => r.lastChanged?.at ?? r.updatedAt;

function RolesList() {
  const router = useRouter();
  const params = useSearchParams();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['roles', 'list'], queryFn: () => api.get<{ items: RoleRow[] }>('/roles') });
  const catalog = useQuery({ queryKey: ['roles', 'catalog'], queryFn: () => api.get<Catalog>('/roles/catalog') });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<RoleRow | null>(null);
  const { sort, toggle: onSort, ariaSort } = useTableSort({ key: 'order', dir: 'asc' });

  // Old links (/roles?role=…) open the role's form.
  const legacy = params.get('role');
  useEffect(() => {
    if (legacy) router.replace(`/roles/${legacy}`);
  }, [legacy, router]);

  const remove = useMutation({
    mutationFn: (r: RoleRow) => api.del(`/roles/${r.id}`),
    onSuccess: (_d, r) => {
      void qc.invalidateQueries({ queryKey: ['roles'] });
      toast({ message: `${r.name} deleted` });
      setDeleting(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  const rows = list.data?.items;
  const all = useMemo(() => rows ?? [], [rows]);
  const live = useMemo(() => (catalog.data?.modules ?? []).filter((m) => m.enabled), [catalog.data]);
  const moduleOf = (key: string) => live.find((m) => m.key === key);

  // Related filters: each lists only the values left by the others, with counts.
  const defs: FacetDefs<RoleRow> = { role: (r) => r.id, scope: (r) => r.scope, module: (r) => r.modules };
  const chosen = { role: picked, scope: scopes, module: modules };
  const counts = facetCounts(all, defs, chosen);
  const roleOptions = narrow(
    [...all].sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ value: r.id, label: r.name })),
    counts.role,
    picked,
  );
  const scopeOptions = narrow(SCOPES.map((s) => ({ value: s, label: SCOPE_LABEL[s], hint: SCOPE_TEXT[s] })), counts.scope, scopes);
  const moduleOptions = narrow(live.map((m) => ({ value: m.key, label: m.name })), counts.module, modules);

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const order = new Map(all.map((r, i) => [r.id, i]));
    const out = all.filter(
      (r) =>
        (!q || `${r.name} ${r.description}`.toLowerCase().includes(q)) &&
        (!picked.length || picked.includes(r.id)) &&
        (!scopes.length || scopes.includes(r.scope)) &&
        (!modules.length || r.modules.some((m) => modules.includes(m))),
    );
    const val = (r: RoleRow): string | number => {
      switch (sort.key) {
        case 'name':
          return r.name.toLowerCase();
        case 'scope':
          return SCOPES.indexOf(r.scope);
        case 'modules':
          return r.modules.length;
        case 'permissions':
          return r.permissions;
        case 'people':
          return r.users;
        case 'changed':
          return changedAt(r);
        default:
          return order.get(r.id) ?? 0;
      }
    };
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...out].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return c * dir || a.name.localeCompare(b.name);
    });
  }, [all, q, picked, scopes, modules, sort]);

  const filtering = !!q || picked.length > 0 || scopes.length > 0 || modules.length > 0;
  const clear = () => (setSearch(''), setPicked([]), setScopes([]), setModules([]));
  const sortHead = (key: string, label: string) => <SortButton label={label} sortKey={key} sort={sort} onSort={onSort} />;

  return (
    <div className={styles.page}>
      <PageBar crumbs={['Settings', 'Roles & access']} />
      <div className={styles.content}>
        <div className={styles.toolbar} role="group" aria-label="Find roles">
          <SearchField value={search} onChange={setSearch} label="Search roles" placeholder="Search role name or what it’s for…" className={styles.search} />
          <MultiSelect icon="lock" label="Role" allLabel="All roles" options={roleOptions} value={picked} onChange={setPicked} searchable empty="No roles yet" className={styles.filter} />
          <MultiSelect icon="tree" label="Data scope" allLabel="All data scopes" options={scopeOptions} value={scopes} onChange={setScopes} className={styles.filter} />
          <MultiSelect icon="columns" label="Module" allLabel="All modules" options={moduleOptions} value={modules} onChange={setModules} className={styles.filter} />
          {filtering && <ClearFilters onClick={clear} />}
          {can('core.roles.create') && (
            <ButtonLink href="/roles/new" variant="primary" icon="plus" className={styles.newRole}>
              New role
            </ButtonLink>
          )}
        </div>

        {list.isError ? (
          <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
        ) : !rows ? (
          <TableLoading label="Loading roles" rows={8} />
        ) : !shown.length ? (
          <EmptyState title="No roles found" className={styles.empty} actions={<Button icon="x" onClick={clear}>Clear filters</Button>}>
            Try another search or change the filters.
          </EmptyState>
        ) : (
          <div className={styles.tableScroll} role="region" aria-label="Roles" tabIndex={0}>
            <table className={styles.table}>
              <caption className="sr-only">Roles with their data scope, modules, permissions and people</caption>
              <colgroup>
                <col className={styles.colIndex} />
                <col />
                <col className={styles.colScope} />
                <col className={styles.colModules} />
                <col className={styles.colPerms} />
                <col className={styles.colPeople} />
                <col className={styles.colChanged} />
                <col className={styles.colActions} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={styles.index}>S.No</th>
                  <th scope="col" aria-sort={ariaSort('name')}>
                    <span className={styles.headPair}>
                      {sortHead('name', 'Role')}
                      <small>What it’s for</small>
                    </span>
                  </th>
                  <th scope="col" aria-sort={ariaSort('scope')}>{sortHead('scope', 'Data scope')}</th>
                  <th scope="col" aria-sort={ariaSort('modules')}>{sortHead('modules', 'Modules')}</th>
                  <th scope="col" aria-sort={ariaSort('permissions')}>{sortHead('permissions', 'Permissions')}</th>
                  <th scope="col" aria-sort={ariaSort('people')} className={styles.num}>{sortHead('people', 'People')}</th>
                  <th scope="col" aria-sort={ariaSort('changed')}>
                    <span className={styles.headPair}>
                      {sortHead('changed', 'Last changed')}
                      <small>By</small>
                    </span>
                  </th>
                  <th scope="col" className={styles.actionsHead}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const href = `/roles/${r.id}`;
                  const share = r.totalPermissions ? r.permissions / r.totalPermissions : 0;
                  const glyphs = r.modules.map(moduleOf).filter((m): m is NonNullable<typeof m> => !!m);
                  return (
                    <tr
                      key={r.id}
                      className={cx(styles.row, r.waiting && styles.rowWaiting)}
                      style={{ animationDelay: `${Math.min(i, 14) * 24}ms` }}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a, button, [role="dialog"], [role="menu"]') || window.getSelection()?.toString()) return;
                        router.push(href);
                      }}
                    >
                      <td className={styles.index}>{i + 1}</td>
                      <td>
                        <div className={styles.roleCell}>
                          <Link href={href} className={styles.roleName}>
                            {r.name}
                          </Link>
                          <span className={styles.sub} title={r.description || undefined}>
                            {r.description || <span className={styles.none}>No description</span>}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.stack}>
                          <span className={styles.main}>{SCOPE_LABEL[r.scope]}</span>
                          <span className={styles.sub}>{SCOPE_TEXT[r.scope]}</span>
                        </div>
                      </td>
                      <td>
                        {glyphs.length ? (
                          <div className={styles.stack}>
                            <span className={styles.glyphs} title={glyphs.map((m) => m.name).join(', ')}>
                              {glyphs.slice(0, 6).map((m) => (
                                <ModuleGlyph key={m.key} color={m.color} icon={m.icon} size={18} />
                              ))}
                              {glyphs.length > 6 && <span className={styles.more}>+{glyphs.length - 6}</span>}
                            </span>
                            <span className={styles.sub}>
                              {glyphs.length} of {live.length || '…'} modules
                            </span>
                          </div>
                        ) : (
                          <span className={styles.none}>No access yet</span>
                        )}
                      </td>
                      <td>
                        <div className={styles.stack}>
                          <span className={styles.main}>
                            {fmt.int(r.permissions)} <span className={styles.of}>of {fmt.int(r.totalPermissions)}</span>
                          </span>
                          <span className={styles.meter} aria-hidden="true">
                            <span style={{ width: `${Math.round(share * 100)}%` }} />
                          </span>
                        </div>
                      </td>
                      <td className={styles.num}>
                        <Link href={`${href}#people`} className={cx(styles.people, !r.users && styles.zero)} title={r.users ? `See the ${fmt.plural(r.users, 'person', 'people')} with this role` : 'Nobody holds this role yet'}>
                          {fmt.int(r.users)}
                        </Link>
                      </td>
                      <td>
                        <div className={styles.stack}>
                          <span className={styles.main}>{fmt.day(changedAt(r))}</span>
                          <span className={styles.sub}>{r.lastChanged?.by ?? 'College setup'}</span>
                        </div>
                      </td>
                      <td className={styles.actionsCell}>
                        <RowMenu label={`Actions for ${r.name}`}>
                          {(close) => (
                            <>
                              <RowMenuLink href={href} icon={can('core.roles.edit') ? 'edit' : 'eye'} onClick={close}>
                                {can('core.roles.edit') ? 'Edit role' : 'View role'}
                              </RowMenuLink>
                              <RowMenuLink href={`${href}#people`} icon="person" onClick={close}>
                                People with this role
                              </RowMenuLink>
                              {can('core.roles.create') && !r.locked && (
                                <RowMenuLink href={`/roles/new?from=${r.id}`} icon="circlePlus" onClick={close}>
                                  New role with this access
                                </RowMenuLink>
                              )}
                              {can('core.roles.delete') && (
                                <>
                                  <RowMenuSeparator />
                                  <RowMenuButton
                                    icon="trash"
                                    danger
                                    disabled={!!deleteBlock(r)}
                                    hint={deleteBlock(r)?.hint}
                                    title={deleteBlock(r)?.title}
                                    onClick={() => (close(), setDeleting(r))}
                                  >
                                    Delete role
                                  </RowMenuButton>
                                </>
                              )}
                            </>
                          )}
                        </RowMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows && !list.isError && (
          <footer className={styles.footer}>
            <span role="status">
              Showing <strong>{fmt.int(shown.length)}</strong> of <strong>{fmt.int(all.length)}</strong> roles
            </span>
            <span className={styles.footerHint}>
              <Icon name="info" size={12} />
              Select a role to change its access or people
            </span>
          </footer>
        )}
      </div>
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'role'}?`}
        description="The role and its permissions are removed. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>
              Delete role
            </Button>
          </>
        }
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<SkeletonLines rows={8} className="p-8" />}>
      <RolesList />
    </Suspense>
  );
}
