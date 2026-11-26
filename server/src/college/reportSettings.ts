/**
 * Report settings — one template every report in the college follows (print preview, print, PDF).
 * A template is a set of blocks (logo, text with {tokens}, summary figures, dividers, signatures), each placed in a
 * slot of the page (header left / centre / right / full-width band, before or after the table, footer band /
 * left / centre / right, or hidden), plus page, branding, table, grouping, watermark and signature options.
 * Logos: the college profile logo, an initials badge, or any image in the college's report logo library (up to 8);
 * the template names a default and each Logo block may pick its own.
 * Stored as JSON in module_settings under `core.reports`: { template, logos: [{ id, key, name }] }.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { audit, type AuditActor } from '../core/audit.js';
import { prisma } from '../db/prisma.js';
import { errors } from '../lib/errors.js';
import { storage, tenantKey } from '../services/storage.js';

const KEY = 'core.reports';
export const SLOTS = ['headerLeft', 'headerCenter', 'headerRight', 'headerBand', 'bodyBefore', 'bodyAfter', 'footerBand', 'footerLeft', 'footerCenter', 'footerRight', 'hidden'] as const;
/** Blocks there can only be one of. */
const SINGLE = ['summary', 'signature'] as const;
export const MAX_LOGO_BLOCKS = 3;
export const MAX_LOGOS = 8;
/** Logo choices besides library images: the college profile logo and the initials badge. */
const BUILT_IN_LOGOS = ['college', 'initials'];

const logoRef = z.string().trim().max(40, 'Pick a logo from the list');
const block = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,32}$/, 'Block ids are 2–32 lowercase letters, digits or dashes'),
  kind: z.enum(['logo', 'text', 'summary', 'divider', 'signature']),
  name: z.string().trim().min(1, 'Give every block a name').max(40, 'Keep block names to 40 characters'),
  slot: z.enum(SLOTS),
  text: z.string().max(300, 'Keep a text block to 300 characters').default(''),
  style: z.enum(['title', 'heading', 'body', 'small']).default('body'),
  tone: z.enum(['ink', 'muted', 'accent']).default('ink'),
  align: z.enum(['left', 'center', 'right']).default('left'),
  size: z.enum(['sm', 'md', 'lg']).default('md'),
  line: z.enum(['accent', 'hairline', 'double']).default('accent'),
  /** Logo blocks: '' = the default logo, 'college', 'initials', or a library logo's id. */
  image: logoRef.default(''),
  /** Logo blocks: also drawn on the opposite side ("both sides" — the left and right columns, or mirrored on the page). */
  pair: z.boolean().optional(),
  /** Logo blocks dragged anywhere on the page: top-left corner as a share of the page's width / height; on the first page or every page. */
  pos: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), every: z.boolean() }).optional(),
});

