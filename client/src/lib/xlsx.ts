/**
 * Minimal .xlsx writer (no dependency): one or more sheets, bold shaded header row, frozen header,
 * column widths, numbers stored as numbers. Packed as a stored (uncompressed) zip.
 * Upload samples also get Excel's own checks: drop-down lists, rules with a message when a cell is wrong, a tip when a
 * cell is picked, and cells that turn red (required but empty, repeated) — so a list is right before it's uploaded.
 */
/**
 * A check on one column, for rows 2 … `lastRow`. `list`: picked from these (or `ref`, a range like `Lists!$A$2:$A$9`);
 * `custom`: an Excel formula that must be true — `{c}` is the column's first cell (A2), `{col}` its whole range;
 * `whole`: a whole number between two values. `tip` shows when the cell is picked; `error` when what's typed is wrong.
 */
export type Validation = { col: number; list?: string[]; ref?: string; custom?: string; whole?: [number, number]; tip?: [string, string]; error?: [string, string]; soft?: boolean };
/** Cells shown red: `duplicates` (the same value twice in the column) or `formula` true (same placeholders; `{row}` = the row's cells). */
export type Highlight = { col: number; duplicates?: boolean; formula?: string };
/**
 * `merges`: [firstRow, col, lastRow] over `rows` (0-based) — the value sits in the first row, centred vertically.
 * `heads`: two heading rows in place of `columns` (a heading spanning several columns over theirs); `strong`: rows
 * (0-based, as `rows`) drawn bold and shaded — a total.
 */
export type Sheet = {
  name: string;
  columns: string[];
  heads?: Array<Array<{ label: string; colSpan: number; rowSpan: number }>>;
  strong?: number[];
  rows: Array<Array<string | number | null | undefined>>;
  merges?: Array<[number, number, number]>;
  validations?: Validation[];
  highlights?: Highlight[];
  /** Columns whose heading is marked as must-fill (green). */
  required?: number[];
  /** Last row the checks cover (default: the rows + 1,000). */
  lastRow?: number;
  /** Kept in the file for the drop-downs, out of sight. */
  hidden?: boolean;
};

const enc = new TextEncoder();
const xml = (v: string) =>
  v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const col = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const sheetName = (n: string, i: number) => (n.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || `Sheet${i + 1}`);

