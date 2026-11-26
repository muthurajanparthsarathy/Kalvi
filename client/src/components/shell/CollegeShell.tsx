'use client';

import { ChoosePassword } from './ChoosePassword';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { CollegeMark, Menu, MenuItem, MenuLabel, ModuleGlyph, Popover, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe, useSignOut, type Me } from '@/lib/session';
import { useSignedOutGuard } from '@/lib/signedOut';
import { CommandHost, useCommandMenu } from './CommandHost';
import { PersonaMenu } from './PersonaMenu';
import { LiveNotices } from './LiveNotices';
import { PlacementInterestPopup } from '@/components/placement/student';
import { ACADEMIC_PAGES } from '@/lib/features';

/** Sidebar labels in Title Case — every word starts with a capital ("Halls & settings" → "Halls & Settings"). */
const titleCase = (v: string) => v.replace(/(^|[\s/(-])(\p{Ll})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

function SetupRing({ done, total }: { done: number; total: number }) {
  const c = 2 * Math.PI * 6;
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="#DEDCD7" strokeWidth="2" fill="none" />
      <circle cx="8" cy="8" r="6" stroke="#1D5D52" strokeWidth="2" fill="none" strokeDasharray={`${(done / total) * c} ${c}`} transform="rotate(-90 8 8)" />
    </svg>
  );
}

function NavItem({ href, active, children, count, indent, className }: { href: string; active: boolean; children: ReactNode; count?: ReactNode; indent?: boolean; className?: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex h-[30px] items-center gap-[9px] rounded-7 border px-2 text-135 transition-colors',
        indent && 'pl-3',
        active ? 'border-card bg-white font-medium text-ink shadow-[0_1px_1px_rgba(23,24,27,.04)]' : 'border-transparent text-ink-2 hover:bg-navhover hover:text-ink',
        className,
      )}
    >
      {children}
      {count != null && <span className="num ml-auto text-115 font-normal text-ink-3">{count}</span>}
    </Link>
  );
}

/** What the navigation lists for this person — shared by the full sidebar and the collapsed icon rail. */
function useNav(me: Me) {
  const pathname = usePathname();
  const can = (p: string) => me.permissions.includes(p);
  const isStudent = me.user.kind === 'STUDENT';
  const unread = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api.get<{ unread: number }>('/notifications', { unread: true, take: 1 }), staleTime: 60_000 });
  const is = (href: string) => (href === '/home' || href === '/me' ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  // A module's item is on only when no sibling matches the page more closely — `/hall` (Book a hall) isn't on at /hall/reports.
  const isItem = (items: Array<{ href: string }>, href: string) => is(href) && !items.some((o) => o.href.length > href.length && is(o.href));
  const institution = [
    // Academic structure, Semesters and Regulations: shown while lib/features says so.
    ...(ACADEMIC_PAGES
      ? [
          { label: 'Academic structure', href: '/structure', perm: 'core.structure.view' },
          { label: 'Semesters', href: '/semesters', perm: 'core.structure.view' },
          { label: 'Regulations', href: '/regulations', perm: 'core.regulations.view' },
        ]
      : []),
    { label: 'Academic calendar', href: '/calendar', perm: 'core.calendar.view' },
    { label: 'People', href: '/people', perm: 'core.people.view' },
    { label: 'Notifications', href: '/notifications', perm: 'core.settings.edit' },
  ].filter((i) => can(i.perm) && !isStudent);
  // Institution → Settings: a group that opens like a module.
  const settings = [
    { label: 'Roles & access', href: '/roles', perm: 'core.roles.view' },
    { label: 'Dynamic fields', href: '/fields', perm: 'core.settings.edit' },
    { label: 'Report settings', href: '/settings/reports', perm: 'core.settings.edit' },
  ].filter((i) => can(i.perm) && !isStudent);
  const settingsActive = settings.some((i) => is(i.href));
  // Logs sit on their own, under Inbox. Students never have them.
  const canLogs = can('core.audit.view') && !isStudent;
  return { pathname, isStudent, unread, is, isItem, institution, settings, settingsActive, canLogs };
}

