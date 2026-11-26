'use client';

/**
 * Draws one A4 report page from the college's report template: header (left / centre / right columns and a
 * full-width band), what comes before and after the table, the table's rows in the chosen grouping style, the
 * footer and the watermark. Print preview, print and the Report settings preview all draw with these pieces.
 */
import { Fragment, type CSSProperties } from 'react';
import { cx } from '@/lib/format';
import { TOTAL, valueOf, type Cell, type FieldDef, type ReportData, type ReportGroup, type ReportSpec } from './model';
import { A4 } from './printSheet';
import { alignOf, COLUMN_ALIGN, fill, freeBlocks, inSlot, logoOf, MARGINS, mirroredInto, TEXT_SIZE, WATERMARK_OPACITY, type Align, type Block, type SheetContext, type SlotId, type TokenValues } from './template';

export const LOGO_PX = { sm: 30, md: 42, lg: 56 } as const;

/** The logo's picture, or the initials badge on the accent colour. */
function LogoMark({ b, ctx }: { b: Block; ctx: SheetContext }) {
  const px = LOGO_PX[b.size];
  const logo = logoOf(ctx, b.image);
  return logo.src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo.src} alt="" draggable={false} className="rp-logo-img" style={{ height: px, maxWidth: px * 2.6 }} />
  ) : (
    <span className="rp-logo" style={{ width: px, height: px, background: ctx.accent, fontSize: Math.round(px * 0.33) }}>{logo.initials}</span>
  );
}

