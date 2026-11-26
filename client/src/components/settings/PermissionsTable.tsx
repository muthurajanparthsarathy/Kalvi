'use client';

/**
 * The permissions table of Roles & access, shared: a row per module (switch, access level, what it reaches) that opens
 * to Quick access (View only · Contribute · Manage) and its permissions with View · Create · Edit · Delete · Approve ·
 * Export ticks. Used by the role form, and for one person or a whole bulk upload (their role's permissions plus changes).
 */
import { Checkbox, ModuleGlyph, Segmented, Toggle } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ACTION_LABEL, type Action, type Catalog, type Level, LEVEL_HINT, LEVEL_LABEL } from '@/lib/roles';
import type { ReactNode } from 'react';
import styles from './RoleForm.module.css';

/** The quick access choices on each module row — View only, Contribute, and Manage = everything in the module (the server's FULL set). */
export const QUICK_LEVELS: Array<'VIEW' | 'CONTRIBUTE' | 'FULL'> = ['VIEW', 'CONTRIBUTE', 'FULL'];

export function PermissionsTable({
  cat,
  modules,
  q,
  open,
  setOpen,
  editable,
  marks,
  has,
  inTemplate,
  levelOf,
  setLevel,
  toggle,
  flash,
  roleName,
  forWho = 'this role',
  offText,
  below,
}: {
  cat: Catalog;
  modules: Catalog['modules'];
  q: string;
  open: Record<string, boolean>;
  setOpen: (f: (o: Record<string, boolean>) => Record<string, boolean>) => void;
  editable: boolean;
  marks: boolean;
  has: (m: string, res: string, a: Action) => boolean;
  inTemplate: (m: string, res: string, a: Action) => boolean;
  levelOf: (m: string) => Level | null;
  setLevel: (m: string, l: Level) => void;
  toggle: (m: string, res: string, a: Action) => void;
  flash: string | null;
  roleName: string;
  /** Whom the module switches are for — "this role", "everyone in this upload". */
  forWho?: string;
  /** The line under a module that's off. */
  offText?: (moduleName: string) => string;
  /** Extra content under one permission row (e.g. a person's Academic structure → Where). */
  below?: (moduleKey: string, resourceKey: string) => ReactNode;
}) {
  const needle = q.trim().toLowerCase();
  const visible = modules.filter((m) => !needle || m.resources.some((res) => `${m.name} ${res.label} ${res.hint}`.toLowerCase().includes(needle)));
  return (
    <div className={styles.scroll} role="region" aria-label="Permissions" tabIndex={0}>
      <table className={styles.table}>
        <caption className="sr-only">Permissions of {roleName}, by module</caption>
        <colgroup>
          <col />
          {cat.actions.map((a) => (
            <col key={a} className={styles.actionCol} />
          ))}
        </colgroup>
        <tbody>
          {!visible.length && (
            <tr>
              <td colSpan={cat.actions.length + 1} className={styles.noMatch}>
                No permission matches “{q.trim()}”.
              </td>
            </tr>
          )}
          {visible.flatMap((m) => {
            const level = levelOf(m.key);
            const rows = m.resources.filter((res) => !needle || `${m.name} ${res.label} ${res.hint}`.toLowerCase().includes(needle));
            const granted = m.resources.reduce((n, res) => n + res.actions.filter((a) => has(m.key, res.key, a)).length, 0);
            const total = m.resources.reduce((n, res) => n + res.actions.length, 0);
            const on = granted > 0;
            const changed = marks && m.resources.some((res) => res.actions.some((a) => has(m.key, res.key, a) !== inTemplate(m.key, res.key, a)));
            const expanded = !!needle || !!open[m.key];
            const flip = () => setOpen((o) => ({ ...o, [m.key]: !expanded }));
            return [
              // The whole row opens and closes the module; the switch turns it on or off.
              <tr
                key={m.key}
                id={`mod-${m.key}`}
                className={cx(styles.moduleRow, !on && styles.moduleOff, expanded && styles.moduleOpen, flash === `mod-${m.key}` && styles.flashRow)}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, [role="switch"], [role="radio"], input, select, a')) return;
                  flip();
                }}
              >
                <td colSpan={cat.actions.length + 1}>
                  <div className={styles.moduleCell}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-label={`${expanded ? 'Hide' : 'Show'} ${m.name} permissions`}
                      className={cx(styles.chevron, expanded && styles.chevronOpen)}
                      onClick={flip}
                    >
                      <Icon name="chevDown" size={14} />
                    </button>
                    <ModuleGlyph color={m.color} icon={m.icon} size={20} className={on ? undefined : 'opacity-50'} />
                    <span className={styles.moduleText}>
                      <span className={styles.moduleName}>
                        {m.name}
                        {on && <span className={cx(styles.levelTag, !level && styles.levelTagCustom)}>{level ? LEVEL_LABEL[level] : 'Custom'}</span>}
                        {changed && <span className={styles.changedTag}>Changed</span>}
                      </span>
                      <span className={styles.moduleSub}>
                        {on
                          ? `${granted} of ${total} permissions · ${m.resources
                              .filter((res) => res.actions.some((a) => has(m.key, res.key, a)))
                              .map((x) => x.label)
                              .join(' · ')}`
                          : (offText?.(m.name) ?? `No access — ${m.name} doesn’t show for people with this role`)}
                      </span>
                    </span>
                    <span className={styles.moduleControls}>
                      <span className={cx(styles.onWord, on && styles.onWordOn)}>{on ? 'On' : 'Off'}</span>
                      <Toggle
                        checked={on}
                        disabled={!editable}
                        label={`${m.name} for ${forWho}`}
                        onChange={(v) => {
                          setLevel(m.key, v ? 'VIEW' : 'NONE');
                          setOpen((o) => ({ ...o, [m.key]: v }));
                        }}
                      />
                    </span>
                  </div>
                </td>
              </tr>,
              ...(expanded
                ? [
                    // Inside the module: its quick access first …
                    <tr key={`${m.key}.quick`} className={styles.quickRow}>
                      <td colSpan={cat.actions.length + 1}>
                        {on ? (
                          <span className={styles.quick} title={QUICK_LEVELS.map((l) => `${LEVEL_LABEL[l]}: ${LEVEL_HINT[l].toLowerCase()}`).join('\n')}>
                            <span className={styles.quickLabel}>Quick access</span>
                            <Segmented
                              size="sm"
                              label={`${m.name} quick access`}
                              value={QUICK_LEVELS.find((l) => l === level) ?? null}
                              disabled={!editable}
                              onChange={(l) => setLevel(m.key, l)}
                              options={QUICK_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))}
                              className={styles.levels}
                            />
                            <span className={styles.quickHint}>or tick each permission below</span>
                          </span>
                        ) : (
                          <span className={styles.quickOff}>Turn {m.name} on first, then choose its access here.</span>
                        )}
                      </td>
                    </tr>,
                    // … then its own Permission · View · Create · … headings.
                    <tr key={`${m.key}.head`} className={styles.subHead}>
                      <th scope="col">Permission</th>
                      {cat.actions.map((a) => (
                        <th key={a} scope="col">
                          {ACTION_LABEL[a]}
                        </th>
                      ))}
                    </tr>,
                    ...rows.flatMap((res) => [
                      <tr key={`${m.key}.${res.key}`} className={cx(styles.resRow, !on && styles.resRowOff)}>
                        <td>
                          <span className={cx(styles.resCell, res.parent && styles.resChild)}>
                            <span className={styles.resLabel}>{res.label}</span>
                            <span className={styles.resHint}>{res.hint}</span>
                          </span>
                        </td>
                        {cat.actions.map((a) => {
                          if (!res.actions.includes(a)) {
                            return (
                              <td key={a} className={styles.actionCell}>
                                <span className={styles.na} aria-label="Not applicable">
                                  —
                                </span>
                              </td>
                            );
                          }
                          const ticked = has(m.key, res.key, a);
                          const diff = marks && ticked !== inTemplate(m.key, res.key, a);
                          return (
                            <td key={a} className={styles.actionCell}>
                              <span className={styles.check}>
                                <Checkbox
                                  checked={ticked}
                                  disabled={!editable || !on}
                                  label={`${res.label} — ${ACTION_LABEL[a]}${diff ? ' (changed from its defaults)' : ''}`}
                                  onChange={() => toggle(m.key, res.key, a)}
                                />
                                {diff && <span className={styles.changed} aria-hidden="true" />}
                              </span>
                            </td>
                          );
                        })}
                      </tr>,
                      ...(below?.(m.key, res.key)
                        ? [
                            <tr key={`${m.key}.${res.key}.below`}>
                              <td colSpan={cat.actions.length + 1} className="px-4 pb-3 pt-0.5">
                                {below(m.key, res.key)}
                              </td>
                            </tr>,
                          ]
                        : []),
                    ]),
                  ]
                : []),
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
