'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Menu, MenuItem, MenuLabel, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useMe, useSignOut } from '@/lib/session';
import { useSignedOutGuard } from '@/lib/signedOut';
import { ChoosePassword } from './ChoosePassword';
import { CommandHost, useCommandMenu } from './CommandHost';
import { PersonaMenu } from './PersonaMenu';

function Item({ href, icon, children, count, active, disabled }: { href: string; icon?: IconName; children: ReactNode; count?: number; active: boolean; disabled?: boolean }) {
  if (disabled)
    return (
      <span className={cx('flex h-[30px] cursor-default items-center gap-[9px] rounded-7 px-2 text-135 text-platform-muted', !icon && 'pl-3')} title="Coming soon">
        {icon && <Icon name={icon} />}
        {children}
      </span>
    );
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx('flex h-[30px] items-center gap-[9px] rounded-7 px-2 text-135 transition-colors', !icon && 'pl-3', active ? 'bg-platform-on font-medium text-white' : 'text-platform-text hover:bg-platform-hover hover:text-white')}
    >
      {icon && <Icon name={icon} />}
      {children}
      {count != null && <span className="num ml-auto text-115 text-platform-muted">{count}</span>}
    </Link>
  );
}

function Sidebar() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const cmd = useCommandMenu();
  const signOut = useSignOut();
  const counts = useQuery({ queryKey: ['platform', 'nav'], queryFn: () => api.get<{ colleges: number; onboarding: number }>('/platform/nav'), staleTime: 60_000, retry: false });
  const env = process.env.NODE_ENV === 'production' ? 'Prod' : 'Dev';
  return (
    <aside className="flex h-full w-[232px] shrink-0 flex-col gap-px px-2.5 py-1.5 pl-3 text-platform-text" aria-label="Platform">
      <div className="flex items-center gap-2.5 rounded-8 p-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-7 bg-white text-13 font-bold text-platform">K</span>
        <span className="flex flex-col leading-tight">
          <b className="font-semibold text-white">Kalvi</b>
          <span className="text-115 text-platform-muted">Platform console</span>
        </span>
        <span className="ml-auto inline-flex items-center gap-[5px] text-11 text-platform-env before:h-1.5 before:w-1.5 before:rounded-full before:bg-[#3FB68B]">{env}</span>
      </div>
      <button type="button" onClick={cmd.open} className="mb-2.5 mt-1.5 flex h-8 w-full items-center gap-2 rounded-8 border border-platform-line bg-platform-2 px-2.5 text-13 text-[#8A8E96] hover:border-[#3A3B41]">
        <Icon name="search" size={14} />
        Jump to…
        <kbd className="ml-auto rounded-4 border border-platform-line-2 border-b-2 bg-[#232428] px-1 font-mono text-105 text-[#8A8E96]">⌘K</kbd>
      </button>
      <Item href="/platform" icon="home" active={pathname === '/platform'}>
        Dashboard
      </Item>
      <Item href="/platform/colleges" icon="building" active={pathname.startsWith('/platform/colleges') || pathname.startsWith('/platform/onboard')} count={counts.data?.colleges}>
        Colleges
      </Item>
      <div className="px-2 pb-1 pt-4 text-115 font-medium text-platform-group">Commercial</div>
      <Item href="/platform/plans" icon="tag" active={pathname.startsWith('/platform/plans')}>
        Plans &amp; pricing
      </Item>
      <Item href="/platform/subscriptions" icon="calendar" active={pathname.startsWith('/platform/subscriptions')}>
        Subscriptions
      </Item>
      <Item href="/platform/invoices" icon="file" active={pathname.startsWith('/platform/invoices')}>
        Invoices
      </Item>
      <div className="px-2 pb-1 pt-4 text-115 font-medium text-platform-group">Operations</div>
      <Item href="/platform/support" icon="help" active={pathname.startsWith('/platform/support')}>
        Support sessions
      </Item>
      <Item href="/platform/audit" icon="history" active={pathname.startsWith('/platform/audit')}>
        Platform audit
      </Item>
      <Item href="/platform/team" icon="person" active={pathname.startsWith('/platform/team')}>
        Team &amp; access
      </Item>
      <div className="mt-auto">
        <Menu
          placement="top"
          dark
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full items-center gap-2.5 rounded-8 p-2 text-left hover:bg-platform-hover">
              <span className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-full bg-accent-wash text-105 font-semibold text-accent">{me?.user.initials}</span>
              <span className="flex flex-col leading-tight">
                <span className="text-13 text-white">{me?.user.name}</span>
                <span className="text-115 text-platform-muted">{me?.user.title}</span>
              </span>
            </button>
          )}
        >
          {(close) => (
            <>
              {me?.personaSwitcher && <PersonaMenu close={close} dark />}
              <MenuLabel dark>{me?.user.email}</MenuLabel>
              <MenuItem dark icon="logout" onClick={() => void signOut()}>
                Sign out
              </MenuItem>
            </>
          )}
        </Menu>
      </div>
    </aside>
  );
}

/** Dark platform shell for the Super Admin console. */
export function PlatformShell({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  // Signed out in another tab: this one closes too (or goes to the sign-in page).
  useSignedOutGuard({ checkOnShow: false });
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState(false);
  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    if (me && me.kind !== 'platform') router.replace(me.user.kind === 'STUDENT' ? '/me' : '/home');
  }, [me, router]);

  if (isLoading || !me || me.kind !== 'platform') {
    return (
      <div className="flex min-h-[var(--app-h)] bg-platform p-2 pl-0">
        <div className="w-[232px] shrink-0 max-[900px]:hidden" />
        <main className="flex-1 rounded-12 bg-white p-8">
          <SkeletonLines rows={6} />
        </main>
      </div>
    );
  }
  // A team member added with a temporary password chooses their own first, as Team & access promises (the API
  // refuses everything else until then).
  if (me.mustChangePassword) return <ChoosePassword me={me} />;
  return (
    <CommandHost platform>
      <div className="flex min-h-[var(--app-h)] bg-platform p-2 pl-0 max-[900px]:flex-col max-[900px]:p-0">
        <div className="sticky top-2 h-[calc(var(--app-h)-16px)] max-[900px]:hidden">
          <Sidebar />
        </div>
        <div className="hidden h-12 items-center gap-2 px-3 text-white max-[900px]:flex">
          <button type="button" aria-label="Open navigation" onClick={() => setMobileNav(true)} className="inline-flex h-8 w-8 items-center justify-center rounded-7 hover:bg-platform-hover">
            <Icon name="density" />
          </button>
          <b className="font-semibold">Kalvi</b>
          <span className="text-12 text-platform-muted">Platform console</span>
        </div>
        {mobileNav && (
          <div className="fixed inset-0 z-[55] hidden max-[900px]:block">
            <div className="absolute inset-0 bg-black/40" onClick={() => setMobileNav(false)} aria-hidden="true" />
            <div className="absolute inset-y-0 left-0 bg-platform py-2">
              <Sidebar />
            </div>
          </div>
        )}
        <main id="main" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-12 bg-white max-[900px]:rounded-none">
          {children}
        </main>
      </div>
    </CommandHost>
  );
}
