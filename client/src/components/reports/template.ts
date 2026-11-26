/**
 * The college's report template (Institution → Settings → Report settings): where each block sits on the page and
 * the page, branding, table, grouping, watermark and signature options. Every report — print preview, print, PDF —
 * follows it; a report only overrides its title, orientation, which blocks show, and the watermark.
 * The server holds the template and its defaults (src/college/reportSettings.ts); this mirrors its shape.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const SLOT_IDS = ['headerLeft', 'headerCenter', 'headerRight', 'headerBand', 'bodyBefore', 'bodyAfter', 'footerBand', 'footerLeft', 'footerCenter', 'footerRight', 'hidden'] as const;
export type SlotId = (typeof SLOT_IDS)[number];
export type BlockKind = 'logo' | 'text' | 'summary' | 'divider' | 'signature';
export type Align = 'left' | 'center' | 'right';
export type Block = {
  id: string;
  kind: BlockKind;
  name: string;
  slot: SlotId;
  /** Text blocks: words and {tokens}. */
  text: string;
  style: 'title' | 'heading' | 'body' | 'small';
  tone: 'ink' | 'muted' | 'accent';
  /** Used in full-width places (bands, before / after the table); columns align to their side. */
  align: Align;
  /** Logo size. */
  size: 'sm' | 'md' | 'lg';
  /** Divider look. */
  line: 'accent' | 'hairline' | 'double';
  /** Logo blocks: '' = the default logo, 'college', 'initials', or a library logo's id. */
  image: string;
  /** Logo blocks: also drawn on the opposite side — "both sides" (left and right columns, or mirrored on the page). */
  pair?: boolean;
  /** Logo blocks dragged anywhere on the page (drawn there instead of in their place). */
  pos?: FreePos;
};
/** A dragged logo's top-left corner as a share of the page's width / height; on the first page or every page. */
export type FreePos = { x: number; y: number; every: boolean };

export type ReportTemplate = {
  page: { orientation: 'portrait' | 'landscape'; margins: 'narrow' | 'normal' | 'wide'; textSize: 'small' | 'normal' | 'large' };
  /** `logo` is the default logo: 'college', 'initials', or a library logo's id. */
  brand: { accent: string; logo: string };
  header: { repeat: boolean };
  blocks: Block[];
  table: { lines: 'grid' | 'rows'; headerFill: boolean; shade: 'none' | 'rows' | 'groups'; repeatHead: boolean };
  grouping: { style: 'merge' | 'heading' | 'repeat'; keepTogether: boolean; newPage: boolean; subtotal: boolean; numbering: 'continuous' | 'restart' };
  watermark: { kind: 'none' | 'text' | 'logo'; text: string; opacity: 'faint' | 'light' | 'medium'; angle: 'diagonal' | 'horizontal'; size: 'sm' | 'md' | 'lg' };
  signature: { signers: Array<{ label: string; name: string }>; align: 'left' | 'right' | 'spread' };
};

export type LibraryLogo = { id: string; name: string; src: string };
export type ReportSettings = {
  template: ReportTemplate;
  defaults: ReportTemplate;
  college: { name: string; shortName: string; code: string; affiliation: string | null; city: string | null; state: string | null; academicYear: string; brandColor: string };
  /** Data URLs, so print windows and PDFs never wait on a fetch. The library is the college's report logos. */
  logos: { college: string | null; library: LibraryLogo[] };
  limits: { logos: number; logoBlocks: number };
  canEdit: boolean;
};

export const REPORT_SETTINGS_KEY = ['college', 'report-settings'] as const;
/** Reports in the platform console (/platform/…) use Kalvi's own read-only template; everywhere else, the college's. */
const onPlatform = () => typeof window !== 'undefined' && window.location.pathname.startsWith('/platform');
export const fetchReportSettings = () => api.get<ReportSettings>(onPlatform() ? '/platform/report-settings' : '/college/report-settings');
export const useReportSettings = () => useQuery({ queryKey: onPlatform() ? ['platform', 'report-settings'] : REPORT_SETTINGS_KEY, queryFn: fetchReportSettings, staleTime: 5 * 60_000 });

// ───────────────────────────── Places on the page ─────────────────────────────

