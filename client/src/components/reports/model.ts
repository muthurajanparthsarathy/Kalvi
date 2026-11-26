/**
 * Report model shared by every Reports tab (Companies, Drives, People, drive results) and the print preview: a
 * report is a list of groups whose `lines` are its rows; group-level columns belong to the group (merged down its
 * lines, or moved into a heading row — the college's report settings decide). Each report brings a `ReportSpec` —
 * its columns, title, signatory and where its choices are remembered — and gets the column chooser, the per-report
 * layout and the PDF / Excel builders from here. The page itself follows the template in ./template.ts.
 */
import { downloadReportPdf, type PdfBlock, type PdfCell, type PdfGroup } from '@/lib/pdf';
import { downloadXlsx } from '@/lib/xlsx';
import { COLUMN_ALIGN, defaultLayout, effectiveTemplate, fetchReportSettings, fill, freeBlocks, inSlot, logoOf, MARGINS, mirroredInto, sheetContext, TEXT_SIZE, WATERMARK_OPACITY, type Block, type ReportDefaults, type ReportLayout, type ReportSettings, type ReportTemplate, type SheetContext, type SlotId } from './template';

export type Cell = string | number | null;
export type ReportGroup = { key: string; head: Record<string, Cell>; lines: Array<Record<string, Cell>> };
export type ReportData = {
  title: string;
  /** Active filters, e.g. "All industries · Created 2026 · …". */
  filters: string;
  /** "7 companies · 9 drives". */
  counts: string;
  generated: string;
  college: { name: string; initials: string; brandColor: string; code: string; meta: string };
  summary: Array<[string, Cell]>;
  groups: ReportGroup[];
};

/**
 * `group` columns hold one value per group; `line` columns vary per line. `head`: a heading drawn over this column and
 * the columns beside it with the same head ("No. of students in band" over its bands) — the table then has two heading rows.
 * `w` is how wide this column wants to be beside the others — a name needs room a one-digit rating doesn't. It is a
 * weight, not a size: a column without one counts as 1, and the page is shared out in proportion. A report that sets
 * none anywhere is measured as before.
 */
export type FieldDef = { key: string; label: string; section: string; level: 'group' | 'line'; num?: boolean; on?: boolean; head?: string; w?: number };

/** A line with `[TOTAL]: 1` is the table's total — drawn bold and shaded, never numbered. */
export const TOTAL = '_total';

/** One heading cell: the column it heads (`col`), or null for a heading over several. */
export type HeadCell = { label: string; colSpan: number; rowSpan: number; col: number | null };
/** The table's heading rows: one, or two when columns carry a `head` — each head spanning its run of columns. */
export function headRows(fields: FieldDef[]): HeadCell[][] {
  if (!fields.some((f) => f.head)) return [fields.map((f, i) => ({ label: f.label, colSpan: 1, rowSpan: 1, col: i }))];
  const top: HeadCell[] = [];
  const bottom: HeadCell[] = [];
  fields.forEach((f, i) => {
    if (!f.head) {
      top.push({ label: f.label, colSpan: 1, rowSpan: 2, col: i });
      return;
    }
    const prev = top[top.length - 1];
    if (prev && prev.col === null && fields[i - 1]?.head === f.head) prev.colSpan++;
    else top.push({ label: f.head, colSpan: 1, rowSpan: 1, col: null });
    bottom.push({ label: f.label, colSpan: 1, rowSpan: 1, col: i });
  });
  return [top, bottom];
}

/** Column choice: every field in display order, plus which are switched on. */
export type FieldsPref = { order: string[]; on: string[] };

export type ReportSpec = {
  /** This report's choices are remembered in this browser under this id. */
  id: string;
  /** Raised when the report's own columns change (order, which come on), so choices saved before are set aside for them. */
  fieldsVersion?: number;
  fields: FieldDef[];
  /** Title, and who signs when a signer's caption is left blank in Report settings. */
  layout: ReportDefaults;
  /** Download name, e.g. "company-report" (the date is added). */
  filename: string;
  /** What one group is: "company" / "companies". */
  groupNoun: [string, string];
  /** What one line is, for group subtotals: "drive" / "drives". */
  lineNoun?: [string, string];
  /** Shown on the page when nothing matches. */
  empty: string;
  /** Drawn bold, with "contd." when a group carries over to the next page. */
  nameKey?: string;
  /** Drawn as a coloured dot + word; the line's `_status` picks the colour. */
  statusKey?: string;
};

