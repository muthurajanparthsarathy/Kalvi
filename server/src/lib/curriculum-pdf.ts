/**
 * Reads a curriculum PDF (Anna University's affiliated-college curricula, or a college's own in the same shape) into courses.
 *
 * The PDFs are text (not scans): one table per semester — S.No · Course code · Course title/name · [Course type] · Category ·
 * L T P · Total contact periods · Credits · [Category] — then elective lists (verticals, open electives, management,
 * mandatory courses) in the same table shape, and the syllabus after that (not read).
 * Every table is read from the column names printed above it, so R2021 (capitals, category before L T P) and R2025
 * (course type, category last) both work:
 *   - a row is anchored on the line holding its numbers (periods / credits); the wrapped title lines above and below it,
 *     the S.No and split code pieces ("CS33" "51") join the nearest row;
 *   - "Semester – V II" headings set the semester; "Vertical 1: Data Science", "Open electives – I", "Mandatory courses I"
 *     start elective lists (no semester); "For Honours degree" / "For Minor degree" under a semester become groups in it;
 *   - each table's TOTAL line is kept, so the list can be checked against what the PDF says;
 *   - R2025's elective "streams" grid (names only) is read when there are no elective tables.
 */
import { createHash } from 'node:crypto';
import { errors } from './errors.js';

export type ParsedCourse = {
  semester: number | null;
  group: string | null;
  code: string;
  title: string;
  type: string | null; // as printed: T, L, LIT, PW, CDP … (R2021: from THEORY / PRACTICALS)
  category: string | null; // BS, HUM, ES (PC), PCC, HSMC …
  lectures: number | null;
  tutorials: number | null;
  practicals: number | null;
  periods: number | null;
  credits: number | null;
  /** Offered to some students only (NCC credit course) — not counted in the semester's credits. */
  optional?: boolean;
  /** Reading doubts the check list shows ("the code looks incomplete"). */
  doubts?: string[];
};

export type ParsedCurriculum = {
  programme: string | null;
  regulationYear: number | null;
  courses: ParsedCourse[];
  /** Credits each semester's TOTAL line states (semester → credits). */
  semesterTotals: Record<number, number>;
  /** "Total credits for the programme". */
  totalCredits: number | null;
  pages: number;
  /** The page the syllabus starts on (null: the PDF has none after its tables). */
  syllabusFrom: number | null;
  fingerprint: string;
};

export type Chunk = { text: string; x0: number; x1: number; y: number; h: number };
export type Line = { page: number; y: number; chunks: Chunk[]; text: string };
type Section = 'theory' | 'practical' | null;

const MAX_PAGES = 80; // the curriculum part; syllabus pages after it are skipped

export const fingerprintOf = (buf: Buffer | Uint8Array) => createHash('sha256').update(buf).digest('hex');

export async function loadPdf(data: Uint8Array) {
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
}

/** One page → lines top to bottom; words close together on a line form one chunk. */
export async function readLines(page: { getTextContent: () => Promise<{ items: unknown[] }> }, pageNo: number): Promise<Line[]> {
  const content = await page.getTextContent();
  const items = (content.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>)
    .filter((i) => i.str && i.str.trim() && i.transform)
    .map((i) => {
      const h = Math.abs(i.height || i.transform![3]!) || 8;
      return { text: i.str!, x0: i.transform![4]!, x1: i.transform![4]! + (i.width ?? i.str!.length * h * 0.5), y: i.transform![5]!, h };
    });
  items.sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const rows: Chunk[][] = [];
  for (const it of items) {
    const row = rows.find((r) => Math.abs(r[0]!.y - it.y) <= 2.5);
    if (row) row.push(it);
    else rows.push([it]);
  }
  return rows
    .sort((a, b) => b[0]!.y - a[0]!.y)
    .map((r) => {
      r.sort((a, b) => a.x0 - b.x0);
      const out: Chunk[] = [];
      for (const it of r) {
        const last = out[out.length - 1];
        const gap = last ? it.x0 - last.x1 : Infinity;
        if (last && gap < Math.max(2, it.h * 0.45)) {
          last.text += (gap > it.h * 0.12 && !last.text.endsWith(' ') && !it.text.startsWith(' ') ? ' ' : '') + it.text;
          last.x1 = Math.max(last.x1, it.x1);
        } else out.push({ ...it });
      }
      const chunks = out.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter((c) => c.text);
      return { page: pageNo, y: r[0]!.y, chunks, text: chunks.map((c) => c.text).join(' ') };
    })
    .filter((l) => l.chunks.length);
}

