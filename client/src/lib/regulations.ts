import { downloadXlsx } from './xlsx';

/** Regulations & curricula — shapes from /api/regulations and /api/curricula. */
export type Body = 'UNIVERSITY' | 'COLLEGE';
export type Source = 'OFFICIAL' | 'PDF' | 'EXCEL' | 'COPY' | 'MANUAL';

export type CurriculumSummary = {
  id: string;
  programme: string;
  departmentId: string | null;
  source: Source;
  sourceUrl: string | null;
  statedCredits: number | null;
  /** The PDF's semester TOTAL lines added up. */
  statedSum: number | null;
  semesterCount: number;
  courses: number;
  electives: number;
  credits: number;
  noCode: number;
  edited: number;
  /** Courses whose syllabus is here. */
  syllabi: number;
  checkedAt: string | null;
  checkState: 'SAME' | 'CHANGED' | 'FAILED' | null;
  checkNote: string | null;
  pending: { count: number; foundAt: string | null } | null;
  updatedAt: string;
};

export type Regulation = {
  id: string;
  body: Body;
  authority: string;
  code: string;
  name: string;
  level: 'UG' | 'PG';
  mode: 'FT' | 'PT';
  fromYear: number;
  toYear: number | null;
  /** Last joining year it covers — its own, or the year before the next regulation of the same kind starts. */
  until: number | null;
  sourceUrl: string | null;
  notes: string | null;
  updatedAt: string;
  curricula: CurriculumSummary[];
};

export type Dept = { id: string; code: string; name: string; degree: { id: string; shortName: string; level: string; durationYears: number } };
export type RegulationsData = { items: Regulation[]; departments: Dept[]; college: { name: string; affiliation: string | null } };

export type Course = {
  id?: string;
  semester: number | null;
  groupName: string | null;
  code: string;
  title: string;
  type: string | null;
  category: string | null;
  lectures: number | null;
  tutorials: number | null;
  practicals: number | null;
  periods: number | null;
  credits: number | null;
  optional: boolean;
  edited: boolean;
  /** Read from the PDF's syllabus pages (null: not in the PDF / not read yet). */
  syllabus?: Syllabus | null;
};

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

export type Curriculum = {
  id: string;
  programme: string;
  departmentId: string | null;
  source: Source;
  sourceUrl: string | null;
  fileName: string | null;
  statedCredits: number | null;
  statedTotals: Record<string, number> | null;
  semesterCount: number;
  checkedAt: string | null;
  checkState: 'SAME' | 'CHANGED' | 'FAILED' | null;
  checkNote: string | null;
  pending: unknown;
  createdAt: string;
  updatedAt: string;
  regulation: Pick<Regulation, 'id' | 'code' | 'name' | 'authority' | 'body' | 'level' | 'mode' | 'fromYear' | 'toYear'>;
  department: { id: string; code: string; name: string; degree: { shortName: string } } | null;
  courses: Course[];
};

export type ReadResult = {
  source: 'OFFICIAL' | 'PDF' | 'EXCEL';
  programme: string | null;
  regulationYear: number | null;
  sourceUrl: string | null;
  fileName: string | null;
  fingerprint: string;
  etag: string | null;
  statedCredits: number | null;
  statedTotals: Record<string, number>;
  semesterCount: number;
  pages: number | null;
  /** Courses whose syllabus was found in the PDF. */
  syllabi: number;
  courses: Course[];
};

export type OfficialRegulation = { key: string; level: 'UG' | 'PG'; year: number; mode: 'FT' | 'PT'; revision: boolean; url: string; label: string };
export type OfficialProgramme = { section: string | null; faculty: string | null; title: string; url: string };
export type OfficialListing = { heading: string | null; batchFrom: number | null; revision: { number: number; year: number } | null; programmes: OfficialProgramme[] };

export type CourseChange = { kind: 'added' | 'removed' | 'changed'; code: string; title: string; semester: number | null; groupName: string | null; fields?: Array<{ field: string; before: unknown; after: unknown }> };

export const SOURCE_LABEL: Record<Source, string> = {
  OFFICIAL: 'Anna University’s site',
  PDF: 'Uploaded PDF',
  EXCEL: 'Uploaded Excel',
  COPY: 'Copied',
  MANUAL: 'Typed in',
};

/** Course types as the PDFs print them. */
export const TYPE_LABEL: Record<string, string> = {
  T: 'Theory',
  L: 'Lab',
  LIT: 'Theory + lab',
  PW: 'Project work',
  'PW/IPW': 'Project / internship',
  IPW: 'Internship cum project',
  CDP: 'Capstone design project',
};
export const typeLabel = (t: string | null) => (t ? (TYPE_LABEL[t.toUpperCase()] ?? t) : '—');

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const roman = (n: number) => ROMAN[n] ?? String(n);

