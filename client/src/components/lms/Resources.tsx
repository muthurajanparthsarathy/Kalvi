'use client';

/**
 * Resources — the pieces the Resources page (LearningTree.tsx) uses: Add resource's window of what the course
 * takes, making a folder, uploading several files of the kind picked there (dropped or chosen) or a whole folder from a
 * computer, adding or editing one (video, link, simple page — headings, lists, bold, links), folders and tags,
 * the I Do element it serves, view-only files, the viewer (slides, Word documents, spreadsheets, PDFs, videos, images,
 * text files, ZIPs and links to such things open full page — ResourceStage.tsx; audio plays, a page reads, other files
 * open or download, other links open in a new tab) and students' progress (opening one finishes it; staff see who has).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, Drawer, ErrorState, Field, FormStamp, Input, MenuItem, Popover, Segmented, Select, SkeletonLines, Textarea, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { contentTabs, courseTypes, elementNames, trailOf, fileSize, MAX_RESOURCE_MB, REFERENCE, RESOURCE, resourceOffers, type CourseDetail, type Resource, type ResourceFolder, type ResourceTypes, RES_KIND, type ResKind } from '@/lib/lms';
import { TickRow } from './Bits';
import { PlaceField } from './OutlinePicker';
import { ResourceStage, viewOf } from './ResourceStage';
import { NotesPanel } from './NotesPanel';

type Kind = Resource['kind'];
/** File kinds by extension — as the server sorts them (setup.ts FILE_KINDS). */
export const EXT: Record<ResKind, string[]> = {
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi'],
  ppt: ['ppt', 'pptx'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
  zip: ['zip', 'rar', '7z'],
  document: ['doc', 'docx', 'txt', 'xls', 'xlsx', 'csv', 'md'],
  audio: ['mp3', 'wav', 'm4a', 'ogg', 'aac'],
};
const kindOf = (name: string): ResKind | null => {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return (Object.keys(EXT) as ResKind[]).find((k) => EXT[k].includes(ext)) ?? null;
};
const isAudio = (r: Pick<Resource, 'mimeType' | 'fileName'>) => !!r.mimeType?.startsWith('audio/') || kindOf(r.fileName ?? '') === 'audio';
type Show = 'ALL' | Kind;

export function Tag({ children, on, onClick }: { children: ReactNode; on?: boolean; onClick?: () => void }) {
  const cls = cx('inline-flex h-5 shrink-0 items-center rounded-full px-2 text-11 font-medium', on ? 'bg-ink text-white' : 'bg-shell text-ink-2', onClick && 'relative z-[1] hover:bg-[#E6E4DF]');
  return onClick ? (
    <button type="button" aria-pressed={on} onClick={onClick} className={cx(cls, on && 'hover:bg-ink')}>
      #{children}
    </button>
  ) : (
    <span className={cls}>#{children}</span>
  );
}

/** Tells the server a student opened a resource, which finishes it (nothing is kept for staff). */
export function useOpened(courseId: string) {
  const qc = useQueryClient();
  return (r: Resource) => {
    if (!r.mine) return;
    void api
      .post(`/lms/courses/${courseId}/resources/${r.id}/opened`)
      .then(() => {
        void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] });
        void qc.invalidateQueries({ queryKey: ['lms', 'grades', courseId, 'mine'] });
      })
      .catch(() => null);
  };
}

// ───────────── Folders and tags (shared by the forms) ─────────────

/** Each folder with its path ("Week 1 / Day 2"), A to Z. */
function withPaths(folders: ResourceFolder[]) {
  const pathOf = (f: ResourceFolder): string => {
    const up = f.parentId ? folders.find((x) => x.id === f.parentId) : undefined;
    return up ? `${pathOf(up)} / ${f.name}` : f.name;
  };
  return folders.map((f) => ({ id: f.id, path: pathOf(f) })).sort((a, b) => a.path.localeCompare(b.path));
}