function sheetXml(s: Sheet) {
  const widths = s.columns.map((c, i) => Math.min(60, Math.max(c.length, ...s.rows.slice(0, 500).map((r) => String(r[i] ?? '').length)) + 2));
  const required = new Set((s.required ?? []).map((i) => col(i)));
  const merges = (s.merges ?? []).filter(([a, , b]) => b > a);
  // Heading rows: one (the columns), or the two of `heads`; the rows start under them.
  const H = s.heads?.length ?? 1;
  const first = H + 1;
  const anchors = new Set(merges.map(([r, c]) => `${col(c)}${r + first}`));
  const strong = new Set(s.strong ?? []);
  const cell = (v: string | number | null | undefined, ref: string, kind: 'head' | 'strong' | null = null) => {
    if (v == null || v === '') return '';
    const style = kind === 'head' ? (required.has(ref.replace(/\d+$/, '')) ? ' s="3"' : ' s="1"') : kind === 'strong' ? ' s="1"' : anchors.has(ref) ? ' s="2"' : '';
    if (typeof v === 'number' && Number.isFinite(v) && kind !== 'head') return `<c r="${ref}"${style}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  };
  // Lay the heading rows out on a grid: a heading over several columns (or down both rows) takes its cells and is merged.
  const headMerges: string[] = [];
  const headGrid: Array<Array<string | undefined>> = Array.from({ length: H }, () => []);
  if (s.heads) {
    const taken = Array.from({ length: H }, () => new Set<number>());
    s.heads.forEach((row, r) => {
      let c = 0;
      for (const h of row) {
        while (taken[r]!.has(c)) c++;
        headGrid[r]![c] = h.label;
        for (let dr = 0; dr < h.rowSpan; dr++) for (let dc = 0; dc < h.colSpan; dc++) taken[r + dr]?.add(c + dc);
        if (h.colSpan > 1 || h.rowSpan > 1) headMerges.push(`${col(c)}${r + 1}:${col(c + h.colSpan - 1)}${r + h.rowSpan}`);
        c += h.colSpan;
      }
    });
  } else headGrid[0] = [...s.columns];
  const head = headGrid.map((row, r) => `<row r="${r + 1}">${s.columns.map((_, i) => cell(row[i], `${col(i)}${r + 1}`, 'head')).join('')}</row>`).join('');
  const body = s.rows.map((r, ri) => `<row r="${ri + first}">${s.columns.map((_, ci) => cell(r[ci], `${col(ci)}${ri + first}`, strong.has(ri) ? 'strong' : null)).join('')}</row>`).join('');
  const allMerges = [...headMerges, ...merges.map(([a, c, b]) => `${col(c)}${a + first}:${col(c)}${b + first}`)];
  const mergeXml = allMerges.length ? `<mergeCells count="${allMerges.length}">${allMerges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '';
  // Checks and red cells cover the rows typed in later too.
  const last = s.lastRow ?? s.rows.length + 1000 + first - 1;
  const range = (c: number) => `${col(c)}${first}:${col(c)}${last}`;
  const fill = (f: string, c: number) =>
    f
      .replace(/\{c\}/g, `${col(c)}${first}`)
      .replace(/\{col\}/g, `$${col(c)}$${first}:$${col(c)}$${last}`)
      .replace(/\{row\}/g, `$A${first}:$${col(s.columns.length - 1)}${first}`);
  let priority = 0;
  const cf = (s.highlights ?? [])
    .map((h) =>
      h.duplicates
        ? `<conditionalFormatting sqref="${range(h.col)}"><cfRule type="duplicateValues" dxfId="0" priority="${++priority}"/></conditionalFormatting>`
        : h.formula
          ? `<conditionalFormatting sqref="${range(h.col)}"><cfRule type="expression" dxfId="0" priority="${++priority}"><formula>${xml(fill(h.formula, h.col))}</formula></cfRule></conditionalFormatting>`
          : '',
    )
    .join('');
  const dv = (s.validations ?? []).map((v) => {
    // `soft`: Excel warns but lets the value stay (a new section, a year outside the list).
    const msg = `${v.soft ? ' errorStyle="warning"' : ''}${v.tip ? ` showInputMessage="1" promptTitle="${xml(v.tip[0].slice(0, 32))}" prompt="${xml(v.tip[1].slice(0, 250))}"` : ''}${v.error ? ` showErrorMessage="1" errorTitle="${xml(v.error[0].slice(0, 32))}" error="${xml(v.error[1].slice(0, 250))}"` : ''}`;
    if (v.list || v.ref) {
      const inline = !!v.list && v.list.join(',').length < 250 && !v.list.some((x) => x.includes(','));
      const f1 = inline ? `"${v.list!.join(',')}"` : (v.ref ?? '""');
      return `<dataValidation type="list" allowBlank="1"${msg} sqref="${range(v.col)}"><formula1>${xml(f1)}</formula1></dataValidation>`;
    }
    if (v.whole) return `<dataValidation type="whole" operator="between" allowBlank="1"${msg} sqref="${range(v.col)}"><formula1>${v.whole[0]}</formula1><formula2>${v.whole[1]}</formula2></dataValidation>`;
    if (v.custom) return `<dataValidation type="custom" allowBlank="1"${msg} sqref="${range(v.col)}"><formula1>${xml(fill(v.custom, v.col))}</formula1></dataValidation>`;
    return `<dataValidation type="none" allowBlank="1"${msg} sqref="${range(v.col)}"/>`;
  });
  const dvXml = dv.length ? `<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${H}" topLeftCell="A${first}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${head}${body}</sheetData>${mergeXml}${cf}${dvXml}</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F1EE"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE7E3"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf><font><color rgb="FFB42318"/></font><fill><patternFill><bgColor rgb="FFFDE7E4"/></patternFill></fill></dxf></dxfs></styleSheet>`;

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Stored (method 0) zip. */
function zip(files: Array<{ name: string; data: Uint8Array }>): Blob {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true);
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function xlsxBlob(sheets: Sheet[]): Blob {
  const names = sheets.map((s, i) => sheetName(s.name, i));
  const files = [
    {
      name: '[Content_Types].xml',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
      ),
    },
    { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}"${sheets[i]!.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      ),
    },
    { name: 'xl/styles.xml', data: enc.encode(STYLES) },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s)) })),
  ];
  return zip(files);
}

export function downloadXlsx(filename: string, sheets: Sheet[]) {
  const url = URL.createObjectURL(xlsxBlob(sheets));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
