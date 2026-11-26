'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Menu, MenuItem, ModuleGlyph, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { CollegeDetail, Feature } from '@/lib/platform';

type RowStatus = 'enabled' | 'trial' | 'requested' | 'off';
type Request = CollegeDetail['requests'][number];

/** One module Kalvi offers, as it stands for this college. */
type Row = {
  key: string;
  name: string;
  description: string;
  built: boolean;
  color: string;
  icon: string;
  price: string;
  features: Array<Feature & { on: boolean }>;
  status: RowStatus;
  trial: string | null;
  request?: Request;
  /** For a module still to add: what the rest of this term costs. */
  prorated?: number | null;
};

const STATUS: Record<RowStatus, { label: string; className: string }> = {
  enabled: { label: 'Enabled', className: 'bg-accent-wash text-accent-ink' },
  trial: { label: 'Trial', className: 'bg-warn-wash text-warn-text' },
  requested: { label: 'Requested', className: 'border border-warn/40 bg-white text-warn-ink' },
  off: { label: 'Not enabled', className: 'bg-shell text-ink-3' },
};

/** Feature names shown before "+N". */
const SHOWN = 3;
const chip = 'inline-flex h-6 items-center rounded-full border px-2 text-12';

/**
 * A college's Modules tab: its totals, then every module Kalvi offers — on the subscription (enabled or on trial),
 * requested by the college, or not enabled — with its features, price, status and what can be done with it (⋯).
 */
