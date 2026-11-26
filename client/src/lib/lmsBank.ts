/**
 * LMS → Question bank — its types, words and hooks (server: src/modules/lms/bank.ts).
 *
 * A bank question belongs to no course, subject or exercise. Where it applies is a degree and a department — Academic
 * Structure's, or Dynamic fields → Degrees & departments by name when Academic Structure doesn't have them — or
 * nothing at all: General, the whole college. Only the college's own questions are here; nothing is pulled in from an
 * outside platform.
 *
 * Two kinds are written, and only those two: MCQ (the choice family) and Programming (code).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { CodeConfig, Difficulty, FileRule, Option, QuestionImage, QuestionType } from './lms';

/** What a bank question is. The page's two tabs, and the only two things Create question offers. */
export type BankGroup = 'MCQ' | 'PROGRAM';
/** Where it applies: the whole college, one degree, or one department. */
export type BankScope = 'GENERAL' | 'DEGREE' | 'DEPARTMENT';

export const GROUP: Record<BankGroup, { label: string; long: string; hint: string; icon: 'circleCheck' | 'squareCode' }> = {
  MCQ: {
    label: 'MCQ',
    long: 'MCQ question',
    hint: 'Choice, dropdown, true / false, short answer, essay, number, matching and ordering',
    icon: 'circleCheck',
  },
  PROGRAM: {
    label: 'Programming',
    long: 'Programming question',
    hint: 'A coding problem with constraints, starter code and test cases',
    icon: 'squareCode',
  },
};

export const SCOPE: Record<BankScope, { label: string; hint: string }> = {
  GENERAL: { label: 'General', hint: 'Any degree, any department — the whole college' },
  DEGREE: { label: 'Degree', hint: 'One degree, every department in it' },
  DEPARTMENT: { label: 'Department', hint: 'One department of one degree' },
};

/** The MCQ tab's types, and the programming tab's one — the bank keeps no file-upload questions. */
export const BANK_TYPES: Record<BankGroup, QuestionType[]> = {
  MCQ: ['SINGLE', 'MULTIPLE', 'DROPDOWN', 'TRUE_FALSE', 'SHORT', 'LONG', 'NUMERIC', 'MATCHING', 'ORDERING'],
  PROGRAM: ['CODE'],
};
export const groupOf = (type: QuestionType): BankGroup => (type === 'CODE' ? 'PROGRAM' : 'MCQ');

/** A question as the bank shows it — the exercise question's own shape, plus where it applies and how it's labelled. */
export type BankQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  options: Option[];
  marks: number;
  difficulty: Difficulty | null;
  required: boolean;
  image: QuestionImage | null;
  config: CodeConfig | null;
  pairs: Array<{ id: string; left: string; right: string }> | null;
  choices: Option[] | null;
  tolerance: number | null;
  fileRule: FileRule | null;
  answer?: string | string[] | null;
  explanation?: string | null;
  modelAnswer?: string | null;
  scope: BankScope;
  group: BankGroup;
  category: string | null;
  /** Where it applies, in words — "B.E. · CSE", "B.E." or "General". */
  place: string;
  degree: { id: string; shortName: string; name: string } | null;
  department: { id: string; code: string; name: string } | null;
  /** Dynamic fields' name, when Academic Structure has no row for it. */
  degreeName: string | null;
  departmentName: string | null;
  problemType: string | null;
  topics: string[];
  tags: string[];
  timeComplexity: string | null;
  spaceComplexity: string | null;
  /** Off: kept in the bank, never offered when an exercise picks questions. */
  isActive: boolean;
  createdBy: string | null;
  mine: boolean;
  createdAt: string;
  updatedAt: string;
};

/** How many questions each filter would leave — the rail's counts, each with its own filter left out. */
export type BankFacets = {
  type: Record<string, number>;
  difficulty: Record<string, number>;
  scope: Record<string, number>;
  category: Record<string, number>;
  problemType: Record<string, number>;
};
export type BankPage = {
  questions: BankQuestion[];
  total: number;
  page: number;
  limit: number;
  /** The tabs' counts — the whole bank in reach, whatever is filtered. */
  counts: { MCQ: number; PROGRAM: number; all: number };
  facets: BankFacets;
};

