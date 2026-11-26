'use client';

import { useState } from 'react';
import { FilterField, FilterOption, Menu, MenuItem, MultiSelect, Popover } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

export type CollegeFilters = {
  stages: string[];
  modules: string[];
  kind: string;
  setup: string;
  renewal: string;
  usersMin: string;
  usersMax: string;
  acvMin: string;
  acvMax: string;
  owner: string;
  year: string;
};

export const NO_FILTERS: CollegeFilters = { stages: [], modules: [], kind: '', setup: '', renewal: '', usersMin: '', usersMax: '', acvMin: '', acvMax: '', owner: '', year: '' };

/** A dropdown option: its value, its label, and (optionally) a count shown at its right. */
export type Opt = readonly [value: string, label: string, count?: number];
export const STAGE_OPTS: Opt[] = [
  ['DRAFT', 'Draft'],
  ['ONBOARDING', 'Onboarding'],
  ['LIVE', 'Live'],
  ['SUSPENDED', 'Suspended'],
];
/** "Onboarding" on screen is these stages in the database. */
const ONBOARDING_STAGES = ['INVITED', 'INVITE_EXPIRED', 'SETTING_UP', 'READY'];
const KIND_OPTS: Opt[] = [
  ['', 'All'],
  ['AUTONOMOUS', 'Autonomous'],
  ['AFFILIATED', 'Affiliated'],
  ['UNIVERSITY', 'University'],
  ['NONE', 'Not configured'],
];
const SETUP_OPTS: Opt[] = [
  ['', 'Any progress'],
  ['none', 'Not started (0/8)'],
  ['progress', 'In progress (1–6/8)'],
  ['ready', 'Ready to go live (7/8)'],
  ['done', 'Completed (8/8)'],
];
const RENEWAL_OPTS: Opt[] = [
  ['', 'Any renewal date'],
  ['30', 'Next 30 days'],
  ['60', 'Next 60 days'],
  ['90', 'Next 90 days'],
  ['expired', 'Expired'],
  ['none', 'Not scheduled'],
];

/** Stages a tab can't contain — shown disabled in the filter. */
export function stagesOutside(view: string): string[] {
  if (view === 'live' || view === 'renewing') return STAGE_OPTS.map(([k]) => k).filter((k) => k !== 'LIVE');
  if (view === 'onboarding') return ['LIVE', 'SUSPENDED'];
  return [];
}

const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? String(Math.max(0, Math.round(Number(v)))) : undefined);

/** Applied filters → API query params (comma lists for multi-selects). */
export function filterParams(f: CollegeFilters, view: string) {
  const off = stagesOutside(view);
  const stages = f.stages.filter((s) => !off.includes(s));
  const dbStages = stages.flatMap((st) => (st === 'ONBOARDING' ? ONBOARDING_STAGES : [st]));
  return {
    stage: dbStages.length ? dbStages.join(',') : undefined,
    module: f.modules.length ? f.modules.join(',') : undefined,
    kind: f.kind || undefined,
    setup: f.setup || undefined,
    renewal: f.renewal || undefined,
    usersMin: num(f.usersMin),
    usersMax: num(f.usersMax),
    acvMin: num(f.acvMin),
    acvMax: num(f.acvMax),
    owner: f.owner || undefined,
    year: f.year || undefined,
  };
}

export function filterCount(f: CollegeFilters) {
  return [f.stages.length, f.modules.length, f.kind, f.setup, f.renewal, f.usersMin || f.usersMax, f.acvMin || f.acvMax, f.owner, f.year].filter(Boolean).length;
}

