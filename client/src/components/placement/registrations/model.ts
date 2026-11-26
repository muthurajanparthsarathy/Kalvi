/**
 * DPC / PC reviewers — what /placement/reviewers returns and how a coverage reads in words.
 * A cover is a whole department, one batch of a department, or one section; the most specific one wins.
 */
import type { Options } from '@/lib/placementDrives';

export type Stage = 'DPC' | 'PC';
export const STAGE_LABEL: Record<Stage, string> = { DPC: 'DPC verification', PC: 'PC confirmation' };
export const STAGE_COLOR: Record<Stage, string> = { DPC: '#4A58B8', PC: '#2F7A4D' };

export type Cover = { departmentId: string; batchId?: string | null; sectionId?: string | null };
export type Person = { userId: string; name: string };
export type ReviewerRow = { id: string; userId: string; name: string; image: string | null; designation: string | null; department: string | null; stage: Stage; scopes: Cover[]; active: boolean; students: number };
export type Candidate = { userId: string; name: string; image: string | null; designation: string | null; department: string | null; departmentId: string | null; degreeId: string | null; dpc: boolean; pc: boolean };
export type ClassRow = {
  key: string;
  batchId: string | null;
  batch: string;
  batchStatus: string | null;
  degreeId: string | null;
  degree: string;
  departmentId: string | null;
  department: string;
  departmentName: string;
  sectionId: string | null;
  section: string;
  students: number;
  dpc: Person[];
  pc: Person[];
};
export type ReviewersData = { season: { name: string } | null; canEdit: boolean; reviewers: ReviewerRow[]; candidates: Candidate[]; classes: ClassRow[] };

export const coverKey = (c: Cover) => `${c.departmentId}|${c.batchId ?? ''}|${c.sectionId ?? ''}`;

/** "CSE · whole department", "CSE · 2023–2027", "CSE-A · 2023–2027". */
export function coverLabel(c: Cover, o?: Options) {
  const dept = o?.departments.find((d) => d.id === c.departmentId)?.name ?? 'Department';
  const batch = c.batchId ? o?.batches.find((b) => b.id === c.batchId)?.label : null;
  if (c.sectionId) return `${dept}-${o?.sections.find((s) => s.id === c.sectionId)?.name ?? '?'}${batch ? ` · ${batch}` : ''}`;
  if (c.batchId) return `${dept} · ${batch ?? 'batch'}`;
  return `${dept} · whole department`;
}

/** How specifically a cover matches a class (3 section · 2 batch · 1 department · 0 no). */
export function levelOf(c: Cover, x: { departmentId: string | null; batchId: string | null; sectionId: string | null }) {
  if (!x.departmentId || c.departmentId !== x.departmentId) return 0;
  if (c.sectionId) return c.sectionId === x.sectionId ? 3 : 0;
  if (c.batchId) return c.batchId === x.batchId ? 2 : 0;
  return 1;
}
export const coversClass = (scopes: Cover[], x: { departmentId: string | null; batchId: string | null; sectionId: string | null }) => scopes.some((c) => levelOf(c, x) > 0);