// ───────────────────────────── columns ─────────────────────────────

type Cols = {
  codeEnd: number; // chunks starting left of this (and code-like) are code pieces
  titleEnd: number; // …then title text up to here
  typeEnd: number | null; // R2025 "Course type" column
  catLeft: boolean; // R2021: category sits between the title and L T P
  catEnd: number | null;
  periodsEnd: number; // centre-based from here on
  tcpEnd: number;
  creditsEnd: number; // anything right of this is the category (R2025)
  hasCatRight: boolean;
};

const centre = (c: Chunk) => (c.x0 + c.x1) / 2;
const isCodeHeader = (t: string) => /^code$/i.test(t) || /course code$/i.test(t);

/** Lines i … i+4 (one table header printed over up to five lines) → the columns, or null. */
function headerAt(lines: Line[], i: number): { cols: Cols; end: number } | null {
  const first = lines[i]!;
  const win: Line[] = [];
  // Column names never hold digits: the window ends at the first data row (whose "T" / "L" type would pass for L T P).
  for (let k = i; k < Math.min(lines.length, i + 6); k++) {
    const l = lines[k]!;
    const prev = win[win.length - 1];
    if (l.page !== first.page || first.y - l.y > 48 || /\d/.test(l.text) || (prev && prev.y - l.y > 12) || semesterOf(l.text)) break;
    win.push(l);
  }
  if (!win.length) return null;
  // Header words can come out glued ("L-T- P TCP", "COURSE TITLE"): split them, placing each word by its share of the chunk.
  const chunks = win.flatMap((l) =>
    l.chunks.flatMap((c) => {
      // …and glued without a space at all ("CreditsCategory").
      const text = c.text.replace(/([a-z])([A-Z])/g, '$1 $2');
      const words = [...text.matchAll(/[^\s\-–/]+/g)];
      if (words.length < 2) return [c];
      const per = (c.x1 - c.x0) / Math.max(1, text.length);
      return words.map((w) => ({ ...c, text: w[0], x0: c.x0 + w.index! * per, x1: c.x0 + (w.index! + w[0].length) * per }));
    }),
  );
  const find = (re: RegExp) => chunks.find((c) => re.test(c.text));
  const code = chunks.find((c) => isCodeHeader(c.text));
  const credits = find(/^credits?$/i) ?? find(/credits?$/i);
  const titleChunk = find(/title|name$/i);
  const letters = chunks.filter((c) => /^(L|T|P)$/.test(c.text));
  if (!code || !credits || !titleChunk || !letters.length) return null;
  if (code.x0 > titleChunk.x0) return null;
  // "Course" printed just left of "Name" / over "TITLE" starts the title column.
  const titleLead = chunks.filter((c) => /^course$/i.test(c.text) && c.x0 < titleChunk.x0 && titleChunk.x0 - c.x1 < 20 && Math.abs(c.y - titleChunk.y) < 3)[0];
  const titleX = titleLead ? titleLead.x0 : titleChunk.x0;
  const type = find(/^type$/i);
  const typeLead = type ? chunks.find((c) => /^course$/i.test(c.text) && Math.abs(c.x0 - type.x0) < 14 && c.y > type.y) : undefined;
  const typeX = type ? Math.min(type.x0, typeLead?.x0 ?? Infinity) : null;
  const cat = chunks.filter((c) => /^(category|cate|gory|cate\s*gory)$/i.test(c.text)).sort((a, b) => a.x0 - b.x0)[0];
  const lx = Math.min(...letters.map((c) => c.x0));
  const px = Math.max(...letters.map((c) => c.x0));
  const tcp = find(/^(tcp|contact|total contact|contact periods)$/i) ?? find(/contact/i);
  const tcpC = tcp ? centre(tcp) : (px + centre(credits)) / 2;
  const catLeft = !!cat && cat.x0 < lx;
  const catRight = !!cat && cat.x0 > credits.x0;
  const afterTitle = [typeX, catLeft ? cat!.x0 : null, lx].filter((v): v is number => v != null).sort((a, b) => a - b)[0]!;
  const cols: Cols = {
    codeEnd: code.x0 + (titleX - code.x0) * 0.4,
    titleEnd: afterTitle - 8,
    typeEnd: typeX != null ? (catLeft ? (typeX + cat!.x0) / 2 + 10 : (typeX + lx) / 2 + 6) : null,
    catLeft,
    catEnd: catLeft ? (cat!.x0 + lx) / 2 + 4 : null,
    periodsEnd: (px + tcpC) / 2,
    tcpEnd: (tcpC + centre(credits)) / 2,
    creditsEnd: catRight ? (centre(credits) + centre(cat!)) / 2 : Infinity,
    hasCatRight: catRight,
  };
  return { cols, end: i + win.length - 1 };
}

