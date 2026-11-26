'use client';

/**
 * A report laid out on A4 pages: measured off-screen on one long sheet, then packed page by page following the
 * template — header on the first or every page, column headings repeated or not, group heading rows and subtotals,
 * groups kept together or started on new pages, room left for what comes after the table. Used by the print
 * preview and by the Report settings preview.
 */
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { cx } from '@/lib/format';
import { pageZoom } from '@/lib/zoom';
import { headRows, type FieldDef, type ReportData, type ReportSpec } from './model';
import { A4 } from './printSheet';
import { FooterZone, FreeLogos, GroupRows, HeaderZone, sheetClass, sheetStyle, Stack, tableFields, Watermark } from './Sheet';
import { MARGINS, type SheetContext } from './template';
import styles from './print.module.css';

type Segment = { g: number; from: number; to: number };
/** `gen` ties a paging to the measurement it came from. */
type Paging = { widths: number[]; pages: Segment[][]; gen: number };
type Measure = { inner: number; head: number; before: number; after: number; thead: number; heading: number; subtotal: number };

/** Packs measured rows onto pages, following the template's header, heading and grouping options. */
function paginate(m: Measure, heights: number[][], ctx: SheetContext): Segment[][] {
  const t = ctx.template;
  const repeatHeader = t.header.repeat;
  const fresh = () => (t.table.repeatHead ? m.thead : 0);
  const nextCap = m.inner - (repeatHeader ? m.head : 0);
  const pages: Segment[][] = [[]];
  let cap = m.inner - m.head - m.before;
  let used = m.thead;
  const page = () => pages[pages.length - 1]!;
  const turn = () => {
    pages.push([]);
    cap = nextCap;
    used = fresh();
  };
  const head = t.grouping.style === 'heading' ? m.heading : 0;
  const sub = t.grouping.subtotal ? m.subtotal : 0;
  heights.forEach((lines, g) => {
    if (t.grouping.newPage && g > 0) turn();
    const total = head + lines.reduce((a, b) => a + b, 0) + sub;
    if (used + total <= cap) {
      page().push({ g, from: 0, to: lines.length });
      used += total;
      return;
    }
    if (t.grouping.keepTogether && page().length && fresh() + total <= nextCap) {
      turn();
      page().push({ g, from: 0, to: lines.length });
      used += total;
      return;
    }
    // Taller than what's left: split it, repeating its heading ("contd.") on the next page.
    if (used + head + (lines[0] ?? 0) > cap && page().length) turn();
    let from = 0;
    used += head;
    lines.forEach((h0, i) => {
      const h = h0 + (i === lines.length - 1 ? sub : 0);
      if (used + h > cap && i > from) {
        page().push({ g, from, to: i });
        turn();
        used += head;
        from = i;
      }
      used += h;
    });
    page().push({ g, from, to: lines.length });
  });
  // What comes after the table needs room on the last page.
  if (m.after && heights.length && used + m.after > cap) turn();
  return pages;
}

