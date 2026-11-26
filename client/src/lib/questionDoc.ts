/**
 * Upload via document (Add Questions → Manual): a document's text, read in the browser — .txt as it is, .docx from its
 * word/document.xml (fflate), .pdf page by page (pdf.js, its worker in public/) — and the questions in it, read the way
 * LMS 10-5-2026 reads a question paper, so the same documents work here.
 */
import { unzipSync, strFromU8 } from 'fflate';

export const DOC_ACCEPT = '.txt,.docx,.pdf,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_MB = 15;

const ext = (name: string) => name.toLowerCase().split('.').pop() ?? '';

/** A Word document's paragraphs as lines: its runs' text, tabs and line breaks; table cells one after another. */
function docxText(bytes: Uint8Array) {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('This Word file has no text in it');
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml');
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const lines: string[] = [];
  for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
    let line = '';
    const walk = (n: Node) => {
      for (const c of Array.from(n.childNodes)) {
        if (c.nodeType !== 1) continue;
        const el = c as Element;
        if (el.namespaceURI === W && el.localName === 't') line += el.textContent ?? '';
        else if (el.namespaceURI === W && el.localName === 'tab') line += '\t';
        else if (el.namespaceURI === W && (el.localName === 'br' || el.localName === 'cr')) line += '\n';
        else if (!(el.namespaceURI === W && el.localName === 'p')) walk(el);
      }
    };
    walk(p);
    lines.push(line);
  }
  return lines.join('\n');
}

/** A PDF's text, page after page, a line where pdf.js ends one. */
async function pdfText(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str;
        if (item.hasEOL) text += '\n';
      }
      pages.push(text);
    }
    const all = pages.join('\n');
    if (!all.trim()) throw new Error('No text found in that PDF — it looks like a scan. Upload the .docx, or a PDF with real text.');
    return all;
  } finally {
    void doc.destroy();
  }
}

// ───────────── Reading the questions out of it ─────────────

/** A question read from a document, before it fills the form. */
export type DocQuestion = {
  type: 'SINGLE' | 'MULTIPLE' | 'TRUE_FALSE' | 'SHORT' | 'NUMERIC' | 'CODE';
  /** Its words (a program: its problem statement, with its input and output formats). */
  text: string;
  options: string[];
  /** SINGLE / MULTIPLE: the right options' places (0 = A) · TRUE_FALSE: 'T' | 'F' · SHORT: accepted answers · NUMERIC: the number. */
  answer: number[] | string[] | string | null;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD' | null;
  marks: number | null;
  explanation: string;
  /** CODE: its title, language, starter code, constraints and test cases (the visible ones first). */
  code: { title: string; language: string | null; starter: string; constraints: string[]; tests: Array<{ input: string; output: string; hidden: boolean; note: string }> } | null;
  /** What's missing for it to be a whole question, if anything. */
  problem: string | null;
};

const LEVEL: Record<string, NonNullable<DocQuestion['difficulty']>> = {
  easy: 'EASY',
  simple: 'EASY',
  beginner: 'EASY',
  basic: 'EASY',
  medium: 'MEDIUM',
  moderate: 'MEDIUM',
  intermediate: 'MEDIUM',
  hard: 'HARD',
  difficult: 'HARD',
  advanced: 'HARD',
  expert: 'HARD',
};
const levelOf = (v: string) => LEVEL[v.trim().toLowerCase().split(/[\s,.;:]+/)[0] ?? ''] ?? null;

// Where a question starts: "Q: …", "Question 3: …", "Q1. …" · "1. …" / "2) …" at the left edge · a paper's header,
// "Find Pivot Index | Easy | 10 Marks".
const QLINE = /^\s*(?:Q|Question)\s*[:.)\-–]\s*(\S.*)$/i;
const QNUM = /^\s*(?:Q|Question)\s*\d{1,3}\s*[:.)\-–]?\s+?(\S.*)$/i;
const NUMLINE = /^(\d{1,3})\s*[.)]\s+(\S.*)$/;
const MARKS = /^(\d+(?:\.\d+)?)\s*(?:marks?|points?|pts?)$/i;
const paperHead = (l: string) => {
  if (!l.includes('|')) return null;
  const parts = l.split('|').map((x) => x.trim());
  if (parts.length < 2 || !parts[0] || !parts.slice(1).some((p) => levelOf(p) || MARKS.test(p))) return null;
  return { title: parts[0], difficulty: parts.slice(1).map(levelOf).find(Boolean) ?? null, marks: Number.parseFloat(parts.slice(1).find((p) => MARKS.test(p)) ?? '') || null };
};