export function ModulesTab({
  c,
  onEdit,
  onApprove,
  approving,
  onDecline,
}: {
  c: CollegeDetail;
  /** Open the Edit window on Modules — on one module's features when a key is given. */
  onEdit: (moduleKey?: string) => void;
  onApprove: (itemId: string) => void;
  approving: boolean;
  onDecline: (r: { itemId: string; name: string }) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const short = c.shortName || c.name;
  const canEdit = !!c.pricing && c.canAddModules;

  const rows: Row[] = [
    ...c.moduleItems.map((m): Row => ({ key: m.key, name: m.name, description: m.description, built: m.built, color: m.color, icon: m.icon, price: m.price, features: m.features, status: m.trial ? 'trial' : 'enabled', trial: m.trial })),
    ...c.requests.map((r): Row => ({ key: r.key, name: r.name, description: r.description, built: r.built, color: r.color, icon: r.icon, price: r.price, features: r.features, status: 'requested', trial: null, request: r })),
    ...c.addable.map((m): Row => ({ key: m.key, name: m.name, description: m.description, built: m.built, color: m.color, icon: m.icon, price: m.price, features: m.features ?? [], status: 'off', trial: null, prorated: m.prorated })),
  ];

  const featuresOn = c.moduleItems.reduce((a, m) => a + m.features.filter((f) => f.on).length, 0);
  const tiles: Array<{ icon: IconName; label: string; value: string }> = [
    { icon: 'circleCheck', label: 'Modules enabled', value: `${c.moduleItems.length} / ${rows.length}` },
    { icon: 'layers', label: 'Enabled features', value: fmt.int(featuresOn) },
    { icon: 'person', label: 'Module admins', value: fmt.int(c.moduleAdmins) },
  ];

  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await work();
      toast({ message: done, tone: 'success' });
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['platform'] });
    }
  };
  const turnOff = async (r: Row) => {
    if (!(await confirm({ title: `Turn off ${r.name}?`, body: `${r.name} turns off for everyone at ${short} right away. The data is kept and comes back if it's turned on again. No refund is calculated.`, action: 'Turn off' }))) return;
    await run(r.key, () => api.del(`/platform/colleges/${c.id}/modules/${r.key}`), `${r.name} turned off`);
  };
  const turnOn = async (r: Row) => {
    const cost = r.prorated != null ? `${fmt.inr(r.prorated)} this term (${r.price}).` : `${r.price}.`;
    if (!(await confirm({ title: `Turn on ${r.name}?`, body: `${cost} It starts off for everyone but College Admin until access is given in Roles & access.`, action: 'Turn on', tone: 'primary' }))) return;
    await run(r.key, () => api.post(`/platform/colleges/${c.id}/modules`, { moduleKey: r.key }), `${r.name} turned on`);
  };
  const approve = async (r: Row) => {
    const req = r.request;
    if (!req) return;
    if (!(await confirm({ title: `Approve ${r.name}?`, body: `Requested by ${req.by} · ${req.calc} · prorated from ${req.from} · ${fmt.inr(req.amount)}.`, action: 'Approve & enable', tone: 'primary' }))) return;
    onApprove(req.id);
  };

  return (
    <section aria-label="Modules" className="flex flex-col gap-4">
      <div role="group" aria-label="Module totals" className="grid grid-cols-3 overflow-hidden rounded-12 border border-card bg-white max-[700px]:grid-cols-1">
        {tiles.map((t, i) => (
          <div key={t.label} className={cx('flex min-w-0 items-center gap-3 px-4 py-3', i > 0 && 'border-l border-line-soft max-[700px]:border-l-0 max-[700px]:border-t')}>
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-10 bg-subtle text-ink-3" aria-hidden>
              <Icon name={t.icon} size={18} />
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-12 text-ink-3">{t.label}</span>
              <b className="num text-20 font-semibold leading-none text-ink">{t.value}</b>
            </span>
          </div>
        ))}
      </div>

      {/* No overflow clip on wide screens, so a row's ⋯ menu can open past the table's edge. */}
      <div className="rounded-12 border border-card bg-white max-[900px]:overflow-x-auto">
        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-13">
          <thead>
            <tr className="text-12 text-ink-3 [&>th]:h-10 [&>th]:border-b [&>th]:border-card [&>th]:bg-subtle [&>th]:font-medium">
              <th scope="col" className="w-[34%] rounded-tl-[11px] px-4">
                Module
              </th>
              <th scope="col" className="px-3">
                Features
              </th>
              <th scope="col" className="w-[160px] px-3">
                Pricing
              </th>
              <th scope="col" className="w-[130px] px-3">
                Status
              </th>
              <th scope="col" className="w-[84px] rounded-tr-[11px] px-4 text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.status}-${r.key}`} className="[&>td]:border-b [&>td]:border-line-soft [&>td]:py-3 [&>td]:align-middle last:[&>td]:border-b-0">
                <td className="px-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <ModuleGlyph color={r.color} icon={r.icon} size={28} />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <b className="truncate font-semibold text-ink">{r.name}</b>
                        {!r.built && <span className="shrink-0 rounded-full bg-shell px-1.5 text-11 text-ink-3">Coming soon</span>}
                      </span>
                      {r.description && <span className="truncate text-12 text-ink-3">{r.description}</span>}
                    </div>
                  </div>
                </td>
                <td className="px-3">
                  <Features r={r} />
                </td>
                <td className="px-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="num text-ink">{r.price}</span>
                    {r.trial && <span className="text-12 text-ink-3">Trial to {fmt.day(r.trial)}</span>}
                  </div>
                </td>
                <td className="px-3">
                  <span className={cx('inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-12 font-medium', STATUS[r.status].className)}>{STATUS[r.status].label}</span>
                </td>
                <td className="px-4 text-right">
                  <div className="inline-flex">
                    <Menu
                      align="right"
                      trigger={({ toggle }) => (
                        <Button size="icon" aria-label={`Actions for ${r.name}`} loading={busy === r.key || (r.status === 'requested' && approving)} onClick={toggle}>
                          <Icon name="dots" size={14} />
                        </Button>
                      )}
                    >
                      {(close) => (
                        <>
                          {(r.status === 'enabled' || r.status === 'trial') && (
                            <>
                              <MenuItem
                                icon="edit"
                                disabled={!canEdit}
                                onClick={() => {
                                  close();
                                  onEdit(r.key);
                                }}
                              >
                                Edit features
                              </MenuItem>
                              <MenuItem
                                icon="x"
                                danger
                                disabled={!c.canAddModules}
                                onClick={() => {
                                  close();
                                  void turnOff(r);
                                }}
                              >
                                Turn off
                              </MenuItem>
                            </>
                          )}
                          {r.status === 'off' && (
                            <MenuItem
                              icon="plus"
                              // A "coming soon" module can't be switched on (or billed) yet.
                              disabled={!c.canAddModules || !r.built}
                              onClick={() => {
                                close();
                                void turnOn(r);
                              }}
                            >
                              Turn on
                            </MenuItem>
                          )}
                          {r.status === 'requested' && r.request && (
                            <>
                              <MenuItem
                                icon="check"
                                disabled={!r.built}
                                onClick={() => {
                                  close();
                                  void approve(r);
                                }}
                              >
                                Approve &amp; enable
                              </MenuItem>
                              <MenuItem
                                icon="x"
                                danger
                                onClick={() => {
                                  close();
                                  onDecline({ itemId: r.request!.id, name: r.name });
                                }}
                              >
                                Decline
                              </MenuItem>
                            </>
                          )}
                        </>
                      )}
                    </Menu>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * "10 features" (or "8 of 10 features" when some are switched off), the first few names and "+N"; "+N" opens
 * every feature, the switched-off ones struck through.
 */
function Features({ r }: { r: Row }) {
  const [all, setAll] = useState(false);
  const total = r.features.length;
  if (!total) return <span className="text-ink-4">—</span>;
  // Only a module the college has can have features switched off for it.
  const has = r.status === 'enabled' || r.status === 'trial';
  const onCount = r.features.filter((f) => f.on).length;
  const label = has && onCount < total ? `${onCount} of ${total} features` : `${total} ${total === 1 ? 'feature' : 'features'}`;
  // Folded: the first few that are on. Open: every feature.
  const folded = r.features.filter((f) => f.on || !has).slice(0, SHOWN);
  const hidden = total - folded.length;
  const list = all ? r.features : folded;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-ink-2">
        <Icon name="layers" size={14} className="text-ink-4" />
        {label}
      </span>
      <ul className="flex flex-wrap gap-1.5" aria-label={`${r.name} features`}>
        {list.map((f) => {
          const off = has && !f.on;
          return (
            <li key={f.key} title={off ? 'Switched off for this college' : undefined} className={cx(chip, off ? 'border-line-soft bg-subtle text-ink-4 line-through' : 'border-line bg-white text-ink-2')}>
              {f.label}
            </li>
          );
        })}
        {hidden > 0 && (
          <li>
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={cx(chip, 'border-line bg-white font-medium text-ink-3 hover:border-card hover:text-ink')}>
              {all ? 'Show less' : `+${hidden}`}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}
