'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Dialog, EmptyState, ErrorState, MultiSelect, Skeleton, SkeletonLines, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { CompanyDrawer } from '@/components/placement/companies/CompanyDrawer';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { CompanyList, CompanyRow } from '@/lib/placementCompanies';
import { ClearFilters, RowMenu, RowMenuButton, RowMenuLink, RowMenuSeparator, SearchField } from '@/components/placement/ListControls';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { PageTabs } from '@/components/placement/PageTabs';
import { CompanyAvatar } from './CompanyAvatar';
import { CompanyReport } from './CompanyReport';
import styles from './companies.module.css';

type Tab = 'companies' | 'reports';
const yearOf = (iso: string) => String(new Date(iso).getFullYear());

function TableSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Loading companies">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className={styles.skeletonRow}>
          <Skeleton w={32} h={32} className={styles.skeletonAvatar} />
          <div className={styles.skeletonText}>
            <Skeleton w={['46%', '38%', '52%'][i % 3]} h={10} />
            <Skeleton w="28%" h={8} />
          </div>
          <Skeleton w={110} h={10} />
          <Skeleton w={80} h={10} />
          <Skeleton w={150} h={10} />
        </div>
      ))}
    </div>
  );
}

function Companies() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = params.get('tab') === 'reports' ? 'reports' : 'companies';
  const setTab = (t: Tab) => router.replace(t === 'reports' ? `${pathname}?tab=reports` : pathname, { scroll: false });
  const [search, setSearch] = useState('');
  const [years, setYears] = useState<string[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [editing, setEditing] = useState<CompanyRow | null>(null);
  const [deleting, setDeleting] = useState<CompanyRow | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: (company: CompanyRow) => api.del(`/placement/companies/${company.id}`),
    onSuccess: (_, company) => {
      void qc.invalidateQueries({ queryKey: ['placement', 'companies'] });
      toast({ message: `${company.name} deleted` });
      setDeleting(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  // The endpoint returns the complete directory. Filter locally so overview totals stay stable.
  const list = useQuery({ queryKey: ['placement', 'companies', 'list', ''], queryFn: () => api.get<CompanyList>('/placement/companies') });
  const d = list.data;
  const companies = d?.items ?? [];
  const query = search.trim().toLocaleLowerCase();
  const sum = (key: 'drives' | 'upcoming' | 'invited' | 'attended' | 'placed') => companies.reduce((total, c) => total + c[key], 0);
  const share = (part: number, whole: number) => (d ? (whole > 0 ? Math.min(1, part / whole) : 0) : undefined);
  const pctText = (part: number, whole: number) => `${whole > 0 ? Math.round((part / whole) * 100) : 0}%`;
  // Settings → Dynamic fields → Industries, plus any custom names already on companies.
  const industryList = useQuery({ queryKey: ['fields', 'options', 'industry'], queryFn: () => api.get<{ items: string[] }>('/fields/options', { kind: 'industry' }), staleTime: 30_000 });
  const industryNames = [...new Set([...(industryList.data?.items ?? []), ...companies.flatMap((c) => c.industries)])].sort((a, b) => a.localeCompare(b));
  const yearOptions = [...new Set(companies.map((c) => yearOf(c.createdAt)))].sort((a, b) => b.localeCompare(a)).map((y) => ({ value: y, label: y, count: companies.filter((c) => yearOf(c.createdAt) === y).length }));
  const industryOptions = industryNames.map((name) => ({ value: name, label: name, count: companies.filter((c) => c.industries.includes(name)).length }));
  const inYearAndIndustry = (c: (typeof companies)[number]) => (!years.length || years.includes(yearOf(c.createdAt))) && (!industries.length || c.industries.some((x) => industries.includes(x)));
  // Companies by name, narrowed by the year and industry picked (a company already ticked stays in the list).
  const companyOptions = companies
    .filter((c) => inYearAndIndustry(c) || picked.includes(c.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ value: c.id, label: c.name, hint: [c.industries.join(', '), c.city].filter(Boolean).join(' · ') || undefined }));
  const filtered = companies
    .filter((c) => {
      const matchesSearch = !query || [c.name, c.industry, c.city, c.state, c.contactName, c.primaryEmail, c.primaryPhone, c.website].some((value) => value.toLocaleLowerCase().includes(query));
      return matchesSearch && inYearAndIndustry(c) && (!picked.length || picked.includes(c.id));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const filtering = !!query || years.length > 0 || industries.length > 0 || picked.length > 0;
  const resetFilters = () => { setSearch(''); setYears([]); setIndustries([]); setPicked([]); };

  return (
    <div className={styles.page}>
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, tab === 'reports' ? { label: 'Companies', href: pathname } : 'Companies', ...(tab === 'reports' ? ['Reports'] : [])]} className={styles.pageBar} />
      <PageTabs
        label="Companies"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'companies', label: 'Companies', icon: 'building', count: d && companies.length },
          { value: 'reports', label: 'Reports', icon: 'chart' },
        ]}
      />
      <div className={styles.content} role="tabpanel" aria-label={tab === 'reports' ? 'Reports' : 'Companies'}>
        {tab === 'reports' ? (
          list.isError ? <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} /> : <CompanyReport companies={companies} industryNames={industryNames} loading={!d} />
        ) : (
        <>
        {!list.isError && (
          <StatTiles label="Company overview">
            <StatTile index={0} label="Total companies" tone="orange" icon="building" value={d && companies.length} ratio={share(companies.filter((c) => c.drives > 0).length, companies.length)} ratioLabel={`${pctText(companies.filter((c) => c.drives > 0).length, companies.length)} of companies have a drive`} />
            <StatTile index={1} label="Total drives" tone="indigo" icon="bag" value={d && sum('drives')} ratio={share(sum('upcoming'), sum('drives'))} ratioLabel={`${pctText(sum('upcoming'), sum('drives'))} of drives are upcoming or ongoing`} />
            <StatTile index={2} label="Students attended" tone="cyan" icon="person" value={d && sum('attended')} ratio={share(sum('attended'), sum('invited'))} ratioLabel={`${pctText(sum('attended'), sum('invited'))} of invited students attended`} />
            <StatTile index={3} label="Students placed" tone="teal" icon="sparkle" value={d && sum('placed')} ratio={share(sum('placed'), sum('attended'))} ratioLabel={`${pctText(sum('placed'), sum('attended'))} of attendees were placed`} />
          </StatTiles>
        )}

        <section className={styles.directory} aria-label="Company directory">
          <div className={styles.toolbar}>
            <div className={styles.filters} role="group" aria-label="Filter companies">
              <SearchField value={search} onChange={setSearch} label="Search companies" placeholder="Search company, contact, email…" className={styles.searchFill} />
              <MultiSelect icon="calendar" label="Created year" allLabel="All created years" options={yearOptions} value={years} onChange={setYears} className={styles.yearSelect} />
              <MultiSelect icon="tag" label="Industry" allLabel="All industries" options={industryOptions} value={industries} onChange={setIndustries} className={styles.industrySelect} />
              <MultiSelect icon="building" label="Company" allLabel="All companies" options={companyOptions} value={picked} onChange={setPicked} searchable empty="No companies yet" className={styles.companySelect} />
              {filtering && <ClearFilters onClick={resetFilters} />}
            </div>
            {d?.can.create && <Button variant="primary" icon="plus" onClick={() => setAdding(true)} className={styles.addButton}>Add company</Button>}
          </div>

          {list.isError ? (
            <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
          ) : !d ? (
            <TableSkeleton />
          ) : !filtered.length ? (
            <EmptyState title={companies.length ? 'No companies found' : 'Build your company directory'} className={styles.empty}
              actions={companies.length ? <Button icon="x" onClick={resetFilters}>Clear filters</Button> : d.can.create ? <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add your first company</Button> : undefined}>
              {companies.length ? 'Try another search or change your filters to find a company.' : 'Bring company contacts, recruitment drives and placement outcomes together.'}
            </EmptyState>
          ) : (
            <div className={styles.tableScroll} role="region" aria-label="Companies and recruitment outcomes" tabIndex={0}>
              <table className={styles.table}>
                <caption className="sr-only">Companies with their industry, primary contact, recruitment drives and placements</caption>
                <colgroup>
                  <col className={styles.colIndex} />
                  <col className={styles.colCreated} />
                  <col className={styles.colCompany} />
                  <col className={styles.colIndustry} />
                  <col className={styles.colContact} />
                  <col className={styles.colEmail} />
                  <col className={styles.colMobile} />
                  <col className={styles.colDrives} />
                  <col className={styles.colPlaced} />
                  <col className={styles.colActions} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" className={styles.index}>S.No</th>
                    <th scope="col">Created year</th>
                    <th scope="col">Company</th>
                    <th scope="col">Industry</th>
                    <th scope="col">Contact person</th>
                    <th scope="col">Email</th>
                    <th scope="col">Mobile</th>
                    <th scope="col">Drives</th>
                    <th scope="col" className={styles.numeric}>Placed</th>
                    <th scope="col" className={styles.actionsHead}>Actions</th>
                  </tr>
                </thead>
                <tbody key={`${years.join()}-${industries.join()}-${picked.join()}`}>
                  {filtered.map((c, i) => {
                    const companyUrl = `/placement/companies/${c.id}`;
                    const website = c.website.replace(/^https?:\/\//, '').replace(/\/$/, '');
                    const location = [c.city, c.state].filter(Boolean).join(', ');
                    const designation = c.contacts.find((p) => p.isPrimary)?.designation;
                    return (
                      <tr key={c.id} className={styles.row} style={{ animationDelay: `${Math.min(i, 14) * 28}ms` }} onClick={(event) => {
                        if ((event.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
                        router.push(companyUrl);
                      }}>
                        <td className={styles.index}>{i + 1}</td>
                        <td>
                          <div className={styles.created} title={`Added ${fmt.date(c.createdAt)}`}>
                            <span className={styles.createdYear}>{yearOf(c.createdAt)}</span>
                            <span className={styles.createdDay}>{fmt.day(c.createdAt)}</span>
                          </div>
                        </td>
                        <td>
                          <div className={styles.companyCell}>
                            <CompanyAvatar company={c} />
                            <div className={styles.companyInfo}>
                              <Link href={companyUrl} className={styles.companyName}>{c.name}</Link>
                              {(website || location) && <span className={styles.secondary} title={website || location}>{website || location}</span>}
                            </div>
                          </div>
                        </td>
                        <td>
                          {c.industries.length ? (
                            <span className={styles.industries} title={c.industries.join(', ')}>
                              <span className={styles.industry}>{c.industries[0]}</span>
                              {c.industries.length > 1 && <span className={styles.moreIndustries}>+{c.industries.length - 1}</span>}
                            </span>
                          ) : <span className={styles.none}>—</span>}
                        </td>
                        <td>
                          {c.contactName ? (
                            <div className={styles.contact}>
                              <div className={styles.contactName}>
                                <span className={styles.truncate} title={c.contactName}>{c.contactName}</span>
                                {c.contactsCount > 1 && <span className={styles.moreContacts} title={`${c.contactsCount} contacts in total`}>+{c.contactsCount - 1}</span>}
                              </div>
                              {designation && <span className={styles.secondary} title={designation}>{designation}</span>}
                            </div>
                          ) : (
                            <span className={styles.missingContact}>No contact yet</span>
                          )}
                        </td>
                        <td>
                          {c.primaryEmail ? (
                            <a href={`mailto:${c.primaryEmail}`} className={styles.reach} title={`Email ${c.primaryEmail}`}><Icon name="mail" size={13} /><span className={styles.truncate}>{c.primaryEmail}</span></a>
                          ) : <span className={styles.none}>—</span>}
                        </td>
                        <td>
                          {c.primaryPhone ? (
                            <a href={`tel:${c.primaryPhone}`} className={styles.reach} title={`Call ${c.primaryPhone}`}><Icon name="phone" size={13} /><span className={cx(styles.truncate, 'num')}>{c.primaryPhone}</span></a>
                          ) : <span className={styles.none}>—</span>}
                        </td>
                        <td>
                          <div className={styles.drives}>
                            <span className={cx(styles.driveCount, !c.drives && styles.zero)}>{fmt.int(c.drives)} {c.drives === 1 ? 'drive' : 'drives'}</span>
                            {c.upcoming > 0 ? (
                              <span className={styles.upcoming} title={c.lastDrive ?? undefined}><span className={styles.pulse} />{fmt.int(c.upcoming)} upcoming</span>
                            ) : c.lastDrive ? (
                              <span className={styles.driveDate} title={c.lastDrive}>{c.lastDrive}</span>
                            ) : null}
                          </div>
                        </td>
                        <td className={styles.numeric}><span className={c.placed ? styles.placedBadge : styles.zero}>{fmt.int(c.placed)}</span></td>
                        <td className={styles.actionsCell}>
                          <RowMenu label={`Actions for ${c.name}`}>
                            {(close) => (
                              <>
                                <RowMenuLink href={companyUrl} icon="eye" onClick={close}>View details</RowMenuLink>
                                {d.can.edit && <RowMenuButton icon="edit" onClick={() => (close(), setEditing(c))}>Edit company</RowMenuButton>}
                                {d.can.addDrive && <RowMenuLink href={`/placement/drives/new?company=${c.id}`} icon="bag" onClick={close}>Add drive</RowMenuLink>}
                                {d.can.delete && (
                                  <>
                                    <RowMenuSeparator />
                                    <RowMenuButton icon="trash" danger disabled={c.drives > 0} title={c.drives ? 'Companies with drives can’t be deleted' : undefined} hint={c.drives > 0 ? 'Has drives' : undefined} onClick={() => (close(), setDeleting(c))}>
                                      Delete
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
          {d && !list.isError && (
            <footer className={styles.directoryFooter}>
              <span role="status">Showing <strong>{fmt.int(filtered.length)}</strong> of <strong>{fmt.int(companies.length)}</strong> companies</span>
              <span className={styles.footerHint}><Icon name="info" size={12} />Select a company to see its drives and contacts</span>
            </footer>
          )}
        </section>
        </>
        )}
      </div>
      <CompanyDrawer open={adding && !!d?.can.create} onClose={() => setAdding(false)} onSaved={(c) => router.push(`/placement/companies/${c.id}`)} />
      <CompanyDrawer open={!!editing} initial={editing} onClose={() => setEditing(null)} />
      <Dialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'company'}?`}
        description="The company, its contacts and logo are removed. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" icon="trash" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>Delete company</Button>
          </>
        }
      />
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<SkeletonLines rows={8} className="p-8" />}><Companies /></Suspense>;
}