// A field: "Answer: B", "Input:" (its value may be on the lines after), "Test Case 2 (hidden):" … — or a section heading
// on a line of its own: "Problem Statement", "Test Cases", "Hidden Test Cases".
const KEYS =
  'q|question|answer|ans|correct answer|correct option|correct|key|difficulty|level|marks?|points?|explanation|explain|reason|solution|type|title|problem statement|problem|description|input format|output format|expected complexity|notes?|language|lang|starter code|starter|template|constraints?|test cases|examples?|hidden test cases|test ?case\\s*\\d*|sample input|sample output|hidden input|hidden output|input|output|hidden';
const FIELD = new RegExp(`^\\s*(${KEYS})\\s*(?:\\(([^)]*)\\))?\\s*(?:[:=\\-–]\\s?(.*)|$)`, 'i');
const OPTION = /^\s*[([]?([A-Ha-h])[).\]:]\s+(.*)$/;
const NUM_OPTION = /^\s*[([]?(\d{1,2})[).\]]\s+(.*)$/;
const RIGHT_MARK = /(\s\*|\(correct\)|✓|✔)\s*$/i;

/** "Answer: B" / "A, C" / "Option 2" / "1 and 3": the right options' places (0-based) among `n`. */
function answerPlaces(v: string, n: number) {
  const out: number[] = [];
  for (const raw of v.replace(/option/gi, ' ').split(/[\s,;/&]+|\band\b/i)) {
    const t = raw.replace(/[().:]/g, '').trim();
    const i = /^[A-Ha-h]$/.test(t) ? t.toUpperCase().charCodeAt(0) - 65 : /^\d{1,2}$/.test(t) ? Number(t) - 1 : -1;
    if (i >= 0 && i < n && !out.includes(i)) out.push(i);
  }
  return out;
}

/**
 * A test's input as the program reads it: LMS papers write "nums = [1,7,3], k = 2" — that is "1 7 3" then "2" on stdin
 * (an array's items on one line, an array of arrays a line each). Anything else is as written.
 */
