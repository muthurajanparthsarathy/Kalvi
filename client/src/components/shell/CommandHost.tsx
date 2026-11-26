'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CommandMenu, type CommandItem } from '@/components/ui';
import { api } from '@/lib/api';
import { I } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { ACADEMIC_PAGES } from '@/lib/features';

const Ctx = createContext<{ open: () => void }>({ open: () => undefined });
export const useCommandMenu = () => useContext(Ctx);

const GROUPS = ['Structure', 'People', 'Actions', 'Placement', 'Go to'];
// The platform console's search finds colleges (under Go to), subscriptions and invoices.
const PLATFORM_GROUPS = ['Actions', 'Go to', 'Subscriptions', 'Invoices'];

type SearchResult = { items: CommandItem[] };

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

/** Global ⌘K / Ctrl+K host: server search + navigation built from /api/me. */
export function CommandHost({ children, platform }: { children: ReactNode; platform?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const router = useRouter();
  const { data: me } = useMe();
  const dq = useDebounced(q.trim(), 160);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const search = useQuery({
    queryKey: ['search', platform ? 'platform' : 'college', dq],
    queryFn: () => api.get<SearchResult>(platform ? '/platform/search' : '/search', { q: dq }),
    enabled: open && dq.length > 0,
    staleTime: 10_000,
    retry: false,
  });

  const navItems = useMemo<CommandItem[]>(() => {
    if (!me) return [];
    const out: CommandItem[] = [];
    if (platform) {
      out.push({ id: 'go-overview', group: 'Go to', label: 'Platform dashboard', sub: 'Platform', icon: I.nav, href: '/platform' });
      out.push({ id: 'go-colleges', group: 'Go to', label: 'Colleges', sub: 'Platform', icon: I.nav, href: '/platform/colleges' });
      out.push({ id: 'go-plans', group: 'Go to', label: 'Plans & pricing', sub: 'Commercial', icon: I.nav, href: '/platform/plans' });
      out.push({ id: 'go-subscriptions', group: 'Go to', label: 'Subscriptions', sub: 'Commercial', icon: I.nav, href: '/platform/subscriptions' });
      out.push({ id: 'go-invoices', group: 'Go to', label: 'Invoices', sub: 'Commercial', icon: I.nav, href: '/platform/invoices' });
      out.push({ id: 'go-support', group: 'Go to', label: 'Support sessions', sub: 'Operations', icon: I.nav, href: '/platform/support' });
      out.push({ id: 'go-audit', group: 'Go to', label: 'Platform audit', sub: 'Operations', icon: I.nav, href: '/platform/audit' });
      out.push({ id: 'go-team', group: 'Go to', label: 'Team & access', sub: 'Operations', icon: I.nav, href: '/platform/team' });
      out.push({ id: 'act-new', group: 'Actions', label: 'New college', sub: 'Compose, price and activate', icon: I.plus, href: '/platform/onboard/new' });
      return out;
    }
    const can = (p: string) => me.permissions.includes(p);
    out.push({ id: 'go-home', group: 'Go to', label: 'Home', sub: 'Workspace', icon: I.nav, href: me.user.kind === 'STUDENT' ? '/me' : '/home' });
    if (ACADEMIC_PAGES && can('core.structure.view')) out.push({ id: 'go-structure', group: 'Go to', label: 'Academic structure', sub: 'Institution', icon: I.nav, href: '/structure' });
    if (ACADEMIC_PAGES && can('core.structure.view')) out.push({ id: 'go-semesters', group: 'Go to', label: 'Semesters', sub: 'Institution · enable semesters, dates, courses', icon: I.nav, href: '/semesters' });
    if (ACADEMIC_PAGES && can('core.regulations.view')) out.push({ id: 'go-regulations', group: 'Go to', label: 'Regulations & curriculum', sub: 'Institution', icon: I.nav, href: '/regulations' });
    if (can('core.people.view')) out.push({ id: 'go-people', group: 'Go to', label: 'People', sub: 'Institution', icon: I.nav, href: '/people' });
    if (can('core.roles.view')) out.push({ id: 'go-roles', group: 'Go to', label: 'Roles & access', sub: 'Institution', icon: I.nav, href: '/roles' });
    if (can('core.settings.edit')) out.push({ id: 'go-fields', group: 'Go to', label: 'Dynamic fields', sub: 'Institution · Industries, Job roles', icon: I.nav, href: '/fields' });
    if (can('core.settings.edit')) out.push({ id: 'go-report-settings', group: 'Go to', label: 'Report settings', sub: 'Institution · Settings · logo, header, footer, signatures', icon: I.nav, href: '/settings/reports' });
    if (can('core.settings.edit')) out.push({ id: 'go-setup', group: 'Go to', label: 'Setup guide', sub: 'Institution', icon: I.nav, href: '/setup' });
    for (const m of me.modules) for (const it of m.items) out.push({ id: `go-${it.href}`, group: 'Go to', label: `${m.name} · ${it.label}`, sub: 'Module', icon: I.nav, href: it.href });
    if (can('core.people.create')) {
      out.push({ id: 'act-add', group: 'Actions', label: 'Add a person', sub: 'Opens Add person', icon: I.plus, href: '/people?add=1' });
      out.push({ id: 'act-import', group: 'Actions', label: 'Bulk upload people', sub: 'From an Excel, CSV or PDF list', icon: I.upload, href: '/people/import' });
    }
    return out;
  }, [me, platform]);

  const items = useMemo(() => {
    const ql = dq.toLowerCase();
    const local = navItems.filter((i) => !ql || `${i.label} ${i.sub ?? ''}`.toLowerCase().includes(ql));
    const remote = search.data?.items ?? [];
    return [...remote, ...local];
  }, [navItems, search.data, dq]);

  const pick = useCallback(
    (it: CommandItem) => {
      setOpen(false);
      setQ('');
      if (it.onSelect) it.onSelect();
      else if (it.href) router.push(it.href);
    },
    [router],
  );

  const value = useMemo(() => ({ open: () => setOpen(true) }), []);
  return (
    <Ctx.Provider value={value}>
      {children}
      <CommandMenu
        open={open}
        onClose={() => setOpen(false)}
        query={q}
        onQuery={setQ}
        items={items}
        groupsOrder={platform ? PLATFORM_GROUPS : GROUPS}
        scopeLabel={platform ? 'Platform' : me?.college?.shortName.split(' ')[0]}
        loading={search.isFetching}
        onPick={pick}
        placeholder={platform ? 'Search colleges, subscriptions, invoices — or type a command' : undefined}
        hint={platform ? 'Try a college name or code, an invoice number or a page like “Invoices”.' : undefined}
      />
    </Ctx.Provider>
  );
}