/** What the bank's own pickers offer (server bankOptions). */
export type BankOptions = {
  degrees: Array<{ id: string; shortName: string; name: string }>;
  departments: Array<{ id: string; code: string; name: string; degreeId: string | null }>;
  /** Dynamic fields → Degrees & departments: the names the college typed, with each degree's departments. */
  fieldDegrees: Array<{ id: string; name: string; departments: string[] }>;
  /** Already used in the bank, so the next question is labelled like the last rather than typed afresh. */
  categories: string[];
  topics: string[];
  tags: string[];
  problemTypes: string[];
};

export type BankFilters = {
  group: BankGroup;
  type?: QuestionType | '';
  difficulty?: Difficulty | '';
  scope?: BankScope | '';
  degreeId?: string;
  departmentId?: string;
  category?: string;
  problemType?: string;
  topic?: string;
  tag?: string;
  active?: 'true' | 'false' | 'all';
  q?: string;
  mine?: 'true' | 'false';
  page?: number;
  limit?: number;
};

/** What the form sends — the question's own fields, where it applies, and how it's classified. */
export type BankBody = {
  type: QuestionType;
  prompt: string;
  options: Option[];
  answer: string | string[] | null;
  marks: number;
  difficulty: Difficulty | null;
  explanation: string | null;
  config: Record<string, unknown> | null;
  required: boolean;
  scope: BankScope;
  degreeId: string | null;
  departmentId: string | null;
  degreeName: string | null;
  departmentName: string | null;
  category: string | null;
  problemType: string | null;
  topics: string[];
  tags: string[];
  timeComplexity: string | null;
  spaceComplexity: string | null;
  isActive: boolean;
};

const clean = (f: BankFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => [k, String(v)]));

export const bankKey = (f?: BankFilters) => (f ? (['lms', 'bank', clean(f)] as const) : (['lms', 'bank'] as const));

export const useBankQuestions = (f: BankFilters) => useQuery({ queryKey: bankKey(f), queryFn: () => api.get<BankPage>('/lms/bank/questions', clean(f)), staleTime: 15_000 });
export const useBankOptions = () => useQuery({ queryKey: ['lms', 'bank', 'options'], queryFn: () => api.get<BankOptions>('/lms/bank/options'), staleTime: 5 * 60_000 });

/** Writing one: a new question, or the one being changed. Everything the bank shows is refreshed after. */
export function useSaveBankQuestion(id?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BankBody) => (id ? api.put<{ ok: true } | { id: string }>(`/lms/bank/questions/${id}`, body) : api.post<{ ok: true } | { id: string }>('/lms/bank/questions', body)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['lms', 'bank'] }),
  });
}

export function useBankActions() {
  const qc = useQueryClient();
  const done = () => void qc.invalidateQueries({ queryKey: ['lms', 'bank'] });
  const setActive = useMutation({ mutationFn: (v: { id: string; isActive: boolean }) => api.patch<{ ok: true }>(`/lms/bank/questions/${v.id}/active`, { isActive: v.isActive }), onSuccess: done });
  const remove = useMutation({ mutationFn: (ids: string[]) => api.post<{ removed: number }>('/lms/bank/questions/delete', { ids }), onSuccess: done });
  return { setActive, remove };
}

/**
 * Dynamic fields' degrees and departments the pickers offer alongside Academic Structure's — the ones it has no row for
 * yet (picked by name, as a course does). A degree picked narrows the departments to its own.
 */
export function namedPlaces(o: BankOptions | undefined, picked: { degreeId?: string; degreeName?: string } = {}) {
  if (!o) return { degrees: [] as string[], departments: [] as Array<{ name: string; degree: string }> };
  const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const academicOf = (name: string) => o.degrees.find((d) => same(d.name, name) || same(d.shortName, name));
  const degrees = o.fieldDegrees.filter((fd) => !academicOf(fd.name)).map((fd) => fd.name);
  const of = picked.degreeName ? o.fieldDegrees.filter((fd) => same(fd.name, picked.degreeName)) : picked.degreeId ? o.fieldDegrees.filter((fd) => academicOf(fd.name)?.id === picked.degreeId) : o.fieldDegrees;
  const departments: Array<{ name: string; degree: string }> = [];
  for (const fd of of) {
    const ac = academicOf(fd.name);
    for (const n of fd.departments)
      if (!o.departments.some((d) => same(d.name, n) && (!ac || d.degreeId === ac.id)) && !departments.some((x) => same(x.name, n))) departments.push({ name: n, degree: ac?.shortName ?? fd.name });
  }
  return { degrees, departments };
}