export const defaultFields = (spec: ReportSpec): FieldsPref => ({ order: spec.fields.map((f) => f.key), on: spec.fields.filter((f) => f.on).map((f) => f.key) });
export const fieldOf = (spec: ReportSpec, key: string) => spec.fields.find((f) => f.key === key);

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as T) } : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — choices just aren't remembered */
  }
};
// v3: a customised report keeps its own copy of the college template.
const layoutKey = (spec: ReportSpec) => `kalvi.${spec.id}.report.layout.v3`;
const fieldsKey = (spec: ReportSpec) => `kalvi.${spec.id}.report.fields${spec.fieldsVersion ? `.v${spec.fieldsVersion}` : ''}`;
/** A saved copy that doesn't look like a template (older shape, edited storage) is dropped — the report follows the college. */
const looksLikeTemplate = (t: unknown): t is ReportTemplate => {
  const x = t as ReportTemplate | null;
  return !!x && Array.isArray(x.blocks) && !!x.page && !!x.brand && !!x.header && !!x.table && !!x.grouping && !!x.watermark && Array.isArray(x.signature?.signers);
};
export function loadLayout(spec: ReportSpec): ReportLayout {
  const l = read(layoutKey(spec), defaultLayout(spec.layout));
  return looksLikeTemplate(l.template) ? l : { ...l, template: null, basedOn: null };
}
export const saveLayout = (spec: ReportSpec, v: ReportLayout) => write(layoutKey(spec), v);
export function loadFields(spec: ReportSpec): FieldsPref {
  const saved = read(fieldsKey(spec), defaultFields(spec));
  const known = (k: string) => !!fieldOf(spec, k);
  // Keep fields added after the choice was saved — each placed after the field the report puts before it, and switched
  // on as the report has it (a column per picked exercise is new each time), not left off at the end.
  const order = saved.order.filter(known);
  const added = spec.fields.filter((f) => !saved.order.includes(f.key));
  for (const f of added) {
    const before = spec.fields.slice(0, spec.fields.indexOf(f)).reverse().find((x) => order.includes(x.key));
    order.splice(before ? order.indexOf(before.key) + 1 : 0, 0, f.key);
  }
  return { order, on: [...saved.on.filter(known), ...added.filter((f) => f.on).map((f) => f.key)] };
}
export const saveFields = (spec: ReportSpec, v: FieldsPref) => write(fieldsKey(spec), v);
export const visibleFields = (spec: ReportSpec, pref: FieldsPref) => pref.order.filter((k) => pref.on.includes(k)).map((k) => fieldOf(spec, k)!).filter(Boolean);

export const valueOf = (g: ReportGroup, line: Record<string, Cell>, f: FieldDef): Cell => (f.level === 'group' ? g.head[f.key] : line[f.key]) ?? null;

/** The college template with this report's choices, ready to draw. */
export function reportContext(settings: ReportSettings, spec: ReportSpec, data: ReportData, layout: ReportLayout): SheetContext {
  return sheetContext(settings, effectiveTemplate(settings.template, layout, spec.layout), data, layout.title || spec.layout.title);
}

// ───────────────────────────── Export ─────────────────────────────

const stamp = () => new Date().toISOString().slice(0, 10);
const hex = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1]!, 16) : 0x1f3b6e;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const plural = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** One place on the page, as PDF blocks (page tokens stay for the PDF to fill per page). */
function pdfBlocks(ctx: SheetContext, data: ReportData, slot: SlotId): PdfBlock[] {
  const values = { ...ctx.values };
  const column = COLUMN_ALIGN[slot];
  // "Both sides" logos from the opposite column come first here too.
  const mirrored = mirroredInto(ctx.template, slot).map((b): PdfBlock => {
    const logo = logoOf(ctx, b.image);
    return { kind: 'logo', src: logo.src, initials: logo.initials, size: b.size, align: column ?? 'left' };
  });
  return [...mirrored, ...inSlot(ctx.template, slot).flatMap((b: Block): PdfBlock[] => {
    const align = column ?? b.align;
    if (b.kind === 'text') {
      const text = fill(b.text, values);
      return text ? [{ kind: 'text', text, style: b.style, tone: b.tone, align }] : [];
    }
    if (b.kind === 'logo') {
      const logo = logoOf(ctx, b.image);
      return [{ kind: 'logo', src: logo.src, initials: logo.initials, size: b.size, align, pair: !column && !!b.pair }];
    }
    if (b.kind === 'divider') return [{ kind: 'divider', line: b.line }];
    if (b.kind === 'summary') return data.summary.length ? [{ kind: 'summary', items: data.summary.map(([k, v]) => [k, v ?? '—'] as [string, string | number]) }] : [];
    return [{ kind: 'signature', signers: ctx.template.signature.signers, align: ctx.template.signature.align }];
  })];
}

