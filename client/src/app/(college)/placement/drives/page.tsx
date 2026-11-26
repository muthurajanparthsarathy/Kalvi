'use client';

/**
 * Drives. Staff: Drives and Reports tabs (?tab=reports). Drives: overview tiles (Total · Upcoming · Ongoing ·
 * Completed — click one to filter), then every drive with search, multi-select filters, sort and Add drive; each row
 * has Manage and a ⋯ menu that holds Edit and the rest (requirements §7, §9). Reports: the company-wise drive report. Students: their
 * invitations (accept / decline) and every other drive, view-only.
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, ButtonLink, Dialog, EmptyState, ErrorState, MultiSelect, Skeleton, SkeletonLines, Status, useToast, type MultiOption } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { StudentDrives } from '@/components/placement/drives/student/StudentDrives';
import { ClearFilters, ListPager, RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator, SearchField, ToolbarSelect } from '@/components/placement/ListControls';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { PageTabs } from '@/components/placement/PageTabs';
import { CompanyAvatar } from '../companies/CompanyAvatar';
import { DriveReport } from './DriveReport';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DRIVE_STATUS_LABEL, DRIVE_STATUS_TONE, type DriveRow, type DriveStatus } from '@/lib/placementDrives';
import type { Catalog } from '@/lib/placementHub';
import { useCan, useMe } from '@/lib/session';
import styles from './drives.module.css';

type List = { items: DriveRow[]; page: number; pageCount: number; total: number };

function DrivesPage() {
  const { data: me } = useMe();
  if (!me) return <SkeletonLines rows={8} className="p-8" />;
  return me.user.kind === 'STUDENT' ? <StudentDrives /> : <StaffDrives />;
}

export default function Page() {
  return (
    <Suspense>
      <DrivesPage />
    </Suspense>
  );
}

// ───────────────────────────── Staff ─────────────────────────────

type Sort = 'date-desc' | 'date-asc' | 'company' | 'created';
const PAGE_SIZES = [25, 50, 100];
const STATUSES: DriveStatus[] = ['UPCOMING', 'ONGOING', 'COMPLETED'];
/** The table always lists ongoing drives first, then upcoming, then completed; the chosen sort applies within each. */
const STATUS_RANK: Record<DriveStatus, number> = { ONGOING: 0, UPCOMING: 1, COMPLETED: 2 };
const companyKey = (x: DriveRow) => x.companyId ?? `name:${x.company.trim().toLowerCase()}`;
const pctOf = (part: number, whole: number) => `${whole > 0 ? Math.round((part / whole) * 100) : 0}%`;

/** Every drive; the list endpoint pages at 200. */
async function allDrives() {
  const query = (page: number) => api.get<List>('/placement/drives', { view: 'all', page, pageSize: 200 });
  const first = await query(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, first.pageCount - 1) }, (_, i) => query(i + 2)));
  return [first, ...rest].flatMap((p) => p.items);
}