/** The report on A4 pages: measured off-screen on one long sheet, then packed page by page. */
export function Pages({ ctx, data, spec, fieldsAll, scale, onPages, sheetsRef, measureRef, className }: { ctx: SheetContext; data: ReportData; spec: ReportSpec; fieldsAll: FieldDef[]; scale: number; onPages?: (n: number) => void; sheetsRef: RefObject<HTMLDivElement | null>; measureRef: RefObject<HTMLDivElement | null>; className?: string }) {
  const t = ctx.template;
  // Stable between renders — the measuring effect depends on it.
  const fields = useMemo(() => tableFields(ctx, fieldsAll), [ctx, fieldsAll]);
  // Column widths the report asked for (a weight a column, the rest 1), as shares of the table. A report that asks
  // for none is measured as it always was — the columns come out at whatever the off-screen sheet made them.
  const weights = useMemo(() => {
    if (!fields.some((f) => f.w)) return null;
    const ws = fields.map((f) => f.w ?? 1);
    const total = ws.reduce((a, b) => a + b, 0) || 1;
    return ws.map((w) => (w / total) * 100);
  }, [fields]);
  const size = A4[t.page.orientation];
  const [paging, setPaging] = useState<Paging | null>(null);
  const measured = useRef<{ widths: number[]; m: Measure; heights: number[][]; gen: number } | null>(null);
  const slack = useRef(4);
  const pack = () => {
    const x = measured.current;
    if (!x) return;
    setPaging({ widths: x.widths, pages: data.groups.length ? paginate({ ...x.m, inner: x.m.inner - slack.current }, x.heights, ctx) : [[]], gen: x.gen });
  };
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const table = el.querySelector('table');
    if (!table) return;
    const tableW = table.getBoundingClientRect().width || 1;
    // Widths the report asked for come first — the columns are then those shares, whatever the off-screen sheet made them.
    // Otherwise each column's own heading (`data-col`, in column order) — with two heading rows, a heading over several isn't one.
    const widths =
      weights ??
      Array.from(table.querySelectorAll<HTMLElement>('thead th[data-col]'))
        .sort((a, b) => Number(a.dataset.col) - Number(b.dataset.col))
        .map((th) => (th.getBoundingClientRect().width / tableW) * 100);
    // Heights on screen → page pixels (the page may be scaled to the screen; the sheet's size is in page pixels).
    const z = pageZoom(el);
    const h = (sel: string) => (el.querySelector<HTMLElement>(sel)?.getBoundingClientRect().height ?? 0) / z;
    const heights = data.groups.map((_, g) => Array.from(el.querySelectorAll(`tbody[data-g="${g}"] > tr:not(.rp-grouprow):not(.rp-subtotal)`)).map((tr) => tr.getBoundingClientRect().height / z));
    const pad = MARGINS[t.page.margins];
    const inner = size.h - pad.top - pad.bottom - h('[data-m="foot"]') - 8;
    measured.current = { widths, m: { inner, head: h('[data-m="head"]'), before: h('[data-m="before"]'), after: h('[data-m="after"]'), thead: h('thead'), heading: h('.rp-grouprow'), subtotal: h('.rp-subtotal') }, heights, gen: (measured.current?.gen ?? 0) + 1 };
    slack.current = 4;
    pack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fields, weights, ctx, size.h]);
  // Measured heights can drift from the drawn pages by a few px over many rows; if any page overflows, repack
  // with that much less room until every page fits. Only for the latest measurement — a paging drawn with
  // columns that have since changed would overflow for reasons slack can't fix.
  useLayoutEffect(() => {
    if (!paging || !sheetsRef.current) return;
    onPages?.(paging.pages.length);
    if (paging.gen !== measured.current?.gen) return;
    const over = Math.max(0, ...Array.from(sheetsRef.current.querySelectorAll<HTMLElement>('.rp-body')).map((b) => b.scrollHeight - b.clientHeight));
    if (over > 0 && slack.current < 160) {
      slack.current = Math.min(160, slack.current + Math.min(over, 60) + 4);
      pack();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paging]);

  const pageCount = paging?.pages.length ?? 1;
  const thead = (
    <thead>
      {headRows(fields).map((row, r) => (
        <tr key={r}>
          {row.map((c, i) => {
            const f = c.col === null ? null : fields[c.col]!;
            return (
              <th key={i} colSpan={c.colSpan > 1 ? c.colSpan : undefined} rowSpan={c.rowSpan > 1 ? c.rowSpan : undefined} data-col={c.col ?? undefined} className={cx(!f && 'rp-headgroup', f?.num && 'rp-num', f?.key === 'sno' && 'rp-sno', !!f?.w && 'rp-wrap') || undefined}>
                {c.label}
              </th>
            );
          })}
        </tr>
      ))}
    </thead>
  );
  const rows = (segments: Segment[]) =>
    segments.map((s) => <GroupRows key={`${s.g}-${s.from}`} spec={spec} ctx={ctx} group={data.groups[s.g]!} g={s.g} from={s.from} to={s.to} fields={fields} allFields={fieldsAll} />);
  return (
    <>
      <div ref={sheetsRef} className={cx(styles.pages, className)} style={{ zoom: scale }}>
        {(paging?.pages ?? [[]]).map((segments, p) => {
          const last = p === pageCount - 1;
          const values = { ...ctx.values, page: String(p + 1), pages: String(pageCount) };
          return (
            <div key={`${t.page.orientation}-${p}`} className={sheetClass(ctx)} style={{ ...sheetStyle(ctx, true), animationDelay: `${Math.min(p, 6) * 60}ms` }}>
              <Watermark ctx={ctx} />
              <FreeLogos ctx={ctx} page={p} />
              {(p === 0 || t.header.repeat) && <HeaderZone ctx={ctx} values={values} data={data} />}
              <div className="rp-body">
                {p === 0 && <Stack slot="bodyBefore" ctx={ctx} values={values} data={data} className="rp-before" />}
                {(segments.length > 0 || (p === 0 && !data.groups.length)) && (
                  <table className="rp-table">
                    <colgroup>{(paging?.widths ?? []).map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
                    {(p === 0 || t.table.repeatHead) && thead}
                    {data.groups.length ? rows(segments) : <tbody><tr><td colSpan={fields.length} className="rp-empty">{spec.empty}</td></tr></tbody>}
                  </table>
                )}
                {last && <Stack slot="bodyAfter" ctx={ctx} values={values} data={data} className="rp-after" />}
              </div>
              <FooterZone ctx={ctx} values={values} data={data} />
            </div>
          );
        })}
      </div>
      {/* Off-screen copy used only to measure heights and column widths. */}
      <div ref={measureRef} className={styles.measure} aria-hidden="true">
        <div className={sheetClass(ctx)} style={sheetStyle(ctx, false)}>
          <HeaderZone ctx={ctx} values={{ ...ctx.values, page: '99', pages: '99' }} data={data} />
          <div className="rp-body">
            <div data-m="before"><Stack slot="bodyBefore" ctx={ctx} values={ctx.values} data={data} className="rp-before" /></div>
            <table className="rp-table" style={weights ? undefined : { tableLayout: 'auto' }}>
              {weights && <colgroup>{weights.map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>}
              {thead}
              {data.groups.map((group, g) => <GroupRows key={group.key} spec={spec} ctx={ctx} group={group} g={g} from={0} to={group.lines.length} fields={fields} allFields={fieldsAll} />)}
            </table>
            <div data-m="after"><Stack slot="bodyAfter" ctx={ctx} values={ctx.values} data={data} className="rp-after" /></div>
          </div>
          <FooterZone ctx={ctx} values={{ ...ctx.values, page: '99', pages: '99' }} data={data} />
        </div>
      </div>
    </>
  );
}
