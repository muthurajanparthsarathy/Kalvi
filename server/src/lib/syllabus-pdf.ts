/**
 * Reads the syllabus pages of a curriculum PDF — everything about each course after the semester tables:
 * objectives, units and their topics (and activities), practical exercises, total periods, weightage, assessment
 * method, course outcomes with their PO / PSO mapping, text books, references and e-resources.
 *
 * Both Anna University layouts:
 *   R2025  "L T P C" · "MA25C01 Applied Calculus" · "3 1 0 4", then "Course Objectives:", unit paragraphs that start
 *          "Differential Calculus: …" with "Activities: …" under each, "Weightage:", "Assessment Methodology:",
 *          "References:", "E-resources:" and a "Description of CO | PO | PSO" table.
 *   R2021  "MA3151 MATRICES AND CALCULUS L T P C" · "3 1 0 4", "COURSE OBJECTIVES:", "UNIT I MATRICES 9+3",
 *          "TOTAL: 60 PERIODS", "COURSE OUTCOMES:" CO1: …, "TEXT BOOKS:", "REFERENCES:" and a CO–PO/PSO number table.
 * Each course block runs from its header to the next; blocks are matched to the curriculum by code, else by title.
 */
import { loadPdf, readLines, titleCase, type Chunk, type Line } from './curriculum-pdf.js';

export type SyllabusUnit = { no: number; title: string; hours: string | null; topics: string; activities: string | null };
export type SyllabusOutcome = { code: string; text: string; map: Array<{ to: string; level: number }> };
export type Syllabus = {
  objectives: string[];
  units: SyllabusUnit[];
  practicals: string[];
  totalPeriods: number | null;
  weightage: Array<{ label: string; percent: number }>;
  weightageText: string | null;
  assessment: Array<{ label: string; percent: number | null }>;
  assessmentText: string | null;
  outcomes: SyllabusOutcome[];
  textbooks: string[];
  references: string[];
  eresources: string[];
  activities: string[];
  other: Array<{ heading: string; text: string }>;
};
export type SyllabusBlock = { code: string; title: string; syllabus: Syllabus };

