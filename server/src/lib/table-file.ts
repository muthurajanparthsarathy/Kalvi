/**
 * Reads an uploaded list — Excel (.xlsx), CSV or PDF — into one table: column names + rows keyed by them.
 *   .xlsx  unzipped here (node:zlib) and read from the sheet XML; the first sheet with recognisable column names wins.
 *   .csv   Papa Parse.
 *   .pdf   pdf.js text with positions: the line with the most known column names is the header, every later line is
 *          split into those columns by where its words sit; wrapped cells join the row above, repeated headers and
 *          page footers are dropped. Needs real text — a scanned PDF has none.
 * `known` = column names / aliases (normalised with `normHeader`) used to find the header row.
 */
import { inflateRawSync } from 'node:zlib';
import Papa from 'papaparse';
import { errors } from './errors.js';

export type Table = { headers: string[]; rows: Array<Record<string, string>>; source: 'csv' | 'xlsx' | 'pdf'; detail?: string };

const MAX_ROWS = 10_000;

/** "Roll No." / "roll_no" / "Roll number (optional)" → "roll no" / "roll no" / "roll number". */
export const normHeader = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[*_\-.:#/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function readTable(file: { buffer: Buffer; originalname: string }, known: Set<string>): Promise<Table> {
  const name = file.originalname.toLowerCase();
  if (/\.xls$/.test(name)) throw errors.badRequest('This is an old Excel file (.xls) — open it in Excel and save it as .xlsx, or use the sample');
  if (/\.(xlsx|xlsm)$/.test(name)) return readXlsx(file.buffer, known);
  if (/\.pdf$/.test(name)) return readPdf(file.buffer, known);
  if (/\.(csv|txt)$/.test(name)) return readCsv(file.buffer.toString('utf8'), known);
  throw errors.badRequest('Upload an Excel (.xlsx), CSV or PDF file');
}

// ───────────────────────────── shared ─────────────────────────────

/** Header = the row (of the first few) naming the most known columns; everything under it is data. */
function fromGrid(grid: string[][], known: Set<string>, source: Table['source'], detail?: string): Table {
  const score = (r: string[]) => r.filter((c) => known.has(normHeader(c))).length;
  let at = 0;
  let best = -1;
  grid.slice(0, 15).forEach((r, i) => {
    const s = score(r);
    if (s > best) {
      best = s;
      at = i;
    }
  });
  if (best < 2) throw errors.badRequest('We couldn’t find the column names — keep the header row from the sample (Roll number, Name, Email …)');
  const headers = uniqueHeaders(grid[at]!);
  const rows: Array<Record<string, string>> = [];
  for (const r of grid.slice(at + 1)) {
    if (!r.some((c) => c.trim())) continue;
    if (score(r) >= Math.max(2, best - 1) && r.every((c, i) => !c.trim() || normHeader(c) === normHeader(headers[i] ?? ''))) continue; // the header again
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) row[h] = (r[i] ?? '').trim();
    });
    rows.push(row);
  }
  if (!rows.length) throw errors.badRequest('The file has column names but no rows under them');
  if (rows.length > MAX_ROWS) throw errors.badRequest(`Upload up to ${MAX_ROWS.toLocaleString('en-IN')} rows at a time`);
  return { headers: headers.filter(Boolean), rows, source, detail };
}

/** Blank headers stay blank (their column is ignored); repeated ones get " 2", " 3". */
function uniqueHeaders(r: string[]) {
  const seen = new Map<string, number>();
  return r.map((c) => {
    const h = c.replace(/\s+/g, ' ').trim();
    if (!h) return '';
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return n > 1 ? `${h} ${n}` : h;
  });
}

// ───────────────────────────── CSV ─────────────────────────────

function readCsv(text: string, known: Set<string>): Table {
  const p = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
  return fromGrid(
    p.data.map((r) => r.map((c) => String(c ?? ''))),
    known,
    'csv',
  );
}

// ───────────────────────────── XLSX ─────────────────────────────

/** The files inside a zip (only the ones `want` asks for), inflated with a size cap. */
function unzip(buf: Buffer, want: (name: string) => boolean): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65_535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw errors.badRequest('This Excel file can’t be opened — save it again as .xlsx and retry');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name) || local + 30 > buf.length) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: 60 * 1024 * 1024 }) : null;
    if (!data) continue;
    total += data.length;
    if (total > 120 * 1024 * 1024) throw errors.badRequest('This Excel file is too large — upload up to 10,000 rows');
    out.set(name, data);
  }
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? _),
  );
