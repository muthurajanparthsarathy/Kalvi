'use client';

/**
 * The permissions a person — or everyone in a bulk upload — gets from their role(s), with changes on top: the same
 * table as Roles & access (every module that's on, its quick access and View · Create · Edit · Delete · Approve ·
 * Export ticks). A module the role doesn't switch on starts Off and can be turned on; anything that differs from the
 * role is marked. Stored as extra (grant) and taken-away (revoke) permissions.
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { SearchInput, SkeletonLines } from '@/components/ui';
import { PermissionsTable } from '@/components/settings/PermissionsTable';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { thingsList, useHallVocab } from '@/lib/hall';
import { Icon } from '@/lib/icons';
import { type Action, type Catalog, type Level } from '@/lib/roles';
import { PlacesField, type Place } from '@/components/structure/Places';
import tableStyles from '@/components/settings/RoleForm.module.css';

export type Overrides = { grant: string[]; revoke: string[] };

type RoleDetail = { id: string; key: string; name: string; scope?: string; grants: Record<string, Record<string, string[]>>; categories?: string[] };
const SCOPE_RANK: Record<string, number> = { OWN: 0, SECTION: 1, DEPARTMENT: 2, DEGREE: 3, COLLEGE: 4 };

export function PermissionPicker({
  roleIds,
  value,
  onChange,
  editable,
  who = 'this person',
  defaultOpen = false,
  alwaysOpen = false,
  places,
  onPlaces,
  hallThings,
  onHallThings,
  modulesOf,
  moduleOn,
  onModule,
}: {
  roleIds: string[];
  /** The person's role (Associate Professor, Hall Admin …): only its modules show, as Roles & access sets them — the others are off for them. */
  modulesOf?: string[];
  /** Whether a module is on for the person (switched off ones grant nothing) — and switching it, from its toggle or a level. */
  moduleOn?: (moduleKey: string) => boolean;
  onModule?: (moduleKey: string, on: boolean) => void;
  value: Overrides;
  onChange: (v: Overrides) => void;
  editable: boolean;
  /** Whom a change is for — "this person", "everyone in this upload". */
  who?: string;
  /** Show the whole table straight away (otherwise one summary line with "Show all permissions"). */
  defaultOpen?: boolean;
  /** Always the whole table (modules start collapsed — open one, or Expand all) and no Show / Hide link (the Permissions step of adding someone). */
  alwaysOpen?: boolean;
  /** A person's Academic structure places (Where) — shown under Institution → Academic structure. Left out for bulk uploads. */
  places?: Place[];
  onPlaces?: (v: Place[]) => void;
  /** Hall tasks this person can do — shown under Hall booking → Hall tasks. Left out for bulk uploads / non-hall admins. */
  hallThings?: string[];
  onHallThings?: (v: string[]) => void;
}) {
  const [shown, setShown] = useState(alwaysOpen || defaultOpen || !!places?.length);
  const [q, setQ] = useState('');
  // A person with places: Institution opens straight away, so their Academic structure → Where shows.
  const [open, setOpen] = useState<Record<string, boolean>>(() => (places?.length ? { core: true } : ({} as Record<string, boolean>)));
  // Their places arrive with the person (after the form opens): open the table at Institution then.
  const hasPlaces = !!places?.length;
  useEffect(() => {
    if (!hasPlaces) return;
    setShown(true);
    setOpen((o) => ({ ...o, core: true }));
  }, [hasPlaces]);
  const catalog = useQuery({ queryKey: ['roles', 'catalog'], queryFn: () => api.get<Catalog>('/roles/catalog') });
  const roles = useQueries({ queries: roleIds.map((id) => ({ queryKey: ['roles', 'one', id], queryFn: () => api.get<RoleDetail>(`/roles/${id}`) })) });
  const cat = catalog.data;
  const loaded = !!cat && roles.every((r) => r.data);
  const roleData = roles.map((r) => r.data).filter((r): r is RoleDetail => !!r);
  const isAdmin = roleData.some((r) => r.key === 'college_admin');
  const roleNames = roleData.map((r) => r.name).join(' + ') || 'the role';
  // Their widest data scope — where Academic structure reaches when no places are set.
  const roleScope = roleData.reduce<string | null>((best, r) => (r.scope && (!best || SCOPE_RANK[r.scope]! > SCOPE_RANK[best]!) ? r.scope : best), null);

  const key = (m: string, res: string, a: string) => `${m}.${res}.${a}`;
  const base = new Set<string>();
  for (const r of roleData) for (const [m, res] of Object.entries(r.grants)) for (const [k, acts] of Object.entries(res)) for (const a of acts) base.add(key(m, k, a));
  const grant = new Set(value.grant);
  const revoke = new Set(value.revoke);
  // The picked role's modules, as set in Roles & access — the default role that comes with it adds no others — plus any
  // module this person was given something extra in.
  const pickedRoles = modulesOf?.length ? roleData.filter((r) => modulesOf.includes(r.id)) : [];
  const pickedModules =
    pickedRoles.length && !pickedRoles.some((r) => r.key === 'college_admin')
      ? new Set([
          ...pickedRoles.flatMap((r) => Object.entries(r.grants).filter(([, res]) => Object.values(res).some((a) => a.length > 0)).map(([m]) => m)),
          ...pickedRoles.flatMap((r) => r.categories ?? []),
          ...value.grant.map((k) => k.split('.')[0]!),
        ])
      : null;
  // A picked role shows only its own modules — Institution core too, only when the role has it.
  const live = (cat?.modules ?? []).filter((m) => m.enabled && m.resources.length && (!pickedModules || pickedModules.has(m.key)));
  const has = (m: string, res: string, a: Action) => {
    if (moduleOn && !moduleOn(m)) return false;
    const k = key(m, res, a);
    return (base.has(k) && !revoke.has(k)) || grant.has(k);
  };
  const inRole = (m: string, res: string, a: Action) => base.has(key(m, res, a));
  const keysOf = (mKey: string) => live.find((m) => m.key === mKey)?.resources.flatMap((res) => res.actions.map((a) => key(mKey, res.key, a))) ?? [];

  // Every change is kept as extra / taken-away permissions against the role.
  const setKeys = (keys: string[], on: (k: string) => boolean) => {
    if (!editable || isAdmin) return;
    const touched = new Set(keys);
    onChange({
      grant: [...value.grant.filter((k) => !touched.has(k)), ...keys.filter((k) => on(k) && !base.has(k))],
      revoke: [...value.revoke.filter((k) => !touched.has(k)), ...keys.filter((k) => !on(k) && base.has(k))],
    });
  };
  const toggle = (m: string, res: string, a: Action) => {
    const now = has(m, res, a);
    // Ticking something in a module that's off for them switches it on (its role permissions come back with it).
    if (!now && onModule && moduleOn && !moduleOn(m)) {
      onModule(m, true);
      setKeys([key(m, res, a)], () => true);
      return;
    }
    setKeys([key(m, res, a)], () => !now);
  };
  const setLevel = (mKey: string, level: Level) => {
    // Turning a module on (or picking a level) switches it on for the person; None switches it off.
    if (onModule && moduleOn && moduleOn(mKey) !== (level !== 'NONE')) onModule(mKey, level !== 'NONE');
    const acts = cat?.levels.find((l) => l.key === level)?.actions ?? [];
    setKeys(keysOf(mKey), (k) => acts.includes(k.split('.').pop() as Action));
  };
  const levelOf = (mKey: string): Level | null => {
    const m = live.find((x) => x.key === mKey);
    if (!m || !cat) return null;
    for (const l of cat.levels.filter((x) => x.key !== 'MANAGE')) if (m.resources.every((res) => res.actions.every((a) => has(mKey, res.key, a) === l.actions.includes(a)))) return l.key;
    return null;
  };

  const total = live.reduce((n, m) => n + m.resources.reduce((k, res) => k + res.actions.length, 0), 0);
  const granted = live.reduce((n, m) => n + m.resources.reduce((k, res) => k + res.actions.filter((a) => has(m.key, res.key, a)).length, 0), 0);
  const modulesOn = live.filter((m) => m.resources.some((res) => res.actions.some((a) => has(m.key, res.key, a))));
  const changes = value.grant.length + value.revoke.length;
  const allOpen = live.length > 0 && live.every((m) => open[m.key]);

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* One line: what they get, what's changed, and the way into the full table. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-13">
        <Icon name="lock" size={14} className="shrink-0 text-ink-4" />
        {!loaded ? (
          <span className="text-ink-3">Loading permissions…</span>
        ) : isAdmin ? (
          <span className="text-ink-2">
            <b className="font-medium text-ink">{roleNames}</b> has full access to everything — it can’t be narrowed for {who}.
          </span>
        ) : (
          <span className="min-w-0 text-ink-2">
            <b className="num font-semibold text-ink">{fmt.int(granted)}</b> of {fmt.int(total)} permissions in{' '}
            <b className="font-medium text-ink">{modulesOn.length ? modulesOn.map((m) => m.name).join(', ') : 'no module'}</b> · from {roleNames}
            {value.grant.length > 0 && <span className="text-accent-ink"> · {value.grant.length} extra</span>}
            {value.revoke.length > 0 && <span className="text-danger"> · {value.revoke.length} taken away</span>}
            {!!places?.length && <span className="text-accent-ink"> · only in {places.length === 1 ? '1 place' : `${places.length} places`}</span>}
          </span>
        )}
        {loaded && !isAdmin && (
          <span className="ml-auto flex items-center gap-3">
            {editable && changes > 0 && (
              <button type="button" onClick={() => onChange({ grant: [], revoke: [] })} className="text-125 font-medium text-ink-3 hover:text-ink hover:underline hover:underline-offset-2">
                Reset to role
              </button>
            )}
            {!alwaysOpen && (
            <button
              type="button"
              onClick={() => setShown((v) => !v)}
              aria-expanded={shown}
              className="inline-flex items-center gap-1 text-125 font-medium text-link underline-offset-2 hover:underline"
            >
              {shown ? 'Hide permissions' : editable ? 'Show all permissions' : 'View permissions'}
              <Icon name="chevDown" size={13} className={cx('transition-transform', shown && 'rotate-180')} />
            </button>
            )}
          </span>
        )}
      </div>

      {shown &&
        !isAdmin &&
        (!loaded ? (
          <SkeletonLines rows={4} />
        ) : (
          <div className="flex min-w-0 animate-up flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <SearchInput value={q} onChange={setQ} label="Search permissions" placeholder={`Search ${fmt.int(total)} permissions`} className="h-[30px] w-[240px] max-[640px]:w-full" />
              <span className="text-12 text-ink-4">{editable ? `Open a module to tick what ${who} can do — an Off module can be turned on` : 'What their role lets them do'}</span>
              <button
                type="button"
                className="ml-auto text-125 font-medium text-link hover:underline hover:underline-offset-2"
                onClick={() => setOpen(Object.fromEntries(live.map((m) => [m.key, !allOpen])))}
              >
                {allOpen ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
            <PermissionsTable
              cat={cat!}
              modules={live}
              q={q}
              open={open}
              setOpen={setOpen}
              editable={editable}
              marks
              has={has}
              inTemplate={inRole}
              levelOf={levelOf}
              setLevel={setLevel}
              toggle={toggle}
              flash={null}
              roleName={roleNames}
              forWho={who}
              offText={(name) => `Off — ${roleNames} doesn’t give ${name}; turn it on to give it to ${who}`}
              below={(m, res) => {
                if (places && onPlaces && m === 'core' && res === 'structure') return <PlacesField value={places} onChange={onPlaces} editable={editable} roleScope={roleScope} />;
                if (hallThings && onHallThings && m === 'hall' && res === 'duties') return <HallTasksField value={hallThings} onChange={onHallThings} editable={editable} />;
                return null;
              }}
            />
            <div className={tableStyles.legend}>
              <span>
                <span className={tableStyles.legendDot} aria-hidden="true" />
                Changed from {roleNames}
              </span>
              {changes > 0 && (
                <span>
                  {[value.grant.length && `${value.grant.length} extra`, value.revoke.length && `${value.revoke.length} taken away`].filter(Boolean).join(' · ')} — for {who}
                </span>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}

/**
 * The hall tasks a person can do (In-charge, Cleaning, AC …) — shown under Hall booking → Hall tasks in the permissions
 * table. It's a capability (what the hall team picker pre-fills), not a permission, so it stands apart from the ticks above.
 */
function HallTasksField({ value, onChange, editable }: { value: string[]; onChange: (v: string[]) => void; editable: boolean }) {
  useHallVocab();
  const things = thingsList({ active: true });
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1.5">
        {things.map((t) => {
          const on = value.includes(t.value);
          return (
            <button
              key={t.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={!editable}
              title={t.when}
              onClick={() => onChange(on ? value.filter((x) => x !== t.value) : [...value, t.value])}
              className={cx(
                'inline-flex h-8 items-center gap-2 rounded-8 border px-2.5 text-12 transition-colors disabled:opacity-60',
                on ? 'border-accent bg-accent-row font-medium text-accent-ink' : 'border-control bg-white text-ink-2 hover:border-control-hover',
              )}
            >
              <span
                className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-accent bg-accent text-white' : 'border-check bg-white')}
                aria-hidden="true"
              >
                {on && <Icon name="check" size={11} strokeWidth={3} />}
              </span>
              <Icon d={t.icon} size={13} />
              {t.label}
            </button>
          );
        })}
      </div>
      <span className="text-12 text-ink-3">What this person can do on a hall’s team — pre-fills the picker when you assign them to a hall. Independent of the permissions above.</span>
    </div>
  );
}