export const SLOT_LABEL: Record<SlotId, string> = {
  headerLeft: 'Header · left',
  headerCenter: 'Header · centre',
  headerRight: 'Header · right',
  headerBand: 'Header · full width',
  bodyBefore: 'Before the table',
  bodyAfter: 'After the table',
  footerBand: 'Footer · full width',
  footerLeft: 'Footer · left',
  footerCenter: 'Footer · centre',
  footerRight: 'Footer · right',
  hidden: 'Not shown',
};
/** Columns align their blocks to their own side. */
export const COLUMN_ALIGN: Partial<Record<SlotId, Align>> = { headerLeft: 'left', headerCenter: 'center', headerRight: 'right', footerLeft: 'left', footerCenter: 'center', footerRight: 'right' };
export const alignOf = (b: Block): Align => COLUMN_ALIGN[b.slot] ?? b.align;
/** The blocks drawn in a place, in order — logos dragged elsewhere on the page are drawn there instead. */
export const inSlot = (t: ReportTemplate, slot: SlotId) => t.blocks.filter((b) => b.slot === slot && !b.pos);
/** Logos dragged anywhere on the page. */
export const freeBlocks = (t: ReportTemplate) => t.blocks.filter((b) => b.kind === 'logo' && !!b.pos && b.slot !== 'hidden');
/** The column opposite a side column — where a "both sides" logo is drawn again. */
export const MIRROR_SLOT: Partial<Record<SlotId, SlotId>> = { headerLeft: 'headerRight', headerRight: 'headerLeft', footerLeft: 'footerRight', footerRight: 'footerLeft' };
/** "Both sides" logos from the opposite column, drawn in this one too. */
export const mirroredInto = (t: ReportTemplate, slot: SlotId) => {
  const other = MIRROR_SLOT[slot];
  return other ? inSlot(t, other).filter((b) => b.kind === 'logo' && b.pair) : [];
};

// ───────────────────────────── Placing a logo ─────────────────────────────

export type LogoPlace = 'left' | 'center' | 'right' | 'both';
type Zone = 'header' | 'footer' | 'body';
const zoneOf = (slot: SlotId): Zone => (slot.startsWith('footer') ? 'footer' : slot === 'bodyBefore' || slot === 'bodyAfter' ? 'body' : 'header');
const SIDE_SLOT: Record<'header' | 'footer', Record<Align, SlotId>> = {
  header: { left: 'headerLeft', center: 'headerCenter', right: 'headerRight' },
  footer: { left: 'footerLeft', center: 'footerCenter', right: 'footerRight' },
};
/** Where a logo sits: left, centre, right, both sides — or null when it's been dragged somewhere on the page. */
export function logoPlace(b: Block): LogoPlace | null {
  if (b.pos) return null;
  if (b.pair && b.slot !== 'headerCenter' && b.slot !== 'footerCenter') return 'both';
  return alignOf(b);
}
/** Puts a logo left, centre or right (or on both sides) of its header / footer — or of the full width it's in. */
export function placeLogo(t: ReportTemplate, id: string, where: LogoPlace): ReportTemplate {
  const b = t.blocks.find((x) => x.id === id);
  if (!b) return t;
  const zone = zoneOf(b.slot);
  const pair = where === 'both';
  const side: Align = where === 'both' ? 'left' : where;
  if (zone === 'body' || b.slot === 'headerBand' || b.slot === 'footerBand') {
    return { ...t, blocks: t.blocks.map((x) => (x.id === id ? { ...x, align: side, pair, pos: undefined } : x)) };
  }
  // Into the side column, first in it (logos usually lead).
  const slot = SIDE_SLOT[zone][side];
  const rest = t.blocks.filter((x) => x.id !== id);
  const first = rest.findIndex((x) => x.slot === slot && !x.pos);
  rest.splice(first < 0 ? rest.length : first, 0, { ...b, slot, pair, pos: undefined });
  return { ...t, blocks: rest };
}
/** Whether a logo in this place shows on every page when it's dragged out of it. */
export const everyPageFrom = (t: ReportTemplate, slot: SlotId) => (zoneOf(slot) === 'footer' ? true : zoneOf(slot) === 'header' && slot !== 'hidden' ? t.header.repeat : false);

// ───────────────────────────── Tokens ─────────────────────────────