/** "Joined 2025 onwards" / "Joined 2021–2024" / "Joined 2025". */
export function joinedLabel(r: Pick<Regulation, 'fromYear' | 'until'>) {
  if (r.until == null) return `Joined ${r.fromYear} onwards`;
  return r.until === r.fromYear ? `Joined ${r.fromYear}` : `Joined ${r.fromYear}–${r.until}`;
}

export const levelLabel = (r: Pick<Regulation, 'level' | 'mode'>) => `${r.level}${r.mode === 'PT' ? ' · part time' : ''}`;

/** A semester's main list adds up to (optional courses and Honours / Minor groups aside). */
export function semesterCredits(courses: Course[]) {
  const out: Record<number, number> = {};
  for (const c of courses) {
    if (c.semester == null || c.groupName || c.optional) continue;
    out[c.semester] = (out[c.semester] ?? 0) + (c.credits ?? 0);
  }
  return out;
}

export const fmtCredits = (n: number | null | undefined) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Our total against the PDF's "Total credits for the programme". When every semester matches its own TOTAL line but the
 * overall line differs, the PDF disagrees with itself — say so plainly (grey), not as our error (red).
 */
export function creditCheck(credits: number, stated: number | null | undefined, statedSum?: number | null): { tone: 'ok' | 'off' | 'pdf'; text: string } | null {
  if (stated == null) return null;
  if (Math.abs(stated - credits) < 0.01) return { tone: 'ok', text: 'Matches the PDF' };
  if (statedSum != null && Math.abs(statedSum - credits) < 0.01) return { tone: 'pdf', text: `Every semester matches the PDF; its total line says ${fmtCredits(stated)}` };
  return { tone: 'off', text: `The PDF says ${fmtCredits(stated)}` };
}
export const sumOf = (t: Record<string, number> | null | undefined) => (t && Object.keys(t).length ? Object.values(t).reduce((a, b) => a + b, 0) : null);

export type RowProblem = { tone: 'error' | 'note'; text: string };

/** What a row needs: red = must fix before saving; note = worth a look (grey). */
export function rowProblems(courses: Course[]): Array<RowProblem[]> {
  const seen = new Map<string, number>();
  return courses.map((c) => {
    const out: RowProblem[] = [];
    if (!c.title.trim()) out.push({ tone: 'error', text: 'Add the course title' });
    if (c.semester == null && !c.groupName) out.push({ tone: 'error', text: 'Pick a semester or an elective list' });
    if (c.code) {
      const k = `${c.semester ?? 'list'}|${(c.groupName ?? '').toLowerCase()}|${c.code.toUpperCase()}`;
      if (seen.has(k)) out.push({ tone: 'error', text: `${c.code} is already in this ${c.semester ? 'semester' : 'list'}` });
      else seen.set(k, 1);
      if (!/^[A-Z]{1,6}\d{1,5}[A-Z0-9]{0,6}$/.test(c.code.toUpperCase())) out.push({ tone: 'note', text: 'The code looks incomplete — check it against the PDF' });
    }
    if (c.semester != null && !c.groupName && c.credits == null && !/ncc|nss|yrc|nso/i.test(c.title)) out.push({ tone: 'note', text: 'No credits given' });
    return out;
  });
}

/** Excel sample for a college's own curriculum (Course title is the only must). */
export function downloadCurriculumSample(programme = 'Programme') {
  const columns = ['Semester', 'Course code', 'Course title', 'Type', 'Category', 'L', 'T', 'P', 'Credits', 'Elective list'];
  downloadXlsx(`curriculum-sample.xlsx`, [
    { name: 'Curriculum', columns, rows: [] },
    {
      name: 'How to fill',
      columns: ['Column', 'What to put', 'Example'],
      rows: [
        ['Semester', 'The semester number (1–8). Leave it empty for a course in an elective list.', '3'],
        ['Course code', 'As the university / your college prints it. Can be empty if not given yet.', 'CS3351'],
        ['Course title', 'Required.', 'Digital Principles and Computer Organization'],
        ['Type', 'T = theory, L = lab, LIT = theory + lab, PW = project work.', 'LIT'],
        ['Category', 'BS, HUM, ES, PC, PE, OE … as in your regulation.', 'PCC'],
        ['L, T, P', 'Lecture, tutorial and practical periods a week.', '3, 0, 2'],
        ['Credits', 'Credits for the course (1.5 is fine).', '4'],
        ['Elective list', 'Only for elective lists — the list’s name; leave Semester empty.', 'Vertical 1: Data Science'],
        [`For ${programme}`, 'Fill the first sheet; this sheet is not read.', ''],
      ],
    },
  ]);
}