function StaffDrives() {
  const can = useCan();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const toast = useToast();
  const tab: 'drives' | 'reports' = params.get('tab') === 'reports' ? 'reports' : 'drives';
  const setTab = (t: 'drives' | 'reports') => router.replace(t === 'reports' ? `${pathname}?tab=reports` : pathname, { scroll: false });
  const [q, setQ] = useState('');
  const [statuses, setStatuses] = useState<string[]>(() => (params.get('status') ? [params.get('status')!] : []));
  const [modes, setModes] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('date-desc');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [del, setDel] = useState<DriveRow | null>(null);
  const cat = useQuery({ queryKey: ['placement', 'catalog'], queryFn: () => api.get<Catalog>('/placement/catalog'), staleTime: Infinity });
  const list = useQuery({ queryKey: ['placement', 'drives', 'all-list'], queryFn: allDrives });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/placement/drives/${id}`),
    onSuccess: () => {
      toast({ message: 'Drive deleted' });
      setDel(null);
      void qc.invalidateQueries({ queryKey: ['placement', 'drives'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  useEffect(() => setPage(1), [q, statuses, modes, types, picked, designations, sort, pageSize]);

  const all = list.data ?? [];
  const count = (pred: (x: DriveRow) => boolean) => all.filter(pred).length;
  const byStatus = (st: DriveStatus) => count((x) => x.status === st);
  const total = all.length;
  const live = byStatus('UPCOMING') + byStatus('ONGOING');
  const query = q.trim().toLowerCase();
  const filtered = all
    .filter((x) => {
      if (query && ![x.company, x.code, x.role ?? '', x.location ?? '', x.type ?? '', x.mode ?? ''].some((v) => v.toLowerCase().includes(query))) return false;
      if (statuses.length && !statuses.includes(x.status)) return false;
      if (modes.length && !modes.includes(x.mode ?? '')) return false;
      if (types.length && !types.includes(x.type ?? '')) return false;
      if (picked.length && !picked.includes(companyKey(x))) return false;
      if (designations.length && !x.roles.some((r) => designations.includes(r))) return false;
      return true;
    })
    .sort((a, b) => {
      const byStatus = STATUS_RANK[a.status] - STATUS_RANK[b.status];
      if (byStatus) return byStatus;
      if (sort === 'date-asc') return a.heldFrom.localeCompare(b.heldFrom);
      if (sort === 'company') return a.company.localeCompare(b.company) || b.heldFrom.localeCompare(a.heldFrom);
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt);
      return b.heldFrom.localeCompare(a.heldFrom);
    });
  const filtering = !!query || statuses.length > 0 || modes.length > 0 || types.length > 0 || picked.length > 0 || designations.length > 0;
  const clearAll = () => (setQ(''), setStatuses([]), setModes([]), setTypes([]), setPicked([]), setDesignations([]));
  const toggleStatus = (st: DriveStatus) => setStatuses((cur) => (cur.length === 1 && cur[0] === st ? [] : [st]));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);

  const unique = (values: Array<string | null>) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  const statusOptions: MultiOption[] = STATUSES.map((st) => ({ value: st, label: DRIVE_STATUS_LABEL[st], count: byStatus(st) }));
  const modeOptions: MultiOption[] = unique([...(cat.data?.driveModes ?? []), ...all.map((x) => x.mode)]).map((m) => ({ value: m, label: m, count: count((x) => x.mode === m) }));
  const typeOptions: MultiOption[] = unique([...(cat.data?.driveTypes ?? []), ...all.map((x) => x.type)]).map((t) => ({ value: t, label: t, count: count((x) => x.type === t) }));
  // Every job role used by a drive; a drive with several roles counts under each.
  const designationOptions: MultiOption[] = unique(all.flatMap((x) => x.roles)).map((r) => ({ value: r, label: r, count: count((x) => x.roles.includes(r)) }));
  const companyOptions: MultiOption[] = [...new Map(all.map((x) => [companyKey(x), x.company])).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) => ({ value: key, label: name, count: count((x) => companyKey(x) === key) }));


  return (
    <div className={styles.wrap}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, tab === 'reports' ? { label: 'Drives', href: pathname } : 'Drives', ...(tab === 'reports' ? ['Reports'] : [])]} />
      <PageTabs
        label="Drives"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'drives', label: 'Drives', icon: 'bag', count: list.data && total },
          { value: 'reports', label: 'Reports', icon: 'chart' },
        ]}
      />
      {tab === 'reports' ? (
        <div className={styles.content} role="tabpanel" aria-label="Reports">
          <DriveReport drives={all} loading={list.isLoading || list.isFetching} error={list.isError ? (list.error as Error) : null} onRefresh={() => void list.refetch()} modes={cat.data?.driveModes ?? []} types={cat.data?.driveTypes ?? []} />
        </div>
      ) : (
      <div className={styles.content} role="tabpanel" aria-label="Drives">
        <StatTiles label="Drive overview">
          <StatTile index={0} label="Total drives" tone="orange" icon="bag" value={list.data && total} ratio={list.data && (total ? live / total : 0)} ratioLabel={`${pctOf(live, total)} are upcoming or ongoing`} onClick={() => setStatuses([])} />
          <StatTile index={1} label="Upcoming" tone="teal" icon="calendar" value={list.data && byStatus('UPCOMING')} ratio={list.data && (total ? byStatus('UPCOMING') / total : 0)} ratioLabel={`${pctOf(byStatus('UPCOMING'), total)} of drives`} onClick={() => toggleStatus('UPCOMING')} active={statuses.length === 1 && statuses[0] === 'UPCOMING'} />
          <StatTile index={2} label="Ongoing" tone="green" icon="sparkle" value={list.data && byStatus('ONGOING')} ratio={list.data && (total ? byStatus('ONGOING') / total : 0)} ratioLabel={`${pctOf(byStatus('ONGOING'), total)} of drives`} onClick={() => toggleStatus('ONGOING')} active={statuses.length === 1 && statuses[0] === 'ONGOING'} />
          <StatTile index={3} label="Completed" tone="slate" icon="check" value={list.data && byStatus('COMPLETED')} ratio={list.data && (total ? byStatus('COMPLETED') / total : 0)} ratioLabel={`${pctOf(byStatus('COMPLETED'), total)} of drives`} onClick={() => toggleStatus('COMPLETED')} active={statuses.length === 1 && statuses[0] === 'COMPLETED'} />
        </StatTiles>

        <section className={styles.directory} aria-label="Drives">
          {/* Search and Add drive on one line (Add drive always on the right); the filters on the line below. */}
          <div className={styles.toolbar}>
            <SearchField value={q} onChange={setQ} label="Search drives" placeholder="Company, role, drive ID…" className={styles.search} />
            {can('placement.drives.create') && (
              <ButtonLink href="/placement/drives/new" variant="primary" icon="plus" className={styles.addButton}>
                Add drive
              </ButtonLink>
            )}
          </div>
          <div className={styles.filters} role="group" aria-label="Filter drives">
            <MultiSelect icon="sparkle" label="Status" allLabel="All statuses" options={statusOptions} value={statuses} onChange={setStatuses} className={styles.filter} />
            <MultiSelect icon="globe" label="Mode" allLabel="All modes" options={modeOptions} value={modes} onChange={setModes} className={styles.filter} />
            <MultiSelect icon="bag" label="Type" allLabel="All types" options={typeOptions} value={types} onChange={setTypes} className={styles.filter} />
            <MultiSelect icon="building" label="Company" allLabel="All companies" options={companyOptions} value={picked} onChange={setPicked} searchable className={styles.filterWide} />
            <MultiSelect icon="tag" label="Designation" allLabel="All designations" options={designationOptions} value={designations} onChange={setDesignations} searchable className={styles.filterWide} panelWidth={260} empty="No job roles on any drive yet" />
            <ToolbarSelect icon="arrange" label="Sort drives" value={sort} onChange={(v) => setSort(v as Sort)} className={styles.sortSelect}>
              <option value="date-desc">Date: newest first</option>
              <option value="date-asc">Date: oldest first</option>
              <option value="company">Company: A–Z</option>
              <option value="created">Recently added</option>
            </ToolbarSelect>
            {filtering && <ClearFilters onClick={clearAll} />}
          </div>

          {list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : !list.data ? (
            <div className={styles.loading} aria-busy="true" aria-label="Loading drives">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={styles.skeletonRow}>
                  <Skeleton w={32} h={32} className="rounded-8!" />
                  <div className={styles.skeletonText}><Skeleton w={['46%', '38%', '52%'][i % 3]} h={10} /><Skeleton w="28%" h={8} /></div>
                  <Skeleton w={100} h={10} />
                  <Skeleton w={80} h={10} />
                  <Skeleton w={140} h={10} />
                </div>
              ))}
            </div>
          ) : !filtered.length ? (
            <EmptyState
              title={all.length ? 'No drives match' : 'No drives yet'}
              className={styles.empty}
              actions={all.length ? <Button icon="x" onClick={clearAll}>Clear filters</Button> : can('placement.drives.create') ? <ButtonLink href="/placement/drives/new" variant="primary" icon="plus">Add the first drive</ButtonLink> : undefined}
            >
              {all.length ? 'Try another search or change the filters.' : 'Add the first company visit, then filter the eligible students and send them the mail.'}
            </EmptyState>
          ) : (
            <div className={styles.scroll} role="region" aria-label="Drives table" tabIndex={0}>
              <table className={styles.table}>
                <caption className="sr-only">Recruitment drives with start and end dates, designation, status and candidates — eligible and approved</caption>
                <colgroup>
                  <col className={styles.colIndex} />
                  <col className={styles.colDrive} />
                  <col className={styles.colDate} />
                  <col className={styles.colRole} />
                  <col className={styles.colStatus} />
                  <col className={styles.colCandidates} />
                  <col className={styles.colActions} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={styles.index}>S.No</th>
                    <th scope="col">Drive name</th>
                    <th scope="col">Start &amp; end date</th>
                    <th scope="col">Designation</th>
                    <th scope="col">Status</th>
                    <th scope="col">Candidates</th>
                    <th scope="col" className={styles.actionsHead}>Actions</th>
                  </tr>
                </thead>
                <tbody key={`${statuses.join()}-${modes.join()}-${types.join()}-${picked.join()}-${designations.join()}-${sort}-${current}`}>
                  {visible.map((x, i) => {
                    const url = `/placement/drives/${x.id}`;
                    return (
                      <tr
                        key={x.id}
                        className={styles.row}
                        style={{ animationDelay: `${Math.min(i, 14) * 26}ms` }}
                        onClick={(event) => {
                          if ((event.target as HTMLElement).closest('a, button, [role="dialog"]') || window.getSelection()?.toString()) return;
                          router.push(url);
                        }}
                      >
                        <td className={styles.index}>{(current - 1) * pageSize + i + 1}</td>
                        <td>
                          <div className={styles.driveCell}>
                            <CompanyAvatar company={{ name: x.company, logoUrl: null }} />
                            <div className={styles.driveText}>
                              <Link href={url} className={styles.driveName} title={[x.company, x.code].filter(Boolean).join(' · ')}>{x.company}</Link>
                              <span className={styles.location} title={x.location ?? undefined}><i>Location</i>{x.location || <span className={styles.none}>Not set</span>}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className={styles.dates}>
                            <span><i>Start</i>{fmt.date(x.heldFrom)}</span>
                            <span><i>End</i>{fmt.date(x.heldUntil)}</span>
                          </div>
                        </td>
                        <td>
                          {x.roles.length ? (
                            <span className={styles.roles} title={x.roles.join(', ')}>
                              <span className={styles.role}>{x.roles[0]}</span>
                              {x.roles.length > 1 && <span className={styles.moreRoles}>+{x.roles.length - 1}</span>}
                            </span>
                          ) : (
                            <span className={styles.none}>Not set</span>
                          )}
                        </td>
                        <td><Status tone={DRIVE_STATUS_TONE[x.status]}>{DRIVE_STATUS_LABEL[x.status]}</Status></td>
                        <td>
                          {x.counts ? (
                            <div className={styles.counts}>
                              <Count label="Eligible" value={x.counts.eligible} hint="Students who meet the eligibility" />
                              <Count label="Approved" value={x.counts.approved} tone={styles.countOk} hint="Approved by the placement cell" />
                            </div>
                          ) : (
                            <span className={styles.none}>—</span>
                          )}
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            <ButtonLink size="sm" href={`${url}?tab=candidates`} iconRight="chevRight" title="Open the drive workspace">Manage</ButtonLink>
                            <RowMenu label={`More actions for ${x.company} drive`}>
                              {(close) => (
                                <>
                                  <RowMenuLink href={`${url}?tab=overview`} icon="eye" onClick={close}>View details</RowMenuLink>
                                  {can('placement.drives.edit') &&
                                    (x.hub ? (
                                      <RowMenuLink href={`${url}?tab=candidates&edit=1`} icon="edit" onClick={close}>Edit drive</RowMenuLink>
                                    ) : (
                                      <RowMenuButton icon="edit" disabled hint="Older drive" title="Added before the Placement Hub form — create a new drive instead" onClick={close}>Edit drive</RowMenuButton>
                                    ))}
                                  <RowMenuSeparator />
                                  <RowMenuLink href={`${url}?tab=candidates`} icon="user" onClick={close}>All candidates</RowMenuLink>
                                  <RowMenuLink href={`${url}?tab=finalized`} icon="check" onClick={close}>Finalized candidates</RowMenuLink>
                                  <RowMenuLink href={`${url}?tab=schedule`} icon="calendar" onClick={close}>Round schedule</RowMenuLink>
                                  <RowMenuLink href={`${url}?tab=results`} icon="check" onClick={close}>Round results</RowMenuLink>
                                  {can('placement.drives.edit') && x.hub && <RowMenuLink href={`${url}?tab=candidates&edit=2`} icon="filter" onClick={close}>Edit eligibility</RowMenuLink>}
                                  {x.companyId && <RowMenuLink href={`/placement/companies/${x.companyId}`} icon="building" onClick={close}>Company profile</RowMenuLink>}
                                  {can('placement.drives.delete') && (
                                    <>
                                      <RowMenuSeparator />
                                      <RowMenuButton icon="trash" danger onClick={() => (close(), setDel(x))}>Delete drive</RowMenuButton>
                                    </>
                                  )}
                                </>
                              )}
                            </RowMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {list.data && filtered.length > 0 && (
            <ListPager total={filtered.length} page={current} pageSize={pageSize} pageSizes={PAGE_SIZES} onPage={setPage} onPageSize={setPageSize} one="drive" many="drives" />
          )}
        </section>
      </div>
      )}
      <Dialog
        open={!!del}
        onClose={() => setDel(null)}
        title={`Delete the ${del?.company ?? ''} drive?`}
        description="Its candidate list and invitations are removed. Drives where students already accepted or were approved can’t be deleted."
        footer={
          <>
            <Button onClick={() => setDel(null)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={remove.isPending} onClick={() => del && remove.mutate(del.id)}>
              Delete drive
            </Button>
          </>
        }
      />
    </div>
  );
}

/** One labelled candidate count; zero is muted, anything else takes its colour. */
function Count({ label, value, tone, hint }: { label: string; value: number; tone?: string; hint: string }) {
  return (
    <span className={cx(styles.count, value ? tone : styles.countZero)} title={`${hint}: ${fmt.int(value)}`}>
      <i>{label}</i>
      <b>{fmt.int(value)}</b>
    </span>
  );
}
