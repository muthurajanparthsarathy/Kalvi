import type { Router } from 'express';
import type { z } from 'zod';

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;
export type Action = (typeof ACTIONS)[number];

export const LEVELS = ['NONE', 'VIEW', 'CONTRIBUTE', 'MANAGE', 'FULL'] as const;
export type Level = (typeof LEVELS)[number];

export const SCOPES = ['OWN', 'SECTION', 'DEPARTMENT', 'DEGREE', 'COLLEGE'] as const;
export type Scope = (typeof SCOPES)[number];

export interface ResourceDef {
  /** Resource key, unique inside the module (e.g. "participation"). */
  key: string;
  label: string;
  hint: string;
  /** Actions that make sense for this resource. */
  actions: Action[];
  /**
   * The key of the resource this one belongs to — a page inside another page (LMS: a course's Curriculum, Grades,
   * Feedback … under Courses). Roles & access lists it indented under its parent, which must come before it.
   */
  parent?: string;
}

export interface WidgetDef {
  id: string;
  title: string;
  /** "module.resource.action" required to see the widget. */
  permission: string;
  kind: 'task' | 'metric' | 'section' | 'agenda' | 'activity';
  order?: number;
}

export interface ParticipationStateDef {
  key: string;
  label: string;
  color: string;
  /** Terminal / opted-out states hide the module for the person. */
  optedOut?: boolean;
}

export interface NotificationEventDef {
  key: string;
  label: string;
  audience: string;
  channels: Array<'email' | 'in_app'>;
}

export interface NavItemDef {
  label: string;
  href: string;
  permission: string;
  /** Who sees it: staff (default) or students. */
  audience?: 'staff' | 'student' | 'all';
}

/**
 * Role templates are merged across manifests by key: a module may add grants
 * on its own resources to a role the core defines (e.g. "hod"), or define a
 * new role (then name/group/description/scope are required).
 */
export interface RoleTemplateDef {
  key: string;
  name?: string;
  group?: string;
  description?: string;
  scope?: Scope;
  /** System roles are created for every college; others are templates for custom roles. */
  system?: boolean;
  /** Default role for new people of this kind. */
  personKind?: 'STUDENT' | 'FACULTY' | 'STAFF';
  /** Grants on THIS module's resources: resource → actions. */
  grants: Record<string, Action[]>;
}

/** Context passed to module lifecycle hooks. */
export interface HookContext {
  collegeId: string;
  actorId?: string | null;
  source?: string;
}

export interface ModuleHooks {
  /** A person was created (single add or import). */
  onUserCreated?: (ctx: HookContext, userIds: string[]) => Promise<void>;
  /** The module was enabled for a college. */
  onModuleEnabled?: (ctx: HookContext) => Promise<void>;
  /** Structure changed (a batch was added or became eligible). */
  onStructureChanged?: (ctx: HookContext) => Promise<void>;
  /** Readiness checks shown in Setup ("What modules need from the core"). */
  readiness?: (collegeId: string) => Promise<ReadinessCheck[]>;
  /**
   * Whether the module's own configuration is done (Setup step 6) and opened (step 7). `configureDetail` says what is
   * set up ("8 halls ready"), `openDetail` what has been opened ("256 students invited") — shown beside each.
   */
  setupState?: (collegeId: string) => Promise<{ configured: boolean; opened: boolean; configureHref: string; openLabel?: string; configureDetail?: string; openDetail?: string }>;
  /** The person's participation in this module; when optedOut, only the `keep` permissions survive (see loadAccess). */
  participationFor?: (collegeId: string, userId: string) => Promise<{ state: string; label: string; optedOut: boolean; keep?: string[] } | null>;
  /** Directory column: participation for many people at once. */
  participationMany?: (collegeId: string, userIds: string[]) => Promise<Record<string, ParticipationSummary>>;
  /** Directory filter: ids of people in a participation state. */
  participationFilter?: (collegeId: string, state: string) => Promise<string[]>;
  /** Person inspector: participation track + next action. */
  participationDetail?: (collegeId: string, userId: string, viewer: Viewer) => Promise<ParticipationDetail | null>;
  /** Add-person drawer: what happens for someone in this batch. */
  participationPreview?: (collegeId: string, input: { batchId: string | null; kind: string }) => Promise<{ on: boolean; label: string; why: string } | null>;
  /**
   * Extra access keys from the module's own data (e.g. "on a hall's team" → `hall.duties.view`), added to the person's
   * permissions for nav and the module's own guards. Not catalog permissions — roles never grant them.
   */
  extraPermissions?: (collegeId: string, userId: string, perms: ReadonlyMap<string, string>) => Promise<string[]>;
}

/** Who is looking — modules hide sensitive fields (e.g. opt-out reasons) by permission + scope. */
export type Viewer = { userId: string; perms: Map<string, string>; anchors: { departmentIds: string[]; degreeIds: string[]; sectionIds: string[] } };

export type ParticipationSummary = { state: string; label: string; step: number; steps: number; optedOut: boolean };
export type ParticipationDetail = {
  state: string;
  label: string;
  optedOut: boolean;
  track: Array<{ label: string; meta: string; state: 'done' | 'current' | 'todo' }>;
  next?: { label: string; action: string } | null;
  historyHref?: string;
  /** Where staff review the next step (e.g. Placement's registration review), with its button label. */
  reviewHref?: string | null;
  reviewLabel?: string;
  note?: string;
};