const CODE = /^[A-Z]{1,5}\s?\d{1,3}\s?[A-Z]?\d{0,3}[A-Z0-9]{0,3}$/;
const cleanText = (s: string) =>
  s
    .replace(/[஀-௿]+/g, ' ')
    .replace(/[•●▪◦■\uF000-\uF8FF]/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+-\s+(?=[a-z])/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
const normTitle = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const BULLET = /^[•●▪◦■\-–]\s*/;

type Para = { text: string; first: Line; lines: Line[] };
type Section = 'objectives' | 'units' | 'activities' | 'practicals' | 'weightage' | 'assessment' | 'outcomes' | 'textbooks' | 'references' | 'eresources' | 'other';

const HEADINGS: Array<[Section, RegExp]> = [
  ['objectives', /^(course\s+objectives?|the\s+students?\s+should\s+be\s+made\s+to)\s*:?\s*/i],
  ['outcomes', /^course\s+outcomes?\s*:?\s*/i],
  ['textbooks', /^(text\s*-?\s*cum\s*-?\s*reference\s+books?|text\s*-?\s*books?)\s*:?\s*/i],
  ['references', /^(references?|reference\s+books?)\s*:?\s*/i],
  ['eresources', /^(e\s*-?\s*resources?|web\s*resources?|online\s+resources?|list\s+of\s+open\s+source\s+software\s*\/?\s*learning\s+websites?)\s*:?\s*/i],
  ['weightage', /^(assessment\s+)?weightage\s*:?\s*/i],
  ['assessment', /^(assessment\s+methodology|assessment\s+pattern|suggested\s+evaluation\s+methods?|methodology\s+for\s+continuous\s+assessment|continuous\s+assessment\s+methodology)\s*:?\s*/i],
  ['activities', /^((suggested|mandated)\s+)?activit(y|ies)(\s+with\s+marks)?\s*:\s*/i],
  ['practicals', /^(practicals?(\s+exercises)?|list\s+of\s+(experiments|exercises|activities)|laboratory\s+(exercises|experiments))\s*:?\s*/i],
];
const UNIT = /^unit\s*[-–]?\s*([ivx]+|\d+)\b\s*[:.–-]?\s*(.*)$/i;
const TOTAL = /total\s*:?\s*(\d+)\s*(\+\s*\d+\s*)?periods/i;

const empty = (): Syllabus => ({ objectives: [], units: [], practicals: [], totalPeriods: null, weightage: [], weightageText: null, assessment: [], assessmentText: null, outcomes: [], textbooks: [], references: [], eresources: [], activities: [], other: [] });

/** "1. Anton … 2. Ron Larson …" or one item per paragraph → items. */
function splitNumbered(text: string): string[] {
  const parts = text.split(/(?:^|\s)\d{1,2}[.)]\s+(?=[A-Z“"'(a-z])/).map(cleanText).filter((x) => x.length > 2);
  return parts;
}
/** Add list items; a piece that starts in lower case is the previous item carried over a line break. */
function addItems(list: string[], items: string[]) {
  for (const x of items) {
    if (list.length && /^[a-z]/.test(x) && !/^(i{1,3}|iv|vi{0,3}|ix|x)[.)]\s/.test(x)) list[list.length - 1] = cleanText(`${list[list.length - 1]} ${x}`);
    else list.push(x);
  }
}
function splitBullets(text: string): string[] {
  return text
    .split(/\s*[•●▪◦■\uF000-\uF8FF]\s*|\s+(?=\d{1,2}\.\s)/)
    .map((x) => cleanText(x.replace(/^\d{1,2}\.\s*/, '')))
    .filter((x) => x.length > 2);
}
/** "Continuous Assessment: 40%, End Semester Examinations: 60%" → labelled parts. */
function percents(text: string) {
  const out: Array<{ label: string; percent: number }> = [];
  for (const m of text.matchAll(/([A-Za-z][A-Za-z0-9 ()/&'’-]{1,80}?)\s*[:(\-–—]?\s*\(?\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)?/g)) {
    const label = cleanText(m[1]!.replace(/^(and|,)\s*/i, '').replace(/[,(]\s*$/, ''));
    if (label && Number(m[2]) <= 100) out.push({ label, percent: Number(m[2]) });
  }
  return out;
}

/** A course header: the "L T P C" letters with the code and title on that line or the one beside it. */
function headerAt(lines: Line[], i: number): { code: string; title: string; end: number } | null {
  const l = lines[i]!;
  const letters = l.chunks.filter((c) => /^(L|T|P|C)$/.test(c.text) || /^L\s*T\s*P\s*C$/.test(c.text));
  const ltpc = letters.map((c) => c.text.replace(/\s+/g, '')).join('');
  if (ltpc !== 'LTPC') return null;
  const ltpcX = Math.min(...letters.map((c) => c.x0));
  const own = l.chunks.filter((c) => c.x1 < ltpcX - 4);
  const pick = (cs: Chunk[]) => {
    const pieces: string[] = [];
    let k = 0;
    // The code may come out in pieces ("UC2" "5" "H01").
    while (k < cs.length && /^[A-Z0-9]{1,8}$/.test(cs[k]!.text) && pieces.join('').length < 9) pieces.push(cs[k++]!.text);
    const code = pieces.join('');
    if (!CODE.test(code) || !/\d/.test(code)) return null;
    const title = cleanText(cs.slice(k).map((c) => c.text).join(' '));
    return title ? { code, title } : null;
  };
  let found = own.length ? pick(own) : null;
  let end = i;
  // The code beside the letters, its title alone on the line under (or over) it.
  if (!found && own.length) {
    const code = own.filter((c) => /^[A-Z0-9]{1,8}$/.test(c.text)).map((c) => c.text).join('');
    if (CODE.test(code) && /\d/.test(code)) {
      for (const j of [i + 1, i - 1]) {
        const n = lines[j];
        if (!n || n.page !== l.page || Math.abs(n.y - l.y) > 14 || /\d\s+\d/.test(n.text)) continue;
        const title = cleanText(n.chunks.filter((c) => c.x1 < ltpcX - 4).map((c) => c.text).join(' '));
        if (title && !CODE.test(title.replace(/\s+/g, ''))) {
          found = { code, title };
          end = Math.max(end, j);
          break;
        }
      }
    }
  }
  if (!found) {
    // R2025: the code + title line sits right under (or over) the letters.
    for (const j of [i + 1, i - 1]) {
      const n = lines[j];
      if (!n || n.page !== l.page || Math.abs(n.y - l.y) > 14) continue;
      const got = pick(n.chunks.filter((c) => c.x1 < ltpcX - 4));
      if (got) {
        found = got;
        end = Math.max(end, j);
        break;
      }
    }
  }
  if (!found) {
    const a = lines[i + 1];
    const b = lines[i + 2];
    if (a && b && a.page === l.page && b.page === l.page && l.y - a.y <= 30 && Math.abs(a.y - b.y) <= 6) {
      const got = pick([...a.chunks, ...b.chunks].filter((c) => c.x1 < ltpcX - 4).sort((x, y) => x.x0 - y.x0));
      if (got) {
        found = got;
        end = i + 2;
      }
    }
  }
  if (!found && own.length) {
    // The title beside the letters, the code alone under it, the rest of the title beside the numbers:
    // "Basic Electrical and Electronics  L T P C" / "EE25C01" / "Engineering  3 0 0 3".
    const n = lines[i + 1];
    const code = n && n.page === l.page && l.y - n.y <= 14 ? n.chunks.filter((c) => c.x1 < ltpcX - 4).map((c) => c.text).join('').replace(/\s+/g, '') : '';
    if (code && CODE.test(code) && /\d/.test(code)) {
      let title = cleanText(own.map((c) => c.text).join(' '));
      end = i + 1;
      const m = lines[i + 2];
      if (m && m.page === l.page && l.y - m.y < 30 && m.chunks.some((c) => c.x0 >= ltpcX - 10 && /^\d/.test(c.text))) {
        const more = m.chunks.filter((c) => c.x1 < ltpcX - 4).map((c) => c.text).join(' ');
        if (more) title = cleanText(`${title} ${more}`);
        end = i + 2;
      }
      found = { code, title };
    }
  }
  if (!found) return null;
  // The L T P C numbers just under.
  for (let j = end + 1; j <= Math.min(lines.length - 1, end + 2); j++) {
    const n = lines[j]!;
    if (n.page === l.page && l.y - n.y < 30 && /^[\d\s.]+$/.test(n.text)) end = j;
  }
  return { ...found, end };
}

export async function readSyllabi(buf: Buffer, fromPage = 1): Promise<SyllabusBlock[]> {
  const doc = await loadPdf(new Uint8Array(buf));
  const lines: Line[] = [];
  for (let p = Math.max(1, fromPage); p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const ls = await readLines(page, p);
    page.cleanup();
    lines.push(
      ...ls.filter(
        (l) =>
          !(l.y < 75 && /^(page\s*\d+\s*(of\s*\d+)?|\d{1,3})$/i.test(l.text.trim())) && // footers
          !/^(th|st|nd|rd)$/i.test(l.text.trim()), // ordinal superscripts ("10 th Edition")
      ),
    );
  }
  await doc.destroy();
  // Course blocks.
  const starts: Array<{ at: number; code: string; title: string; end: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/\bL\b|LTPC|L\s*T\s*P\s*C/.test(lines[i]!.text)) continue;
    const h = headerAt(lines, i);
    if (h) {
      starts.push({ at: i, ...h });
      i = h.end;
    }
  }
  return starts.map((s, k) => {
    const next = starts[k + 1];
    const body = lines.slice(s.end + 1, next ? next.at : lines.length);
    // A header printed over two lines leaves its code line just before the next "L T P C" — keep it out.
    const trimmed = next ? body.filter((l) => !(l.page === lines[next.at]!.page && Math.abs(l.y - lines[next.at]!.y) <= 14 && l.text.replace(/\s+/g, '').includes(next.code))) : body;
    return { code: s.code.replace(/\s+/g, ''), title: titleCase(s.title), syllabus: parseBlock(trimmed) };
  });
}

function parseBlock(lines: Line[]): Syllabus {
  const out = empty();
  if (!lines.length) return out;

  // ── CO tables first (they're tables, not paragraphs) ──
  let coStart = lines.findIndex((l) => /description\s+of\s+co/i.test(l.text) || /co.?s?\s*[-–]\s*po.?s?/i.test(l.text) || /^co\s+po\s*1?\b/i.test(l.text.replace(/\s+/g, ' ')) || /\bco\s+description\b/i.test(l.text.replace(/\s+/g, ' ')));
  // A heading printed over two lines ("PO" above "CO Description … PSO1"): take its top line too.
  while (coStart > 0 && lines[coStart - 1]!.page === lines[coStart]!.page && lines[coStart - 1]!.y - lines[coStart]!.y < 12) coStart--;
  let rest = lines;
  if (coStart >= 0) {
    const table = lines.slice(coStart);
    rest = lines.slice(0, coStart);
    readCoTable(table, out);
  }

  // ── Paragraphs ──
  const gaps: number[] = [];
  for (let i = 1; i < rest.length; i++) if (rest[i]!.page === rest[i - 1]!.page) gaps.push(rest[i - 1]!.y - rest[i]!.y);
  gaps.sort((a, b) => a - b);
  const lineGap = gaps.length ? gaps[Math.floor(gaps.length / 2)]! : 14;
  const margin = Math.min(...rest.map((l) => l.chunks[0]!.x0));
  const isStart = (l: Line, prev: Line | undefined) => {
    const t = l.text.trim();
    if (!prev) return true;
    if (HEADINGS.some(([, re]) => re.test(t)) || UNIT.test(t) || /^CO\s*\d+\s*:?/.test(t)) return true;
    if (/^[•●▪◦■\uF000-\uF8FF]/.test(t)) return true;
    if (/^\d{1,2}[.)]\s/.test(t) && l.chunks[0]!.x0 <= margin + 24) return true;
    if (prev.page === l.page && prev.y - l.y > lineGap * 1.3) return true;
    return false;
  };
  const paras: Para[] = [];
  rest.forEach((l, i) => {
    const t = l.text.replace(/\s+/g, ' ').trim();
    if (!t) return;
    // After an "Activity: …" line, a "Title: topics …" line opens the next unit even when it isn't spaced apart.
    const cur = paras[paras.length - 1];
    const afterActivity = !!cur && /^((suggested|mandated)\s+)?activit(y|ies)\b/i.test(cur.text) && /^[A-Z][A-Za-z0-9 ,&'’()/-]{2,70}?:\s*\S/.test(t) && t.split(':')[0]!.split(/\s+/).length <= 9;
    if (isStart(l, rest[i - 1]) || !paras.length || afterActivity) paras.push({ text: t, first: l, lines: [l] });
    else {
      const p = paras[paras.length - 1]!;
      p.text += /-$/.test(p.text) ? t : ` ${t}`;
      p.lines.push(l);
    }
  });

  let section: Section | null = null;
  let unitNo = 0;
  const lastUnit = () => out.units[out.units.length - 1];
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi]!;
    let text = p.text;
    const total = text.match(TOTAL);
    if (total) {
      out.totalPeriods = Number(total[1]) + (total[2] ? Number(total[2].replace(/\D/g, '')) : 0);
      text = text.replace(TOTAL, ' ').trim();
      if (!text) continue;
    }
    const heading = HEADINGS.find(([, re]) => re.test(text));
    if (heading) {
      section = heading[0];
      text = text.replace(heading[1], '').trim();
      if (section === 'activities') {
        // Activities belong to the unit just above (R2025), else to the course.
        if (text) {
          const u = lastUnit();
          if (u && !u.activities) u.activities = cleanText(text);
          else out.activities.push(cleanText(text));
        }
        section = out.units.length ? 'units' : 'activities';
        continue;
      }
      if (!text) continue;
    }
    const firstLine = p.first.text.replace(/\s+/g, ' ').trim();
    const unit = firstLine.match(UNIT) ?? text.match(UNIT);
    if (unit) {
      section = 'units';
      const below = firstLine.match(UNIT) ? cleanText(p.lines.slice(1).map((l) => l.text).join(' ')) : '';
      const rest2 = unit[2]!.trim();
      const hours = rest2.match(/(\d+\s*(?:\+\s*\d+)*)\s*$/);
      const titlePart = hours ? rest2.slice(0, hours.index).trim() : rest2;
      // The unit title is the capitals at the start; the topics follow on the next lines.
      const caps = titlePart.match(/^([A-Z0-9][A-Z0-9 ,&'’()/:-]+?)(?=\s+[A-Z][a-z]|\s*$)/);
      const title = caps ? caps[1]!.trim() : titlePart;
      const topics = caps ? titlePart.slice(caps[0].length).trim() : '';
      out.units.push({ no: ++unitNo, title: titleCase(cleanText(title.replace(/[:.–-]\s*$/, ''))) || `Unit ${unitNo}`, hours: hours ? hours[1]!.replace(/\s+/g, '') : null, topics: cleanText(`${topics} ${below}`), activities: null });
      continue;
    }
    // A unit's title on a line of its own ("Fundamentals of Remote Sensing, EMR"), its topics under it, then "Activity: …".
    const isActivities = (q?: Para) => /^((suggested|mandated)\s+)?activit(y|ies)\b/i.test(q?.text ?? '');
    if (
      (section === null || section === 'objectives' || section === 'units') &&
      p.lines.length === 1 &&
      text.split(/\s+/).length <= 10 &&
      /^[A-Z]/.test(text) &&
      !/[.;,]$/.test(text) &&
      !HEADINGS.some(([, re]) => re.test(text)) &&
      paras[pi + 1] &&
      !isActivities(paras[pi + 1]) &&
      isActivities(paras[pi + 2])
    ) {
      section = 'units';
      out.units.push({ no: ++unitNo, title: cleanText(text), hours: null, topics: cleanText(paras[pi + 1]!.text), activities: null });
      pi++;
      continue;
    }
    // R2025: a paragraph opening "Differential Calculus: Functions, …" is a unit — or one with its heading set apart
    // ("Vector Spaces   Introduction to …") that its "Activities:" follow.
    const unitish = section === null || section === 'objectives' || section === 'units';
    const named = text.match(/^([A-Z][A-Za-z0-9 ,&'’()/-]{2,70}?)\s*:\s*(.*)$/);
    if (named && unitish && named[1]!.split(/\s+/).length <= 9 && !HEADINGS.some(([, re]) => re.test(named[1]!))) {
      section = 'units';
      out.units.push({ no: ++unitNo, title: cleanText(named[1]!), hours: null, topics: cleanText(named[2]!), activities: null });
      continue;
    }
    const nextIsActivities = /^((suggested|mandated)\s+)?activit(y|ies)\b/i.test(paras[pi + 1]?.text ?? '');
    if (nextIsActivities && unitish && (section !== 'units' || !lastUnit() || lastUnit()!.activities)) {
      const lead = p.first.chunks[0]!;
      const leadWords = lead.text.trim().split(/\s+/).length;
      const titled = p.first.chunks.length > 1 && leadWords <= 7 && /^[A-Z]/.test(lead.text);
      section = 'units';
      out.units.push({ no: ++unitNo, title: titled ? cleanText(lead.text) : `Unit ${unitNo}`, hours: null, topics: cleanText(titled ? text.slice(lead.text.trim().length) : text), activities: null });
      continue;
    }
    switch (section) {
      case 'objectives': {
        const items = splitBullets(text);
        // Bullets drawn as pictures leave no mark in the text — each sentence is an objective then.
        addItems(out.objectives, items.flatMap((x) => (items.length === 1 ? x.split(/(?<=[.;])\s+(?=(To|To\s|Enable|Equip|Introduce|Familiari|Make|Learn|Understand|Develop|Provide|Impart|Acquaint|Teach|Expose|Gain|Apply|Explore|Study)\b)/).filter((y) => y && !/^(To|Enable|Equip|Introduce|Familiari|Make|Learn|Understand|Develop|Provide|Impart|Acquaint|Teach|Expose|Gain|Apply|Explore|Study)$/.test(y)) : [x])).map(cleanText).filter((x) => x.length > 2));
        break;
      }
      case 'units': {
        const u = lastUnit();
        if (u) u.topics = cleanText(`${u.topics} ${text}`);
        else out.other.push({ heading: '', text: cleanText(text) });
        break;
      }
      case 'practicals':
        addItems(out.practicals, splitBullets(text));
        break;
      case 'weightage': {
        // "Continuous Assessment: 40%, End Semester Examinations: 60%. Methodology for Continuous Assessment: Assignments (20%) …"
        // — the methodology often sits in the same paragraph; it's the assessment, not the weightage.
        const [w, ...m] = text.split(/\s*(?=\b(?:methodology\s+for\s+continuous\s+assessment|assessment\s+methodology)\b)/i);
        out.weightageText = cleanText(`${out.weightageText ?? ''} ${w ?? ''}`);
        out.weightage = percents(out.weightageText);
        if (m.length) {
          out.assessmentText = cleanText(`${out.assessmentText ?? ''} ${m.join(' ').replace(/^(methodology\s+for\s+continuous\s+assessment|assessment\s+methodology)\s*:?\s*/i, '')}`);
          out.assessment = percents(out.assessmentText);
        }
        break;
      }
      case 'assessment':
        out.assessmentText = cleanText(`${out.assessmentText ?? ''} ${text}`);
        out.assessment = percents(out.assessmentText);
        break;
      case 'outcomes':
        for (const m of text.matchAll(/\bCO\s*(\d+)\s*:?\s*(.+?)(?=\s*\bCO\s*\d+\s*:|$)/g)) {
          const code = `CO${m[1]}`;
          const t = cleanText(m[2]!.replace(/^:\s*/, ''));
          const have = out.outcomes.find((o) => o.code === code);
          if (have) have.text = have.text || t;
          else out.outcomes.push({ code, text: t, map: [] });
        }
        break;
      case 'textbooks':
        out.textbooks.push(...splitNumbered(text));
        break;
      case 'references':
        out.references.push(...splitNumbered(text));
        break;
      case 'eresources':
        out.eresources.push(...splitNumbered(text).map((x) => x.replace(/\s*-\s*/g, (m) => (m.includes(' ') ? ' – ' : '-'))));
        break;
      default:
        if (text.length > 3 && !/^at the end of the course|^after completion/i.test(text)) out.other.push({ heading: '', text: cleanText(text) });
    }
  }
  out.outcomes.sort((a, b) => Number(a.code.slice(2)) - Number(b.code.slice(2)));
  // A weightage table with the continuous assessment's parts under it, beside "End Semester Examination: 50%":
  // "Continuous Assessment: 50% End Semester Theory (i). Activities: 10% Examination: 50% (ii). Internal …: 30%".
  // The numbered parts are the assessment; what's left is the weightage.
  if (out.weightageText && /\(\s*(?:i{1,3}|iv|vi{0,3})\s*\)/i.test(out.weightageText)) {
    const parts: Array<{ label: string; percent: number | null }> = [];
    const left = out.weightageText.replace(/\(\s*(?:i{1,3}|iv|vi{0,3})\s*\)\s*\.?\s*([A-Za-z][A-Za-z0-9 &/'’()-]*?)\s*[:–-]\s*(\d{1,3})\s*%/gi, (_m, label: string, pc: string) => {
      parts.push({ label: cleanText(label), percent: Number(pc) });
      return ' ';
    });
    if (parts.length) {
      out.weightage = percents(left);
      if (!out.assessment.length) out.assessment = parts;
    }
  }
  out.eresources = out.eresources.map((x) =>
    x
      .replace(/\s+/g, ' ')
      .replace(/(https?:\/\/)\s*/g, '$1')
      .replace(/\s*\/\s*/g, '/')
      .replace(/(https?:\/\/\S*?)\s+(?=\S*[/_%.=-]\S*(\s|$))(?![A-Z][a-z]+\s)/g, '$1'),
  );
  return out;
}

/** "Description of CO | PO | PSO" (text + PO1(3) PSO2(2)) or a "CO | PO1 … PSO3" number grid. */
function readCoTable(table: Line[], out: Syllabus) {
  let head = table.find((l) => l.chunks.filter((c) => /^(PO|PSO)\s*\d*$/i.test(c.text)).length >= 3);
  // Or a two-line heading: "CO's | PO's | PSO's" over "1 2 3 … 12 1 2 3".
  let numbered: Array<{ name: string; x: number }> | null = null;
  if (!head) {
    const top = table.findIndex((l, k) => /PO.?s/i.test(l.text) && /PSO.?s/i.test(l.text) && !!table[k + 1]?.chunks.every((c) => /^\d{1,2}$/.test(c.text.trim())));
    const nums = top >= 0 ? table[top + 1] : undefined;
    if (nums && nums.chunks.length >= 6 && nums.chunks.every((c) => /^\d{1,2}$/.test(c.text.trim()))) {
      let pso = false;
      numbered = nums.chunks.map((c, k) => {
        if (k > 0 && Number(c.text) <= Number(nums.chunks[k - 1]!.text)) pso = true;
        return { name: `${pso ? 'PSO' : 'PO'}${Number(c.text)}`, x: (c.x0 + c.x1) / 2 };
      });
      head = table[top];
    }
  }
  const isRow = (l: Line) => /^CO\s*\d+$/i.test(l.chunks[0]?.text.replace(/\s+/g, '') ?? '');
  // Grid rows: "CO1 3 3 1 …" — or just "1 3 3 1 …" under the CO column.
  const coX = head?.chunks.find((c) => /^CO'?s?$/i.test(c.text.trim()))?.x0 ?? head?.chunks[0]?.x0 ?? 0;
  const gridRow = (l: Line) => {
    const first = l.chunks[0]?.text.replace(/\s+/g, '') ?? '';
    const m = first.match(/^(?:CO)?(\d{1,2})$/i);
    return m && Math.abs(l.chunks[0]!.x0 - coX) < 24 && l.chunks.slice(1).filter((c) => /^[\d.\-–]+$/.test(c.text.trim())).length >= 4 ? `CO${m[1]}` : null;
  };
  const marked = table.some((l) => /\b(PSO|PO)\s*\d+\s*\(\s*\d\s*\)/i.test(l.text));
  if (head && !marked && table.some((l) => gridRow(l))) {
    // Number grid (R2021): columns by the heading's positions.
    const cols = numbered ?? head.chunks.filter((c) => /^(PO|PSO)\s*\d*$/i.test(c.text)).map((c, i) => ({ name: /^PO$/i.test(c.text) ? `PO${i + 1}` : c.text.replace(/\s+/g, '').toUpperCase(), x: (c.x0 + c.x1) / 2 }));
    for (const l of table) {
      const code = gridRow(l);
      if (!code) continue;
      const map: Array<{ to: string; level: number }> = [];
      for (const c of l.chunks.slice(1)) {
        const v = Number(c.text);
        if (!Number.isFinite(v) || v <= 0) continue;
        const col = cols.reduce((best, k) => (Math.abs(k.x - (c.x0 + c.x1) / 2) < Math.abs(best.x - (c.x0 + c.x1) / 2) ? k : best), cols[0]!);
        map.push({ to: col.name, level: v });
      }
      const have = out.outcomes.find((o) => o.code === code);
      if (have) have.map = map;
      else out.outcomes.push({ code, text: '', map });
    }
    return;
  }
  // Text table (R2025): CO rows anchor the description lines around them.
  const anchors = table.filter(isRow);
  if (!anchors.length) return;
  const descFrom = anchors[0]!.chunks[0]!.x1 + 4;
  // Where the mapping starts: the PO / PSO heading, or the first "PO1 (3)" mark.
  const marks = table.flatMap((l) => l.chunks).filter((c) => /^(PO|PSO)\s*\d+\s*\(\s*\d\s*\),?$/i.test(c.text.trim()));
  const psoCols = (head?.chunks ?? []).filter((c) => /^PSO\s*\d+$/i.test(c.text.trim())).map((c) => ({ name: c.text.replace(/\s+/g, '').toUpperCase(), x: (c.x0 + c.x1) / 2 }));
  const poX = Math.min(
    head ? Math.min(...head.chunks.filter((c) => /^(PO|PSO)$/i.test(c.text.trim())).map((c) => c.x0)) - 30 : Infinity,
    ...marks.map((c) => c.x0 - 6),
    ...(head?.chunks ?? []).filter((c) => /^(PO|PSO)\s*\d+$/i.test(c.text.trim())).map((c) => c.x0 - 6),
  );
  const rows = anchors.map((a) => ({ a, lines: [a] as Line[] }));
  // Heading rows ("Description of CO | PO | PSO", "CO Description | PO | PSO") aren't descriptions.
  const isHeading = (l: Line) => /description\s+of\s+co/i.test(l.text) || (/\bdescription\b/i.test(l.text) && /\bPS?O'?s?\d*\b/.test(l.text));
  // Only what's under the heading row (the table can start a little early, after the references).
  const from = table.findIndex(isHeading);
  const body = table.filter((l, k) => k > from && !isRow(l) && l !== head && !isHeading(l));
  const descOf = (l: Line) => l.chunks.filter((c) => c.x0 >= descFrom && c.x0 < poX && !/^(PO|PSO)\d+\(\d\),?$/i.test(c.text.replace(/\s+/g, '')) && !/^-{2,}$/.test(c.text)).map((c) => c.text).join(' ').trim();
  // A row's description is one sentence: it starts after the previous one ended with a full stop. Each sentence's
  // lines span its CO label (printed in the middle of the row), so rows follow the sentences, not the nearest label.
  const ordered = [...body, ...anchors].sort((a, b) => a.page - b.page || b.y - a.y);
  const groupBy = (opens: (desc: string, prevDesc: string) => boolean) => {
    const groups: Array<{ page: number; lines: Line[] }> = [];
    let before: Line[] = []; // marks printed above the row's first words ("PO5 (3)" over "Apply CAD tools …")
    for (const l of ordered) {
      const d = descOf(l); // a CO label's own line can carry its first words ("CO4 | Use CAD tools …")
      const g = groups[groups.length - 1];
      const prevDesc = g ? (g.lines.map(descOf).filter(Boolean).pop() ?? '') : '';
      if (d && (!g || g.page !== l.page || opens(d, prevDesc))) {
        groups.push({ page: l.page, lines: [...before.filter((b) => b.page === l.page), l] });
        before = [];
      } else if (g && g.page === l.page) g.lines.push(l);
      else before.push(l);
    }
    // A row sits beside its CO label — text far from every label (a "Semester II" heading after the table) isn't one.
    const near = (g: { lines: Line[] }) => g.lines.some((l) => anchors.some((a) => a.page === l.page && Math.abs(a.y - l.y) <= 45));
    return groups.filter((g) => g.lines.some((l) => descOf(l)) && near(g));
  };
  let sentences = groupBy((_d, prev) => /[.]\s*$/.test(prev));
  // A description without its full stop ("… under various force configurations"): rows start with a capital
  // ("Apply …", "Analyse …"), the lines carried over don't.
  if (sentences.length !== anchors.length) {
    const byCapital = groupBy((d) => /^[A-Z]/.test(d));
    if (byCapital.length === anchors.length) sentences = byCapital;
  }
  if (sentences.length === anchors.length) {
    // Marks printed on lines of their own sit beside their row's words — give them to the row whose text is closest
    // (they're often printed a little above the row's first line).
    const markOnly = (l: Line) => !isRow(l) && !descOf(l) && /\b(PSO|PO)\s*\d+\s*\(\s*\d\s*\)/i.test(l.text);
    for (const g of sentences)
      for (const l of g.lines.filter(markOnly)) {
        let best = g;
        let dist = Infinity;
        for (const h of sentences)
          for (const d of h.lines)
            if (d.page === l.page && descOf(d) && Math.abs(d.y - l.y) < dist) {
              dist = Math.abs(d.y - l.y);
              best = h;
            }
        if (best !== g) {
          g.lines = g.lines.filter((x) => x !== l);
          best.lines.push(l);
        }
      }
    // One sentence per CO: pair them in order.
    sentences.forEach((g, k) => rows[k]!.lines.push(...g.lines.filter((l) => !isRow(l))));
  } else {
    for (const l of body) {
      let best = rows[0]!;
      for (const r of rows) if (r.a.page === l.page && Math.abs(r.a.y - l.y) < Math.abs(best.a.y - l.y)) best = r;
      if (best.a.page === l.page && Math.abs(best.a.y - l.y) < 40) best.lines.push(l);
    }
  }
  for (const r of rows) {
    const ls = r.lines.sort((a, b) => b.y - a.y);
    const text = cleanText(
      ls
        .flatMap((l) => l.chunks)
        .filter((c) => c.x0 >= descFrom && c.x0 < poX && !/^(PO|PSO)\d+\(\d\),?$/i.test(c.text.replace(/\s+/g, '')) && !/^-{2,}$/.test(c.text))
        .map((c) => c.text)
        .join(' ')
        .replace(/([A-Za-z])-\s+(?=[a-z])/g, '$1-'), // "real- time" broken over two lines
    );
    const map: Array<{ to: string; level: number }> = [];
    for (const m of ls.flatMap((l) => l.chunks).map((c) => c.text).join(' ').matchAll(/\b(PSO|PO)\s*(\d+)\s*\(\s*(\d)\s*\)/gi)) {
      const to = `${m[1]!.toUpperCase()}${m[2]}`;
      if (!map.some((x) => x.to === to)) map.push({ to, level: Number(m[3]) });
    }
    // PSO levels as plain numbers under "PSO1 PSO2 PSO3".
    if (psoCols.length)
      for (const c of ls.flatMap((l) => l.chunks)) {
        const v = Number(c.text.trim());
        if (!/^\d$/.test(c.text.trim()) || v <= 0 || c.x0 < poX) continue;
        const col = psoCols.reduce((best, k) => (Math.abs(k.x - (c.x0 + c.x1) / 2) < Math.abs(best.x - (c.x0 + c.x1) / 2) ? k : best), psoCols[0]!);
        if (Math.abs(col.x - (c.x0 + c.x1) / 2) < 24 && !map.some((m) => m.to === col.name)) map.push({ to: col.name, level: v });
      }
    out.outcomes.push({ code: r.a.chunks[0]!.text.replace(/\s+/g, '').toUpperCase(), text, map });
  }
}

/** Put each block on the course it belongs to (code first, then title). */
export function matchSyllabi<T extends { code: string; title: string }>(courses: T[], blocks: SyllabusBlock[]): Map<T, Syllabus> {
  const out = new Map<T, Syllabus>();
  const byCode = new Map(blocks.filter((b) => b.code).map((b) => [b.code.toUpperCase(), b]));
  const byTitle = new Map(blocks.map((b) => [normTitle(b.title), b]));
  for (const c of courses) {
    const b = (c.code && byCode.get(c.code.toUpperCase())) || byTitle.get(normTitle(c.title));
    if (b && hasContent(b.syllabus)) out.set(c, b.syllabus);
  }
  return out;
}

export const hasContent = (s: Syllabus) => s.objectives.length + s.units.length + s.practicals.length + s.outcomes.length + s.references.length + s.textbooks.length > 0;