/** The person menu at the foot of the sidebar (and the rail): persona switcher, email, profile, sign out. */
function PersonMenu({ me, compact }: { me: Me; compact?: boolean }) {
  const signOut = useSignOut();
  const isStudent = me.user.kind === 'STUDENT';
  return (
    <Menu
      placement="top"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          title={compact ? `${me.user.name} · ${me.user.title}` : undefined}
          aria-label={compact ? me.user.name : undefined}
          className={cx('flex items-center gap-2.5 rounded-8 p-2 text-left hover:bg-navhover', compact ? 'justify-center' : 'w-full')}
        >
          <span className="inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-accent-soft text-105 font-semibold text-accent">{me.user.initials}</span>
          {!compact && (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-13 font-medium">{me.user.name}</span>
              <span className="truncate text-115 text-ink-3">{me.user.title}</span>
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          {me.personaSwitcher && <PersonaMenu close={close} />}
          <MenuLabel>{me.user.email}</MenuLabel>
          {isStudent && (
            <Link href="/me/profile" onClick={close} className="flex h-8 items-center gap-2.5 rounded-7 px-2.5 text-13 hover:bg-shell">
              <Icon name="user" size={14} />
              Profile
            </Link>
          )}
          <MenuItem icon="logout" onClick={() => void signOut()}>
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

/** Opens / closes the sidebar (desktop). */
function SidebarToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? 'Open the sidebar' : 'Close the sidebar';
  return (
    <button type="button" onClick={onToggle} title={label} aria-label={label} aria-expanded={!collapsed} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-7 text-ink-3 hover:bg-navhover hover:text-ink">
      <Icon name="sidebar" size={16} />
    </button>
  );
}

function Sidebar({ me, onNavigate, onCollapse }: { me: Me; onNavigate?: () => void; onCollapse?: () => void }) {
  const cmd = useCommandMenu();
  const { pathname, isStudent, unread, is, isItem, institution, settings, settingsActive, canLogs } = useNav(me);
  const c = me.college!;
  // Module groups expand/collapse; the module you're in starts open. Choices are remembered per browser.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  useEffect(() => {
    try {
      setOpenGroups(JSON.parse(localStorage.getItem('kalvi.nav.groups') ?? '{}') as Record<string, boolean>);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const toggleGroup = (key: string, now: boolean) =>
    setOpenGroups((g) => {
      const next = { ...g, [key]: !now };
      try {
        localStorage.setItem('kalvi.nav.groups', JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  return (
    <aside className="flex h-full w-[232px] shrink-0 flex-col gap-px px-3 py-1.5 pl-3 pr-2.5" aria-label="Primary">
      <div className="flex items-center gap-0.5">
      <div className="min-w-0 flex-1">
      <Menu
        trigger={({ toggle }) => (
          <button type="button" onClick={toggle} className="flex w-full items-center gap-2.5 rounded-8 p-2 text-left hover:bg-navhover">
            <CollegeMark initials={c.initials} color={c.brandColor} />
            <span className="flex min-w-0 flex-col leading-tight">
              <b className="truncate font-semibold">{c.shortName}</b>
              <span className="truncate text-115 text-ink-3">
                {c.type} · AY {c.academicYear}
              </span>
            </span>
            <Icon name="chevUpDown" size={14} className="ml-auto text-ink-4" />
          </button>
        )}
      >
        {() => (
          <div className="flex flex-col gap-0.5 p-1.5 text-13">
            <b className="font-semibold">{c.name}</b>
            <span className="mono text-115 text-ink-3">
              {c.code} · {c.slug}.kalvi.app
            </span>
          </div>
        )}
      </Menu>
      </div>
      {onCollapse && <SidebarToggle collapsed={false} onToggle={onCollapse} />}
      </div>
      <button type="button" onClick={cmd.open} className="mb-2.5 mt-1.5 flex h-8 w-full cursor-pointer items-center gap-2 rounded-8 border border-control bg-field px-2.5 text-13 text-ink-3 hover:border-control-hover">
        <Icon name="search" size={14} />
        Search or jump to
        <kbd className="kbd ml-auto">⌘K</kbd>
      </button>

      <nav aria-label="Main" className="no-scrollbar -mx-1 flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain px-1">
      <NavItem href={isStudent ? '/me' : '/home'} active={is(isStudent ? '/me' : '/home')}>
        <Icon name="home" />
        Home
      </NavItem>
      <NavItem href="/inbox" active={is('/inbox')} count={unread.data?.unread || undefined}>
        <Icon name="inbox" />
        Inbox
      </NavItem>
      {/* Logs: everything done across the modules this person works in — right under Inbox, not buried in Settings. */}
      {canLogs && (
        <NavItem href="/audit" active={is('/audit')}>
          <Icon name="history" />
          Logs
        </NavItem>
      )}
      {me.isCollegeAdmin && me.setup && (
        <NavItem href="/setup" active={is('/setup')} count={`${me.setup.done} of ${me.setup.total}`}>
          <SetupRing done={me.setup.done} total={me.setup.total} />
          Setup
        </NavItem>
      )}

      {institution.length + settings.length > 0 && (
        <>
          <div className="px-2 pb-1 pt-4 text-115 font-medium text-group">Institution</div>
          {institution.map((i) => (
            <NavItem key={i.href} href={i.href} active={is(i.href)} indent>
              {titleCase(i.label)}
            </NavItem>
          ))}
          {settings.length > 0 && (() => {
            const expanded = openGroups.settings ?? settingsActive;
            return (
              <div>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggleGroup('settings', expanded)}
                  className={cx(
                    'flex h-[30px] w-full shrink-0 items-center gap-[9px] rounded-7 border border-transparent px-2 pl-3 text-left text-135 transition-colors hover:bg-navhover hover:text-ink',
                    settingsActive ? 'font-medium text-ink' : 'text-ink-2',
                  )}
                >
                  <span className="truncate">Settings</span>
                  <Icon name="chevDown" size={14} className={cx('ml-auto text-ink-4 transition-transform duration-150', expanded ? 'rotate-0' : '-rotate-90')} />
                </button>
                {expanded && (
                  <div className="mb-1 ml-[17px] mt-0.5 flex flex-col border-l border-[#DEDCD7] pl-2.5 text-13 text-[#5B5F66]">
                    {settings.map((it) => {
                      const on = is(it.href);
                      return (
                        <Link key={it.href} href={it.href} aria-current={on ? 'page' : undefined} onClick={onNavigate} className={cx('flex h-7 items-center rounded-6 px-2 hover:text-ink', on && 'font-medium text-ink')}>
                          {titleCase(it.label)}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {me.modules.length > 0 && <div className="px-2 pb-1 pt-4 text-115 font-medium text-group">Modules</div>}
      {me.modules.map((m) => {
        const active = m.items.some((it) => is(it.href)) || is(m.href);
        const expanded = openGroups[m.key] ?? active;
        return (
          <div key={m.key}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => toggleGroup(m.key, expanded)}
              className={cx(
                'flex h-[30px] w-full shrink-0 items-center gap-[9px] rounded-7 border border-transparent px-2 text-left text-135 transition-colors hover:bg-navhover hover:text-ink',
                active ? 'font-medium text-ink' : 'text-ink-2',
              )}
            >
              <ModuleGlyph color={m.color} icon={m.icon} />
              <span className="truncate">{titleCase(m.name)}</span>
              <Icon name="chevDown" size={14} className={cx('ml-auto text-ink-4 transition-transform duration-150', expanded ? 'rotate-0' : '-rotate-90')} />
            </button>
            {expanded && (
              <div className="mb-1 ml-[17px] mt-0.5 flex flex-col border-l border-[#DEDCD7] pl-2.5 text-13 text-[#5B5F66]">
                {m.items.map((it) => {
                  const on = it.href === m.href ? pathname === it.href : isItem(m.items, it.href);
                  return (
                    <Link key={it.href} href={it.href} aria-current={on ? 'page' : undefined} onClick={onNavigate} className={cx('flex h-7 items-center rounded-6 px-2 hover:text-ink', on && 'font-medium text-ink')}>
                      {titleCase(it.label)}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {me.isCollegeAdmin && me.moreModules > 0 && (
        <Link href="/setup#modules" className="flex h-[30px] items-center rounded-7 pl-3 text-125 text-ink-4 hover:bg-navhover hover:text-ink">
          {me.moreModules} More Available
        </Link>
      )}
      </nav>

      <div className="shrink-0 pt-1">
        <PersonMenu me={me} />
      </div>
    </aside>
  );
}

/**
 * The sidebar closed: an icon rail. Home, Inbox, Setup and search stay one click away; Institution (with Settings) and
 * each module open a small menu of their pages. Hover an icon for its name.
 */
function Rail({ me, onExpand }: { me: Me; onExpand: () => void }) {
  const cmd = useCommandMenu();
  const { pathname, isStudent, unread, is, isItem, institution, settings, settingsActive, canLogs } = useNav(me);
  const c = me.college!;
  const tile = (active: boolean) =>
    cx(
      'relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-8 border transition-colors',
      active ? 'border-card bg-white text-ink shadow-[0_1px_1px_rgba(23,24,27,.04)]' : 'border-transparent text-ink-2 hover:bg-navhover hover:text-ink',
    );
  const link = (href: string, on: boolean, label: string, close: () => void) => (
    <Link key={href} href={href} onClick={close} aria-current={on ? 'page' : undefined} className={cx('flex h-8 items-center rounded-7 px-2.5 text-13 hover:bg-shell', on ? 'font-medium text-ink' : 'text-ink-2')}>
      {titleCase(label)}
    </Link>
  );
  const group = (key: string, title: string, active: boolean, glyph: ReactNode, body: (close: () => void) => ReactNode) => (
    <Popover
      key={key}
      label={titleCase(title)}
      side="right"
      width={232}
      trigger={({ toggle, ref, open }) => (
        <button ref={ref} type="button" onClick={toggle} title={titleCase(title)} aria-label={titleCase(title)} aria-expanded={open} className={tile(active || open)}>
          {glyph}
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col p-1">
          <div className="px-2.5 pb-1 pt-1.5 text-115 font-semibold text-group">{titleCase(title)}</div>
          {body(close)}
        </div>
      )}
    </Popover>
  );
  const instActive = institution.some((i) => is(i.href)) || settingsActive;
  const home = isStudent ? '/me' : '/home';
  return (
    <aside className="flex h-full w-[56px] shrink-0 flex-col items-center gap-1 py-1.5" aria-label="Primary">
      <Menu
        trigger={({ toggle }) => (
          <button type="button" onClick={toggle} title={c.name} aria-label={c.name} className="rounded-8 p-1.5 hover:bg-navhover">
            <CollegeMark initials={c.initials} color={c.brandColor} />
          </button>
        )}
      >
        {() => (
          <div className="flex flex-col gap-0.5 p-1.5 text-13">
            <b className="font-semibold">{c.name}</b>
            <span className="mono text-115 text-ink-3">
              {c.code} · {c.slug}.kalvi.app
            </span>
          </div>
        )}
      </Menu>
      <SidebarToggle collapsed onToggle={onExpand} />
      <button type="button" onClick={cmd.open} title="Search or jump to (⌘K)" aria-label="Search or jump to" className={tile(false)}>
        <Icon name="search" size={16} />
      </button>
      <nav aria-label="Main" className="no-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto overscroll-contain pt-1">
        <Link href={home} title="Home" aria-label="Home" aria-current={is(home) ? 'page' : undefined} className={tile(is(home))}>
          <Icon name="home" size={16} />
        </Link>
        <Link href="/inbox" title={unread.data?.unread ? `Inbox · ${unread.data.unread} unread` : 'Inbox'} aria-label="Inbox" aria-current={is('/inbox') ? 'page' : undefined} className={tile(is('/inbox'))}>
          <Icon name="inbox" size={16} />
          {!!unread.data?.unread && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-shell" aria-hidden="true" />}
        </Link>
        {canLogs && (
          <Link href="/audit" title="Logs" aria-label="Logs" aria-current={is('/audit') ? 'page' : undefined} className={tile(is('/audit'))}>
            <Icon name="history" size={16} />
          </Link>
        )}
        {me.isCollegeAdmin && me.setup && (
          <Link href="/setup" title={`Setup · ${me.setup.done} of ${me.setup.total}`} aria-label="Setup" aria-current={is('/setup') ? 'page' : undefined} className={tile(is('/setup'))}>
            <SetupRing done={me.setup.done} total={me.setup.total} />
          </Link>
        )}
        {institution.length + settings.length > 0 && (
          <>
            <span className="my-1 h-px w-6 bg-line" aria-hidden="true" />
            {group('institution', 'Institution', instActive, <Icon name="building" size={16} />, (close) => (
              <>
                {institution.map((i) => link(i.href, is(i.href), i.label, close))}
                {settings.length > 0 && (
                  <>
                    <div className="px-2.5 pb-1 pt-2 text-115 font-semibold text-group">Settings</div>
                    {settings.map((i) => link(i.href, is(i.href), i.label, close))}
                  </>
                )}
              </>
            ))}
          </>
        )}
        {me.modules.length > 0 && <span className="my-1 h-px w-6 bg-line" aria-hidden="true" />}
        {me.modules.map((m) =>
          group(m.key, m.name, m.items.some((it) => is(it.href)) || is(m.href), <ModuleGlyph color={m.color} icon={m.icon} />, (close) =>
            m.items.map((it) => link(it.href, it.href === m.href ? pathname === it.href : isItem(m.items, it.href), it.label, close)),
          ),
        )}
      </nav>
      <div className="shrink-0 pt-1">
        <PersonMenu me={me} compact />
      </div>
    </aside>
  );
}

/** Light college shell: text-only Institution nav, colour-glyph Modules nav, white sheet. */
export function CollegeShell({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  // Signed out in another tab: this one closes too (or goes to the sign-in page).
  useSignedOutGuard({ checkOnShow: false });
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState(false);
  // Desktop sidebar open or closed to its icon rail — remembered per browser.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem('kalvi.nav.collapsed') === '1');
    } catch {
      /* storage unavailable */
    }
  }, []);
  const setNav = (closed: boolean) => {
    setCollapsed(closed);
    try {
      localStorage.setItem('kalvi.nav.collapsed', closed ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  };
  // Inside a course (/lms/courses/<id>… or /lms/my/<id>…) the course is the whole workspace: no sidebar, rail or
  // search, and the sheet runs edge to edge — the course has its own outline, and its Back / breadcrumb lead out.
  const courseFocus = /^\/lms\/(courses|my)\/[^/]+/.test(pathname ?? '');

  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    if (me?.kind === 'platform') router.replace('/platform');
  }, [me, router]);

  if (isLoading || !me || me.kind !== 'college') {
    return (
      <div className="flex min-h-[var(--app-h)] p-2 pl-0">
        <div className="w-[232px] shrink-0 p-4 max-[900px]:hidden">
          <SkeletonLines rows={8} />
        </div>
        <main className="flex-1 rounded-12 border border-card bg-white p-8">
          <SkeletonLines rows={6} />
        </main>
      </div>
    );
  }

  // First sign-in with a temporary password: choose their own before anything else.
  if (me.mustChangePassword) return <ChoosePassword me={me} />;

  return (
    <CommandHost>
      <a href="#main" className="sr-only-focusable fixed left-2 top-2 z-[90] rounded-7 bg-ink px-3 py-2 text-13 text-white">
        Skip to content
      </a>
      <div className={cx('flex min-h-[var(--app-h)] max-[900px]:flex-col max-[900px]:p-0', courseFocus ? 'bg-white' : 'p-2 pl-0')}>
        {!courseFocus && (
          <div className="sticky top-2 h-[calc(var(--app-h)-16px)] max-[900px]:hidden">
            {collapsed ? <Rail me={me} onExpand={() => setNav(false)} /> : <Sidebar me={me} onCollapse={() => setNav(true)} />}
          </div>
        )}
        {/* Mobile top bar */}
        <div className={cx('hidden h-12 items-center gap-2 border-b border-line bg-shell px-3', !courseFocus && 'max-[900px]:flex')}>
          <button type="button" aria-label="Open navigation" onClick={() => setMobileNav(true)} className="inline-flex h-8 w-8 items-center justify-center rounded-7 hover:bg-navhover">
            <Icon name="density" />
          </button>
          <CollegeMark initials={me.college!.initials} color={me.college!.brandColor} size={24} />
          <b className="truncate text-13 font-semibold">{me.college!.shortName}</b>
        </div>
        {mobileNav && (
          <div className="fixed inset-0 z-[55] hidden max-[900px]:block">
            <div className="absolute inset-0 bg-[rgba(23,24,27,.28)]" onClick={() => setMobileNav(false)} aria-hidden="true" />
            <div className="absolute inset-y-0 left-0 overflow-y-auto bg-shell py-2 shadow-drawer">
              <Sidebar me={me} onNavigate={() => setMobileNav(false)} />
            </div>
          </div>
        )}
        <main id="main" className={cx('flex min-w-0 flex-1 flex-col overflow-hidden bg-white', !courseFocus && 'rounded-12 border border-card shadow-sheet max-[900px]:rounded-none max-[900px]:border-0')}>
          {children}
        </main>
      </div>
      <PlacementInterestPopup />
      {/* New notices arrive live: a toast, and the inbox refreshes. */}
      <LiveNotices />
    </CommandHost>
  );
}
