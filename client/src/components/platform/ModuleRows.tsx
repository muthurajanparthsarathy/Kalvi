'use client';

/**
 * The modules of a plan or a new college, one a row: on / off, how it's priced and its price — and, once on, its
 * features, each ticked on or off (an off feature disappears for everyone in the college). Platform → Plans & pricing
 * and onboarding Step 2 both use it.
 */
import { useState } from 'react';
import { Input, ModuleGlyph, Select, Toggle } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { MODEL_LABEL, type Feature, type PricingModel } from '@/lib/platform';

export type ModuleRow = { key: string; on: boolean; pricingModel: PricingModel; unitPrice: number; disabled: string[] };
export type CatalogModule = { key: string; name: string; description: string; color: string; icon: string; built: boolean; features: Feature[] };

export function ModuleRows({ catalog, value, onChange, quantity }: { catalog: CatalogModule[]; value: ModuleRow[]; onChange: (v: ModuleRow[]) => void; quantity?: (m: ModuleRow) => number }) {
  const [open, setOpen] = useState<string | null>(null);
  const set = (key: string, p: Partial<ModuleRow>) => onChange(value.map((x) => (x.key === key ? { ...x, ...p } : x)));
  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-[22px_minmax(0,1fr)_150px_104px_40px] items-center gap-3.5 border-b border-hairline py-2 max-[900px]:grid-cols-[22px_minmax(0,1fr)_40px]">
        <span />
        <span className="lbl">Module · features</span>
        <span className="lbl max-[900px]:hidden">Pricing model</span>
        <span className="lbl text-right max-[900px]:hidden">Price</span>
        <span />
      </div>
      {catalog.map((cm) => {
        const m = value.find((x) => x.key === cm.key);
        if (!m) return null;
        const onCount = cm.features.length - m.disabled.length;
        const expanded = open === cm.key && m.on;
        return (
          <div key={cm.key} className="border-b border-shell last:border-b-0">
            <div className="grid grid-cols-[22px_minmax(0,1fr)_150px_104px_40px] items-center gap-3.5 py-3 max-[900px]:grid-cols-[22px_minmax(0,1fr)_40px]">
              <ModuleGlyph color={cm.color} icon={cm.icon} size={22} />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <b className={cx('font-medium', !m.on && 'text-ink-3')}>{cm.name}</b>
                  {!cm.built && <span className="rounded-full bg-shell px-1.5 text-11 text-ink-3">{m.on ? 'Coming soon — not billed' : 'Coming soon'}</span>}
                </span>
                <span className="truncate text-125 text-ink-3">{cm.description}</span>
                {m.on && cm.features.length > 0 && <FeaturesToggle total={cm.features.length} on={onCount} open={expanded} onClick={() => setOpen(expanded ? null : cm.key)} />}
              </div>
              <Select aria-label={`${cm.name} pricing model`} disabled={!m.on} value={m.pricingModel} onChange={(e) => set(cm.key, { pricingModel: e.target.value as PricingModel })} className="max-[900px]:hidden [&_select]:h-[30px] [&_select]:text-125">
                {(Object.keys(MODEL_LABEL) as PricingModel[]).map((k) => (
                  <option key={k} value={k}>
                    {MODEL_LABEL[k]}
                  </option>
                ))}
              </Select>
              <span className="flex flex-col items-end gap-0.5 max-[900px]:hidden">
                <Input
                  aria-label={`${cm.name} price`}
                  mono
                  disabled={!m.on}
                  inputMode="numeric"
                  value={`₹${m.unitPrice.toLocaleString('en-IN')}`}
                  onChange={(e) => set(cm.key, { unitPrice: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 })}
                  className="h-[30px] text-right text-125"
                />
                {m.on && quantity && m.pricingModel !== 'FLAT' && <span className="num text-11 text-ink-4">× {fmt.int(quantity(m))}</span>}
              </span>
              {/* A "coming soon" module can't be added (one already in a plan may be taken out). */}
              <Toggle checked={m.on} disabled={!cm.built && !m.on} onChange={(on) => set(cm.key, { on })} label={`Include ${cm.name}`} />
            </div>
            {expanded && <FeatureChecklist features={cm.features} disabled={m.disabled} onChange={(disabled) => set(cm.key, { disabled })} className="ml-[36px]" />}
          </div>
        );
      })}
    </div>
  );
}

/** Under a switched-on module: "All 8 features" / "6 of 8 features" — opens its feature checklist. */
export function FeaturesToggle({ total, on, open, onClick }: { total: number; on: number; open: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-0.5 inline-flex w-fit items-center gap-1 text-12 font-medium text-link hover:underline" aria-expanded={open}>
      <Icon name="chevDown" size={12} className={cx('transition-transform', !open && '-rotate-90')} />
      {on === total ? `All ${total} features` : `${on} of ${total} features`}
    </button>
  );
}

/** A module's features, each ticked on or off — an off feature disappears for everyone in the college. */
export function FeatureChecklist({ features, disabled, onChange, className }: { features: Feature[]; disabled: string[]; onChange: (disabled: string[]) => void; className?: string }) {
  return (
    <div className={cx('mb-3 flex flex-col gap-2 rounded-10 border border-hairline bg-subtle/60 p-3', className)}>
      <span className="flex items-center gap-2 text-12 text-ink-3">
        Untick a feature to switch it off for the whole college.
        <button type="button" className="ml-auto font-medium text-link hover:underline" onClick={() => onChange(disabled.length ? [] : features.map((f) => f.key))}>
          {disabled.length ? 'Tick all' : 'Untick all'}
        </button>
      </span>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-1.5">
        {features.map((f) => {
          const on = !disabled.includes(f.key);
          return (
            <li key={f.key}>
              <label className={cx('flex cursor-pointer items-start gap-2 rounded-8 border px-2.5 py-2 text-12 transition-colors', on ? 'border-hairline bg-white' : 'border-transparent bg-transparent text-ink-4')} title={f.hint}>
                <input
                  type="checkbox"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--color-accent)]"
                  checked={on}
                  onChange={() => onChange(on ? [...disabled, f.key] : disabled.filter((x) => x !== f.key))}
                />
                <span className="flex min-w-0 flex-col">
                  <span className={cx('font-medium', on ? 'text-ink' : 'text-ink-4 line-through')}>{f.label}</span>
                  {f.hint && <span className="line-clamp-2 text-11 text-ink-4">{f.hint}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