/** `at` = the column it's drawn in when that isn't its own (a "both sides" logo's copy); `mirror` marks that copy. */
function BlockView({ b, ctx, values, data, at, mirror }: { b: Block; ctx: SheetContext; values: TokenValues; data: Pick<ReportData, 'summary'>; at?: Align; mirror?: boolean }) {
  const align = at ?? alignOf(b);
  if (b.kind === 'text') {
    const text = fill(b.text, values);
    return text ? <div className={cx('rp-t', `rp-t-${b.style}`, `rp-tone-${b.tone}`)} style={{ textAlign: align }} data-b={b.id}>{text}</div> : null;
  }
  if (b.kind === 'logo') {
    // Across the full width, "both sides" draws it at each end.
    const ends = !!b.pair && !COLUMN_ALIGN[b.slot] && !at;
    return (
      <div className="rp-logo-box" style={{ alignSelf: ends ? 'stretch' : align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start', justifyContent: ends ? 'space-between' : undefined }} data-b={b.id} data-k="logo" data-mirror={mirror ? '1' : undefined}>
        <LogoMark b={b} ctx={ctx} />
        {ends && <span className="rp-logo-end" data-mirror="1"><LogoMark b={b} ctx={ctx} /></span>}
      </div>
    );
  }
  if (b.kind === 'divider') return <div className={cx('rp-div', `rp-div-${b.line}`)} data-b={b.id}>{b.line === 'accent' && <i />}</div>;
  if (b.kind === 'summary')
    return data.summary.length ? (
      <div className="rp-kpis" data-b={b.id}>
        {data.summary.map(([label, value]) => <div key={label} className="rp-kpi"><b>{value ?? '—'}</b><span>{label}</span></div>)}
      </div>
    ) : null;
  // Signatures
  const { signers, align: spread } = ctx.template.signature;
  return (
    <div className={cx('rp-signs', `rp-signs-${spread}`)} data-b={b.id}>
      {signers.map((s, i) => (
        <div key={i} className="rp-signer">
          {s.name && <b>{s.name}</b>}
          <span>{s.label || 'Signature'}</span>
        </div>
      ))}
    </div>
  );
}

/** A vertical run of blocks (one column, a band, or before / after the table). */
export function Stack({ slot, ctx, values, data, className }: { slot: SlotId; ctx: SheetContext; values: TokenValues; data: Pick<ReportData, 'summary'>; className?: string }) {
  const blocks = inSlot(ctx.template, slot);
  // "Both sides" logos from the opposite column come first here too.
  const mirrored = mirroredInto(ctx.template, slot);
  if (!blocks.length && !mirrored.length) return null;
  return (
    <div className={cx('rp-stack', className)}>
      {mirrored.map((b) => <BlockView key={`${b.id}-mirror`} b={b} ctx={ctx} values={values} data={data} at={COLUMN_ALIGN[slot]} mirror />)}
      {blocks.map((b) => <BlockView key={b.id} b={b} ctx={ctx} values={values} data={data} />)}
    </div>
  );
}

/** Logos dragged anywhere on the page: drawn over it at their spot (and mirrored for "both sides"), first page or every page. */
export function FreeLogos({ ctx, page }: { ctx: SheetContext; page: number }) {
  return (
    <>
      {freeBlocks(ctx.template)
        .filter((b) => page === 0 || b.pos!.every)
        .map((b) => (
          <Fragment key={b.id}>
            <div className="rp-free" style={{ left: `${b.pos!.x * 100}%`, top: `${b.pos!.y * 100}%` }} data-b={b.id} data-k="logo">
              <LogoMark b={b} ctx={ctx} />
            </div>
            {b.pair && (
              <div className="rp-free" style={{ right: `${b.pos!.x * 100}%`, top: `${b.pos!.y * 100}%` }} data-b={b.id} data-k="logo" data-mirror="1">
                <LogoMark b={b} ctx={ctx} />
              </div>
            )}
          </Fragment>
        ))}
    </>
  );
}

function Columns({ slots, ctx, values, data }: { slots: [SlotId, SlotId, SlotId]; ctx: SheetContext; values: TokenValues; data: Pick<ReportData, 'summary'> }) {
  if (!slots.some((s) => inSlot(ctx.template, s).length || mirroredInto(ctx.template, s).length)) return null;
  return (
    <div className="rp-cols">
      {slots.map((s, i) => (
        <div key={s} className={cx('rp-col', ['rp-col-left', 'rp-col-center', 'rp-col-right'][i])}>
          <Stack slot={s} ctx={ctx} values={values} data={data} />
        </div>
      ))}
    </div>
  );
}

export function HeaderZone({ ctx, values, data }: { ctx: SheetContext; values: TokenValues; data: Pick<ReportData, 'summary'> }) {
  const t = ctx.template;
  if (!['headerLeft', 'headerCenter', 'headerRight', 'headerBand'].some((s) => inSlot(t, s as SlotId).length)) return null;
  return (
    <div className="rp-header" data-m="head">
      <Columns slots={['headerLeft', 'headerCenter', 'headerRight']} ctx={ctx} values={values} data={data} />
      <Stack slot="headerBand" ctx={ctx} values={values} data={data} className="rp-band" />
    </div>
  );
}

export function FooterZone({ ctx, values, data }: { ctx: SheetContext; values: TokenValues; data: Pick<ReportData, 'summary'> }) {
  return (
    <div className="rp-footer" data-m="foot">
      <Stack slot="footerBand" ctx={ctx} values={values} data={data} className="rp-band" />
      <Columns slots={['footerLeft', 'footerCenter', 'footerRight']} ctx={ctx} values={values} data={data} />
    </div>
  );
}

export function Watermark({ ctx }: { ctx: SheetContext }) {
  const w = ctx.template.watermark;
  if (w.kind === 'none') return null;
  const angle = w.angle === 'diagonal' ? -28 : 0;
  const size = { sm: 44, md: 60, lg: 76 }[w.size];
  return (
    <div className="rp-watermark" aria-hidden="true">
      {w.kind === 'logo' && ctx.logo.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ctx.logo.src} alt="" style={{ width: size * 4, opacity: WATERMARK_OPACITY[w.opacity] * 1.6, transform: `rotate(${angle}deg)` }} />
      ) : (
        <span style={{ fontSize: size, color: `rgba(23, 24, 27, ${WATERMARK_OPACITY[w.opacity]})`, transform: `rotate(${angle}deg)` }}>{w.kind === 'logo' ? ctx.logo.initials : w.text}</span>
      )}
    </div>
  );
}

