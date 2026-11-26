/** Animation studio — API shapes and queries (server: src/animation/service.ts). */
import { useQuery } from '@tanstack/react-query';
import type { AnimationDoc } from '@motion/types';
import { api } from './api';
import type { Pedagogy, ResourceTypes } from './lms';

export type ProjectStatus = 'DRAFT' | 'RENDERING' | 'READY' | 'PUBLISHED';
export type ProjectHead = {
  id: string;
  courseId: string;
  title: string;
  method: 'MANUAL' | 'AUTO';
  status: ProjectStatus;
  aspect: AnimationDoc['aspect'];
  durationMs: number;
  revision: number;
  outputRevision: number | null;
  resourceId: string | null;
  nodeId: string | null;
  element: string | null;
  folderId: string | null;
  createdAt: string;
  updatedAt: string;
};
export type StudioCan = { create: boolean; edit: boolean; publish: boolean; delete: boolean };
export type StudioCourse = { id: string; code: string; title: string; layout: string; tabs: string[]; pedagogy: Pedagogy | null; levelNames: string[]; status: string; resourceTypes?: ResourceTypes; video?: boolean };

export type Asset = { id: string; kind: 'IMAGE' | 'AUDIO'; fileName: string; mimeType: string; size: number; durationMs: number | null; width: number | null; height: number | null; source: 'UPLOAD' | 'RECORDING' | 'TTS'; url: string };
export type Render = {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED';
  progress: number;
  revision: number;
  error: string | null;
  outputSize: number | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  stats: Record<string, unknown> | null;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};
export type ProjectDetail = {
  project: ProjectHead & { generator: { template?: string; mode?: string; notes?: string[] } | null };
  doc: AnimationDoc;
  docIssues: Array<{ path: string; message: string }>;
  assets: Asset[];
  renders: Render[];
  output: { url: string; revision: number | null; size: number | null } | null;
  course: StudioCourse;
  outline: Array<{ id: string; parentId: string | null; level: number; title: string; sortOrder: number }>;
  folders: Array<{ id: string; name: string; parentId: string | null; nodeId: string | null; element: string | null }>;
  can: StudioCan;
};
export type Capabilities = {
  export: { ok: boolean; error: string | null; encoder: string | null; fps: number; height: number; maxSeconds: number };
  assets: { maxMB: number };
  tts: Array<{ provider: string; voices: Array<{ id: string; label: string; language: string }> }>;
  llm: { enabled: boolean; reason: string | null; provider: string; model: string | null; totalMB: number; freeMB: number; cpus: number };
};
export type TemplateInfo = { id: string; name: string; category: 'programming' | 'general'; description: string; fields: Array<{ key: string; label: string; kind: string; hint?: string }> };

export const useProjects = (courseId: string) => useQuery({ queryKey: ['studio', 'list', courseId], queryFn: () => api.get<{ course: StudioCourse; can: StudioCan; items: Array<ProjectHead & { by: string | null }> }>(`/lms/courses/${courseId}/animations`) });
export const useProject = (id: string) => useQuery({ queryKey: ['studio', 'project', id], queryFn: () => api.get<ProjectDetail>(`/lms/animations/${id}`), refetchOnWindowFocus: false, staleTime: Infinity });
export const useCapabilities = (courseId: string) => useQuery({ queryKey: ['studio', 'caps', courseId], queryFn: () => api.get<Capabilities>(`/lms/courses/${courseId}/animations/capabilities`), staleTime: 60_000 });
export const useTemplates = () => useQuery({ queryKey: ['studio', 'templates'], queryFn: () => api.get<{ items: TemplateInfo[] }>('/lms/animations/templates'), staleTime: Infinity });

export const STATUS_LABEL: Record<ProjectStatus, { label: string; tone: 'neutral' | 'progress' | 'ok' | 'warn' }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  RENDERING: { label: 'Rendering', tone: 'progress' },
  READY: { label: 'Video ready', tone: 'warn' },
  PUBLISHED: { label: 'Published', tone: 'ok' },
};

export const fmtMs = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

/** Where to go back to in the course (its I Do resources). */
export const courseHref = (courseId: string, layout?: string) => (layout === 'TABS' ? `/lms/courses/${courseId}` : `/lms/courses/${courseId}/resources`);
/**
 * The studio, for an animation that goes in this place of the course. `from`: the page it's opened from (its path and
 * query) — the studio's Back returns there, to the same topic and tab.
 */
export const studioHref = (courseId: string, place?: { nodeId?: string | null; element?: string | null; folderId?: string | null }, from?: string | null) => {
  const q = new URLSearchParams();
  if (place?.nodeId) q.set('node', place.nodeId);
  if (place?.element) q.set('element', place.element);
  if (place?.folderId) q.set('folder', place.folderId);
  if (from) q.set('from', from);
  const s = q.toString();
  return `/studio/${courseId}${s ? `?${s}` : ''}`;
};
/** One project in the editor — carrying `from` on, so its Back returns to the page the studio was opened from. */
/**
 * The editor of one animation. `from`: the page to come back to. `notion`: where on a Notion page it's for — "part:intro"
 * (under that part, as "View animation") or "block" / "block:after:intro" (a block of its own) — its Publish puts it there.
 */
export const editorHref = (courseId: string, id: string, from?: string | null, notion?: string | null) => {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (notion) q.set('notion', notion);
  const s = q.toString();
  return `/studio/${courseId}/${id}${s ? `?${s}` : ''}`;
};
/** The page open now — its path and query — to come back to (read when a button is clicked, in the browser). */
export const herePage = () => (typeof window === 'undefined' ? null : `${window.location.pathname}${window.location.search}`);
/** A page of this site only (never another one): "/lms/…", not "//elsewhere". */
const ownPage = (v: string | null | undefined) => (v && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : null);
/**
 * The studio's Back: the page it was opened from — else the animation's own place in the course (its topic and tab, as
 * the course page opens them) — else the course.
 */
export const backHref = (courseId: string, layout: string | undefined, at: { from?: string | null; nodeId?: string | null; element?: string | null; folderId?: string | null }) => {
  const from = ownPage(at.from);
  if (from) return from;
  if (!at.nodeId) return courseHref(courseId, layout);
  const q = new URLSearchParams({ node: at.nodeId });
  if (layout === 'TABS') {
    if (at.element) q.set('tab', at.element);
  } else {
    q.set('tab', 'iDo');
    if (at.element) q.set('el', at.element);
    if (at.folderId) q.set('folder', at.folderId);
  }
  return `/lms/courses/${courseId}/resources?${q.toString()}`;
};