function FolderField({ value, onChange, folders, nodeId, error }: { value: string; onChange: (v: string) => void; folders: ResourceFolder[]; nodeId: string; error?: string }) {
  return (
    <Field label="Folder" optional error={error}>
      {(id) => (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">No folder</option>
          {withPaths(folders.filter((f) => (f.nodeId ?? '') === nodeId)).map((f) => (
            <option key={f.id} value={f.id}>
              {f.path}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function TagsField({ value, onChange, known, error }: { value: string[]; onChange: (v: string[]) => void; known: string[]; error?: string }) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const t = raw.trim().replace(/^#/, '').slice(0, 30);
    if (t && !value.includes(t) && value.length < 10) onChange([...value, t]);
    setText('');
  };
  return (
    <Field label="Tags" optional help="Enter or comma adds one — students can filter by them (up to 10)" error={error}>
      {(id) => (
        <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-7 border border-control bg-white px-2 py-1">
          {value.map((t) => (
            <span key={t} className="inline-flex h-6 items-center gap-1 rounded-full bg-shell pl-2 pr-1 text-12 font-medium text-ink-2">
              #{t}
              <button type="button" aria-label={`Remove the tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="rounded-full p-0.5 hover:bg-[#E6E4DF]">
                <Icon name="x" size={10} />
              </button>
            </span>
          ))}
          <input
            id={id}
            list={`${id}-tags`}
            value={text}
            onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add(text);
              } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
            }}
            onBlur={() => text && add(text)}
            placeholder={value.length ? '' : 'e.g. exam, important'}
            className="h-7 min-w-[120px] flex-1 bg-transparent text-13 outline-none"
          />
          <datalist id={`${id}-tags`}>
            {known.filter((k) => !value.includes(k)).map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </div>
      )}
    </Field>
  );
}

function ElementField({ value, onChange, elements, error }: { value: string; onChange: (v: string) => void; elements: string[]; error?: string }) {
  return (
    <Field label="Teaching element" optional help="From the course’s pedagogy — Learn, Practical, Practice …" error={error}>
      {(id) => (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">None in particular</option>
          {[...new Set([...elements, ...(value ? [value] : [])])].map((el) => (
            <option key={el} value={el}>
              {el}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

const tagsIn = (resources: Resource[]) => [...new Set(resources.flatMap((r) => r.tags))].sort();

// ───────────── Add resource: what this course takes ─────────────

export const KIND_BADGE: Record<ResKind, { text: string; tone: string }> = {
  video: { text: 'MP4', tone: 'bg-ask-wash text-ask' },
  ppt: { text: 'PPT', tone: 'bg-[#FFF1E2] text-[#B4610F]' },
  pdf: { text: 'PDF', tone: 'bg-[#FDE9E7] text-[#B3362B]' },
  image: { text: 'IMG', tone: 'bg-[#E6F3FF] text-[#1F6CB0]' },
  zip: { text: 'ZIP', tone: 'bg-shell text-ink-2' },
  document: { text: 'DOC', tone: 'bg-accent-row text-accent-ink' },
  audio: { text: 'MP3', tone: 'bg-ask-wash text-ask' },
};

/**
 * What's in a lesson tab, a kind at a time (LearningTree.tsx — hover the tab): Notion — the tab's own page, the pages
 * written for it and the work added to it — then each kind of file on it, by itself.
 */
export type Sub = 'notion' | ResKind | 'link' | 'reference' | 'file';
export const SUBS: Array<{ key: Sub; label: string }> = [
  { key: 'notion', label: 'Notion' },
  { key: 'pdf', label: 'PDF' },
  { key: 'ppt', label: 'PPT' },
  { key: 'video', label: 'Video' },
  { key: 'document', label: 'Document' },
  { key: 'image', label: 'Image' },
  { key: 'audio', label: 'Audio' },
  { key: 'zip', label: 'ZIP' },
  { key: 'link', label: 'Link' },
  { key: 'reference', label: 'Reference' },
  { key: 'file', label: 'File' },
];
/** Which of a tab's kinds a resource is: a written page is Notion's; a video link is a Video, as a video file is. */
export function subOf(r: Resource): Sub {
  if (r.kind === 'NOTE') return 'notion';
  if (r.kind === 'VIDEO') return 'video';
  if (r.kind === 'LINK') return 'link';
  if (r.tags.includes(REFERENCE.tag)) return 'reference';
  const ext = r.fileName?.split('.').pop()?.toLowerCase() ?? '';
  return (Object.keys(EXT) as ResKind[]).find((k) => EXT[k].includes(ext)) ?? 'file';
}

/**
 * Where a resource is, as the lesson page leads to it — its breadcrumb in the viewer: the course, its module and topic,
 * then the tab and the kind it's under (Learn › PPT) — every course but a Tree one, whose page has no tabs; its folder,
 * when it's in one.
 */
export function whereOf(detail: CourseDetail, r: Resource): string[] {
  const nodes = trailOf(detail.outline, r.nodeId);
  const folder = r.folder ? [r.folder] : [];
  if (detail.course.layout === 'TREE') return [detail.course.title, ...nodes, ...folder];
  // Its tab as the page shows it (a Learning tabs course's own, a structure-grid course's teaching elements): its own,
  // or the first when it names none of them (LearningTree homeOf).
  const tabs = contentTabs(detail.course);
  const tab = r.element && tabs.includes(r.element) ? r.element : tabs[0];
  const kind = SUBS.find((s) => s.key === subOf(r))?.label;
  return [detail.course.title, ...nodes, ...(tab ? [tab] : []), ...(kind ? [kind] : []), ...folder];
}

function AddTile({ badge, tone, title, hint, onClick }: { badge: ReactNode; tone: string; title: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-w-0 items-center gap-3 rounded-10 border border-card bg-white p-3 text-left hover:border-ink hover:bg-subtle">
      <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-8 text-11 font-bold', tone)}>{badge}</span>
      <span className="min-w-0">
        <span className="block truncate text-13 font-semibold text-ink">{title}</span>
        <span className="block truncate text-12 text-ink-3">{hint}</span>
      </span>
    </button>
  );
}

/** What the upload form takes: a kind of file, a reference (any file), or a folder from a computer. */
export type UploadKind = ResKind | 'reference' | 'FOLDER';

/**
 * The kinds this course's Resource types allow, and nothing else — and a reference (any file), which every course takes,
 * as in SmartCliff LMS. Picking a file kind uploads that kind only.
 */
export function AddResourceDialog({
  types,
  place,
  onUpload,
  onAdd,
  onNewFolder,
  onUploadFolder,
  onAnimate,
  onClose,
}: {
  types: ResourceTypes;
  /** Animation studio: make an animated video (manually or generated) — it's published here as a video. */
  onAnimate?: () => void;
  /** The folder it goes in: "Week 1 / Day 2". */
  place: string | null;
  onUpload: (k: ResKind | 'reference') => void;
  onAdd: (k: Kind) => void;
  onNewFolder: () => void;
  onUploadFolder: () => void;
  onClose: () => void;
}) {
  const offers = resourceOffers(types);
  const folderTone = 'bg-[#FFF6D8] text-[#9A7400]';
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={620} title="Add resource" description={place ? `Goes in ${place}. This course takes these, set in Resource types in its details.` : 'Pick what to add. This course takes these, set in Resource types in its details.'}>
      <div className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1">
        <AddTile badge={<Icon name="folderPlus" size={18} />} tone={folderTone} title="New folder" hint={place ? 'A folder inside this one' : 'Make a folder here'} onClick={onNewFolder} />
        {offers.upload && <AddTile badge={<Icon name="folderUp" size={18} />} tone={folderTone} title="Upload folder" hint="From your computer, sub-folders too" onClick={onUploadFolder} />}
        {offers.files.map((k) => (
          <AddTile key={k} badge={KIND_BADGE[k].text} tone={KIND_BADGE[k].tone} title={RES_KIND[k].label} hint={`Up to ${types[k].maxMB} MB · ${EXT[k].join(', ')}`} onClick={() => onUpload(k)} />
        ))}
        {offers.links && (
          <>
            <AddTile badge={<Icon name="play" size={16} />} tone="bg-ask-wash text-ask" title="Video link" hint="YouTube, Vimeo or Drive" onClick={() => onAdd('VIDEO')} />
            <AddTile badge={<Icon name="external" size={16} />} tone="bg-[#E6F3FF] text-[#1F6CB0]" title="Web link" hint="Any web page" onClick={() => onAdd('LINK')} />
          </>
        )}
        {offers.pages && <AddTile badge={<Icon name="edit" size={16} />} tone="bg-accent-row text-accent-ink" title="Page" hint="Write it here" onClick={() => onAdd('NOTE')} />}
        <AddTile badge={<Icon name="book" size={16} />} tone={REFERENCE.tone} title="Reference" hint={REFERENCE.hint} onClick={() => onUpload('reference')} />
        {onAnimate && <AddTile badge={<Icon name="play" size={16} />} tone="bg-[#EEE9FF] text-[#5B3FC4]" title="Animation" hint="Create or generate an animated video" onClick={onAnimate} />}
      </div>
    </Dialog>
  );
}

// ───────────── Uploading several files ─────────────

type Pending = { file: File; kind: ResKind | null; state: 'waiting' | 'uploading' | 'done' | 'failed'; error?: string; sent?: number };

/** Above this, a file goes up in pieces (server: pieces.ts): it shows how far it has got, and a failed piece is sent again. */
const IN_PIECES_OVER = 20 * 1024 * 1024;

/** One piece, tried up to three times: a dropped connection or a server hiccup shouldn't lose a long upload. */
async function sendPiece(path: string, form: FormData) {
  for (let tries = 1; ; tries++) {
    try {
      return await api.upload(path, form);
    } catch (e) {
      if (tries === 3 || (e instanceof ApiError && e.status < 500)) throw e;
      await new Promise((r) => setTimeout(r, tries * 1500));
    }
  }
}

async function uploadInPieces(courseId: string, file: File, fields: Record<string, unknown>, onSent: (part: number) => void, stopped: () => boolean) {
  const base = `/lms/courses/${courseId}/resources/upload`;
  const { id, piece } = await api.post<{ id: string; piece: number }>(`${base}/start`, { name: file.name, size: file.size, type: file.type, reference: fields.reference === true });
  try {
    for (let at = 0; at < file.size; at += piece) {
      if (stopped()) throw new Error('Stopped');
      const form = new FormData();
      form.append('offset', String(at));
      form.append('piece', file.slice(at, at + piece), 'piece');
      await sendPiece(`${base}/${id}`, form);
      onSent(Math.min(at + piece, file.size) / file.size);
    }
    await api.post(`${base}/${id}/finish`, fields);
  } catch (e) {
    void api.del(`${base}/${id}`).catch(() => null);
    throw e;
  }
}

/**
 * Files of the kind picked in Add resource, references (any file), or a whole folder from a computer: its folders are made
 * here, and each file of a kind the course takes goes in.
 */
export function UploadDialog({
  detail,
  resources,
  folders,
  preset,
  kind,
  onClose,
}: {
  detail: CourseDetail;
  resources: Resource[];
  folders: ResourceFolder[];
  preset?: { nodeId?: string | null; element?: string | null; folderId?: string | null };
  kind: UploadKind;
  onClose: () => void;
}) {
  const only = kind === 'FOLDER' ? null : kind;
  const reference = only === 'reference';
  const label = only === 'reference' ? 'Reference' : only ? RES_KIND[only].label : '';
  const qc = useQueryClient();
  const toast = useToast();
  const courseId = detail.course.id;
  const rules = courseTypes(detail.course);
  const pick = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Pending[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [nodeId, setNodeId] = useState(preset?.nodeId ?? '');
  // Opened from the syllabus (Resources): its item is where they go — shown, not asked.
  const placed = typeof preset?.nodeId === 'string';
  const [element, setElement] = useState(preset?.element ?? '');
  const [folderId, setFolderId] = useState(preset?.folderId ?? '');
  const [tags, setTags] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const [viewOnly, setViewOnly] = useState(false);
  // Closing the form stops a long upload, rather than leaving it running out of sight.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const problem = (f: File, k: ResKind | null) => {
    if (reference) return f.size > MAX_RESOURCE_MB * 1024 * 1024 ? `Over ${MAX_RESOURCE_MB} MB` : null;
    if (only && k !== only) return `Only ${label} files here`;
    if (!k || !rules[k].on) return 'This course doesn’t take this kind of file';
    return f.size > rules[k].maxMB * 1024 * 1024 ? `Over ${rules[k].maxMB} MB` : null;
  };
  const nameOf = (f: File) => f.webkitRelativePath || f.name;
  // What a computer keeps in folders for itself.
  const isJunk = (f: File) => /(^|\/)(\.[^/]*|thumbs\.db|desktop\.ini)$/i.test(nameOf(f));
  const addFiles = (list: FileList | File[]) =>
    setFiles((x) => [
      ...x,
      ...[...list]
        .filter((f) => !isJunk(f) && !x.some((p) => nameOf(p.file) === nameOf(f) && p.file.size === f.size))
        .map((f) => {
          const k = kindOf(f.name);
          const e = problem(f, k);
          return { file: f, kind: k, state: e ? ('failed' as const) : ('waiting' as const), error: e ?? undefined };
        }),
    ]);
  const ready = files.filter((p) => p.state === 'waiting');
  const finished = files.length > 0 && files.every((p) => p.state === 'done' || p.state === 'failed') && files.some((p) => p.state === 'done');
  const start = async () => {
    setBusy(true);
    let ok = 0;
    // Files refused when they were added count too: the form stays open to show why.
    let missed = files.filter((p) => p.state === 'failed').length;
    // A file from a computer's folder goes in the same folders here, made the first time one is needed.
    const made = new Map<string, string>();
    const folderFor = async (f: File) => {
      let at = folderId || null;
      if (only) return at;
      let path = '';
      for (const name of f.webkitRelativePath.split('/').slice(0, -1)) {
        path += `/${name}`;
        let id = made.get(path);
        if (!id) {
          id = (await api.post<{ id: string }>(`/lms/courses/${courseId}/resources/folders`, { name: name.slice(0, 80), parentId: at, nodeId: nodeId || null, element: element || null, reuse: true })).id;
          made.set(path, id);
        }
        at = id;
      }
      return at;
    };
    for (let i = 0; i < files.length; i++) {
      if (files[i]!.state !== 'waiting') continue;
      if (gone.current) break;
      const big = files[i]!.file.size > IN_PIECES_OVER;
      setFiles((x) => x.map((p, k) => (k === i ? { ...p, state: 'uploading', sent: big ? 0 : undefined } : p)));
      const form = new FormData();
      form.append('file', files[i]!.file);
      if (nodeId) form.append('nodeId', nodeId);
      if (element) form.append('element', element);
      form.append('tags', JSON.stringify(tags));
      form.append('visible', String(!hidden));
      form.append('download', String(!viewOnly));
      if (reference) form.append('reference', 'true');
      try {
        const target = await folderFor(files[i]!.file);
        if (target) form.append('folderId', target);
        if (big) {
          const fields = { nodeId: nodeId || undefined, folderId: target ?? undefined, element: element || undefined, tags: JSON.stringify(tags), visible: !hidden, download: !viewOnly, reference };
          await uploadInPieces(courseId, files[i]!.file, fields, (sent) => setFiles((x) => x.map((p, k) => (k === i ? { ...p, sent } : p))), () => gone.current);
        } else {
          await api.upload(`/lms/courses/${courseId}/resources/upload`, form);
        }
        ok += 1;
        setFiles((x) => x.map((p, k) => (k === i ? { ...p, state: 'done' } : p)));
      } catch (e) {
        missed += 1;
        setFiles((x) => x.map((p, k) => (k === i ? { ...p, state: 'failed', error: (e as Error).message } : p)));
      }
    }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] });
    void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
    if (ok) toast({ message: `${ok} file${ok === 1 ? '' : 's'} uploaded` });
    // All in: nothing left to read here.
    if (ok && !missed) onClose();
  };
  const failed = files.filter((p) => p.state === 'failed').length;
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={!finished && files.length > 0}
      width={760}
      title={only ? `Upload ${reference ? 'references' : label}` : 'Upload folder'}
      description={
        only === 'reference'
          ? `Any kind of file, up to ${MAX_RESOURCE_MB} MB each — notes, data sets, code, anything students may refer to. Each file becomes a resource named after it, tagged #${REFERENCE.tag}.`
          : only
            ? `${EXT[only].join(', ')} files, up to ${rules[only].maxMB} MB each. Each file becomes a resource named after it.`
            : `Everything in it comes too, sub-folders and all. This course takes ${resourceOffers(rules).files.map((k) => RES_KIND[k].label).join(', ')}, so other files are left out.`
      }
      footer={
        finished && !ready.length ? (
          <>
            {failed > 0 && <span className="mr-auto text-12 text-danger">{failed} not uploaded</span>}
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" icon="upload" loading={busy} disabled={!ready.length} onClick={() => void start()}>
              Upload {ready.length || ''} file{ready.length === 1 ? '' : 's'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (!busy && only) addFiles(e.dataTransfer.files);
          }}
          className={cx('flex flex-col items-center gap-2 rounded-10 border-2 border-dashed px-4 py-6 text-center', over ? 'border-ink bg-subtle' : 'border-control')}
        >
          <Icon name="upload" size={20} className="text-ink-3" />
          {only && <span className="text-13 text-ink-2">Drop files here, or</span>}
          <Button size="sm" disabled={busy} onClick={() => pick.current?.click()}>
            {only ? 'Choose files' : 'Choose a folder'}
          </Button>
          <input ref={pick} type="file" multiple {...(only === 'reference' ? {} : only ? { accept: EXT[only].map((e) => `.${e}`).join(',') } : { webkitdirectory: '' })} className="hidden" onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ''))} />
        </div>
        {files.length > 0 && (
          <ul className="flex max-h-[240px] flex-col divide-y divide-line overflow-y-auto rounded-10 border border-card">
            {files.map((p, i) => (
              <li key={`${nameOf(p.file)}-${i}`} className="flex items-center gap-3 px-3 py-2 text-13">
                <Icon name={p.state === 'done' ? 'check' : p.state === 'failed' ? 'warn' : 'file'} size={14} className={p.state === 'done' ? 'text-ok' : p.state === 'failed' ? 'text-danger' : 'text-ink-3'} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-ink">{nameOf(p.file)}</span>
                  <span className={cx('text-12', p.state === 'failed' ? 'text-danger' : 'text-ink-3')}>
                    {[reference ? 'Reference' : p.kind ? RES_KIND[p.kind].label : 'Unknown kind', fileSize(p.file.size), p.state === 'uploading' ? (p.sent === undefined ? 'Uploading…' : `Uploading ${Math.round(p.sent * 100)}%`) : p.state === 'done' ? 'Uploaded' : p.error].filter(Boolean).join(' · ')}
                  </span>
                  {p.state === 'uploading' && p.sent !== undefined && (
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-shell">
                      <span className="block h-full rounded-full bg-ink transition-[width]" style={{ width: `${Math.round(p.sent * 100)}%` }} />
                    </span>
                  )}
                </span>
                {!busy && p.state !== 'done' && (
                  <Button size="icon" variant="ghost" aria-label={`Remove ${p.file.name}`} onClick={() => setFiles((x) => x.filter((_, k) => k !== i))}>
                    <Icon name="x" size={13} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <PlaceField placed={placed} value={nodeId} onChange={setNodeId} outline={detail.outline} levelNames={detail.course.levelNames} help="Where they sit in the course" />
          <FolderField value={folderId} onChange={setFolderId} folders={folders} nodeId={nodeId} />
        </div>
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          {!folderId && detail.course.layout === 'GRID' && <ElementField value={element} onChange={setElement} elements={elementNames(detail.course.pedagogy)} />}
          <TagsField value={tags} onChange={setTags} known={tagsIn(resources)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <TickRow checked={hidden} onChange={setHidden} label="Hide from students for now" hint="Staff still see them" />
          <TickRow checked={viewOnly} onChange={setViewOnly} label="View only" hint="No download button for students" />
        </div>
      </div>
    </Dialog>
  );
}

// ───────────── One resource: add (video, link, page) or edit ─────────────

export function ResourceDialog({ detail, resources, folders, kind, resource, preset, onClose }: { detail: CourseDetail; resources: Resource[]; folders: ResourceFolder[]; kind: Kind; resource: Resource | null; preset?: { nodeId?: string | null; element?: string | null; folderId?: string | null }; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState(resource?.title ?? '');
  const [description, setDescription] = useState(resource?.description ?? '');
  const [url, setUrl] = useState(resource?.url ?? '');
  const [body, setBody] = useState(resource?.body ?? '');
  const [nodeId, setNodeId] = useState(resource?.nodeId ?? preset?.nodeId ?? '');
  // Added from the syllabus: its item is where it goes (shown). Editing one keeps the picker, to move it.
  const placed = !resource && typeof preset?.nodeId === 'string';
  const [element, setElement] = useState(resource?.element ?? preset?.element ?? '');
  const [visible, setVisible] = useState(resource?.visible ?? true);
  const [download, setDownload] = useState(resource?.download ?? true);
  const [folderId, setFolderId] = useState(resource?.folderId ?? preset?.folderId ?? '');
  const [tags, setTags] = useState<string[]>(resource?.tags ?? []);
  const [pane, setPane] = useState<'write' | 'preview'>('write');
  const [err, setErr] = useState<Record<string, string>>({});
  const courseId = detail.course.id;
  const save = useMutation({
    mutationFn: async () => {
      const common = { title, description: description || null, url: url || null, body: body || null, nodeId: nodeId || null, visible, folderId: folderId || null, tags, element: element || null };
      return resource ? api.put(`/lms/courses/${courseId}/resources/${resource.id}`, { ...common, download }) : api.post(`/lms/courses/${courseId}/resources`, { ...common, kind });
    },
    onSuccess: () => {
      toast({ message: resource ? 'Saved' : `${RESOURCE[kind].label} added` });
      void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] });
      void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErr(e.fieldErrors);
        // Its outline item has gone (removed elsewhere): fetch the outline again, so the picker and the syllabus match.
        if (e.fieldErrors.nodeId) void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
      }
      toast({ message: (e as Error).message, tone: 'error' });
    },
  });
  const what = { FILE: 'file', VIDEO: 'video', LINK: 'link', NOTE: 'page' }[kind];
  return (
    <Dialog
      open
      onClose={onClose}
      width={kind === 'NOTE' ? 860 : 620}
      title={resource ? `Edit ${what}` : `Add a ${what}`}
      stamp={<FormStamp entity={resource ? { type: 'lms_resource', id: resource.id } : null} />}
      description={kind === 'VIDEO' && !resource ? 'Paste a YouTube, Vimeo or Drive link — YouTube and Vimeo play right here.' : kind === 'NOTE' && !resource ? 'A page students read here — headings, lists, bold and links, written in plain text.' : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
            {resource ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title" required error={err.title}>
          {(id) => <Input id={id} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} invalid={!!err.title} />}
        </Field>
        {(kind === 'VIDEO' || kind === 'LINK') && (
          <Field label="Link" required error={err.url}>
            {(id) => <Input id={id} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" invalid={!!err.url} />}
          </Field>
        )}
        {kind === 'NOTE' && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="text-125 font-medium text-[#2B2D31]">
                Page <span className="text-danger">*</span>
              </span>
              <Segmented<'write' | 'preview'>
                label="Page view"
                size="sm"
                value={pane}
                onChange={setPane}
                options={[
                  { value: 'write', label: 'Write' },
                  { value: 'preview', label: 'Preview' },
                ]}
              />
              <span className="ml-auto text-12 text-ink-4"># Heading · ## Smaller · - list · 1. numbered · **bold** · *italic* · `code` · [text](https://link)</span>
            </div>
            {pane === 'write' ? (
              <Textarea aria-label="Page" value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} className="min-h-[280px] font-mono text-13" invalid={!!err.body} placeholder={'# Sorting\n\nA sort puts items in order.\n\n- **Merge sort** — divide, sort, merge\n- *Quick sort* — partition around a pivot\n\nRead more: [Visualgo](https://visualgo.net/en/sorting)'} />
            ) : (
              <div className="min-h-[280px] rounded-7 border border-control bg-white px-4 py-3">{body.trim() ? <PageBody text={body} /> : <span className="text-13 text-ink-4">Nothing written yet.</span>}</div>
            )}
            {err.body && <span className="text-12 text-danger">{err.body}</span>}
          </div>
        )}
        {kind !== 'NOTE' && (
          <Field label="Description" optional error={err.description}>
            {(id) => <Textarea id={id} value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-[64px]" />}
          </Field>
        )}
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <PlaceField placed={placed} value={nodeId} onChange={(v) => (setNodeId(v), setFolderId(''), setErr((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'nodeId'))))} outline={detail.outline} levelNames={detail.course.levelNames} help="Where it sits in the course" error={err.nodeId} />
          <FolderField value={folderId} onChange={setFolderId} folders={folders} nodeId={nodeId} error={err.folderId} />
        </div>
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          {!folderId && detail.course.layout === 'GRID' && <ElementField value={element} onChange={setElement} elements={elementNames(detail.course.pedagogy)} error={err.element} />}
          <TagsField value={tags} onChange={setTags} known={tagsIn(resources)} error={err.tags} />
        </div>
        <div className="flex flex-wrap gap-2">
          <TickRow checked={!visible} onChange={(v) => setVisible(!v)} label="Hide from students for now" hint="Staff still see it" />
          {kind === 'FILE' && <TickRow checked={!download} onChange={(v) => setDownload(!v)} label="View only" hint="No download button for students" />}
        </div>
      </div>
    </Dialog>
  );
}

/** Makes a folder at `at`, or renames `folder`. */
export function FolderDialog({ courseId, folder, at, onClose }: { courseId: string; folder?: ResourceFolder; at: { parentId: string | null; nodeId: string | null; element: string | null; path: string | null }; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(folder?.name ?? '');
  const [err, setErr] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: () => (folder ? api.patch(`/lms/courses/${courseId}/resources/folders/${folder.id}`, { name: name.trim() }) : api.post(`/lms/courses/${courseId}/resources/folders`, { name: name.trim(), parentId: at.parentId, nodeId: at.nodeId, element: at.element })),
    onSuccess: () => (toast({ message: folder ? 'Folder renamed' : 'Folder added' }), void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.fieldErrors.name ? setErr(e.fieldErrors.name) : toast({ message: (e as Error).message, tone: 'error' })),
  });
  const ready = !!name.trim() && name.trim() !== folder?.name;
  return (
    <Dialog
      open
      onClose={onClose}
      width={460}
      title={folder ? 'Rename folder' : 'New folder'}
      description={folder ? undefined : at.path ? `Inside ${at.path}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready} loading={save.isPending} onClick={() => save.mutate()}>
            {folder ? 'Rename' : 'Add folder'}
          </Button>
        </>
      }
    >
      <Field label="Name" required error={err}>
        {(id) => (
          <Input
            id={id}
            data-autofocus
            value={name}
            maxLength={80}
            placeholder="e.g. Week 1"
            onChange={(e) => (setName(e.target.value), setErr(undefined))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ready) save.mutate();
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}

// ───────────── Pages ─────────────

/** **bold**, *italic*, `code` and [text](https://link) in a line — as elements, never as HTML. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const k = out.length;
    if (m[2]) out.push(<strong key={k}>{m[2]}</strong>);
    else if (m[3]) out.push(<em key={k}>{m[3]}</em>);
    else if (m[4]) out.push(<code key={k} className="rounded-4 bg-shell px-1 font-mono text-[0.92em]">{m[4]}</code>);
    else
      out.push(
        <a key={k} href={m[6]} target="_blank" rel="noreferrer noopener" className="text-[#2a6fc9] underline underline-offset-2">
          {m[5]}
        </a>,
      );
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A page: # / ## / ### headings, - or * bullets, 1. numbered lists, paragraphs (blank lines between). */
export function PageBody({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push(<p key={blocks.length} className="whitespace-pre-wrap">{inline(para.join('\n'))}</p>);
    para = [];
    if (list) {
      const Tag = list.ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={blocks.length} className={cx('flex flex-col gap-1 pl-5', list.ordered ? 'list-decimal' : 'list-disc')}>
          {list.items.map((it, i) => (
            <li key={i}>{inline(it)}</li>
          ))}
        </Tag>,
      );
    }
    list = null;
  };
  for (const line of lines) {
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    const n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const size = h[1]!.length === 1 ? 'text-[19px]' : h[1]!.length === 2 ? 'text-16' : 'text-14';
      blocks.push(
        <p key={blocks.length} role="heading" aria-level={h[1]!.length + 1} className={cx('font-semibold text-ink', size)}>
          {inline(h[2]!)}
        </p>,
      );
    } else if (b || n) {
      const ordered = !b;
      if (para.length || (list && list.ordered !== ordered)) flush();
      list = list ?? { ordered, items: [] };
      list.items.push((b ?? n)![1]!);
    } else if (!line.trim()) flush();
    else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return <div className="flex flex-col gap-3 text-14 leading-relaxed text-ink">{blocks}</div>;
}

// ───────────── Opening one ─────────────

/** Over the viewer: the file's download (when it has one), or the link to open in a new tab. */
/** On the viewer's toolbar: a link's Open link. A file's Download is in its ⋯ menu (FileMenu, or the staff's). */
function StageActions({ r }: { r: Resource }) {
  if (r.kind === 'FILE') return null;
  return r.url ? (
    <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
      <Icon name="external" size={14} /> <span className="max-[600px]:hidden">Open link</span>
    </a>
  ) : null;
}

/**
 * Notes on a file the viewer doesn't show — audio, a written page, any other file or link: the Notes button, and the
 * panel it opens beside it (under it on a narrow screen). Its notes are on the file itself — it has no slides or pages.
 * `on`: for the course's own people (students, teachers) — off (no button, no panel) for an admin with no role in it.
 */
function useFileNotes(r: Resource, on: boolean) {
  const [open, setOpen] = useState(false);
  const dirty = useRef(false);
  const confirm = useConfirm();
  const onDirty = useCallback((d: boolean) => void (dirty.current = d), []);
  const toggle = async () => {
    if (!open) return setOpen(true);
    if (!dirty.current || (await confirm({ title: 'Leave without saving your note?', body: 'Its changes aren’t saved.', action: 'Leave' }))) setOpen(false);
  };
  const button = on && (
    <Button icon="book" variant={open ? 'primary' : 'default'} aria-pressed={open} aria-label="Notes" title={open ? 'Close notes' : 'Your notes on this file'} onClick={() => void toggle()}>
      <span className="max-[600px]:hidden">Notes</span>
    </Button>
  );
  const panel = on && open && (
    <aside aria-label="Notes" className="flex h-[480px] w-[340px] shrink-0 flex-col max-[1023.98px]:w-full">
      <NotesPanel anchor={{ resourceId: r.id, resourceType: null, page: null, word: 'Page' }} pick={null} onPicked={() => undefined} onGo={() => undefined} onDirty={onDirty} onClose={() => setOpen(false)} />
    </aside>
  );
  return { open, button, panel };
}

/** The viewer's ⋯ where there's no staff menu: Download (when downloads are on). */
/**
 * Downloads a file without taking the page with it: `location.assign` would leave the viewer (and drop out of Full
 * view before the browser decided it was a download). A link clicked for the student does neither.
 */
function saveFile(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function FileMenu({ r }: { r: Resource }) {
  if (r.kind !== 'FILE' || !r.downloadUrl) return null;
  const label = `Actions for ${r.title}`;
  return (
    <Popover
      role="menu"
      label={label}
      align="right"
      width={200}
      trigger={({ toggle, ref }) => (
        <Button ref={ref} size="icon" variant="ghost" aria-label={label} onClick={toggle}>
          <Icon name="dots" size={14} />
        </Button>
      )}
    >
      {(close) => (
        <div className="flex flex-col p-1">
          <MenuItem icon="download" onClick={() => (close(), saveFile(r.downloadUrl!, r.title))}>
            Download
          </MenuItem>
        </div>
      )}
    </Popover>
  );
}

/**
 * Opens a resource: what the viewer shows (ResourceStage.tsx viewOf) full page; audio plays, a page reads, any other
 * file opens or downloads, any other link opens. Opening it finishes it for a student.
 */
export function ResourceViewer({ r, detail, onClose, mcqEdit = false }: { r: Resource; detail: CourseDetail; onClose: () => void; mcqEdit?: boolean }) {
  // Its MCQs: a student's come up by themselves; staff open them from Quiz (Edit mode off).
  const mcqTake = detail.role === 'STUDENT' ? ('auto' as const) : detail.can.staff ? ('manual' as const) : null;
  const courseId = detail.course.id;
  const opened = useOpened(courseId);
  // Opening it here counts — once per opening (development mode runs effects twice).
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (told.current === r.id) return;
    told.current = r.id;
    opened(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);
  const view = viewOf(r);
  const audio = r.kind === 'FILE' && isAudio(r);
  const notes = useFileNotes(r, detail.role !== null);
  // Where it is: the course, its module and topic, its tab and kind (a Learning tabs course), its folder.
  const trail = whereOf(detail, r);
  if (view) return <ResourceStage r={r} courseId={courseId} view={view} onClose={onClose} actions={<StageActions r={r} />} more={<FileMenu r={r} />} trail={trail} notes={detail.role !== null} mcqEdit={mcqEdit} mcqTake={mcqTake} />;
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={notes.open ? 1120 : r.kind === 'NOTE' ? 760 : 640}
      title={r.title}
      description={[trail.join(' › '), r.description, r.tags.length ? r.tags.map((t) => `#${t}`).join(' ') : null].filter(Boolean).join(' · ') || undefined}
      footer={
        <>
          <span className="mr-auto">{notes.button}</span>
          {r.kind === 'FILE' && r.fileUrl && (!r.mine || r.download) && !audio && (
            <a href={r.fileUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
              <Icon name="external" size={14} /> Open
            </a>
          )}
          {r.kind === 'FILE' && r.downloadUrl ? (
            <a href={r.downloadUrl} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
              <Icon name="download" size={14} /> Download
            </a>
          ) : r.url && r.kind !== 'FILE' ? (
            <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
              <Icon name="external" size={14} /> Open link
            </a>
          ) : (
            <Button onClick={onClose}>Close</Button>
          )}
        </>
      }
    >
      <div className="flex gap-4 max-[1023.98px]:flex-col">
        <div className="min-w-0 flex-1">
          {r.kind === 'NOTE' ? (
            <PageBody text={r.body ?? ''} />
          ) : audio && r.fileUrl ? (
            <div className="flex flex-col gap-2">
              <audio src={r.fileUrl} controls controlsList={r.download ? undefined : 'nodownload'} className="w-full" />
              <span className="text-12 text-ink-3">
                {r.fileName} · {fileSize(r.fileSize)}
              </span>
            </div>
          ) : (
            <p className="text-13 text-ink-3">{r.kind === 'FILE' ? `${r.fileName ?? 'File'} · ${fileSize(r.fileSize)}${r.mine && !r.download ? ' — view only; your teacher has turned downloads off.' : ''}` : r.url}</p>
          )}
        </div>
        {notes.panel}
      </div>
    </Dialog>
  );
}

// ───────────── Who has opened it ─────────────

type ProgressRow = { id: string; name: string; number: string | null; section: string | null; openedAt: string | null; lastAt: string | null; opens: number; doneAt: string | null };
type Filter = 'ALL' | 'NOT_OPENED' | 'OPENED' | 'DONE';

export function ProgressDrawer({ courseId, r, onClose }: { courseId: string; r: Resource; onClose: () => void }) {
  const q = useQuery({ queryKey: ['lms', 'resources', courseId, 'progress', r.id], queryFn: () => api.get<{ items: ProgressRow[] }>(`/lms/courses/${courseId}/resources/${r.id}/progress`) });
  // Its MCQs (ResourceMcqs.tsx): each student's score — right of all its questions — while its tab has MCQs on and it has any.
  const mcq = useQuery({
    queryKey: ['lms', 'resources', courseId, 'mcq-results', r.id],
    queryFn: () => api.get<{ questions: number; items: { id: string; answered: number; right: number }[] }>(`/lms/courses/${courseId}/resources/${r.id}/mcqs/results`),
    enabled: !!r.mcqOn && r.mcqs !== 0,
  });
  const questions = mcq.data?.questions ?? 0;
  const scores = new Map((mcq.data?.items ?? []).map((x) => [x.id, x]));
  const [filter, setFilter] = useState<Filter>('ALL');
  const items = q.data?.items ?? [];
  const of = (f: Filter) => items.filter((x) => (f === 'NOT_OPENED' ? !x.openedAt : f === 'OPENED' ? x.openedAt && !x.doneAt : f === 'DONE' ? !!x.doneAt : true));
  const rows = of(filter);
  return (
    <Drawer open onClose={onClose} confirmDiscard={false} width={680} title={r.title} subtitle={`${RESOURCE[r.kind].label} — who has opened and finished it`}>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        {q.isError ? (
          <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
        ) : !q.data ? (
          <SkeletonLines rows={6} />
        ) : (
          <>
            <Select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="w-[240px]">
              <option value="ALL">Everyone ({items.length})</option>
              <option value="NOT_OPENED">Not opened yet ({of('NOT_OPENED').length})</option>
              <option value="OPENED">Opened, not done ({of('OPENED').length})</option>
              <option value="DONE">Done ({of('DONE').length})</option>
            </Select>
            <div className="overflow-x-auto rounded-10 border border-card bg-white">
              <table className="w-full min-w-[520px] text-13">
                <thead>
                  <tr className="border-b border-line bg-subtle text-left text-12 text-ink-3">
                    <th className="px-3 py-2 font-medium">Student</th>
                    <th className="px-3 py-2 font-medium">First opened</th>
                    <th className="px-3 py-2 text-right font-medium">Times</th>
                    <th className="px-3 py-2 font-medium">Done</th>
                    {questions > 0 && <th className="px-3 py-2 text-right font-medium">MCQs</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id} className="border-b border-line-soft last:border-0">
                      <td className="px-3 py-2">
                        <span className="flex flex-col">
                          <span className="font-medium text-ink">{x.name}</span>
                          <span className="num text-12 text-ink-3">{[x.number, x.section ? `Sec ${x.section}` : null].filter(Boolean).join(' · ')}</span>
                        </span>
                      </td>
                      <td className="num px-3 py-2 text-12 text-ink-2">{x.openedAt ? fmt.dayTime(x.openedAt) : '—'}</td>
                      <td className="num px-3 py-2 text-right text-ink-2">{x.opens || '—'}</td>
                      <td className="px-3 py-2 text-12">{x.doneAt ? <span className="rounded-full bg-accent-row px-2 py-0.5 font-medium text-accent-ink">{fmt.day(x.doneAt)}</span> : <span className="text-ink-4">—</span>}</td>
                      {questions > 0 && <McqScore s={scores.get(x.id)} questions={questions} />}
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={questions > 0 ? 5 : 4} className="px-3 py-5 text-center text-12 text-ink-3">
                        Nobody here.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}

/** A student's MCQ score: right of all the questions (60% and up as the quiz's Great job!); — before any answer. */
function McqScore({ s, questions }: { s?: { answered: number; right: number }; questions: number }) {
  if (!s?.answered) return <td className="px-3 py-2 text-right text-12 text-ink-4">—</td>;
  const good = s.right / questions >= 0.6;
  return (
    <td className="px-3 py-2 text-right" title={`Answered ${s.answered} of ${questions} · ${s.right} right`}>
      <span className={cx('num rounded-full px-2 py-0.5 text-12 font-semibold', good ? 'bg-accent-row text-accent-ink' : 'bg-warn-wash text-warn-text')}>
        {s.right}/{questions}
      </span>
    </td>
  );
}

/**
 * A resource shown on the page itself (a Tabs course): what the viewer shows (ResourceStage.tsx viewOf) in it, at the
 * page's width and with Full view; anything else as its window shows it. Showing it counts as opening it.
 */
/** `picker`: the list to change to another file of its kind, in the viewer's toolbar (it shows this one's name). */
export function InlineResource({ r, detail, actions, picker, mcqEdit = false }: { r: Resource; detail: CourseDetail; actions?: ReactNode; picker?: ReactNode; mcqEdit?: boolean }) {
  const courseId = detail.course.id;
  const opened = useOpened(courseId);
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (told.current === r.id) return;
    told.current = r.id;
    opened(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);
  // The file's address as first shown: a refetch signs it afresh, and the viewer would load the file again.
  const [first] = useState(r);
  const v = first.id === r.id ? { ...r, fileUrl: first.fileUrl, downloadUrl: first.downloadUrl } : r;
  const view = viewOf(v);
  const audio = v.kind === 'FILE' && isAudio(v);
  const notes = useFileNotes(v, detail.role !== null);
  const download = v.kind === 'FILE' && v.downloadUrl && (
    <a href={v.downloadUrl} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
      <Icon name="download" size={14} /> Download
    </a>
  );
  if (view)
    return (
      <ResourceStage
        inline
        r={v}
        courseId={courseId}
        view={view}
        onClose={() => undefined}
        picker={picker}
        trail={whereOf(detail, v)}
        actions={<StageActions r={v} />}
        more={actions ?? <FileMenu r={v} />}
        notes={detail.role !== null}
        mcqEdit={mcqEdit}
        mcqTake={detail.role === 'STUDENT' ? 'auto' : detail.can.staff ? 'manual' : null}
      />
    );
  const line = [v.description, v.folder ? `Folder: ${v.folder}` : null].filter(Boolean).join(' · ');
  return (
    <div className="flex flex-col overflow-hidden rounded-12 border border-card bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 py-3">
        <div className="mr-auto min-w-0">
          <h3 className="truncate text-14 font-semibold text-ink">{v.title}</h3>
          {line && <p className="truncate text-12 text-ink-3">{line}</p>}
        </div>
        {v.kind === 'FILE' && v.fileUrl && (!v.mine || v.download) && !audio && (
          <a href={v.fileUrl} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
            <Icon name="external" size={14} /> Open
          </a>
        )}
        {download}
        {v.url && v.kind !== 'FILE' && (
          <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
            <Icon name="external" size={14} /> Open link
          </a>
        )}
        {notes.button}
        {actions}
      </header>
      <div className="flex gap-3 p-4 max-[1023.98px]:flex-col">
        <div className="min-w-0 flex-1">
          {v.kind === 'NOTE' ? (
            <PageBody text={v.body ?? ''} />
          ) : audio && v.fileUrl ? (
            <audio src={v.fileUrl} controls controlsList={v.download ? undefined : 'nodownload'} className="w-full" />
          ) : (
            <p className="text-13 text-ink-3">{v.kind === 'FILE' ? `${v.fileName ?? 'File'} · ${fileSize(v.fileSize)}${v.mine && !v.download ? ' — view only; your teacher has turned downloads off.' : ''}` : v.url}</p>
          )}
        </div>
        {notes.panel}
      </div>
    </div>
  );
}