/** All <t> text in a shared/inline string (rich text runs joined; phonetic hints skipped). */
const textOf = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1]!)).join('');
const attr = (tag: string, a: string) => new RegExp(`\\b${a}="([^"]*)"`).exec(tag)?.[1];
const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function readXlsx(buf: Buffer, known: Set<string>): Table {
  const files = unzip(buf, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const wb = files.get('xl/workbook.xml')?.toString('utf8');
  if (!wb) throw errors.badRequest('This doesn’t look like an Excel workbook — save it as .xlsx and retry');
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id') ?? '', (attr(m[0], 'Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/')]));
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!));
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unxml(attr(m[0], 'name') ?? ''), path: target.get(attr(m[0], 'r:id') ?? '') ?? '' }));

  let firstError: unknown = null;
  for (const sh of sheets) {
    const xml = files.get(sh.path)?.toString('utf8');
    if (!xml) continue;
    const grid: string[][] = [];
    let rowNo = 0;
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = Number(attr(rm[1]!, 'r')) || rowNo + 1;
      rowNo = r;
      if (r > MAX_ROWS + 20) break;
      const cells: string[] = [];
      let col = 0;
      for (const cm of rm[2]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[1]!, 'r');
        col = ref ? colIndex(ref) : col;
        const t = attr(cm[1]!, 't');
        const body = cm[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value = '';
        if (t === 's') value = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') value = textOf(body);
        else if (t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (v != null) {
          const s = unxml(v);
          const num = Number(s);
          // Numbers keep their digits (mobile numbers, years) — no "9.4E9" or "2026.0".
          value = t !== 'str' && t !== 'e' && s !== '' && Number.isFinite(num) ? (Number.isInteger(num) ? BigInt(Math.round(num)).toString() : String(num)) : s;
        }
        if (col < 200) cells[col] = value;
        col++;
      }
      grid[r - 1] = Array.from(cells, (c) => c ?? '');
    }
    const rows = Array.from(grid, (r) => r ?? []);
    if (!rows.some((r) => r.length)) continue;
    try {
      return fromGrid(rows, known, 'xlsx', sheets.length > 1 ? `Sheet “${sh.name}”` : undefined);
    } catch (e) {
      firstError ??= e;
    }
  }
  throw firstError ?? errors.badRequest('The workbook has no rows');
}

// ───────────────────────────── PDF ─────────────────────────────

type Chunk = { text: string; x0: number; x1: number; y: number; h: number };

async function loadPdf(data: Uint8Array) {
  // Running pdf.js in this process (no worker thread): importing the worker module registers it.
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
}

/** One page → its lines (top to bottom), each a list of word groups (left to right). */
async function pageLines(page: { getTextContent: () => Promise<{ items: unknown[] }> }): Promise<Chunk[][]> {
  const content = await page.getTextContent();
  const items = (content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>)
    .filter((i) => i.str && i.str.trim() && i.transform)
    .map((i) => {
      const h = Math.abs(i.height || i.transform![3]!) || 8;
      return { text: i.str!, x0: i.transform![4]!, x1: i.transform![4]! + (i.width ?? i.str!.length * h * 0.5), y: i.transform![5]!, h };
    });
  // Lines: items whose baselines sit within half a line of each other.
  items.sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const lines: Chunk[][] = [];
  for (const it of items) {
    const line = lines.find((l) => Math.abs(l[0]!.y - it.y) <= Math.max(2, Math.min(l[0]!.h, it.h) * 0.5));
    if (line) line.push(it);
    else lines.push([it]);
  }
  // Inside a line, words close together form one chunk (a cell's text).
  return lines
    .sort((a, b) => b[0]!.y - a[0]!.y)
    .map((l) => {
      l.sort((a, b) => a.x0 - b.x0);
      const out: Chunk[] = [];
      for (const it of l) {
        const last = out[out.length - 1];
        const gap = last ? it.x0 - last.x1 : Infinity;
        if (last && gap < Math.max(2.5, it.h * 0.6)) {
          last.text += (gap > it.h * 0.12 && !last.text.endsWith(' ') && !it.text.startsWith(' ') ? ' ' : '') + it.text;
          last.x1 = Math.max(last.x1, it.x1);
        } else out.push({ ...it });
      }
      return out.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text);
    });
}