export function sheetClass(ctx: SheetContext) {
  const t = ctx.template;
  return cx('rp-sheet', `rp-lines-${t.table.lines}`, !t.table.headerFill && 'rp-nofill', t.table.shade === 'rows' && 'rp-shade-rows');
}
export function sheetStyle(ctx: SheetContext, fixedHeight: boolean): CSSProperties {
  const size = A4[ctx.template.page.orientation];
  const pad = MARGINS[ctx.template.page.margins];
  return { width: size.w, height: fixedHeight ? size.h : undefined, padding: `${pad.top}px ${pad.x}px ${pad.bottom}px`, fontSize: TEXT_SIZE[ctx.template.page.textSize], ['--rp-accent' as string]: ctx.accent };
}

// ───────────────────────────── Table rows ─────────────────────────────

/** Columns the table shows: in "heading rows" grouping the group's own columns move into the heading row. */
export const tableFields = (ctx: SheetContext, fields: FieldDef[]) => {
  if (ctx.template.grouping.style !== 'heading') return fields;
  const lines = fields.filter((f) => f.level !== 'group');
  return lines.length ? lines : fields;
};

function cellContent(spec: ReportSpec, f: FieldDef, v: Cell, line: Record<string, Cell>, contd: boolean) {
  if (v == null || v === '') return <span className="rp-none">—</span>;
  if (f.key === spec.statusKey) return <span className={`rp-st rp-st-${line._status ?? ''}`}>{v}</span>;
  if (f.key === spec.nameKey) return <><span className="rp-company">{v}</span>{contd && <span className="rp-contd">contd.</span>}</>;
  return v;
}

/** "B.E. · CSE" — a group's own values, for its heading row and subtotal. */
export const groupLabel = (spec: ReportSpec, group: ReportGroup, fields: FieldDef[]) => {
  const own = fields.filter((f) => f.level === 'group').map((f) => group.head[f.key]).filter((v) => v != null && v !== '');
  return (own.length ? own : [group.head[spec.nameKey ?? ''] ?? '']).join(' · ');
};
const plural = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** One group's lines from `from` to `to`, drawn in the template's grouping style. */
export function GroupRows({ spec, ctx, group, g, from, to, fields, allFields }: { spec: ReportSpec; ctx: SheetContext; group: ReportGroup; g: number; from: number; to: number; fields: FieldDef[]; allFields: FieldDef[] }) {
  const { grouping, table } = ctx.template;
  const lines = group.lines.slice(from, to);
  const noun = spec.lineNoun ?? ['row', 'rows'];
  const merge = grouping.style === 'merge';
  return (
    <tbody data-g={g} className={table.shade === 'groups' && g % 2 === 1 ? 'rp-shade' : undefined}>
      {grouping.style === 'heading' && (
        <tr className="rp-grouprow" data-gh={g}>
          <td colSpan={fields.length}>
            {groupLabel(spec, group, allFields)}
            <small>{from > 0 ? 'contd.' : plural(group.lines.length, noun)}</small>
          </td>
        </tr>
      )}
      {lines.map((line, i) => (
        <tr key={from + i} className={line[TOTAL] ? 'rp-total' : undefined}>
          {fields.map((f) => {
            const cls = cx(f.num && 'rp-num', f.key === 'sno' && 'rp-sno');
            // The total isn't numbered: its S. No. stays empty.
            if (line[TOTAL] && f.key === 'sno') return <td key={f.key} className={cls || undefined} />;
            const v = f.key === 'sno' && grouping.numbering === 'restart' && !line[TOTAL] ? from + i + 1 : valueOf(group, line, f);
            if (f.level === 'group' && merge) {
              if (i > 0) return null;
              return <td key={f.key} rowSpan={lines.length} className={cls || undefined}>{cellContent(spec, f, v, line, from > 0)}</td>;
            }
            return <td key={f.key} className={cls || undefined}>{cellContent(spec, f, v, line, false)}</td>;
          })}
        </tr>
      ))}
      {grouping.subtotal && to === group.lines.length && (
        <tr className="rp-subtotal" data-gs={g}>
          <td colSpan={fields.length}>{grouping.style === 'heading' ? '' : `${groupLabel(spec, group, allFields)} · `}{plural(group.lines.length, noun)}</td>
        </tr>
      )}
    </tbody>
  );
}