export const TOKENS: Array<{ key: string; hint: string }> = [
  { key: 'college', hint: 'College name' },
  { key: 'affiliation', hint: 'Affiliation, e.g. Anna University' },
  { key: 'city', hint: 'City' },
  { key: 'academicYear', hint: 'Academic year' },
  { key: 'report', hint: 'The report’s title' },
  { key: 'office', hint: 'Issuing office, e.g. Placement cell · AY 2026–27' },
  { key: 'filters', hint: 'What the report covers (its filters)' },
  { key: 'counts', hint: 'Record count, e.g. 53 students · 1 department' },
  { key: 'generated', hint: 'Date and time it was generated' },
  { key: 'page', hint: 'This page’s number' },
  { key: 'pages', hint: 'Number of pages' },
];
export type TokenValues = Record<string, string>;

/** Fills {tokens}; separators left next to an empty value are dropped ("· Chennai" → "Chennai"). */
export function fill(text: string, values: TokenValues): string {
  const out = text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? values[k] ?? '' : m));
  return out
    .split(' · ')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' · ');
}

// ───────────────────────────── One report's view of the template ─────────────────────────────

/**
 * A report's own choices: its title, and — once someone customises it in the print preview — its own copy of the
 * template (`basedOn` remembers the college template it was copied from, to tell when that has changed since).
 */
export type ReportLayout = { title: string; template: ReportTemplate | null; basedOn: string | null };
/** A report's own defaults: its title, who signs when a signer's caption is blank, and (optionally) orientation. */
/** `flat`: a plain list, one group holding every row — no group headings, subtotals or page breaks between groups. */
export type ReportDefaults = { title: string; signatory: string; orientation?: 'portrait' | 'landscape'; flat?: boolean };

export const defaultLayout = (d: ReportDefaults): ReportLayout => ({ title: d.title, template: null, basedOn: null });
export const templateKey = (t: ReportTemplate) => JSON.stringify(t);

/** The template this report draws with: its own copy if customised, else the college's (in the report's orientation). */
export function effectiveTemplate(t: ReportTemplate, layout: ReportLayout, d: ReportDefaults): ReportTemplate {
  const base = layout.template ?? { ...t, page: { ...t.page, orientation: d.orientation ?? t.page.orientation } };
  const grouping = d.flat ? { ...base.grouping, style: 'merge' as const, subtotal: false, newPage: false, numbering: 'continuous' as const } : base.grouping;
  return { ...base, grouping, signature: { ...base.signature, signers: base.signature.signers.map((x) => ({ ...x, label: x.label || d.signatory })) } };
}

export type SheetContext = {
  template: ReportTemplate;
  values: TokenValues;
  accent: string;
  /** The default logo (also the watermark logo). */
  logo: { src: string | null; initials: string };
  /** Every logo by reference: 'college', 'initials', library ids. */
  images: Record<string, string | null>;
};

/** A logo reference → its image ('' = the default; unknown or 'initials' → the initials badge). */
export function logoOf(ctx: SheetContext, ref: string): { src: string | null; initials: string } {
  if (!ref) return ctx.logo;
  return { src: ctx.images[ref] ?? null, initials: ctx.logo.initials };
}

/** Everything the page needs to draw this report: template, token values, colour and logo. */
export function sheetContext(s: ReportSettings, template: ReportTemplate, data: { title: string; filters: string; counts: string; generated: string; college: { name: string; initials: string; brandColor: string; meta: string } }, title: string): SheetContext {
  const images: Record<string, string | null> = { college: s.logos.college, initials: null, ...Object.fromEntries(s.logos.library.map((l) => [l.id, l.src])) };
  return {
    template,
    accent: template.brand.accent || s.college.brandColor || data.college.brandColor,
    logo: { src: images[template.brand.logo] ?? null, initials: data.college.initials },
    images,
    values: {
      college: s.college.name || data.college.name,
      affiliation: s.college.affiliation ?? '',
      city: [s.college.city, s.college.state].filter(Boolean).join(', '),
      academicYear: s.college.academicYear ? `AY ${s.college.academicYear}` : '',
      report: title || data.title,
      office: data.college.meta,
      filters: data.filters,
      counts: data.counts,
      generated: data.generated,
    },
  };
}

/** Page padding (px at 96 dpi) and base text size. */
export const MARGINS = { narrow: { top: 24, x: 26, bottom: 20 }, normal: { top: 34, x: 38, bottom: 26 }, wide: { top: 48, x: 56, bottom: 36 } } as const;
export const TEXT_SIZE = { small: 9.5, normal: 10.5, large: 11.5 } as const;
export const WATERMARK_OPACITY = { faint: 0.05, light: 0.09, medium: 0.15 } as const;