function RangeInputs({ label: name, min, max, onMin, onMax, prefix }: { label: string; min: string; max: string; onMin: (v: string) => void; onMax: (v: string) => void; prefix?: string }) {
  const box = 'h-8 w-full rounded-7 border border-control bg-white px-2 text-13 outline-none focus:border-ink';
  return (
    <div className="col-span-2 flex items-center gap-2 px-1 py-1">
      <input type="number" min={0} inputMode="numeric" value={min} onChange={(e) => onMin(e.target.value)} placeholder={prefix ? `${prefix} Min` : 'Min'} aria-label={`${name} minimum`} className={box} />
      <span className="text-ink-4">–</span>
      <input type="number" min={0} inputMode="numeric" value={max} onChange={(e) => onMax(e.target.value)} placeholder={prefix ? `${prefix} Max` : 'Max'} aria-label={`${name} maximum`} className={box} />
    </div>
  );
}

export const SORTS = [
  { key: 'activity', dir: 'desc', label: 'Last activity — newest first' },
  { key: 'activity', dir: 'asc', label: 'Last activity — oldest first' },
  { key: 'name', dir: 'asc', label: 'College name — A to Z' },
  { key: 'name', dir: 'desc', label: 'College name — Z to A' },
  { key: 'students', dir: 'desc', label: 'Licensed users — highest first' },
  { key: 'students', dir: 'asc', label: 'Licensed users — lowest first' },
  { key: 'acv', dir: 'desc', label: 'Annual value — highest first' },
  { key: 'acv', dir: 'asc', label: 'Annual value — lowest first' },
  { key: 'renewal', dir: 'asc', label: 'Renewal — earliest first' },
  { key: 'setup', dir: 'desc', label: 'Setup progress — highest first' },
  { key: 'setup', dir: 'asc', label: 'Setup progress — lowest first' },
] as const;

const SHORT: Record<string, string> = { activity: 'Last activity', name: 'College name', students: 'Licensed users', acv: 'Annual value', renewal: 'Renewal', setup: 'Setup progress', inStage: 'In stage' };

export function SortMenu({ value, onChange }: { value: { key: string; dir: 'asc' | 'desc' }; onChange: (v: { key: string; dir: 'asc' | 'desc' }) => void }) {
  return (
    <Menu
      align="right"
      className="w-[280px]"
      trigger={({ open, toggle: t }) => (
        <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={t} className="inline-flex h-10 items-center gap-1.5 rounded-8 border border-control bg-white px-3 text-13 font-medium text-ink-2 hover:bg-hover">
          <Icon name="chevUpDown" size={14} />
          Sort by: <span className="text-ink">{SHORT[value.key] ?? value.key}</span>
          <Icon name="chevDown" size={13} />
        </button>
      )}
    >
      {(close) =>
        SORTS.map((s) => {
          const on = s.key === value.key && s.dir === value.dir;
          return (
            <MenuItem
              key={`${s.key}-${s.dir}`}
              icon={on ? 'check' : undefined}
              onClick={() => {
                onChange({ key: s.key, dir: s.dir });
                close();
              }}
            >
              <span className={on ? 'font-medium' : undefined}>{s.label}</span>
            </MenuItem>
          );
        })
      }
    </Menu>
  );
}

const optLabel = (opts: readonly Opt[], v: string) => opts.find(([k]) => k === v)?.[1] ?? v;

/**
 * One-pick dropdown that looks exactly like MultiSelect: "Institution: Autonomous", or the "all" label. `fill` stretches
 * it to share the row; `matchField` opens its list as wide as the field (at least 200px) instead of 240px.
 */
export function SingleSelect({
  label,
  name = label,
  options,
  value,
  onChange,
  wide = true,
  compact = false,
  fill = false,
  matchField = false,
}: {
  label: string;
  name?: string;
  options: readonly Opt[];
  value: string;
  onChange: (v: string) => void;
  wide?: boolean;
  compact?: boolean;
  fill?: boolean;
  matchField?: boolean;
}) {
  const all = options.find(([k]) => k === '')?.[1] ?? `Any ${label.toLowerCase()}`;
  const active = !!value;
  return (
    <Popover
      label={label}
      role="listbox"
      width={matchField ? undefined : 240}
      trigger={({ open, toggle: flip, ref }) => (
        <FilterField
          buttonRef={ref}
          open={open}
          active={active}
          text={active ? `${name}: ${optLabel(options, value)}` : name}
          label={`${label}: ${active ? optLabel(options, value) : all}`}
          size="lg"
          onClick={flip}
          className={fill ? 'w-auto! min-w-[120px] flex-1' : cx('shrink-0', compact ? 'w-auto!' : wide ? 'w-[150px]!' : 'w-[110px]!')}
        />
      )}
    >
      {(close) => (
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {options.map(([k, l, n]) => (
            <FilterOption
              key={k || 'all'}
              label={l}
              count={n}
              on={value === k}
              onClick={() => {
                onChange(k);
                close();
              }}
            />
          ))}
        </div>
      )}
    </Popover>
  );
}