function stdinOf(v: string) {
  const one = v.trim();
  if (!/^[A-Za-z_]\w*\s*=/.test(one) || one.includes('\n')) return v;
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of one) {
    if (ch === '[' || ch === '(' || ch === '{') depth++;
    if (ch === ']' || ch === ')' || ch === '}') depth--;
    if (ch === ',' && depth === 0) (parts.push(cur), (cur = ''));
    else cur += ch;
  }
  parts.push(cur);
  const value = (raw: string) => {
    const x = raw.trim();
    const unq = (s: string) => s.trim().replace(/^["']|["']$/g, '');
    if (/^\[\s*\[/.test(x)) return (x.match(/\[[^[\]]*\]/g) ?? []).map((row) => row.slice(1, -1).split(',').map(unq).filter(Boolean).join(' ')).join('\n');
    if (/^\[.*\]$/.test(x)) return x.slice(1, -1).split(',').map(unq).filter(Boolean).join(' ');
    return unq(x);
  };
  const lines = parts.map((p) => /^[A-Za-z_]\w*\s*=/.test(p.trim()) ? value(p.slice(p.indexOf('=') + 1)) : null);
  return lines.every((x) => x !== null) ? lines.join('\n') : v;
}

/** One question's lines, read: its words, options, answer and the rest — and for a program, its parts. */
function readBlock(lines: string[], numberedOptions: boolean): DocQuestion {
  const text: string[] = [];
  const options: string[] = [];
  const marked: number[] = [];
  let answerRaw = '';
  let difficulty: DocQuestion['difficulty'] = null;
  let marks: number | null = null;
  let typeRaw = '';
  const explanation: string[] = [];
  let title = '';
  let language: string | null = null;
  const starter: string[] = [];
  const constraints: string[] = [];
  const tests: Array<{ input: string[]; output: string[]; hidden: boolean; note: string[] }> = [];
  let hiddenPart = false;
  let programish = false;
  // Which part a line without a marker of its own goes on with.
  type Into = 'text' | 'option' | 'explanation' | 'starter' | 'constraints' | 'input' | 'output' | 'note' | 'answer' | 'tests';
  let into: Into = 'text';
  const head = paperHead(lines[0] ?? '');
  if (head) {
    title = head.title;
    difficulty = head.difficulty;
    marks = head.marks;
    programish = true;
    lines = lines.slice(1);
  }
  const newTest = (hidden: boolean) => (tests.push({ input: [], output: [], hidden: hidden || hiddenPart, note: [] }), tests.at(-1)!);
  const test = () => tests.at(-1) ?? newTest(false);
  const section = (label: string, v: string) => {
    text.push('', `${label}:`);
    if (v) text.push(v);
    into = 'text';
  };
  const verbatim = () => into === 'starter' || into === 'input' || into === 'output';
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    const f = verbatim() && !/^\s*(input|output|test ?case|hidden|sample|explanation|expected|constraints?|difficulty|marks?)\b/i.test(line) ? null : FIELD.exec(line);
    if (f) {
      const key = f[1]!.toLowerCase().replace(/\s+/g, ' ');
      const note = (f[2] ?? '').toLowerCase();
      const v = (f[3] ?? '').trim();
      if (key === 'q' || key === 'question') (v && text.push(v), (into = 'text'));
      else if (/^(answer|ans|correct answer|correct option|correct|key)$/.test(key)) (answerRaw = v), (into = 'answer');
      else if (key === 'difficulty' || key === 'level') difficulty = levelOf(v) ?? difficulty;
      else if (/^(marks?|points?)$/.test(key)) marks = Number.parseFloat(v) || marks;
      else if (/^(explanation|explain|reason|solution)$/.test(key)) {
        // In a program's test: that test's note. Anywhere else: why the answer is right.
        if (tests.length && (into === 'input' || into === 'output' || into === 'note')) (v && test().note.push(v), (into = 'note'));
        else (v && explanation.push(v), (into = 'explanation'));
      } else if (key === 'type') typeRaw = v.toLowerCase();
      else if (key === 'title') (title = v), (programish = true);
      else if (key === 'problem statement' || key === 'problem' || key === 'description') (v && text.push(v), (into = 'text'), (programish = true));
      else if (key === 'input format' || key === 'output format' || key === 'expected complexity' || key === 'note' || key === 'notes') section(key[0]!.toUpperCase() + key.slice(1), v);
      else if (key === 'language' || key === 'lang') language = v.toLowerCase() || null;
      else if (/^(starter code|starter|template)$/.test(key)) (v && starter.push(v), (into = 'starter'), (programish = true));
      else if (/^constraints?$/.test(key)) (v && constraints.push(v.replace(/^\s*[-•*]\s*/, '')), (into = 'constraints'));
      else if (key === 'test cases' || key === 'examples' || key === 'example') (hiddenPart = false), (into = 'tests'), (programish = true);
      else if (key === 'hidden test cases') (hiddenPart = true), (into = 'tests'), (programish = true);
      else if (/^test ?case/.test(key)) (newTest(/hidden/.test(note) || /hidden/i.test(v)), (into = 'tests'), (programish = true));
      else if (key === 'hidden input') (newTest(true).input.push(...(v ? [v] : [])), (into = 'input'), (programish = true));
      else if (key === 'hidden output') (v && test().output.push(v), (into = 'output'));
      else if (key === 'input' || key === 'sample input') {
        const t = tests.at(-1);
        if (key === 'sample input' || !t || t.output.length || t.input.length) newTest(false);
        if (v) test().input.push(v);
        into = 'input';
        programish = true;
      } else if (key === 'output' || key === 'sample output') (v && test().output.push(v), (into = 'output'));
      else if (key === 'hidden') test().hidden = /^(y|yes|true|1)/i.test(v);
      continue;
    }
    const o = !verbatim() && !programish ? (OPTION.exec(line) ?? (numberedOptions ? NUM_OPTION.exec(line) : null)) : null;
    if (o) {
      // An option marked right in place — "(correct)", "✓" or a "*" — counts as the answer.
      let t = o[2]!.trim();
      if (RIGHT_MARK.test(t)) (marked.push(options.length), (t = t.replace(RIGHT_MARK, '').trim()));
      options.push(t);
      into = 'option';
      continue;
    }
    if (!line.trim() && !verbatim()) continue;
    if (into === 'text') text.push(line);
    else if (into === 'option') options[options.length - 1] += ` ${line.trim()}`;
    else if (into === 'explanation') explanation.push(line);
    else if (into === 'starter') starter.push(line);
    else if (into === 'constraints') line.trim() && constraints.push(line.replace(/^\s*[-•*]\s*/, ''));
    else if (into === 'input') test().input.push(line);
    else if (into === 'output') test().output.push(line);
    else if (into === 'note') test().note.push(line);
    else if (into === 'answer') answerRaw += ` ${line.trim()}`;
    // Under "Test Cases" before its first "Input:": nothing to keep.
  }
  const trimBlock = (x: string[]) => x.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
  const words = trimBlock(text).replace(/\n{3,}/g, '\n\n');
  const base = { text: words, difficulty, marks, explanation: trimBlock(explanation), problem: null as string | null };
  if (programish || typeRaw.startsWith('prog') || typeRaw === 'code') {
    // Visible tests first (the first is the sample), hidden ones after.
    const all = tests.map((x) => ({ input: stdinOf(trimBlock(x.input)), output: trimBlock(x.output), hidden: x.hidden, note: trimBlock(x.note) })).filter((x) => x.input || x.output);
    const t = [...all.filter((x) => !x.hidden), ...all.filter((x) => x.hidden)];
    // "6. Reverse a string" then "Title: Reverse a string": the number's line was the title — the problem is what follows.
    const [first, ...rest] = words.split('\n');
    if (title && first?.trim().toLowerCase() === title.trim().toLowerCase()) base.text = rest.join('\n').replace(/^\s*\n/, '');
    if (!title) title = first?.trim().slice(0, 120) ?? '';
    return {
      ...base,
      type: 'CODE',
      options: [],
      answer: null,
      code: { title, language, starter: trimBlock(starter), constraints, tests: t },
      problem: !base.text ? 'No problem statement' : !t.length ? 'No test cases' : null,
    };
  }
  const ans = answerRaw.trim();
  if (options.length >= 2) {
    // By letter or place — or the right option's own words ("Answer: def").
    const byWords = options.findIndex((o) => o.trim().toLowerCase() === ans.replace(/^[A-Ha-h][).:]\s*/, '').trim().toLowerCase());
    const right = marked.length ? marked : answerPlaces(ans, options.length).length ? answerPlaces(ans, options.length) : byWords >= 0 ? [byWords] : [];
    const multi = typeRaw.includes('multi') || right.length > 1;
    return { ...base, type: multi ? 'MULTIPLE' : 'SINGLE', options, answer: right, code: null, problem: !words ? 'No question' : !right.length ? 'No right answer' : null };
  }
  if (/^(true|false|t|f)$/i.test(ans) || typeRaw.startsWith('true')) {
    return { ...base, type: 'TRUE_FALSE', options: [], answer: /^t/i.test(ans) ? 'T' : /^f/i.test(ans) ? 'F' : null, code: null, problem: !words ? 'No question' : !ans ? 'No right answer' : null };
  }
  if (ans && Number.isFinite(Number(ans)) && !typeRaw.startsWith('short')) {
    return { ...base, type: 'NUMERIC', options: [], answer: ans, code: null, problem: !words ? 'No question' : null };
  }
  const accepted = ans
    .split(/\s*[|;]\s*|\s+\bor\b\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
  return { ...base, type: 'SHORT', options: [], answer: accepted, code: null, problem: !words ? 'No question' : !accepted.length ? 'No right answer' : null };
}

/**
 * The questions in a document's text, in any of the ways LMS 10-5-2026 takes them:
 *  · MCQ — "Q: …" (or "1. …"), options "A) …" / "A. …" / "(A) …" (with "Q:", "1) …" too), "Answer: B" (several: "A, C";
 *    a place: "2"; true / false; a number; words — "a | b" for more than one), "Difficulty:", "Explanation:", "Marks:".
 *    Questions are numbered, start with "Q:", or are kept apart by a blank line.
 *  · Programs — a paper: "Find Pivot Index | Easy | 10 Marks", then "Problem Statement", "Input Format", "Output Format",
 *    "Constraints", "Test Cases" (each "Test Case 1", "Input:", "Output:") and "Hidden Test Cases"; or simple blocks:
 *    "Title:", "Description:", "Difficulty:", "Constraint:", "Input:" / "Output:" pairs, "Hidden Input:" / "Hidden Output:".
 */
export function readQuestions(text: string): DocQuestion[] {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n');
  // "Q: …" questions may number their options "1) …"; otherwise numbers ("1.", "Q3.", "Question 4:") start questions.
  const qStyle = lines.some((l) => QLINE.test(l));
  const numbered = !qStyle && lines.some((l) => NUMLINE.test(l) || QNUM.test(l));
  const nextWords = (i: number) => {
    for (let j = i + 1; j < lines.length; j++) if (lines[j]!.trim()) return lines[j]!;
    return '';
  };
  // A question's first line: "Q: …", "1. …", a paper's header — or the line just above "Problem Statement".
  const startAt = (l: string, i: number) =>
    (qStyle && (QLINE.test(l) || QNUM.test(l))) ||
    !!paperHead(l) ||
    (numbered && (NUMLINE.test(l) || QNUM.test(l)) && !/^\s*(input|output)\s*:/i.test(lines[i - 1] ?? '')) ||
    (!!l.trim() && !FIELD.test(l) && /^\s*problem statement\b/i.test(nextWords(i)));
  const blocks: string[][] = [];
  if (lines.some(startAt)) {
    let cur: string[] | null = null;
    lines.forEach((l, i) => {
      if (startAt(l, i)) {
        // The question's words, without its "Q:" / "3." in front.
        const words = QLINE.exec(l)?.[1] ?? QNUM.exec(l)?.[1] ?? (numbered ? NUMLINE.exec(l)?.[2] : undefined) ?? l;
        cur = [words];
        blocks.push(cur);
      } else cur?.push(l);
    });
  } else {
    // Kept apart by blank lines — and a "Title:" starts a new program even without one.
    let cur: string[] = [];
    const flush = () => (cur.length && blocks.push(cur), (cur = []));
    for (const l of lines) {
      if (!l.trim()) flush();
      else {
        if (/^\s*title\s*[:\-–]/i.test(l) && cur.some((x) => /^\s*(title|input|output)\s*[:\-–]/i.test(x))) flush();
        cur.push(l);
      }
    }
    flush();
  }
  // Numbered options ("1) …") only where numbers don't start the questions themselves.
  return blocks.map((b) => readBlock(b, !numbered)).filter((q) => q.text || q.options.length || q.code?.tests.length);
}

/** The document's text — or why it can't be read. */
export async function readDocument(file: File): Promise<string> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`Pick a document under ${MAX_MB} MB`);
  const kind = ext(file.name);
  if (kind === 'txt' || file.type === 'text/plain') return (await file.text()).replace(/\r\n?/g, '\n');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'docx') return docxText(bytes);
  if (kind === 'pdf') return pdfText(bytes);
  if (kind === 'doc') throw new Error('Old .doc files can’t be read — save it as .docx, .pdf or .txt');
  throw new Error('Upload a .txt, .docx or .pdf document');
}