export type ReadinessCheck = { label: string; ok: boolean; value: string; tone?: 'ok' | 'warn' | 'progress'; href?: string };

export type JobHandler = (payload: Record<string, unknown>, job: { id: string; collegeId: string | null }) => Promise<void>;

/** Context handed to widget providers (Home) and module search. */
export type WidgetCtx = {
  collegeId: string;
  userId: string;
  userName: string;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
  isCollegeAdmin: boolean;
  perms: Map<string, string>;
  anchors: { departmentIds: string[]; degreeIds: string[]; sectionIds: string[] };
  modules: string[];
  now: Date;
};

export type HomeTask = { title: string; meta: string; action: string; href: string; priority?: number };
export type HomeMetric = { label: string; value: string; note: string; priority: number };
export type AgendaItem = { at: Date; title: string; meta: string };
export type HomeSection = {
  sub: string;
  href: string;
  /** Bars like the funnel or coverage. */
  bars?: Array<{ label: string; value: number; display: string; max: number; strong?: boolean }>;
  barsLabel?: string;
  list?: Array<{ left: string; title: string; meta: string }>;
  listLabel?: string;
  stats?: Array<{ label: string; value: string }>;
  empty?: string;
};
export type WidgetResult = { tasks?: HomeTask[]; metrics?: HomeMetric[]; section?: HomeSection | null; agenda?: AgendaItem[]; headline?: string | null };
export type WidgetProvider = (ctx: WidgetCtx) => Promise<WidgetResult>;
export type SearchItem = { id: string; group: string; label: string; sub?: string; icon?: string; color?: string; href: string };

/**
 * What the platform asks a module for: the window's days (YYYY-MM-DD in the platform timezone, oldest first) — across
 * every college (the platform Overview), or for one college only when `collegeId` is set (that college's Overview tab;
 * rows then leave out the college's name).
 */
export type PlatformInsightsQuery = { now: Date; days: string[]; dayKey: (d: Date) => string; collegeName: (id: string) => string; collegeId?: string };
/**
 * A module on the platform Overview (super admin), across every college: a few headline numbers (label + number), how
 * much it was used each day, what it is used for most, and its columns in the "How each college is doing" table.
 */
export type PlatformInsights = {
  /** null = nothing to measure yet (shown as —). */
  stats: Array<{ label: string; value: number | null; format?: 'pct' }>;
  /** One value per day of the query's `days`. */
  activity: { label: string; unit: [string, string]; points: number[] };
  /** The top rows of the module's own ranking. `kind` picks the row icon; `tag` is a row's own kind (a hall's type …). */
  top: { title: string; kind: 'course' | 'company' | 'hall' | 'item'; unit: [string, string]; rows: Array<{ id: string; name: string; sub: string; value: number; collegeId: string; tag?: string }> } | null;
  /** Numbers per college id. */
  columns: Array<{ label: string; values: Record<string, number> }>;
};

export interface ModuleManifest {
  key: string;
  name: string;
  shortName: string;
  description: string;
  /** Identity hue — used on glyphs and in-module chart series only. */
  color: string;
  /** SVG path (24×24, stroke) for the module glyph. */
  icon: string;
  /** Core is always on and has no subscription. */
  core?: boolean;
  /** false = registered stub (permissions and widgets exist, screens are placeholders). */
  built: boolean;
  pricing: { model: 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT'; unitPrice: number; unitLabel: string; label: string };
  sortOrder: number;
  resources: ResourceDef[];
  /**
   * Permissions renamed or split (old key → new keys). At boot, roles and personal overrides holding an old key get the
   * new ones once, then the old key is retired (convertRenamedPermissions in core/permissions/engine.ts).
   */
  renamedPermissions?: Record<string, string[]>;
  /**
   * A new permission first given to the staff roles (custom ones too) that hold another — e.g. Placement → People view
   * to everyone who had Participation view — once, when it's added (grantNewPermissions in core/permissions/engine.ts).
   */
  seedPermissions?: Record<string, string>;
  widgets: WidgetDef[];
  participationStates: ParticipationStateDef[];
  terminologyKeys: string[];
  settingsSchema: z.ZodType;
  defaultSettings: Record<string, unknown>;
  notificationEvents: NotificationEventDef[];
  nav: NavItemDef[];
  roleTemplates: RoleTemplateDef[];
  hooks?: ModuleHooks;
  jobs?: Record<string, JobHandler>;
  /** Recurring jobs: cron expression → job type. */
  schedules?: Array<{ cron: string; type: string }>;
  /** Home data, keyed by widget id (see `widgets`). Only called when the widget's permission is held. */
  widgetProviders?: Record<string, WidgetProvider>;
  /** ⌘K results contributed by the module. */
  search?: (ctx: WidgetCtx, q: string) => Promise<SearchItem[]>;
  /** The platform Overview's numbers for this module, across every college (a module without it shows "No data yet"). */
  platformInsights?: (q: PlatformInsightsQuery) => Promise<PlatformInsights>;
  /** Authenticated routes, mounted at /api/<key> behind requireCollege + requireModule. */
  router?: () => Router;
  /** Public token routes (email links), mounted at /api/<publicPath>. */
  publicRouter?: { path: string; router: () => Router };
}
