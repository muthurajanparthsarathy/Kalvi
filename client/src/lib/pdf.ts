/**
 * Table report → a downloaded .pdf (A4, jsPDF + autotable, loaded only when used).
 * Header (title, college, filters, generated time), optional headline-number boxes, then the table with the
 * header row repeated on every page and “Page x of y” in the footer.
 * A body cell may be `{ content, rowSpan }` to merge it down over the next rows (those rows then omit that cell).
 */
type Value = string | number | null | undefined;
export type PdfCell = Value | { content: Value; rowSpan: number };

// The built-in PDF fonts cover Latin-1 only — map the punctuation we use, drop anything else.
const MAP: Record<string, string> = { '·': '|', '—': '-', '–': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '…': '...', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '↔': '<->', '✓': '', '•': '-', ' ': ' ', ' ': ' ' };
const clean = (v: Value) => {
  if (v == null || v === '') return '-';
  return String(v)
    .replace(/[·—–’‘“”…→←≥≤↔✓•  ]/g, (c) => MAP[c] ?? '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
};

type PdfInput = {
  filename: string;
  title: string;
  subtitle?: string;
  college: string;
  generated: string;
  summary?: Array<[string, string | number]>;
  columns: string[];
  numeric?: boolean[];
  rows: PdfCell[][];
  landscape?: boolean;
  /** Replaces "N records" in the header, e.g. "7 companies · 9 drives". */
  recordLabel?: string;
  /** Alternate row shading (default on; turn off when cells are merged). */
  striped?: boolean;
  /** Left footer text on every page (default "college · title"); '' hides it. */
  footer?: string;
  /** "Page x of y" on every page (default on). */
  pageNumbers?: boolean;
  /** Draws a signature line with this caption under the table on the last page. */
  signature?: string;
};

/** Build the document (separate from saving so it can be checked outside a browser). */
export async function buildTablePdf(o: PdfInput) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: o.landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 32;
  const ink: [number, number, number] = [23, 24, 27];
  const muted: [number, number, number] = [107, 111, 118];

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...ink);
  doc.text(clean(o.title), M, M + 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text(clean(`Generated ${o.generated}`), W - M, M + 6, { align: 'right' });
  doc.text(clean(o.recordLabel ?? `${o.rows.length} record${o.rows.length === 1 ? '' : 's'}`), W - M, M + 18, { align: 'right' });
  const sub = doc.splitTextToSize(clean([o.college, o.subtitle].filter(Boolean).join(' · ')), W - 2 * M - 150) as string[];
  doc.text(sub, M, M + 28);
  let y = M + 28 + sub.length * 11 + 2;
  doc.setDrawColor(...ink);
  doc.setLineWidth(1.2);
  doc.line(M, y, W - M, y);
  y += 10;

  // Headline numbers
  if (o.summary?.length) {
    const perRow = Math.min(o.summary.length, o.landscape ? 10 : 5);
    const gap = 6;
    const bw = (W - 2 * M - gap * (perRow - 1)) / perRow;
    const bh = 34;
    o.summary.forEach(([label, value], i) => {
      const x = M + (i % perRow) * (bw + gap);
      const by = y + Math.floor(i / perRow) * (bh + gap);
      doc.setDrawColor(226, 224, 219);
      doc.setLineWidth(0.6);
      doc.roundedRect(x, by, bw, bh, 4, 4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...ink);
      doc.text(clean(value), x + 7, by + 15);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...muted);
      doc.text(clean(label).toUpperCase(), x + 7, by + 27, { maxWidth: bw - 10 });
    });
    y += Math.ceil(o.summary.length / perRow) * (bh + gap) + 4;
  }

  // Table
  const columnStyles: Record<number, { halign: 'right' }> = {};
  o.numeric?.forEach((n, i) => {
    if (n) columnStyles[i] = { halign: 'right' };
  });
  autoTable(doc, {
    startY: y,
    head: [o.columns.map(clean)],
    body: o.rows.map((r) => r.map((c) => (c != null && typeof c === 'object' ? { content: clean(c.content), rowSpan: c.rowSpan, styles: { valign: 'middle' as const } } : clean(c)))),
    margin: { left: M, right: M, top: M, bottom: M + 6 },
    styles: { font: 'helvetica', fontSize: o.columns.length > 14 ? 6.5 : 7.5, cellPadding: 3, overflow: 'linebreak', lineColor: [226, 224, 219], lineWidth: 0.4, textColor: ink, valign: 'top' },
    headStyles: { fillColor: [242, 241, 238], textColor: ink, fontStyle: 'bold' },
    alternateRowStyles: o.striped === false ? {} : { fillColor: [250, 250, 248] },
    columnStyles,
    theme: 'grid',
  });

  // Signature under the table on the last page (a new page when there's no room left)
  if (o.signature) {
    const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
    let sy = last + 54;
    if (sy > H - M - 24) {
      doc.addPage();
      sy = M + 54;
    }
    doc.setDrawColor(...muted);
    doc.setLineWidth(0.6);
    doc.line(W - M - 150, sy, W - M, sy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text(clean(o.signature), W - M - 75, sy + 12, { align: 'center' });
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    const left = o.footer ?? `${o.college} · ${o.title}`;
    if (left) doc.text(clean(left), M, H - M / 2);
    if (o.pageNumbers !== false) doc.text(`Page ${i} of ${pages}`, W - M, H - M / 2, { align: 'right' });
  }
  return doc;
}