/** PDF of exactly what the print preview shows: the template's header, body, footer, grouping and watermark. */
export async function exportPdf(spec: ReportSpec, data: ReportData, fields: FieldDef[], layout: ReportLayout, settings?: ReportSettings) {
  const s = settings ?? (await fetchReportSettings());
  const ctx = reportContext(s, spec, data, layout);
  const t = ctx.template;
  const heading = t.grouping.style === 'heading';
  const cols = heading && fields.some((f) => f.level !== 'group') ? fields.filter((f) => f.level !== 'group') : fields;
  const noun = spec.lineNoun ?? ['row', 'rows'];
  const label = (g: ReportGroup) => {
    const own = fields.filter((f) => f.level === 'group').map((f) => g.head[f.key]).filter((v) => v != null && v !== '');
    return (own.length ? own : [g.head[spec.nameKey ?? ''] ?? '']).join(' · ');
  };
  const groups: PdfGroup[] = data.groups.map((g, gi) => ({
    strong: g.lines.flatMap((line, i) => (line[TOTAL] ? [i] : [])),
    heading: heading ? `${label(g)}  ·  ${plural(g.lines.length, noun)}` : undefined,
    subtotal: t.grouping.subtotal ? `${heading ? '' : `${label(g)} · `}${plural(g.lines.length, noun)}` : undefined,
    shade: t.table.shade === 'groups' && gi % 2 === 1,
    rows: g.lines.map((line, i) => {
      const row: PdfCell[] = [];
      for (const f of cols) {
        // The total isn't numbered (a space: an empty cell would print as a dash).
        const v = line[TOTAL] && f.key === 'sno' ? ' ' : f.key === 'sno' && t.grouping.numbering === 'restart' ? i + 1 : valueOf(g, line, f);
        if (f.level === 'line' || t.grouping.style !== 'merge') row.push(v);
        else if (i === 0) row.push(g.lines.length > 1 ? { content: v, rowSpan: g.lines.length } : v);
      }
      return row;
    }),
  }));
  const pad = MARGINS[t.page.margins];
  await downloadReportPdf({
    filename: `${spec.filename}-${stamp()}`,
    landscape: t.page.orientation === 'landscape',
    // Page px (96 dpi) → pt.
    margins: { top: pad.top * 0.75, x: pad.x * 0.75, bottom: pad.bottom * 0.75 },
    base: TEXT_SIZE[t.page.textSize] * 0.75,
    accent: hex(ctx.accent),
    header: { left: pdfBlocks(ctx, data, 'headerLeft'), center: pdfBlocks(ctx, data, 'headerCenter'), right: pdfBlocks(ctx, data, 'headerRight'), band: pdfBlocks(ctx, data, 'headerBand'), repeat: t.header.repeat },
    before: pdfBlocks(ctx, data, 'bodyBefore'),
    after: pdfBlocks(ctx, data, 'bodyAfter'),
    footer: { band: pdfBlocks(ctx, data, 'footerBand'), left: pdfBlocks(ctx, data, 'footerLeft'), center: pdfBlocks(ctx, data, 'footerCenter'), right: pdfBlocks(ctx, data, 'footerRight') },
    free: freeBlocks(t).map((b) => {
      const logo = logoOf(ctx, b.image);
      return { src: logo.src, initials: logo.initials, size: b.size, x: b.pos!.x, y: b.pos!.y, every: b.pos!.every, pair: !!b.pair };
    }),
    watermark: t.watermark.kind === 'none' ? null : { text: t.watermark.kind === 'logo' ? null : t.watermark.text, image: t.watermark.kind === 'logo' ? ctx.logo.src : null, initials: ctx.logo.initials, opacity: WATERMARK_OPACITY[t.watermark.opacity], angle: t.watermark.angle === 'diagonal' ? 28 : 0, size: { sm: 33, md: 45, lg: 57 }[t.watermark.size] },
    table: {
      columns: cols.map((f) => f.label),
      head: cols.some((f) => f.head) ? headRows(cols) : undefined,
      numeric: cols.map((f) => !!f.num),
      // The same shares the preview draws, so the PDF comes out with the same columns.
      widths: cols.some((f) => f.w) ? cols.map((f) => f.w ?? 1) : undefined,
      lines: t.table.lines,
      headerFill: t.table.headerFill,
      repeatHead: t.table.repeatHead,
      rowShade: t.table.shade === 'rows',
    },
    groups,
    empty: spec.empty,
    grouping: { newPage: t.grouping.newPage, keepTogether: t.grouping.keepTogether },
  });
}

/** Excel: one row per line; group columns merge down a group's lines in "merged cells" grouping, otherwise repeat. */
export async function exportExcel(spec: ReportSpec, data: ReportData, fields: FieldDef[], layout: ReportLayout, settings?: ReportSettings) {
  const s = settings ?? (await fetchReportSettings());
  const t = effectiveTemplate(s.template, layout, spec.layout);
  const merge = t.grouping.style === 'merge';
  const rows: Cell[][] = [];
  const merges: Array<[number, number, number]> = [];
  const strong: number[] = [];
  for (const g of data.groups) {
    const start = rows.length;
    g.lines.forEach((line, i) => {
      if (line[TOTAL]) strong.push(rows.length);
      rows.push(fields.map((f) => (f.level === 'group' && merge && i > 0 ? null : f.key === 'sno' && t.grouping.numbering === 'restart' && !line[TOTAL] ? i + 1 : valueOf(g, line, f))));
    });
    if (merge && g.lines.length > 1) fields.forEach((f, ci) => f.level === 'group' && merges.push([start, ci, start + g.lines.length - 1]));
  }
  const title = layout.title || spec.layout.title || data.title;
  downloadXlsx(`${spec.filename}-${stamp()}`, [
    { name: title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), columns: fields.map((f) => f.label), heads: fields.some((f) => f.head) ? headRows(fields) : undefined, rows, merges, strong },
    { name: 'Summary', columns: ['Measure', 'Value'], rows: [...data.summary, ['Filters', data.filters], ['Generated', data.generated]] },
  ]);
}
