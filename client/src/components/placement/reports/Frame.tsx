'use client';

/**
 * What every Reports tab is made of: labelled filter rows that fill the width, a foot with Reset · Preview ·
 * Generate report (Update report once filters change), the prompt before the first Generate, and a grouped table —
 * a group's own cells merge down its lines — paged by group. Heads with a `sortKey` get up/down sort arrows when the
 * table is given `sort` + `onSort` (the report sorts its own rows, so the printout follows the screen).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Select } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { SortButton, SortPair, type TableSort } from '@/components/placement/drives/workspace/shared';
import styles from './reports.module.css';

export function FilterRows({ rows }: { rows: Array<{ label: string; content: ReactNode }> }) {
  return (
    <div className={styles.rows}>
      {rows.map((r) => (
        <div key={r.label} className={styles.row} role="group" aria-label={r.label}>
          <span className={styles.rowLabel}>{r.label}</span>
          <div className={styles.rowFilters}>{r.content}</div>
        </div>
      ))}
    </div>
  );
}

export type PickerItem<K extends string> = { value: K; label: string; hint: string };
/**
 * Which report to show, chosen like a filter — no sub-tabs: the first filter row ("Report"), with a line on what the
 * chosen report shows. The report's own filter rows follow straight under it.
 */
export function ReportPicker<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: Array<PickerItem<K>> }) {
  const on = items.find((x) => x.value === value);
  return (
    <div className={styles.row} role="group" aria-label="Report">
      <span className={styles.rowLabel}>Report</span>
      <div className={styles.picker}>
        <ToolbarSelect icon="chart" label="Report" value={value} onChange={(v) => onChange(v as K)} className={styles.pickerSelect}>
          {items.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </ToolbarSelect>
        {on && <span className={styles.pickerHint} title={on.hint}>{on.hint}</span>}
      </div>
    </div>
  );
}

export function ReportFoot({ applied, changed, filtering, generating, ready, onReset, onPreview, onGenerate, hint }: { applied: boolean; changed: boolean; filtering: boolean; generating: boolean; ready: boolean; onReset: () => void; onPreview: () => void; onGenerate: () => void; hint: string }) {
  return (
    <div className={styles.foot}>
      <div aria-live="polite" className={styles.note}>
        {applied ? (
          changed && <span className={styles.stale}><Icon name="info" size={12} />Filters changed. Click Update report to apply them.</span>
        ) : (
          <span className={styles.hint}><Icon name="info" size={12} />{hint}</span>
        )}
      </div>
      <div className={styles.actions}>
        {filtering && <button type="button" onClick={onReset} className={styles.reset}><Icon name="history" size={12} />Reset</button>}
        {ready && <Button size="sm" icon="eye" onClick={onPreview} className={styles.appear}>Preview</Button>}
        <Button size="sm" variant="primary" icon="chart" loading={generating} onClick={onGenerate} className={cx(changed && styles.pulse)}>
          {changed ? 'Update report' : 'Generate report'}
        </Button>
      </div>
    </div>
  );
}

export function Prompt({ icon = 'chart', title, children, onGenerate }: { icon?: IconName; title: string; children: ReactNode; onGenerate: () => void }) {
  return (
    <div className={styles.prompt}>
      <span className={styles.promptIcon} aria-hidden="true"><Icon name={icon} size={22} /></span>
      <b>{title}</b>
      <p>{children}</p>
      <Button variant="primary" icon="chart" onClick={onGenerate}>Generate report</Button>
    </div>
  );
}

/** `sortKey` sorts by the heading (its first line); `subSortKey` makes the second line sort by its own value. */
export type Head = { label: ReactNode; sub?: string; num?: boolean; band?: string; width?: number; sortKey?: string; subSortKey?: string };
export type GroupRow = { key: string; cells: ReactNode[]; lines: Array<{ key: string; cells: ReactNode[] }> };
const PAGE_SIZES = [25, 50, 100];

/**
 * A table whose groups merge their own cells down their lines. `numbering` counts lines (a student list) or groups (a
 * company with its drives). Heads with a `band` sit under a shared heading row.
 */
export function GroupTable({ label, groupHeads, lineHeads, rows, numbering = 'line', foot, noun, minWidth = 1000, sort, onSort }: { label: string; groupHeads: Head[]; lineHeads: Head[]; rows: GroupRow[]; numbering?: 'line' | 'group'; foot?: ReactNode[]; noun: [string, string]; minWidth?: number; sort?: TableSort; onSort?: (key: string) => void }) {
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [rows, pageSize]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const visible = rows.slice(first, first + pageSize);
  // Line numbers carry on across pages.
  const before = rows.slice(0, first).reduce((n, g) => n + g.lines.length, 0);
  const heads = [...groupHeads, ...lineHeads];
  const banded = heads.some((h) => h.band);
  // Shared heading row: consecutive heads with the same band.
  const bands: Array<{ band: string | undefined; span: number }> = [];
  for (const h of heads) {
    const last = bands[bands.length - 1];
    if (last && h.band && last.band === h.band) last.span++;
    else bands.push({ band: h.band, span: 1 });
  }
  const head = (h: Head, i: number, rowSpan?: number) => {
    const text = typeof h.label === 'string' ? h.label : '';
    const sortable = !!(sort && onSort && h.sortKey);
    const on = sortable && (sort!.key === h.sortKey || sort!.key === h.subSortKey);
    let content: ReactNode;
    if (sortable && h.sub && h.subSortKey) content = <span className={cx(h.num && styles.sortRight)}><SortPair top={{ key: h.sortKey!, label: text }} sub={{ key: h.subSortKey, label: h.sub }} sort={sort!} onSort={onSort!} /></span>;
    else if (sortable && h.sub) content = <span className={cx(styles.headPair, h.num && styles.headRight)}><SortButton label={text} sortKey={h.sortKey!} sort={sort!} onSort={onSort!} /><small>{h.sub}</small></span>;
    else if (sortable) content = <SortButton label={text} sortKey={h.sortKey!} sort={sort!} onSort={onSort!} />;
    else content = h.sub ? <span className={cx(styles.headPair, h.num && styles.headRight)}>{h.label}<small>{h.sub}</small></span> : h.label;
    return (
      <th key={i} rowSpan={rowSpan} className={cx(h.num && styles.num)} style={h.width ? { width: h.width } : undefined} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
        {content}
      </th>
    );
  };
  let n = before;
  return (
    <>
      <div className={styles.scroll} role="region" aria-label={label} tabIndex={0}>
        <table className={styles.table} style={{ minWidth }}>
          <caption className="sr-only">{label}</caption>
          <thead>
            {banded ? (
              <>
                <tr>
                  <th rowSpan={2} className={styles.sno}>S.No</th>
                  {(() => {
                    let at = 0;
                    return bands.map((b, bi) => {
                      const start = at;
                      at += b.span;
                      return b.band ? <th key={`b${bi}`} colSpan={b.span} className={styles.band}>{b.band}</th> : head(heads[start]!, start, 2);
                    });
                  })()}
                </tr>
                <tr>{heads.map((h, i) => (h.band ? head(h, i) : null))}</tr>
              </>
            ) : (
              <tr>
                <th className={styles.sno}>S.No</th>
                {heads.map((h, i) => head(h, i))}
              </tr>
            )}
          </thead>
          {visible.length ? (
            visible.map((g, gi) => {
              const span = g.lines.length;
              return (
                <tbody key={g.key} className={cx(styles.group, span > 1 && styles.merged)} style={{ animationDelay: `${Math.min(gi, 12) * 24}ms` }}>
                  {g.lines.map((l, i) => {
                    if (numbering === 'line' || i === 0) n++;
                    return (
                      <tr key={l.key}>
                        {numbering === 'line' ? <td className={styles.sno}>{n}</td> : i === 0 && <td rowSpan={span} className={styles.sno}>{first + gi + 1}</td>}
                        {i === 0 && g.cells.map((c, ci) => <td key={`g${ci}`} rowSpan={span} className={cx(groupHeads[ci]?.num && styles.num)}>{c}</td>)}
                        {l.cells.map((c, ci) => <td key={ci} className={cx(lineHeads[ci]?.num && styles.num)}>{c}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              );
            })
          ) : (
            <tbody>
              <tr>
                <td colSpan={heads.length + 1} className={styles.empty}>
                  <b>Nothing matches these filters</b>
                  <span>Change a filter, or reset them, and update the report.</span>
                </td>
              </tr>
            </tbody>
          )}
          {foot && rows.length > 0 && (
            <tfoot>
              <tr>
                {foot.map((c, i) => <td key={i} className={cx(i > 0 && (heads[i - 1]?.num ?? false) && styles.num)}>{c}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > 0 && (
        <footer className={styles.pager}>
          <label className={styles.perPage}>
            Rows per page
            <Select aria-label={`${noun[1]} per page`} value={String(pageSize)} onChange={(e) => setPageSize(Number(e.target.value))} className={styles.perPageSelect}>
              {PAGE_SIZES.map((x) => <option key={x} value={x}>{x}</option>)}
            </Select>
          </label>
          <span className={styles.range}>{`${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, rows.length))} of ${fmt.int(rows.length)} ${rows.length === 1 ? noun[0] : noun[1]}`}</span>
          <span className={styles.pages}>
            <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => setPage(current - 1)} className={styles.pageButton}><Icon name="chevLeft" size={14} /></button>
            <span className={styles.pageOf}>{current} / {pages}</span>
            <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => setPage(current + 1)} className={styles.pageButton}><Icon name="chevRight" size={14} /></button>
          </span>
        </footer>
      )}
    </>
  );
}

/** A count that opens the students behind it (Students tab, filtered); zero stays quiet. */
export function CountLink({ n, onOpen, title }: { n: number; onOpen?: () => void; title?: string }) {
  if (!n) return <span className={styles.zero}>0</span>;
  if (!onOpen) return <>{fmt.int(n)}</>;
  return (
    <button type="button" onClick={onOpen} className={styles.countLink} title={title ?? 'Show these students'}>
      {fmt.int(n)}
    </button>
  );
}