export async function downloadTablePdf(o: PdfInput) {
  const doc = await buildTablePdf(o);
  doc.save(o.filename.endsWith('.pdf') ? o.filename : `${o.filename}.pdf`);
}

// ───────────────────────────── Template reports (Report settings) ─────────────────────────────

type Align = 'left' | 'center' | 'right';
type RGB = [number, number, number];
/** A block placed by the college's report template; text is filled except {page} / {pages}, filled per page here. */
export type PdfBlock =
  | { kind: 'text'; text: string; style: 'title' | 'heading' | 'body' | 'small'; tone: 'ink' | 'muted' | 'accent'; align: Align }
  | { kind: 'logo'; src: string | null; initials: string; size: 'sm' | 'md' | 'lg'; align: Align; pair?: boolean }
  | { kind: 'divider'; line: 'accent' | 'hairline' | 'double' }
  | { kind: 'summary'; items: Array<[string, string | number]> }
  | { kind: 'signature'; signers: Array<{ label: string; name: string }>; align: 'left' | 'right' | 'spread' };
/** `strong`: rows (by index) drawn bold and shaded — a total. */
export type PdfGroup = { heading?: string; subtotal?: string; shade: boolean; rows: PdfCell[][]; strong?: number[] };
type Columns = { left: PdfBlock[]; center: PdfBlock[]; right: PdfBlock[] };
type Zone = Columns & { band: PdfBlock[] };
export type ReportPdfInput = {
  filename: string;
  landscape: boolean;
  /** Points. */
  margins: { top: number; x: number; bottom: number };
  /** Base text size, points. */
  base: number;
  accent: RGB;
  header: Zone & { repeat: boolean };
  before: PdfBlock[];
  after: PdfBlock[];
  footer: Zone;
  /** Logos dragged anywhere on the page: top-left as a share of the page; first page or every page; mirrored for "both sides". */
  free?: Array<{ src: string | null; initials: string; size: 'sm' | 'md' | 'lg'; x: number; y: number; every: boolean; pair: boolean }>;
  watermark: { text: string | null; image: string | null; initials: string; opacity: number; angle: number; size: number } | null;
  /** `head`: two heading rows (a heading over several columns), in place of one row of `columns`. */
  table: { columns: string[]; head?: Array<Array<{ label: string; colSpan: number; rowSpan: number; col: number | null }>>; numeric: boolean[]; /** Relative column widths, one a column — left out, the table sizes itself. */ widths?: number[]; lines: 'grid' | 'rows'; headerFill: boolean; repeatHead: boolean; rowShade: boolean };
  groups: PdfGroup[];
  empty: string;
  grouping: { newPage: boolean; keepTogether: boolean };
};