/** The "More filters" button: licensed users and annual value ranges, account owner. */
function MoreFilters({ value, onApply, owners, compact = false }: { value: CollegeFilters; onApply: (f: CollegeFilters) => void; owners: string[]; compact?: boolean }) {
  const [draft, setDraft] = useState(value);
  const n = [value.usersMin || value.usersMax, value.acvMin || value.acvMax, value.owner].filter(Boolean).length;
  const set = (p: Partial<CollegeFilters>) => setDraft((d) => ({ ...d, ...p }));
  return (
    <Popover
      label="More filters"
      width={320}
      trigger={({ open, toggle: t, ref }) => (
        <FilterField
          buttonRef={ref}
          open={open}
          active={n > 0}
          icon="filter"
          text={n ? `More · ${n}` : 'More'}
          label="More filters"
          size="lg"
          className={cx('shrink-0', compact ? 'w-auto!' : 'w-[110px]!')}
          onClick={() => {
            if (!open) setDraft(value);
            t();
          }}
        />
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className="flex flex-col gap-3 p-3">
            <div>
              <div className="px-1 pb-1 text-12 font-medium text-ink-3">Licensed users</div>
              <RangeInputs label="Licensed users" min={draft.usersMin} max={draft.usersMax} onMin={(v) => set({ usersMin: v })} onMax={(v) => set({ usersMax: v })} />
            </div>
            <div>
              <div className="px-1 pb-1 text-12 font-medium text-ink-3">Annual value</div>
              <RangeInputs label="Annual value" prefix="₹" min={draft.acvMin} max={draft.acvMax} onMin={(v) => set({ acvMin: v })} onMax={(v) => set({ acvMax: v })} />
            </div>
            <label className="flex flex-col gap-1 px-1">
              <span className="text-12 font-medium text-ink-3">Account owner</span>
              <select value={draft.owner} onChange={(e) => set({ owner: e.target.value })} className="h-9 rounded-7 border border-control bg-white px-2 text-13">
                <option value="">Anyone</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2 border-t border-line bg-subtle px-3 py-2.5">
            <button type="button" onClick={() => set({ usersMin: '', usersMax: '', acvMin: '', acvMax: '', owner: '' })} className="h-8 rounded-7 px-2.5 text-13 font-medium text-ink-2 hover:bg-white hover:text-ink">
              Reset
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => {
                onApply({ ...value, usersMin: draft.usersMin, usersMax: draft.usersMax, acvMin: draft.acvMin, acvMax: draft.acvMax, owner: draft.owner });
                close();
              }}
              className="h-8 rounded-7 bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}

/** The toolbar's filters as dropdowns: each shows its pick in the field and opens its own list. */
export function FilterBar({ value, onChange, view, modules, owners, years, compact = false, renewal = true, more = true, fill = false }: { value: CollegeFilters; onChange: (f: CollegeFilters) => void; view: string; modules: { key: string; name: string }[]; owners: string[]; years: string[]; compact?: boolean; renewal?: boolean; more?: boolean; fill?: boolean }) {
  const off = stagesOutside(view);
  const set = (p: Partial<CollegeFilters>) => onChange({ ...value, ...p });
  return (
    <>
      <SingleSelect label="Created Year" name="Year" wide={false} compact={compact} fill={fill} options={[['', 'All years'] as const, ...years.map((y) => [y, y] as const)]} value={value.year} onChange={(v) => set({ year: v })} />
      <SingleSelect label="Institution" compact={compact} fill={fill} options={KIND_OPTS.map(([k, l]) => [k, k ? l : 'All institutions'] as const)} value={value.kind} onChange={(v) => set({ kind: v })} />
      <MultiSelect
        label="Stage"
        allLabel="Stage"
        prefix="Stage"
        size="lg"
        commitOnDone
        panelWidth={240}
        className={fill ? 'w-auto! min-w-[130px] flex-1' : cx('shrink-0', compact ? 'w-auto!' : 'w-[140px]!')}
        options={STAGE_OPTS.filter(([k]) => !off.includes(k)).map(([k, l]) => ({ value: k, label: l }))}
        value={value.stages.filter((st) => !off.includes(st))}
        onChange={(v) => set({ stages: v })}
      />
      <MultiSelect
        label="Modules"
        allLabel="Modules"
        prefix="Module"
        size="lg"
        commitOnDone
        panelWidth={240}
        className={fill ? 'w-auto! min-w-[130px] flex-1' : cx('shrink-0', compact ? 'w-auto!' : 'w-[140px]!')}
        options={modules.map((m) => ({ value: m.key, label: m.name }))}
        value={value.modules}
        onChange={(v) => set({ modules: v })}
      />
      {renewal && <SingleSelect label="Renewal" compact={compact} options={RENEWAL_OPTS} value={value.renewal} onChange={(v) => set({ renewal: v })} />}
      {more && <MoreFilters value={value} onApply={onChange} owners={owners} compact={compact} />}
      {filterCount(value) > 0 && (
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="h-9 rounded-7 px-2 text-13 font-medium text-ink-3 hover:bg-shell hover:text-ink">
          Clear all
        </button>
      )}
    </>
  );
}

export type ColumnChoice = { key: string; label: string; always?: boolean };
const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every((k) => b.includes(k));

/**
 * Columns, like LMS Client Management's: tick which columns show. Always-on ones are greyed; once the choice differs
 * from the default the button shows how many are on, and Reset to default appears. Used by the list and the report.
 */
export function ColumnsMenu({ choices, shown, defaults, onChange }: { choices: ColumnChoice[]; shown: string[]; defaults: string[]; onChange: (keys: string[]) => void }) {
  const changed = !sameKeys(shown, defaults);
  const count = choices.filter((c) => shown.includes(c.key)).length;
  const toggle = (key: string) => onChange(shown.includes(key) ? shown.filter((k) => k !== key) : [...shown, key]);
  return (
    <Popover
      label="Columns"
      width={240}
      trigger={({ open, toggle: flip, ref }) => (
        <FilterField buttonRef={ref} open={open} active={changed} icon="columns" text={changed ? `Columns · ${count}` : 'Columns'} label="Show or hide table columns" size="lg" onClick={flip} className="w-auto! shrink-0" />
      )}
    >
      {() => (
        <div className="flex max-h-[inherit] min-h-0 flex-col">
          <div className="px-3 pb-1 pt-2.5 text-11 font-semibold uppercase tracking-wide text-ink-4">Visible columns</div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1" role="group" aria-label="Visible columns">
            {choices.map((c) => (
              <FilterOption key={c.key} role="checkbox" label={c.label} on={c.always || shown.includes(c.key)} off={c.always} title={c.always ? 'Always shown' : undefined} onClick={() => !c.always && toggle(c.key)} />
            ))}
          </div>
          {changed && (
            <div className="border-t border-line p-1">
              <button type="button" onClick={() => onChange(defaults)} className="flex h-8 w-full items-center gap-2 rounded-7 px-2 text-13 font-medium text-ink-2 hover:bg-shell hover:text-ink">
                <Icon name="history" size={13} />
                Reset to default
              </button>
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}
