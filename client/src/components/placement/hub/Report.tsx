'use client';

/**
 * Report panel used by every Placement Hub table (requirements §11): title, scope (current filtered results or
 * selected rows), columns, filter summary, orientation, preview — then Download PDF via the browser's print dialog
 * (“Save as PDF”). The preview and the PDF are the same document. Rows cover the whole filtered set, not one page.
 */
import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, Field, Input, Segmented, useToast } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';

export type ReportRow = Record<string, string | number | null | undefined>;

type Props = {
  title: string;
  /** Applied filters / drive, shown under the title. */
  subtitle?: string;
  /** Current filtered results (the whole set). Or `load` to fetch it when the panel opens. */
  rows?: ReportRow[];
  load?: () => Promise<ReportRow[]>;
  selected?: ReportRow[];
  disabled?: boolean;
  label?: string;
  size?: 'sm' | 'md';
  /** Icon-only button (tight table rows). */
  iconOnly?: boolean;
};

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The printable report (PDF via the print dialog). `summary` = headline numbers shown above the table. */
export function documentHtml(o: { title: string; subtitle?: string; college: string; columns: string[]; rows: ReportRow[]; landscape: boolean; generated: string; summary?: Array<[string, string | number]> }) {
  const body = o.rows.length
    ? `<table><thead><tr>${o.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${o.rows.map((r) => `<tr>${o.columns.map((c) => `<td>${esc(r[c] ?? '—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p class="empty">No records match the selected filters.</p>';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(o.title)}</title><style>
@page { size: A4 ${o.landscape ? 'landscape' : 'portrait'}; margin: 14mm 12mm 16mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9px system-ui, sans-serif; color: #6b6f76; } }
* { box-sizing: border-box; } body { font: 11px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif; color: #17181b; margin: 0; padding: 16px; }
header { border-bottom: 2px solid #17181b; padding-bottom: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; gap: 16px; align-items: flex-end; }
h1 { font-size: 16px; margin: 0 0 2px; } .muted { color: #6b6f76; } .meta { text-align: right; font-size: 10px; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { page-break-inside: avoid; }
th { background: #f2f1ee; text-align: left; font-weight: 600; font-size: 10px; } th, td { border: 1px solid #e2e0db; padding: 4px 6px; vertical-align: top; }
tbody tr:nth-child(even) td { background: #fafaf8; } .empty { padding: 24px; text-align: center; color: #6b6f76; }
.kpis { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; } .kpi { border: 1px solid #e2e0db; border-radius: 6px; padding: 5px 9px; min-width: 92px; } .kpi b { display: block; font-size: 14px; } .kpi span { font-size: 9px; color: #6b6f76; text-transform: uppercase; letter-spacing: .03em; }
@media print { body { padding: 0; } }
</style></head><body><header><div><h1>${esc(o.title)}</h1><div class="muted">${esc(o.college)}${o.subtitle ? ` · ${esc(o.subtitle)}` : ''}</div></div><div class="meta muted">Generated ${esc(o.generated)}<br>${o.rows.length} record${o.rows.length === 1 ? '' : 's'}</div></header>${o.summary?.length ? `<div class="kpis">${o.summary.map(([k, v]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>` : ''}${body}</body></html>`;
}

export function ReportButton({ title, subtitle, rows, load, selected, disabled, label = 'Report', size = 'md', iconOnly }: Props) {
  const { data: me } = useMe();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<ReportRow[] | null>(rows ?? null);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState(title);
  const [scope, setScope] = useState<'filtered' | 'selected'>('filtered');
  const [landscape, setLandscape] = useState(true);
  const source = scope === 'selected' && selected?.length ? selected : rows ?? all ?? [];
  const allColumns = useMemo(() => [...new Set(source.flatMap((r) => Object.keys(r)))], [source]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const columns = allColumns.filter((c) => !hidden.has(c));
  const college = me?.college?.name ?? 'Kalvi';
  const html = documentHtml({ title: name || title, subtitle, college, columns, rows: source, landscape, generated: `${fmt.date(new Date())}, ${fmt.time(new Date())}` });

  const start = async () => {
    setName(title);
    setScope('filtered');
    setHidden(new Set());
    setLandscape(true);
    setOpen(true);
    if (!rows && load) {
      setLoading(true);
      try {
        setAll(await load());
      } catch (e) {
        toast({ message: (e as Error).message, tone: 'error' });
      } finally {
        setLoading(false);
      }
    }
  };
  const download = () => {
    const w = window.open('', '_blank');
    if (!w) return toast({ message: 'Allow pop-ups to download the report', tone: 'error' });
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };

  return (
    <>
      {iconOnly ? (
        <button type="button" aria-label={`${label}: ${title}`} title={label} disabled={disabled} onClick={() => void start()} className="inline-flex h-7 w-7 items-center justify-center rounded-7 text-ink-3 hover:bg-shell hover:text-ink disabled:opacity-40">
          <Icon name="download" size={14} />
        </button>
      ) : (
        <Button size={size} icon="download" disabled={disabled} onClick={() => void start()}>
          {label}
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        width={880}
        title="Generate report"
        description="The preview matches the PDF. In the print dialog choose “Save as PDF”."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" icon="download" disabled={loading || !columns.length} onClick={download}>
              Download PDF
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-[260px_1fr] gap-4 max-[760px]:grid-cols-1">
          <div className="flex flex-col gap-3.5">
            <Field label="Report title">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium">Report scope</span>
              <Segmented<'filtered' | 'selected'>
                label="Report scope"
                size="sm"
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'filtered', label: 'Current filtered results' },
                  { value: 'selected', label: `Selected rows${selected?.length ? ` (${selected.length})` : ''}`, disabled: !selected?.length },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium">Orientation</span>
              <Segmented<'l' | 'p'> label="Orientation" size="sm" value={landscape ? 'l' : 'p'} onChange={(v) => setLandscape(v === 'l')} options={[{ value: 'l', label: 'Landscape' }, { value: 'p', label: 'Portrait' }]} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium">Columns</span>
              <div className="flex max-h-[180px] flex-col gap-1 overflow-y-auto rounded-8 border border-line p-2">
                {allColumns.map((c) => (
                  <label key={c} className="flex cursor-pointer items-center gap-2 text-13">
                    <Checkbox label={c} checked={!hidden.has(c)} onChange={(on) => setHidden((h) => { const n = new Set(h); if (on) n.delete(c); else n.add(c); return n; })} />
                    {c}
                  </label>
                ))}
                {!allColumns.length && <span className="text-12 text-ink-4">{loading ? 'Loading…' : 'No columns'}</span>}
              </div>
            </div>
            {subtitle && (
              <div className="flex flex-col gap-1">
                <span className="text-125 font-medium">Filters</span>
                <span className="text-12 text-ink-3">{subtitle}</span>
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-125 font-medium">
              Preview · {source.length} record{source.length === 1 ? '' : 's'}
            </span>
            <iframe title="Report preview" srcDoc={loading ? '<p style="font:13px system-ui;padding:16px;color:#6b6f76">Loading…</p>' : html} className={cx('h-[420px] w-full rounded-8 border border-line bg-white')} />
          </div>
        </div>
      </Dialog>
    </>
  );
}