async function readPdf(buf: Buffer, known: Set<string>): Promise<Table> {
  let doc;
  try {
    doc = await loadPdf(new Uint8Array(buf));
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw errors.badRequest('This PDF is password-protected — remove the password and upload it again');
    throw errors.badRequest('This PDF can’t be opened — export it again, or upload the Excel sample instead');
  }
  const pages = Math.min(doc.numPages, 300);
  const all: Array<{ page: number; line: Chunk[] }> = [];
  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    for (const line of await pageLines(page)) all.push({ page: p, line });
    page.cleanup();
  }
  await doc.destroy();
  if (!all.length) throw errors.badRequest('This PDF has no text we can read — it may be a scanned image. Upload the Excel or CSV version instead');

  // The header: the line (or a line plus the one under it, for wrapped names) naming the most known columns.
  const scoreOf = (l: Chunk[]) => l.filter((c) => known.has(normHeader(c.text))).length;
  const joinLines = (a: Chunk[], b: Chunk[]) =>
    a.map((c) => {
      const under = b.filter((d) => d.x0 < c.x1 && d.x1 > c.x0);
      return under.length ? { ...c, text: `${c.text} ${under.map((d) => d.text).join(' ')}`, x0: Math.min(c.x0, ...under.map((d) => d.x0)), x1: Math.max(c.x1, ...under.map((d) => d.x1)) } : c;
    });
  let head: { at: number; chunks: Chunk[]; span: number; score: number } | null = null;
  all.slice(0, 400).forEach((x, i) => {
    const one = scoreOf(x.line);
    if (!head || one > head.score) head = { at: i, chunks: x.line, span: 1, score: one };
    const next = all[i + 1];
    if (next && next.page === x.page && Math.abs(x.line[0]!.y - next.line[0]!.y) < x.line[0]!.h * 1.6) {
      const two = joinLines(x.line, next.line);
      const s = scoreOf(two);
      if (s > head.score) head = { at: i, chunks: two, span: 2, score: s };
    }
  });
  const h = head as { at: number; chunks: Chunk[]; span: number; score: number } | null;
  if (!h || h.score < 2) throw errors.badRequest('We couldn’t find the column names in this PDF — use the layout of the PDF sample, or upload the Excel sample instead');
  const cols = h.chunks;
  const headers = uniqueHeaders(cols.map((c) => c.text));
  // Each column reaches halfway to its neighbours.
  const edges = cols.map((c, i) => ({ from: i === 0 ? -Infinity : (cols[i - 1]!.x1 + c.x0) / 2, to: i === cols.length - 1 ? Infinity : (c.x1 + cols[i + 1]!.x0) / 2 }));
  const columnOf = (c: Chunk) => {
    let best = 0;
    let most = -Infinity;
    edges.forEach((e, i) => {
      const overlap = Math.min(c.x1, e.to) - Math.max(c.x0, e.from);
      if (overlap > most) {
        most = overlap;
        best = i;
      }
    });
    return best;
  };
  const headerKey = cols.map((c) => normHeader(c.text)).join('|');
  const isHeaderAgain = (l: Chunk[]) => scoreOf(l) >= Math.max(2, h.score - 1) && l.every((c) => cols.some((k) => normHeader(k.text).startsWith(normHeader(c.text))));

  type Row = { cells: string[]; page: number; y: number; lh: number };
  const rows: Row[] = [];
  for (let i = h.at + h.span; i < all.length; i++) {
    const { page, line } = all[i]!;
    if (isHeaderAgain(line) || line.map((c) => normHeader(c.text)).join('|') === headerKey) continue;
    if (i + 1 < all.length && isHeaderAgain(joinLines(line, all[i + 1]!.line)) && all[i + 1]!.page === page) {
      i++;
      continue;
    }
    const cells: string[] = Array(cols.length).fill('');
    for (const c of line) {
      const k = columnOf(c);
      cells[k] = cells[k] ? `${cells[k]} ${c.text}` : c.text;
    }
    const filled = cells.filter(Boolean).length;
    const prev = rows[rows.length - 1];
    const y = line[0]!.y;
    const lh = Math.max(...line.map((c) => c.h));
    // A wrapped cell: a short line just under the previous row, its first column empty → joins that row.
    if (prev && prev.page === page && !cells[0] && filled < cols.length / 2 && prev.y - y < Math.max(prev.lh, lh) * 1.9) {
      cells.forEach((v, k) => {
        if (!v) return;
        const before = prev.cells[k] ?? '';
        // Emails and codes wrap mid-word — join those without a space.
        const tight = /mail/.test(normHeader(headers[k] ?? '')) || /[@._\-/]$/.test(before) || /^[@._\-]/.test(v) || before.includes('@') || v.includes('@');
        prev.cells[k] = before ? (tight ? before + v : `${before} ${v}`) : v;
      });
      prev.y = y;
      continue;
    }
    if (filled < 2) continue; // titles, page numbers, notes
    rows.push({ cells, page, y, lh });
  }
  const grid = [headers, ...rows.map((r) => r.cells)];
  return fromGrid(grid, known, 'pdf', `${pages} page${pages === 1 ? '' : 's'}`);
}
