/** Settings → Roles & access: shapes from /roles and the words the list and the role form share. */

export type Action = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export';
export type Grants = Record<string, Record<string, Action[]>>;
export type Level = 'NONE' | 'VIEW' | 'CONTRIBUTE' | 'MANAGE' | 'FULL';
export type Scope = 'OWN' | 'SECTION' | 'DEPARTMENT' | 'DEGREE' | 'COLLEGE';
export type PersonKind = 'STUDENT' | 'FACULTY' | 'STAFF';

export type CatalogModule = { key: string; name: string; color: string; icon: string; core: boolean; enabled: boolean; resources: Array<{ key: string; label: string; hint: string; actions: Action[]; parent?: string }> };
export type Catalog = {
  actions: Action[];
  levels: Array<{ key: Level; actions: Action[] }>;
  scopes: Array<{ key: Scope; text: string }>;
  modules: CatalogModule[];
};

export type RoleRow = {
  id: string;
  key: string;
  name: string;
  description: string;
  group: string;
  scope: Scope;
  users: number;
  custom: boolean;
  locked: boolean;
  waiting: boolean;
  moduleKey: string | null;
  /** The modules the role belongs to: its own module (if any) plus the ones chosen. */
  categories?: string[];
  personKind: PersonKind | null;
  /** Modules (that are on) the role has any permission in. */
  modules: string[];
  permissions: number;
  totalPermissions: number;
  lastChanged: { by: string | null; at: string } | null;
  updatedAt: string;
};

export type Role = {
  id: string;
  key: string;
  name: string;
  description: string;
  scope: Scope;
  locked: boolean;
  custom: boolean;
  waiting: boolean;
  moduleKey: string | null;
  /** The modules the role belongs to: its own module (if any) plus the ones chosen. */
  categories?: string[];
  personKind: PersonKind | null;
  origin: string;
  users: number;
  holders: string[];
  grants: Grants;
  template: Grants;
  templateKey: string | null;
  lastChanged: { by: string | null; at: string } | null;
};

/** `otherRoles`: the person's other roles — their access is everything those roles allow together. */
export type Member = { id: string; name: string; email: string; image: string | null; kind: string | null; rollNumber: string | null; designation: string | null; department: string | null; since?: string; otherRoles?: string[] };
export type Lookup = { id: string; name: string; email: string; image: string | null; kind: string | null; rollNumber: string | null; designation: string | null; department: { code: string } | null };

export const ACTION_LABEL: Record<Action, string> = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', export: 'Export' };
export const VERB: Record<Action, string> = { view: 'see', create: 'create', edit: 'edit', delete: 'delete', approve: 'approve', export: 'export' };
/** The role form offers View only, Contribute and Manage; Manage is the server's FULL set — everything in the module. */
export const LEVEL_LABEL: Record<Level, string> = { NONE: 'No access', VIEW: 'View only', CONTRIBUTE: 'Contribute', MANAGE: 'Manage without approve', FULL: 'Manage' };
/** Same sets as the server's LEVEL_ACTIONS. */
export const LEVEL_HINT: Record<Level, string> = { NONE: 'Nothing in this module', VIEW: 'See only', CONTRIBUTE: 'See, add and edit', MANAGE: 'See, add, edit, delete and export', FULL: 'Everything they can do — see, add, edit, delete, approve and export' };
export const SCOPE_LABEL: Record<Scope, string> = { OWN: 'Own', SECTION: 'Section', DEPARTMENT: 'Department', DEGREE: 'Degree', COLLEGE: 'College' };
export const SCOPE_TEXT: Record<Scope, string> = {
  OWN: 'Own records only',
  SECTION: 'Sections they are assigned to',
  DEPARTMENT: 'Their own department',
  DEGREE: 'Their degree programme',
  COLLEGE: 'The whole college',
};

/** "a, b and c". */
export const joinWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Grants in a stable order with empty permissions dropped — for comparing two sets. */
export function normalizeGrants(g: Grants) {
  return Object.fromEntries(
    Object.keys(g)
      .sort()
      .map((m) => [
        m,
        Object.fromEntries(
          Object.keys(g[m] ?? {})
            .sort()
            .filter((k) => (g[m]![k] ?? []).length)
            .map((k) => [k, [...g[m]![k]!].sort()]),
        ),
      ])
      .filter(([, res]) => Object.keys(res as object).length),
  );
}
export const sameGrants = (a: Grants, b: Grants) => JSON.stringify(normalizeGrants(a)) === JSON.stringify(normalizeGrants(b));

const KIND_WORD: Record<PersonKind, string> = { STUDENT: 'students', FACULTY: 'faculty', STAFF: 'staff' };

/**
 * Why a role can't be deleted (or null when it can). Every role is just a name from Dynamic fields → Role names; only
 * these keep one: College Admin (the college always needs one), the role new people of a kind get when they're added,
 * and any role people still hold.
 */
export function deleteBlock(r: { locked: boolean; custom: boolean; personKind: PersonKind | null; users: number }): { hint: string; title: string } | null {
  if (r.locked) return { hint: 'Always needed', title: 'The college always needs a College Admin' };
  if (r.personKind && !r.custom) return { hint: 'Default role', title: `New ${KIND_WORD[r.personKind]} get this role when they’re added, so it can’t be deleted` };
  if (r.users > 0) return { hint: 'Has people', title: 'Take the role from everyone first' };
  return null;
}

/** Role names are unique regardless of case. */
export const nameKey = (s: string) => s.trim().toLowerCase();
