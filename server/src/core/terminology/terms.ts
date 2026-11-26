import { prisma } from '../../db/prisma.js';
import { registry } from '../modules/registry.js';

export type Term = { singular: string; plural: string };
export type TermMap = Record<string, Term>;

/** Glossary rows shown in Setup › Terminology, in this order. */
export const GLOSSARY: Array<{ key: string; system: string }> = [
  { key: 'label.degree', system: 'Degree' },
  { key: 'label.department', system: 'Department' },
  { key: 'label.semester', system: 'Semester' },
  { key: 'label.section', system: 'Section' },
  { key: 'label.batch', system: 'Batch' },
  { key: 'label.course', system: 'Course' },
  { key: 'label.staff', system: 'Staff' },
  { key: 'label.student', system: 'Student' },
  { key: 'label.hod', system: 'Head of department' },
];

const P = (s: string, p: string): Term => ({ singular: s, plural: p });

export const PRESETS: Record<string, { name: string; terms: TermMap }> = {
  default: {
    name: 'Kalvi default',
    terms: {
      'label.degree': P('Degree', 'Degrees'),
      'label.department': P('Department', 'Departments'),
      'label.semester': P('Semester', 'Semesters'),
      'label.section': P('Section', 'Sections'),
      'label.batch': P('Batch', 'Batches'),
      'label.course': P('Course', 'Courses'),
      'label.staff': P('Staff', 'Staff'),
      'label.student': P('Student', 'Students'),
      'label.hod': P('HOD', 'HODs'),
    },
  },
  university: {
    name: 'University',
    terms: {
      'label.degree': P('Programme', 'Programmes'),
      'label.department': P('School', 'Schools'),
      'label.semester': P('Term', 'Terms'),
      'label.section': P('Section', 'Sections'),
      'label.batch': P('Cohort', 'Cohorts'),
      'label.course': P('Course', 'Courses'),
      'label.staff': P('Faculty', 'Faculty'),
      'label.student': P('Learner', 'Learners'),
      'label.hod': P('Dean', 'Deans'),
    },
  },
  arts: {
    name: 'Arts & science',
    terms: {
      'label.degree': P('Programme', 'Programmes'),
      'label.department': P('Department', 'Departments'),
      'label.semester': P('Semester', 'Semesters'),
      'label.section': P('Section', 'Sections'),
      'label.batch': P('Batch', 'Batches'),
      'label.course': P('Paper', 'Papers'),
      'label.staff': P('Staff', 'Staff'),
      'label.student': P('Student', 'Students'),
      'label.hod': P('Head', 'Heads'),
    },
  },
  intl: {
    name: 'International',
    terms: {
      'label.degree': P('Program', 'Programs'),
      'label.department': P('School', 'Schools'),
      'label.semester': P('Term', 'Terms'),
      'label.section': P('Group', 'Groups'),
      'label.batch': P('Cohort', 'Cohorts'),
      'label.course': P('Course', 'Courses'),
      'label.staff': P('Faculty', 'Faculty'),
      'label.student': P('Learner', 'Learners'),
      'label.hod': P('Chair', 'Chairs'),
    },
  },
};

/** Defaults for keys modules declare outside the core glossary. */
const MODULE_DEFAULTS: TermMap = {
  'label.placement_officer': P('Placement Officer', 'Placement Officers'),
  'label.placement_coordinator': P('Placement Coordinator', 'Placement Coordinators'),
  'label.drive': P('Drive', 'Drives'),
};

function humanize(key: string): Term {
  const base = key.replace(/^label\./, '').replace(/_/g, ' ');
  const s = base.charAt(0).toUpperCase() + base.slice(1);
  return { singular: s, plural: `${s}s` };
}

/** Every terminology key in use (core + registered modules) with defaults. */
export function defaultTerms(preset = 'default'): TermMap {
  const base = PRESETS[preset]?.terms ?? PRESETS.default!.terms;
  const out: TermMap = { ...base };
  for (const m of registry.all()) {
    for (const k of m.terminologyKeys) out[k] ??= MODULE_DEFAULTS[k] ?? PRESETS.default!.terms[k] ?? humanize(k);
  }
  return out;
}

/** Published terminology for a college, falling back to defaults. */
export async function loadTerms(collegeId: string): Promise<TermMap> {
  const rows = await prisma.terminology.findMany({ where: { collegeId }, select: { key: true, singular: true, plural: true } });
  const out = defaultTerms();
  for (const r of rows) out[r.key] = { singular: r.singular, plural: r.plural };
  return out;
}

/** Server-side helper for emails and exports: t('label.student', { plural: true, lower: true }). */
export async function termsFor(collegeId: string) {
  const map = await loadTerms(collegeId);
  return (key: string, opts: { plural?: boolean; lower?: boolean } = {}) => {
    const t = map[key] ?? humanize(key);
    const v = opts.plural ? t.plural : t.singular;
    return opts.lower ? v.toLowerCase() : v;
  };
}
