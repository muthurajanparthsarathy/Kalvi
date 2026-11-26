/**
 * The template registry. A template is a plain object: what it's called, which words point to it, the fields a teacher
 * can fill, and `build`, which turns the analysed text into ordinary editable scenes. Adding one means writing such an
 * object and calling registerTemplate — the editor and generator never change.
 */
import type { Theme } from '../themes.js';
import type { Scene } from '../types.js';
import type { Analysis, GenInput } from './analyze.js';

export type TemplateCategory = 'programming' | 'general';

export type TemplateField = { key: string; label: string; kind: 'text' | 'list' | 'code' | 'number'; hint?: string };

export type BuildContext = {
  input: GenInput;
  a: Analysis;
  theme: Theme;
  W: number;
  H: number;
  /** Teacher-filled template fields (from the generator form or the editor's template inserter). */
  fields: Record<string, string>;
  /** Notes the generator reports back: what it used, what it assumed. */
  note: (msg: string) => void;
};

export type EduTemplate = {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  /** Words that point to it (whole words / phrases). */
  keywords: string[];
  /** Programming templates: terms specific enough to show the text is about programming by themselves ("bubble sort"). */
  strong?: string[];
  fields: TemplateField[];
  /** 0 = not about this; higher = a better fit. Default: keyword hits. */
  match?: (a: Analysis, input: GenInput) => number;
  /** Whether the text has what the template needs to say something true (general templates need the teacher's points). */
  ready?: (a: Analysis, fields: Record<string, string>) => boolean;
  build: (ctx: BuildContext) => Scene[];
};

const registry = new Map<string, EduTemplate>();

export function registerTemplate(t: EduTemplate) {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(t.id)) throw new Error(`Bad template id: ${t.id}`);
  registry.set(t.id, t);
}
export const getTemplate = (id: string) => registry.get(id);
export const listTemplates = () => [...registry.values()];