export const templateSchema = z
  .object({
    page: z.object({ orientation: z.enum(['portrait', 'landscape']), margins: z.enum(['narrow', 'normal', 'wide']), textSize: z.enum(['small', 'normal', 'large']) }),
    brand: z.object({ accent: z.union([z.literal(''), z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a colour such as #1F3B6E')]), logo: logoRef.min(1, 'Pick the default logo') }),
    header: z.object({ repeat: z.boolean() }),
    blocks: z.array(block).min(1, 'Keep at least one block').max(40, 'Up to 40 blocks'),
    table: z.object({ lines: z.enum(['grid', 'rows']), headerFill: z.boolean(), shade: z.enum(['none', 'rows', 'groups']), repeatHead: z.boolean() }),
    grouping: z.object({ style: z.enum(['merge', 'heading', 'repeat']), keepTogether: z.boolean(), newPage: z.boolean(), subtotal: z.boolean(), numbering: z.enum(['continuous', 'restart']) }),
    watermark: z.object({ kind: z.enum(['none', 'text', 'logo']), text: z.string().trim().max(40, 'Keep the watermark to 40 characters'), opacity: z.enum(['faint', 'light', 'medium']), angle: z.enum(['diagonal', 'horizontal']), size: z.enum(['sm', 'md', 'lg']) }),
    signature: z.object({
      signers: z.array(z.object({ label: z.string().trim().max(60, 'Keep captions to 60 characters'), name: z.string().trim().max(60, 'Keep names to 60 characters') })).min(1, 'Add at least one signer').max(3, 'Up to three signers'),
      align: z.enum(['left', 'right', 'spread']),
    }),
  })
  .superRefine((t, ctx) => {
    const seen = new Set<string>();
    t.blocks.forEach((b, i) => {
      if (seen.has(b.id)) ctx.addIssue({ code: 'custom', path: ['blocks', i, 'id'], message: 'Two blocks share the same id' });
      seen.add(b.id);
      if (b.kind === 'text' && !b.text.trim() && b.slot !== 'hidden') ctx.addIssue({ code: 'custom', path: ['blocks', i, 'text'], message: `“${b.name}” is empty — add text or hide it` });
    });
    for (const kind of SINGLE) if (t.blocks.filter((b) => b.kind === kind).length > 1) ctx.addIssue({ code: 'custom', path: ['blocks'], message: `Only one ${kind} block is allowed` });
    if (t.blocks.filter((b) => b.kind === 'logo').length > MAX_LOGO_BLOCKS) ctx.addIssue({ code: 'custom', path: ['blocks'], message: `Up to ${MAX_LOGO_BLOCKS} logo blocks` });
    if (t.watermark.kind === 'text' && !t.watermark.text) ctx.addIssue({ code: 'custom', path: ['watermark', 'text'], message: 'Add the watermark text, or turn the watermark off' });
  });
export type ReportTemplate = z.infer<typeof templateSchema>;

const base = { text: '', style: 'body', tone: 'ink', align: 'left', size: 'md', line: 'accent', image: '' } as const;
/** Parsed, so its keys come out in the same order as any saved template (comparisons stay simple). */
export const DEFAULT_TEMPLATE: ReportTemplate = templateSchema.parse({
  page: { orientation: 'landscape', margins: 'normal', textSize: 'normal' },
  brand: { accent: '', logo: 'college' },
  header: { repeat: false },
  blocks: [
    { ...base, id: 'logo', kind: 'logo', name: 'Logo', slot: 'headerLeft' },
    { ...base, id: 'college', kind: 'text', name: 'College name', slot: 'headerCenter', text: '{college}', style: 'title', align: 'center' },
    { ...base, id: 'address', kind: 'text', name: 'Address', slot: 'headerCenter', text: '{affiliation} · {city}', style: 'small', tone: 'muted', align: 'center' },
    { ...base, id: 'office', kind: 'text', name: 'Office', slot: 'headerCenter', text: '{office}', style: 'small', tone: 'muted', align: 'center' },
    { ...base, id: 'generated', kind: 'text', name: 'Generated time', slot: 'headerRight', text: 'Generated {generated}', style: 'small', tone: 'muted', align: 'right' },
    { ...base, id: 'counts', kind: 'text', name: 'Record count', slot: 'headerRight', text: '{counts}', style: 'small', tone: 'muted', align: 'right' },
    { ...base, id: 'rule', kind: 'divider', name: 'Accent rule', slot: 'headerBand' },
    { ...base, id: 'heading', kind: 'text', name: 'Report heading', slot: 'bodyBefore', text: '{report}', style: 'heading' },
    { ...base, id: 'filters', kind: 'text', name: 'Filters', slot: 'bodyBefore', text: '{filters}', style: 'small', tone: 'muted' },
    { ...base, id: 'summary', kind: 'summary', name: 'Summary figures', slot: 'bodyBefore' },
    { ...base, id: 'signature', kind: 'signature', name: 'Signatures', slot: 'bodyAfter' },
    { ...base, id: 'footer-line', kind: 'divider', name: 'Footer line', slot: 'footerBand', line: 'hairline' },
    { ...base, id: 'note', kind: 'text', name: 'Footer note', slot: 'footerLeft', text: 'Generated from Kalvi · {college}', style: 'small', tone: 'muted' },
    { ...base, id: 'page', kind: 'text', name: 'Page number', slot: 'footerRight', text: 'Page {page} of {pages}', style: 'small', tone: 'muted', align: 'right' },
  ],
  table: { lines: 'grid', headerFill: true, shade: 'groups', repeatHead: true },
  grouping: { style: 'merge', keepTogether: true, newPage: false, subtotal: false, numbering: 'continuous' },
  watermark: { kind: 'none', text: 'CONFIDENTIAL', opacity: 'faint', angle: 'diagonal', size: 'lg' },
  signature: { signers: [{ label: '', name: '' }], align: 'right' },
});

type LibraryLogo = { id: string; key: string; name: string };
/** `customLogoKey` is the single report logo from before the library; it becomes the library's first logo. */
type Stored = { template?: unknown; logos?: LibraryLogo[]; customLogoKey?: string | null };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const libraryOf = (s: Stored): LibraryLogo[] => (Array.isArray(s.logos) ? s.logos : s.customLogoKey ? [{ id: 'report', key: s.customLogoKey, name: 'Report logo' }] : []);

/** Saved settings over the defaults; anything unreadable falls back to the defaults. Logos that no longer exist fall back too. */
function normalize(raw: unknown, ids: string[]): ReportTemplate {
  if (!isObj(raw)) return DEFAULT_TEMPLATE;
  const merged: Record<string, unknown> = { ...DEFAULT_TEMPLATE };
  for (const [k, v] of Object.entries(DEFAULT_TEMPLATE)) {
    const saved = raw[k];
    if (k === 'blocks') merged[k] = Array.isArray(saved) ? saved : v;
    else if (isObj(v) && isObj(saved)) merged[k] = { ...v, ...saved };
  }
  const r = templateSchema.safeParse(merged);
  if (!r.success) return DEFAULT_TEMPLATE;
  const t = r.data;
  const known = (ref: string) => BUILT_IN_LOGOS.includes(ref) || ids.includes(ref);
  // "custom" was the single report logo before the library.
  const fix = (ref: string, fallback: string) => (ref === 'custom' ? (ids.includes('report') ? 'report' : fallback) : known(ref) ? ref : fallback);
  return { ...t, brand: { ...t.brand, logo: fix(t.brand.logo, 'college') }, blocks: t.blocks.map((b) => (b.image ? { ...b, image: fix(b.image, '') } : b)) };
}

async function stored(collegeId: string): Promise<Stored> {
  const row = await prisma.moduleSetting.findUnique({ where: { collegeId_moduleKey: { collegeId, moduleKey: KEY } } });
  return isObj(row?.settings) ? (row.settings as Stored) : {};
}
async function store(collegeId: string, settings: Stored) {
  const json = settings as unknown as Prisma.InputJsonValue;
  await prisma.moduleSetting.upsert({ where: { collegeId_moduleKey: { collegeId, moduleKey: KEY } }, create: { collegeId, moduleKey: KEY, settings: json }, update: { settings: json } });
}

/** A stored image as a data URL, so print windows and PDFs can use it without fetching. */
async function dataUrl(key: string | null | undefined) {
  if (!key) return null;
  try {
    const buf = await storage.get(key);
    const ext = key.toLowerCase().split('.').pop() ?? '';
    const type = ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'svg' ? 'image/svg+xml' : 'application/octet-stream';
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function getReportSettings(collegeId: string, canEdit: boolean) {
  const [s, college] = await Promise.all([
    stored(collegeId),
    prisma.college.findUniqueOrThrow({ where: { id: collegeId }, select: { name: true, shortName: true, code: true, affiliation: true, city: true, state: true, academicYear: true, brandColor: true, logoKey: true } }),
  ]);
  const { logoKey, ...info } = college;
  const library = libraryOf(s);
  const [collegeLogo, images] = await Promise.all([dataUrl(logoKey), Promise.all(library.map((l) => dataUrl(l.key)))]);
  return {
    template: normalize(s.template, library.map((l) => l.id)),
    defaults: DEFAULT_TEMPLATE,
    college: info,
    logos: { college: collegeLogo, library: library.map((l, i) => ({ id: l.id, name: l.name, src: images[i] })).filter((l) => l.src) },
    limits: { logos: MAX_LOGOS, logoBlocks: MAX_LOGO_BLOCKS },
    canEdit,
  };
}

/**
 * The platform console's report settings: Kalvi's own default template (initials badge, "Kalvi" as the name),
 * read-only — the console has no college to save a template to. Same shape as getReportSettings.
 */
export function platformReportSettings() {
  const template: ReportTemplate = {
    ...DEFAULT_TEMPLATE,
    brand: { ...DEFAULT_TEMPLATE.brand, logo: 'initials' },
    // No address line — the office line already says "Platform console".
    blocks: DEFAULT_TEMPLATE.blocks.filter((b) => b.id !== 'address').map((b) => (b.id === 'note' ? { ...b, text: 'Generated from Kalvi' } : b)),
  };
  return {
    template,
    defaults: template,
    college: { name: 'Kalvi', shortName: 'Kalvi', code: 'KALVI', affiliation: 'Platform console', city: null, state: null, academicYear: '', brandColor: '#17181B' },
    logos: { college: null, library: [] as Array<{ id: string; name: string; src: string }> },
    limits: { logos: MAX_LOGOS, logoBlocks: MAX_LOGO_BLOCKS },
    canEdit: false,
  };
}

export async function saveReportSettings(collegeId: string, template: ReportTemplate, actor: AuditActor) {
  const s = await stored(collegeId);
  const ids = libraryOf(s).map((l) => l.id);
  const known = (ref: string) => BUILT_IN_LOGOS.includes(ref) || ids.includes(ref);
  const issues: Array<{ path: string; message: string }> = [];
  if (!known(template.brand.logo)) issues.push({ path: 'brand.logo', message: 'That logo isn’t in the library any more — pick another' });
  template.blocks.forEach((b, i) => b.kind === 'logo' && b.image && !known(b.image) && issues.push({ path: `blocks.${i}.image`, message: 'That logo isn’t in the library any more — pick another' }));
  if (issues.length) throw errors.validation('Some fields need attention', issues);
  await store(collegeId, { template, logos: libraryOf(s) });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'report_settings', summary: 'updated the report settings' });
  return getReportSettings(collegeId, true);
}

export const logoNameInput = z.object({ name: z.string().trim().min(1, 'Give the logo a name').max(40, 'Keep logo names to 40 characters') });
const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };
const nameFromFile = (file: string) => file.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 40) || 'Logo';

/** Adds an image to the report logo library. */
export async function addReportLogo(collegeId: string, file: { buffer: Buffer; originalname: string; mimetype: string; size: number }, name: string | undefined, actor: AuditActor) {
  const ext = LOGO_TYPES[file.mimetype];
  if (!ext) throw errors.badRequest('Upload a PNG or JPG image — PDFs can’t embed other formats');
  if (file.size > 1024 * 1024) throw errors.badRequest('Keep the logo under 1 MB');
  const s = await stored(collegeId);
  const library = libraryOf(s);
  if (library.length >= MAX_LOGOS) throw errors.badRequest(`The library holds up to ${MAX_LOGOS} logos — remove one first`);
  const label = (name ?? '').trim().slice(0, 40) || nameFromFile(file.originalname);
  let id = '';
  do id = `logo-${Math.random().toString(36).slice(2, 7)}`;
  while (library.some((l) => l.id === id));
  const key = tenantKey(collegeId, 'logos', `report-${id}.${ext}`);
  await storage.put(key, file.buffer, file.mimetype);
  await store(collegeId, { template: s.template, logos: [...library, { id, key, name: label }] });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'report_settings', summary: `added the report logo “${label}”` });
  return { ...(await getReportSettings(collegeId, true)), added: id };
}

export async function renameReportLogo(collegeId: string, id: string, name: string, actor: AuditActor) {
  const s = await stored(collegeId);
  const library = libraryOf(s);
  if (!library.some((l) => l.id === id)) throw errors.notFound('Logo');
  await store(collegeId, { template: s.template, logos: library.map((l) => (l.id === id ? { ...l, name } : l)) });
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'report_settings', summary: `renamed a report logo to “${name}”` });
  return getReportSettings(collegeId, true);
}

/** Removes a library logo; anything that used it goes back to the default (or the college logo). */
export async function removeReportLogo(collegeId: string, id: string, actor: AuditActor) {
  const s = await stored(collegeId);
  const library = libraryOf(s);
  const gone = library.find((l) => l.id === id);
  if (!gone) throw errors.notFound('Logo');
  const rest = library.filter((l) => l.id !== id);
  const template = normalize(s.template, rest.map((l) => l.id));
  await store(collegeId, { template, logos: rest });
  await storage.remove(gone.key).catch(() => undefined);
  await audit({ ...actor, collegeId }, { action: 'update', entityType: 'report_settings', summary: `removed the report logo “${gone.name}”` });
  return getReportSettings(collegeId, true);
}