type Band = 'sno' | 'code' | 'title' | 'type' | 'cat' | 'periods' | 'tcp' | 'credits';

function bandOf(c: Chunk, cols: Cols): Band {
  const mid = centre(c);
  const left = cols.typeEnd ?? cols.catEnd ?? cols.titleEnd;
  if (c.x0 >= left - 2 && mid >= (cols.catEnd ?? cols.typeEnd ?? cols.titleEnd)) {
    if (mid < cols.periodsEnd) return 'periods';
    if (mid < cols.tcpEnd) return 'tcp';
    if (mid < cols.creditsEnd) return 'credits';
    return 'cat';
  }
  if (c.x0 < cols.codeEnd) {
    if (/^\d{1,3}\.?$/.test(c.text) && c.x0 < cols.codeEnd - 18) return 'sno';
    if (/^[A-Z0-9]{1,10}(\s[A-Z0-9]{1,8}){0,3}$/.test(c.text)) return 'code';
    return /^\d{1,3}\.?$/.test(c.text) ? 'sno' : 'title';
  }
  if (c.x0 < cols.titleEnd) return 'title';
  if (cols.typeEnd != null && c.x0 < cols.typeEnd) return 'type';
  if (cols.catEnd != null && c.x0 < cols.catEnd) return 'cat';
  return mid < cols.periodsEnd ? 'periods' : mid < cols.tcpEnd ? 'tcp' : mid < cols.creditsEnd ? 'credits' : 'cat';
}

// ───────────────────────────── text helpers ─────────────────────────────

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
const NUMERIC = /^[\d.\s\-–—]+$|^-{1,3}$/;
const isNumericChunk = (t: string) => NUMERIC.test(t) && /[\d-]/.test(t);
const num = (s: string) => {
  const m = s.replace(/\s+/g, '').match(/^\d+(\.\d+)?$/);
  return m ? Number(m[0]) : null;
};
/** Tamil (and other non-Latin) text printed beside the English title is dropped; markers like $ # * ^ go too. */
const cleanTitle = (s: string) =>
  s
    .replace(/[஀-௿]+/g, ' ')
    .replace(/[$#*^@&]+/g, ' ')
    .replace(/\s+([,):])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s*[–—-]\s*/g, (m) => (m.trim() === '-' && !/\s/.test(m) ? '-' : ' – '))
    .replace(/\s+/g, ' ')
    .replace(/^[\s/–-]+|[\s/–-]+$/g, '')
    .trim();
const cleanCategory = (s: string) => {
  const t = s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\)\s*-\s*/g, ') – ').trim();
  return !t || /^-+$/.test(t) ? null : t;
};

function semesterOf(text: string): number | null {
  const m = text.match(/semester\s*[–—-]?\s*([IVX](?:\s*[IVX]){0,3})\b/i);
  if (!m) return null;
  return ROMAN[m[1]!.replace(/\s+/g, '').toUpperCase()] ?? null;
}

const SUBGROUP = /^(\(?\s*for\s+(honou?rs|minor)\b|courses\s+for\s+(honou?rs|minor))/i;
const LISTHEAD = /^(vertical\s*\d|vertical\s+[ivx]+|open\s+electives?|elective\s*[–—-]|mandatory\s+courses?|professional\s+electives?(?!\s+courses?:\s*verticals)|programme\s+electives?(?!\s+courses?\s*[–—-]\s*streams)|honou?rs\s+electives?|minor\s+electives?|electives?\s+(for|in)\b|employability)/i;
const GRIDHEAD = /(electives?\s+courses?\s*[–—:-]\s*(streams|verticals)|verticals?\s+for\s+minor|electives?\s+courses?:\s*verticals)/i;
const STOPHEAD = /^(summary|credit\s+distribution|subject\s+area)/i;

export function titleCase(s: string) {
  if (/[a-z]/.test(s)) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(And|Of|In|For|The|With|To)\b/g, (m) => m.toLowerCase()).replace(/\b(Ai|Iot|It|Ml|Ui|Ux|Vlsi|Ii|Iii|Iv|Vi|Vii|Viii|Ix)\b/g, (m) => m.toUpperCase());
}