const INK: RGB = [23, 24, 27];
const MUTED: RGB = [107, 111, 118];
const LINE: RGB = [226, 224, 219];
const STYLE_SIZE = { title: 1.5, heading: 1.45, body: 1, small: 0.9 } as const;
const LOGO_PT = { sm: 22.5, md: 31.5, lg: 42 } as const;
const imageFormat = (src: string) => (/^data:image\/png/i.test(src) ? 'PNG' : /^data:image\/jpe?g/i.test(src) ? 'JPEG' : /^data:image\/webp/i.test(src) ? 'WEBP' : null);

/** Build the template-driven document (separate from saving so it can be checked outside a browser). */
export async function buildReportPdf(o: ReportPdfInput) {
  const [{ jsPDF, GState }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: o.landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const { top, x: M, bottom } = o.margins;
  const inner = W - 2 * M;
  const GAP = 2.25;
  const toneOf = (t: 'ink' | 'muted' | 'accent'): RGB => (t === 'accent' ? o.accent : t === 'muted' ? MUTED : INK);
  type Prepared = { h: number; draw: (x: number, y: number) => void };

  /** A logo's size (its picture's shape, or the square initials badge) and how to paint it at a spot. */
  function logoMark(src: string | null, initials: string, size: 'sm' | 'md' | 'lg') {
    const h: number = LOGO_PT[size];
    const fmt = src ? imageFormat(src) : null;
    let w = h;
    let image = false;
    if (src && fmt) {
      try {
        const p = doc.getImageProperties(src);
        w = Math.min((h * p.width) / p.height, h * 2.6);
        image = true;
      } catch {
        image = false;
      }
    }
    return {
      w,
      h,
      paint: (ax: number, y: number) => {
        if (image) {
          try {
            doc.addImage(src!, fmt!, ax, y, w, h);
            return;
          } catch {
            /* fall back to the initials badge */
          }
        }
        doc.setFillColor(...o.accent);
        doc.roundedRect(ax, y, h, h, h * 0.24, h * 0.24, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(h * 0.33);
        doc.setTextColor(255, 255, 255);
        doc.text(clean(initials), ax + h / 2, y + h / 2 + h * 0.12, { align: 'center' });
      },
    };
  }

  // Each block is measured first (its height), then drawn where the layout puts it.
  function prepare(b: PdfBlock, w: number): Prepared {
    if (b.kind === 'text') {
      const fs = o.base * STYLE_SIZE[b.style];
      const bold = b.style === 'title' || b.style === 'heading';
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fs);
      const lines = doc.splitTextToSize(clean(b.text), w) as string[];
      const lh = fs * 1.3;
      return {
        h: lines.length * lh,
        draw: (x, y) => {
          doc.setFont('helvetica', bold ? 'bold' : 'normal');
          doc.setFontSize(fs);
          doc.setTextColor(...toneOf(b.tone));
          const tx = b.align === 'center' ? x + w / 2 : b.align === 'right' ? x + w : x;
          lines.forEach((line, i) => doc.text(line, tx, y + i * lh + (lh - fs) / 2 + fs * 0.82, { align: b.align }));
        },
      };
    }
    if (b.kind === 'logo') {
      const m = logoMark(b.src, b.initials, b.size);
      return {
        h: m.h,
        draw: (x, y) => {
          // "Both sides" across the full width: one at each end.
          if (b.pair) {
            m.paint(x, y);
            m.paint(x + w - m.w, y);
            return;
          }
          m.paint(b.align === 'center' ? x + (w - m.w) / 2 : b.align === 'right' ? x + w - m.w : x, y);
        },
      };
    }
    if (b.kind === 'divider') {
      const h = b.line === 'accent' ? 6 : b.line === 'double' ? 3 : 0.75;
      return {
        h,
        draw: (x, y) => {
          if (b.line === 'accent') {
            doc.setFillColor(...o.accent);
            doc.roundedRect(x, y, w, 2.25, 1, 1, 'F');
            doc.setDrawColor(...LINE);
            doc.setLineWidth(0.6);
            doc.line(x, y + 5.4, x + w, y + 5.4);
          } else if (b.line === 'double') {
            doc.setDrawColor(...INK);
            doc.setLineWidth(1.1);
            doc.line(x, y, x + w, y);
            doc.setLineWidth(0.4);
            doc.line(x, y + 3, x + w, y + 3);
          } else {
            doc.setDrawColor(...LINE);
            doc.setLineWidth(0.6);
            doc.line(x, y + 0.4, x + w, y + 0.4);
          }
        },
      };
    }
    if (b.kind === 'summary') {
      const per = Math.min(b.items.length, o.landscape ? 10 : 6);
      const gap = 4.5;
      const bw = (w - gap * (per - 1)) / per;
      const bh = 28;
      const rows = Math.ceil(b.items.length / per);
      return {
        h: 4.5 + rows * (bh + gap) - gap,
        draw: (x, y) => {
          b.items.forEach(([label, value], i) => {
            const bx = x + (i % per) * (bw + gap);
            const by = y + 4.5 + Math.floor(i / per) * (bh + gap);
            doc.setDrawColor(...LINE);
            doc.setLineWidth(0.6);
            doc.roundedRect(bx, by, bw, bh, 3.5, 3.5);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(o.base * 1.35);
            doc.setTextColor(...INK);
            doc.text(clean(value), bx + 6.5, by + 12.5);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(o.base * 0.78);
            doc.setTextColor(...MUTED);
            doc.text(clean(label), bx + 6.5, by + 22.5, { maxWidth: bw - 10 });
          });
        },
      };
    }
    // Signatures: a line per signer with the name (if any) and caption under it.
    const sw = 127.5;
    const sgap = 18;
    const fs = o.base * 0.9;
    const named = b.signers.some((s) => s.name);
    return {
      h: 25.5 + 4 + (named ? 2 : 1) * fs * 1.35,
      draw: (x, y) => {
        const n = b.signers.length;
        const total = n * sw + (n - 1) * sgap;
        const spread = b.align === 'spread' && n > 1;
        const startX = b.align === 'left' ? x : b.align === 'right' || n === 1 ? x + w - total : x;
        const step = spread ? (w - sw) / (n - 1) : sw + sgap;
        b.signers.forEach((s, i) => {
          const sx = startX + i * step;
          const ly = y + 25.5;
          doc.setDrawColor(138, 142, 149);
          doc.setLineWidth(0.6);
          doc.line(sx, ly, sx + sw, ly);
          let ty = ly + 4 + fs;
          if (s.name) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fs);
            doc.setTextColor(...INK);
            doc.text(clean(s.name), sx + sw / 2, ty, { align: 'center' });
            ty += fs * 1.35;
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(fs);
          doc.setTextColor(...MUTED);
          doc.text(clean(s.label || 'Signature'), sx + sw / 2, ty, { align: 'center' });
        });
      },
    };
  }
  const stack = (blocks: PdfBlock[], w: number) => {
    const items = blocks.map((b) => prepare(b, w));
    return { h: items.reduce((s, it) => s + it.h, 0) + GAP * Math.max(0, items.length - 1), draw: (x: number, y: number) => void items.reduce((yy, it) => (it.draw(x, yy), yy + it.h + GAP), y) };
  };
  // Left / centre / right columns, 1 : 2.2 : 1 as on screen; each column centred on the tallest.
  const unit = (inner - 2 * 9) / 4.2;
  const colX = [M, M + unit + 9, M + unit * 3.2 + 18];
  const colW = [unit, unit * 2.2, unit];
  const columns = (c: Columns) => {
    const parts = [c.left, c.center, c.right].map((bl, i) => stack(bl, colW[i]!));
    const any = c.left.length + c.center.length + c.right.length > 0;
    const h = any ? Math.max(...parts.map((p) => p.h)) : 0;
    return { h, draw: (y: number) => parts.forEach((p, i) => p.draw(colX[i]!, y + (h - p.h) / 2)) };
  };
  const pageText = (blocks: PdfBlock[], page: number, pages: number): PdfBlock[] => blocks.map((b) => (b.kind === 'text' ? { ...b, text: b.text.replace(/\{page\}/g, String(page)).replace(/\{pages\}/g, String(pages)) } : b));
  const withPages = (z: Zone, p: number, n: number): Zone => ({ left: pageText(z.left, p, n), center: pageText(z.center, p, n), right: pageText(z.right, p, n), band: pageText(z.band, p, n) });
  const zone = (z: Zone, bandFirst: boolean) => {
    const cols = columns(z);
    const band = stack(z.band, inner);
    const gap = cols.h && z.band.length ? 6 : 0;
    return {
      h: cols.h + band.h + gap,
      draw: (y: number) => {
        if (bandFirst) {
          band.draw(M, y);
          cols.draw(y + band.h + gap);
        } else {
          cols.draw(y);
          band.draw(M, y + cols.h + gap);
        }
      },
    };
  };

  // Heights with two-digit page numbers, so the table leaves the right room.
  const headerZ = zone(withPages(o.header, 99, 99), false);
  const headerH = headerZ.h ? headerZ.h + 7.5 : 0;
  const footerZ = zone(withPages(o.footer, 99, 99), true);
  const footerH = footerZ.h ? footerZ.h + 6 : 0;

  // First page: header (drawn at the end with the page numbers), then what comes before the table.
  let y = top + headerH;
  if (o.before.length) {
    const before = stack(o.before, inner);
    before.draw(M, y);
    y += before.h + 7.5;
  }

  // Table
  const n = o.table.columns.length;
  const columnStyles: Record<number, { halign?: 'right'; cellWidth?: number }> = {};
  o.table.numeric.forEach((num, i) => {
    if (num) columnStyles[i] = { halign: 'right' };
  });
  // Column widths the report asked for: shares of the page, so a name column keeps its room and a rating column
  // doesn't take more than it needs.
  if (o.table.widths?.length === n) {
    const total = o.table.widths.reduce((a, b) => a + b, 0) || 1;
    o.table.widths.forEach((w, i) => (columnStyles[i] = { ...columnStyles[i], cellWidth: (w / total) * inner }));
  }
  const rowLines = o.table.lines === 'grid' ? 0.4 : { top: 0, right: 0, bottom: 0.4, left: 0 };
  const bodyOf = (g: PdfGroup) => [
    ...(g.heading ? [[{ content: clean(g.heading), colSpan: n, styles: { fillColor: (g.shade ? [236, 234, 229] : [242, 241, 238]) as RGB, fontStyle: 'bold' as const } }]] : []),
    ...g.rows.map((r, ri) =>
      r.map((c) => {
        const merged = c != null && typeof c === 'object';
        const strong = g.strong?.includes(ri);
        const styles = { ...(g.shade ? { fillColor: [250, 250, 248] as RGB } : {}), ...(merged ? { valign: 'middle' as const, halign: 'center' as const } : {}), ...(strong ? { fillColor: [242, 241, 238] as RGB, fontStyle: 'bold' as const } : {}) };
        return merged ? { content: clean(c.content), rowSpan: c.rowSpan, styles } : { content: clean(c), styles };
      }),
    ),
    ...(g.subtotal ? [[{ content: clean(g.subtotal), colSpan: n, styles: { halign: 'right' as const, textColor: MUTED, fontSize: o.base * 0.85 } }]] : []),
  ];
  const tableOptions = {
    head: o.table.head
      ? o.table.head.map((row) => row.map((c) => ({ content: clean(c.label), colSpan: c.colSpan, rowSpan: c.rowSpan, styles: { halign: c.col === null ? ('center' as const) : o.table.numeric[c.col] ? ('right' as const) : ('left' as const), valign: 'middle' as const } })))
      : [o.table.columns.map(clean)],
    margin: { left: M, right: M, top: top + (o.header.repeat ? headerH : 0) + 4, bottom: bottom + footerH + 6 },
    styles: { font: 'helvetica', fontSize: o.base * (n > 14 ? 0.82 : 0.92), cellPadding: 3, overflow: 'linebreak' as const, lineColor: LINE, lineWidth: rowLines, textColor: INK, valign: 'top' as const },
    headStyles: o.table.headerFill
      ? { fillColor: [242, 241, 238] as RGB, textColor: INK, fontStyle: 'bold' as const }
      : { fillColor: [255, 255, 255] as RGB, textColor: INK, fontStyle: 'bold' as const, lineColor: INK, lineWidth: { top: 0, right: 0, bottom: 1.1, left: 0 } },
    alternateRowStyles: o.table.rowShade ? { fillColor: [250, 250, 248] as RGB } : {},
    columnStyles,
    showHead: o.table.repeatHead ? ('everyPage' as const) : ('firstPage' as const),
    rowPageBreak: o.grouping.keepTogether ? ('avoid' as const) : ('auto' as const),
    theme: 'grid' as const,
  };
  if (!o.groups.length) {
    autoTable(doc, { ...tableOptions, startY: y, body: [[{ content: clean(o.empty), colSpan: n, styles: { halign: 'center', textColor: MUTED } }]] });
  } else if (o.grouping.newPage) {
    // Each group starts on a page of its own.
    o.groups.forEach((g, i) => autoTable(doc, { ...tableOptions, startY: i === 0 ? y : undefined, pageBreak: i === 0 ? 'auto' : 'always', body: bodyOf(g) }));
  } else {
    autoTable(doc, { ...tableOptions, startY: y, body: o.groups.flatMap(bodyOf) });
  }

  // After the table (signatures, notes): on the last page, or a new one when there's no room left.
  if (o.after.length) {
    const after = stack(o.after, inner);
    let ay = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 6;
    if (ay + after.h > H - bottom - footerH - 6) {
      doc.addPage();
      ay = top + (o.header.repeat ? headerH : 0) + 4;
    }
    after.draw(M, ay);
  }

  // Watermark, header and footer on every page, now that the page count is known.
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    if (o.watermark) {
      const w = o.watermark;
      doc.saveGraphicsState();
      doc.setGState(new GState({ opacity: w.opacity }));
      const fmt = w.image ? imageFormat(w.image) : null;
      let drawn = false;
      if (w.image && fmt) {
        try {
          const props = doc.getImageProperties(w.image);
          const iw = Math.min(W * 0.55, w.size * 4);
          const ih = (iw * props.height) / props.width;
          doc.addImage(w.image, fmt, (W - iw) / 2, (H - ih) / 2, iw, ih, undefined, 'FAST', w.angle);
          drawn = true;
        } catch {
          drawn = false;
        }
      }
      if (!drawn) {
        const text = clean(w.text ?? w.initials);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(w.size);
        doc.setTextColor(...INK);
        const tw = doc.getTextWidth(text);
        const a = (w.angle * Math.PI) / 180;
        doc.text(text, W / 2 - (Math.cos(a) * tw) / 2, H / 2 + (Math.sin(a) * tw) / 2 + w.size * 0.3, { angle: w.angle });
      }
      doc.restoreGraphicsState();
    }
    if (headerH && (p === 1 || o.header.repeat)) zone(withPages(o.header, p, pages), false).draw(top);
    // Dragged logos over the page, where they were put (mirrored for "both sides").
    for (const f of o.free ?? []) {
      if (p > 1 && !f.every) continue;
      const m = logoMark(f.src, f.initials, f.size);
      m.paint(f.x * W, f.y * H);
      if (f.pair) m.paint(W - f.x * W - m.w, f.y * H);
    }
    if (footerH) {
      const z = zone(withPages(o.footer, p, pages), true);
      z.draw(H - bottom - z.h);
    }
  }
  return doc;
}

export async function downloadReportPdf(o: ReportPdfInput) {
  const doc = await buildReportPdf(o);
  doc.save(o.filename.endsWith('.pdf') ? o.filename : `${o.filename}.pdf`);
}