// ───────────────────────────── reading ─────────────────────────────

export async function readCurriculumPdf(buf: Buffer): Promise<ParsedCurriculum> {
  let doc;
  try {
    doc = await loadPdf(new Uint8Array(buf));
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw errors.badRequest('This PDF is password-protected — remove the password and upload it again');
    throw errors.badRequest('This PDF can’t be opened — download it again, or use the Excel sample instead');
  }
  const lines: Line[] = [];
  let pages = 0;
  let syllabusFrom: number | null = null;
  for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
    const page = await doc.getPage(p);
    const ls = await readLines(page, p);
    page.cleanup();
    pages = p;
    // The syllabus starts: stop (the curriculum tables are all before it). Its pages carry "COURSE OBJECTIVES",
    // "UNIT I …" headings or a course's "L T P C" line.
    if (p > 1 && ls.some((l) => /course\s+objectives?/i.test(l.text) || /^objectives?\s*:/i.test(l.text) || /^unit\s*[–—-]?\s*(i|1)\b/i.test(l.text) || /\bL\s+T\s+P\s+C\b/.test(l.text))) {
      syllabusFrom = p;
      break;
    }
    // Page footers ("Page 3 of 81", a lone page number).
    lines.push(...ls.filter((l) => !(l.y < 70 && /^(page\s*\d+\s*(of\s*\d+)?|\d{1,3})$/i.test(l.text.replace(/\s+/g, ' ')))));
  }
  const totalPages = doc.numPages;
  if (syllabusFrom == null && totalPages > MAX_PAGES) syllabusFrom = MAX_PAGES + 1;
  await doc.destroy();
  if (!lines.length) throw errors.badRequest('This PDF has no text we can read — it may be a scanned copy. Use the Excel sample instead');

  // Programme and regulation from the first page.
  const front = lines.filter((l) => l.page === 1).map((l) => l.text);
  const frontText = front.join('\n');
  const regulationYear = Number(frontText.match(/regulations?\s*:?\s*(20\d\d)/i)?.[1] ?? frontText.match(/\bR\s*-?\s*(20\d\d)\b/)?.[1] ?? 0) || null;
  let programme = frontText.match(/programme\s*:\s*(.+?)(?:\s+regulations?\b|$)/im)?.[1]?.trim() ?? null;
  if (!programme) {
    const l = front.find((t) => /^(B\.?\s?E\.?|B\.?\s?TECH\.?|M\.?\s?E\.?|M\.?\s?TECH\.?|B\.?\s?ARCH\.?|M\.?\s?B\.?\s?A\.?|M\.?\s?C\.?\s?A\.?|B\.?\s?DES\.?)\s/i.test(t.replace(/\s+/g, ' ')));
    if (l) programme = l.replace(/\s+/g, ' ').replace(/^B\.\s*E\./i, 'B.E.').replace(/^B\.\s*TECH\.?/i, 'B.Tech.').trim();
  }
  if (programme) programme = titleCase(programme.replace(/\s+/g, ' ').replace(/^([A-Za-z.]+\.)\s*,\s*/, '$1 ')).replace(/^B\.e\./i, 'B.E.').replace(/^M\.e\./i, 'M.E.').replace(/^B\.tech\.?/i, 'B.Tech.').replace(/^M\.tech\.?/i, 'M.Tech.');

  const courses: ParsedCourse[] = [];
  const semesterTotals: Record<number, number> = {};
  let totalCredits: number | null = null;

  let cols: Cols | null = null;
  let semester: number | null = null;
  let group: string | null = null;
  let section: Section = null;
  let afterTotal = false;
  let block: Array<Line & { section: Section }> = [];
  const gridHeads: Array<{ index: number; text: string }> = [];
  let listPrefix = '';

  const flush = () => {
    if (cols && block.length) courses.push(...assemble(block, cols, semester, group));
    block = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const text = line.text.replace(/\s+/g, ' ').trim();
    const joined = text.replace(/(\d)\s+(?=\d)/g, '$1');

    // Programme total: "TOTAL CREDITS: 162" / "Total Credits for the Programme: 165".
    const prog =
      joined.match(/total\s*credits?\s*(?:for\s+the\s+programme)?\s*:\s*(\d+(?:\.\d+)?)/i) ??
      joined.match(/t\s*otal\s*credits\s*for\s*the\s*programme\s*:?\s*(\d+(?:\.\d+)?)/i) ??
      joined.match(/total\s+(?:number\s+of\s+)?credits\s*(?:to\s+be\s+earned|required)?\s*:\s*(\d+(?:\.\d+)?)/i);
    if (prog) {
      flush();
      totalCredits = Number(prog[1]);
      afterTotal = true;
      continue;
    }

    // Headings first — a table's column names sit right under them.
    const sem = semesterOf(text);
    if (sem && !line.chunks.some((c) => /\d/.test(c.text)) && text.length < 40) {
      flush();
      // The same semester again at the top of a page is its table carrying on (its Honours / Minor group too).
      if (sem !== semester) group = null;
      semester = sem;
      section = null;
      afterTotal = false;
      continue;
    }

    if (process.env.CURRICULUM_DEBUG) console.log('line', line.page, Math.round(line.y), text.slice(0, 80));

    if (STOPHEAD.test(text)) {
      flush();
      cols = null;
      continue;
    }
    if (GRIDHEAD.test(text) && !line.chunks.some((c) => isNumericChunk(c.text))) {
      flush();
      gridHeads.push({ index: i, text });
      listPrefix = /minor/i.test(text) ? 'Minor degree · ' : '';
      cols = null;
      continue;
    }
    // An elective list's heading: no numbers on or right beside the line (a row titled "Programme Elective – I" has them,
    // sometimes printed a few points above or below its title).
    const rowBeside = [lines[i - 1], lines[i + 1]].some((l) => l && l.page === line.page && Math.abs(l.y - line.y) <= 9 && l.chunks.some((c) => isNumericChunk(c.text)));
    if (LISTHEAD.test(text) && text.length < 90 && !line.chunks.some((c) => isNumericChunk(c.text)) && !rowBeside) {
      flush();
      semester = null;
      group = listPrefix + titleCase(text.replace(/\s*[*#$]+\s*$/, '')).replace(/^(Vertical\s*\d+)\s*:\s*/i, '$1: ');
      section = null;
      afterTotal = false;
      continue;
    }
    if (SUBGROUP.test(text) && text.length < 60) {
      flush();
      group = text.replace(/^\(|\)$/g, '').replace(/\s+/g, ' ').trim().replace(/^for\s/i, 'For ').replace(/degree$/i, 'degree');
      continue;
    }
    const head = headerAt(lines, i);
    if (head) {
      flush();
      cols = head.cols;
      if (process.env.CURRICULUM_DEBUG) console.log('HEADER', line.page, Math.round(line.y), JSON.stringify(cols));
      afterTotal = false;
      section = null;
      i = head.end;
      continue;
    }
    if (!cols) continue;

    // TOTAL row: what the PDF says this semester / list adds up to.
    if (/^total\b/i.test(line.chunks[0]?.text ?? '') || /\btotal\s+credits?\b/i.test(text) || line.chunks.some((c) => /^total$/i.test(c.text))) {
      // Its numbers may sit a few points lower, on a line of their own.
      const next = lines[i + 1];
      const numbersBelow = !line.chunks.some((c) => /\d/.test(c.text)) && next && next.page === line.page && line.y - next.y <= 6 && next.chunks.every((c) => isNumericChunk(c.text));
      const source = numbersBelow ? next.chunks : line.chunks;
      if (numbersBelow) i++;
      const creditBits = source.filter((c) => bandOf(c, cols!) === 'credits').map((c) => c.text).join('');
      const v = num(creditBits);
      flush();
      if (v != null && semester != null && group == null && !(semester in semesterTotals)) semesterTotals[semester] = v;
      afterTotal = true;
      continue;
    }
    if (/^(theory|theory courses?)$/i.test(text)) {
      flush();
      section = 'theory';
      continue;
    }
    if (/^(practicals?|practical courses?|laboratory|laboratories)$/i.test(text)) {
      flush();
      section = 'practical';
      continue;
    }
    if (/^\(?or\)?$/i.test(text)) continue;
    // Footnotes and notes under a table.
    if (/^[*#$&^@]/.test(text) || (!line.chunks.some((c) => isNumericChunk(c.text)) && text.split(' ').length > 9)) {
      if (afterTotal || text.split(' ').length > 9) continue;
    }
    // Under a semester's TOTAL only the Honours / Minor groups carry on; other lines are notes.
    if (afterTotal && !group) continue;
    block.push({ ...line, section });
  }
  flush();

  // R2025 lists its elective streams as a grid of names only — read it when no elective tables were found.
  if (!courses.some((c) => c.semester == null) && gridHeads.length) {
    for (const g of gridHeads) courses.push(...readGrid(lines, g.index));
  }

  if (!courses.length) throw errors.badRequest('We couldn’t find a course table in this PDF — check it is the curriculum, or use the Excel sample instead');
  return { programme, regulationYear, courses, semesterTotals, totalCredits, pages: totalPages, syllabusFrom, fingerprint: fingerprintOf(buf) };
}

/** One table's lines → courses. Rows anchor on their numbers line; wrapped text joins the nearest row. */
function assemble(block: Array<Line & { section: Section }>, cols: Cols, semester: number | null, group: string | null): ParsedCourse[] {
  const gy = (l: Line) => l.page * 2000 - l.y;
  type Rec = { lines: typeof block; y: number; page: number; bands: Set<Band> };
  const bandsOf = (l: Line) => new Set(l.chunks.map((c) => bandOf(c, cols)));
  const isAnchor = (l: Line) => l.chunks.some((c) => ['periods', 'tcp', 'credits'].includes(bandOf(c, cols)) && isNumericChunk(c.text));
  const recs: Rec[] = [];
  for (const l of block) {
    if (!isAnchor(l)) continue;
    const b = bandsOf(l);
    const prev = recs[recs.length - 1];
    // Two number lines a few points apart are one row printed in two halves (R2021: L T P above, code + credits below).
    if (prev && prev.page === l.page && Math.abs(prev.y - l.y) <= 10) {
      const clash = ['credits', 'code', 'sno', 'periods'].some((k) => prev.bands.has(k as Band) && b.has(k as Band));
      if (!clash) {
        prev.lines.push(l);
        b.forEach((k) => prev.bands.add(k));
        continue;
      }
    }
    recs.push({ lines: [l], y: l.y, page: l.page, bands: b });
  }
  if (!recs.length) return [];
  // Lines printed below a Tamil title ("/Tamils and" "Technology") carry on the row above: once a line starts with "/",
  // it and the lines right under it (up to the next row's numbers) join the row above.
  let carry: { rec: Rec; y: number } | null = null;
  for (const l of block) {
    if (recs.some((r) => r.lines.includes(l))) {
      carry = null;
      continue;
    }
    const title = l.chunks.filter((c) => bandOf(c, cols) === 'title').map((c) => c.text).join(' ').trim();
    const above = recs.filter((r) => r.page === l.page && gy(r.lines[0]!) < gy(l)).sort((a, b) => gy(b.lines[0]!) - gy(a.lines[0]!))[0];
    if (title.startsWith('/') && above) {
      above.lines.push(l);
      carry = { rec: above, y: l.y };
      continue;
    }
    if (carry && l.page === carry.rec.page && carry.y - l.y <= 16 && !l.chunks.some((c) => bandOf(c, cols) === 'sno')) {
      carry.rec.lines.push(l);
      carry.y = l.y;
      continue;
    }
    carry = null;
    let best: Rec | null = null;
    let dist = Infinity;
    for (const r of recs) {
      const d = Math.abs(gy(r.lines[0]!) - gy(l));
      if (r.page === l.page && d < dist) {
        dist = d;
        best = r;
      }
    }
    if (best && dist <= 26) best.lines.push(l);
  }
  return recs
    .map((r): ParsedCourse | null => {
      const ls = [...r.lines].sort((a, b) => gy(a) - gy(b));
      const parts: Record<Band, string[]> = { sno: [], code: [], title: [], type: [], cat: [], periods: [], tcp: [], credits: [] };
      for (const l of ls)
        for (const c of [...l.chunks].sort((a, b) => a.x0 - b.x0)) {
          const band = bandOf(c, cols);
          // A code glued to its title ("MA25C14 Discrete Mathematics"): split it off.
          const glued = band === 'title' && c.x0 < cols.codeEnd ? c.text.match(/^([A-Z]{1,5}\d{1,5}[A-Z0-9]{0,6})\s+(.*[a-z].*)$/) : null;
          if (glued) {
            parts.code.push(glued[1]!);
            parts.title.push(glued[2]!);
          } else parts[band].push(c.text);
        }
      const doubts: string[] = [];
      let code = parts.code.join('').replace(/\s+/g, '').toUpperCase();
      // A code split oddly may leave pieces in the title column: "CS33 51" is handled above; "AL" alone is a stub.
      if (code && !/^[A-Z]{1,5}\d{1,5}[A-Z0-9]{0,6}$/.test(code)) {
        doubts.push('The code looks incomplete in the PDF');
      }
      const title = cleanTitle(parts.title.join(' '));
      const periodNums = parts.periods.join(' ').match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
      const [lectures, tutorials, practicals] = periodNums.length >= 3 ? periodNums.slice(0, 3) : [null, null, null];
      const credText = parts.credits.join('');
      const nonCredit = /non-?\s*credit/i.test(parts.credits.join(' ') + ' ' + parts.cat.join(' '));
      const credits = nonCredit ? 0 : num(credText.replace(/[^\d.]/g, '') || 'x');
      const periods = num(parts.tcp.join('').replace(/[^\d.]/g, '') || 'x');
      let type = parts.type.join('').replace(/\s+/g, '').replace(/^-+$/, '') || null;
      const section = ls.find((l) => l.section)?.section ?? null;
      if (!type && section) type = section === 'practical' ? 'L' : 'T';
      if (!title && !code) return null;
      if (!title) doubts.push('No title in the PDF');
      return {
        semester,
        group,
        code,
        title,
        type,
        category: cleanCategory(parts.cat.join(' ').replace(/non-?\s*credit\s*course/i, '')),
        lectures,
        tutorials,
        practicals,
        periods,
        credits,
        // "NCC Credit Course Level 2" (one PDF prints "Couse") — offered to NCC cadets only.
        ...(/^ncc\b/i.test(title) && /credit|level/i.test(title) ? { optional: true } : {}),
        ...(doubts.length ? { doubts } : {}),
      };
    })
    .filter((c): c is ParsedCourse => !!c);
}

/** R2025-style elective grid: one column per stream (name on top), course names below, separated by gaps. */
function readGrid(lines: Line[], headIndex: number): ParsedCourse[] {
  const head = lines[headIndex]!;
  const body = lines.filter((l, i) => i > headIndex && l.page === head.page);
  const chunks = body.flatMap((l) => l.chunks.map((c) => ({ ...c, y: l.y })));
  if (chunks.length < 6) return [];
  // Columns: centres sorted, split where they jump.
  const centres = [...new Set(chunks.map((c) => Math.round(centre(c))))].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const x of centres) {
    const g = groups[groups.length - 1];
    if (g && x - g[g.length - 1]! < 38) g.push(x);
    else groups.push([x]);
  }
  if (groups.length < 2 || groups.length > 10) return [];
  const colOf = (c: Chunk) => groups.findIndex((g) => Math.round(centre(c)) >= g[0]! - 1 && Math.round(centre(c)) <= g[g.length - 1]! + 1);
  const out: ParsedCourse[] = [];
  groups.forEach((_, k) => {
    const mine = chunks.filter((c) => colOf(c) === k).sort((a, b) => b.y - a.y || a.x0 - b.x0);
    // Lines of the same cell sit ~7–9 points apart; a new cell starts after a bigger gap.
    const cells: string[][] = [];
    let lastY = Infinity;
    for (const c of mine) {
      if (lastY - c.y > 18 || !cells.length) cells.push([]);
      const cell = cells[cells.length - 1]!;
      if (lastY === c.y && cell.length) cell[cell.length - 1] += ` ${c.text}`;
      else cell.push(c.text);
      lastY = c.y;
    }
    const [name, ...rest] = cells.map((c) => cleanTitle(c.join(' ').replace(/\s*-\s+/g, '-')));
    if (!name) return;
    const listName = `Programme electives · ${name}`;
    for (const t of rest) if (t) out.push({ semester: null, group: listName, code: '', title: t, type: 'T', category: null, lectures: null, tutorials: null, practicals: null, periods: null, credits: null });
  });
  return out;
}
