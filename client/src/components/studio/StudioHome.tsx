'use client';

/**
 * Create Animation — the studio's start for one course: Create manually or Generate automatically, and the course's
 * animation projects (drafts, rendering, published) to reopen, copy to another course, or delete.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, EmptyState, ErrorState, Input, Notice, Select, SkeletonLines, Status, Textarea, Toggle, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { backHref, editorHref, fmtMs, STATUS_LABEL, studioHref, useCapabilities, useProjects, useTemplates, type ProjectHead } from '@/lib/studio';
import { PictureCard, pictureName, savePendingAi } from './Pictures';

type Mode = 'MANUAL' | 'AUTO';

export function StudioHome({ courseId }: { courseId: string }) {
  const q = useProjects(courseId);
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode | null>((params.get('mode') as Mode) ?? null);
  const place = { nodeId: params.get('node'), element: params.get('element'), folderId: params.get('folder') };
  // The page the studio was opened from (a lesson's topic and tab) — Back returns there, and so does the editor's.
  const from = params.get('from');
  if (q.isLoading) return <div className="mx-auto max-w-[1080px] p-8"><SkeletonLines rows={8} /></div>;
  if (q.error) return <div className="p-8"><ErrorState title="The animation studio can’t open" message={(q.error as Error).message} /></div>;
  const { course, can, items } = q.data!;
  return (
    <div className="min-h-[var(--app-h,100vh)] bg-shell">
      <header className="flex h-12 items-center gap-2 border-b border-hairline bg-white px-3">
        <Link href={backHref(courseId, course.layout, { from, ...place })} className="flex h-8 items-center gap-1.5 rounded-7 px-2 text-13 font-medium text-ink-2 hover:bg-shell">
          <Icon name="chevLeft" size={14} /> Back
        </Link>
        <span className="h-5 w-px bg-line" />
        <span className="text-14 font-semibold">Animation studio</span>
        <span className="text-13 text-ink-3">· {course.code} {course.title}</span>
      </header>
      <div className="mx-auto flex max-w-[1080px] flex-col gap-6 px-6 py-6">
        {course.status === 'ARCHIVED' && <Notice tone="warn">This course is archived — its animations can be watched, not changed.</Notice>}
        {can.create && (
          <section aria-label="Create an animation">
            <h1 className="mb-3 text-20 font-semibold tracking-[-.01em]">Create an animation</h1>
            <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
              <Choice icon="edit" title="Create manually" text="Start from a blank scene. Drag in text, shapes, icons, code, arrays, flowcharts and more; animate them on a timeline; add narration." onClick={() => setMode('MANUAL')} />
              <Choice icon="layers" title="Generate automatically" text="Enter a topic or paste a script. Templates turn it into an editable storyboard of animated scenes — built by rules from your text, no AI service." onClick={() => setMode('AUTO')} />
            </div>
          </section>
        )}
        <section aria-label="Animations in this course">
          <h2 className="mb-2 text-15 font-semibold">In this course</h2>
          {!items.length ? (
            <div className="rounded-12 border border-card bg-white"><EmptyState compact title="No animations yet">Projects you start here stay editable — save, reopen, export and publish them to a lesson.</EmptyState></div>
          ) : (
            <ProjectTable courseId={courseId} items={items} canDelete={can.delete} from={from} />
          )}
        </section>
      </div>
      {mode && <CreateDialog courseId={courseId} mode={mode} place={place} from={from} onClose={() => setMode(null)} />}
    </div>
  );
}

type Place = { nodeId: string | null; element: string | null; folderId: string | null };

/**
 * Add activity → Animation, right on the lesson: Create manually or Generate automatically in a window over the page —
 * then that one's form, and the editor once it's made (its Back returns to `from`). The course's other animations and
 * drafts: the studio, from its foot.
 */
export function NewAnimationDialog({
  courseId,
  place,
  from,
  onClose,
  notion,
  seed,
}: {
  courseId: string;
  place: Place;
  from: string | null;
  onClose: () => void;
  /** For a Notion page (components/lms/TabPage.tsx): where on it — the editor's Publish puts it there (lib/studio editorHref). */
  notion?: string;
  /** What to start from: a part's words, its title — and its program (a code part), animated exactly as written. */
  seed?: { title?: string; topic?: string; code?: string };
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  if (mode) return <CreateDialog courseId={courseId} mode={mode} place={place} from={from} onClose={onClose} onBack={() => setMode(null)} notion={notion} seed={seed} />;
  return (
    <Dialog
      open
      onClose={onClose}
      width={640}
      title="Create an animation"
      confirmDiscard={false}
      footer={
        <>
          <Link href={studioHref(courseId, place, from)} className="mr-auto text-13 font-medium text-accent hover:underline">
            All animations
          </Link>
          <Button onClick={onClose}>Cancel</Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <Choice icon="edit" title="Create manually" text="Start from a blank scene. Drag in text, shapes, icons, code, arrays, flowcharts and more; animate them on a timeline; add narration." onClick={() => setMode('MANUAL')} />
        <Choice icon="layers" title="Generate automatically" text="Enter a topic or paste a script. Templates turn it into an editable storyboard of animated scenes." onClick={() => setMode('AUTO')} />
      </div>
    </Dialog>
  );
}

function Choice({ icon, title, text, onClick }: { icon: 'edit' | 'layers'; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-start gap-3 rounded-12 border border-card bg-white p-4 text-left transition-colors hover:border-ink focus-visible:shadow-focus">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-9 bg-accent-wash text-accent"><Icon name={icon} size={18} /></span>
      <span>
        <span className="block text-15 font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-13 text-ink-3">{text}</span>
      </span>
    </button>
  );
}

function ProjectTable({ courseId, items, canDelete, from }: { courseId: string; items: Array<ProjectHead & { by: string | null }>; canDelete: boolean; from: string | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [copying, setCopying] = useState<ProjectHead | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['studio', 'list', courseId] });
  async function remove(p: ProjectHead) {
    // Published: ask about the lesson video first (Cancel keeps it in the course; only the project goes).
    const withVideo = !!p.resourceId && (await confirm({ title: 'Remove its lesson video too?', body: `“${p.title}” is published in the course. Remove deletes the lesson video as well, with students’ progress on it. Cancel keeps the video in the course.`, action: 'Remove the video too' }));
    if (!(await confirm({ title: `Delete “${p.title}”?`, body: 'The project, its exports and its pictures and audio are deleted. This can’t be undone.', action: 'Delete' }))) return;
    try {
      await api.del(`/lms/animations/${p.id}?resource=${withVideo ? 'true' : 'false'}`);
      toast({ message: 'Deleted' });
      refresh();
      void qc.invalidateQueries({ queryKey: ['lms', 'resources', courseId] });
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    }
  }
  return (
    <div className="overflow-hidden rounded-12 border border-card bg-white">
      <table className="w-full text-13">
        <thead className="bg-subtle text-left text-12 text-ink-3">
          <tr>
            <th className="px-3 py-2 font-medium">Animation</th>
            <th className="px-3 py-2 font-medium">Made</th>
            <th className="px-3 py-2 font-medium">Length</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 font-medium">Changed</th>
            <th className="w-[1%] px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id} className="border-t border-line hover:bg-hover">
              <td className="px-3 py-2">
                <Link href={`/studio/${courseId}/${p.id}`} className="font-semibold text-ink hover:underline">{p.title}</Link>
                {p.by && <span className="block text-12 text-ink-4">by {p.by}</span>}
              </td>
              <td className="px-3 py-2 text-ink-2">{p.method === 'AUTO' ? 'Generated' : 'By hand'}</td>
              <td className="num px-3 py-2 text-ink-2">{fmtMs(p.durationMs)}</td>
              <td className="px-3 py-2">
                <Status tone={STATUS_LABEL[p.status].tone}>{STATUS_LABEL[p.status].label}</Status>
                {p.outputRevision !== null && p.outputRevision < p.revision && <span className="block text-11 text-ink-4">edited since export</span>}
              </td>
              <td className="num px-3 py-2 text-12 text-ink-3">{fmt.dayTime(p.updatedAt)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right">
                <Button size="sm" onClick={() => router.push(editorHref(courseId, p.id, from))}>Open</Button>{' '}
                <Button size="sm" variant="ghost" onClick={() => setCopying(p)}>Copy</Button>{' '}
                {canDelete && <Button size="sm" variant="ghost" onClick={() => void remove(p)} aria-label={`Delete ${p.title}`}><Icon name="trash" size={13} /></Button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {copying && <CopyDialog project={copying} courseId={courseId} onClose={() => setCopying(null)} />}
    </div>
  );
}

function CopyDialog({ project, courseId, onClose }: { project: ProjectHead; courseId: string; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const mine = useCourses();
  const [target, setTarget] = useState(courseId);
  const [title, setTitle] = useState(`${project.title} (copy)`);
  const copy = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/lms/animations/${project.id}/duplicate`, { courseId: target, title }),
    onSuccess: (r) => (toast({ message: 'Copied — opening it' }), router.push(`/studio/${target}/${r.id}`)),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Dialog open onClose={onClose} title="Copy to a course" description="A separate, editable copy — in this course or another one you add resources to." confirmDiscard={false}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={copy.isPending} onClick={() => copy.mutate()}>Copy</Button></>}>
      <label className="text-13 font-medium">
        Course
        <Select value={target} onChange={(ev) => setTarget(ev.target.value)} className="mt-1">
          {(mine.data ?? [{ id: courseId, code: '', title: 'This course' }]).map((c) => (
            <option key={c.id} value={c.id}>{c.code} {c.title}</option>
          ))}
        </Select>
      </label>
      <label className="text-13 font-medium">
        Title
        <Input value={title} onChange={(ev) => setTitle(ev.target.value)} className="mt-1" />
      </label>
    </Dialog>
  );
}

/** Courses this person can see (the copy target list); the server checks they may add resources there. */
function useCourses() {
  const [data, setData] = useState<Array<{ id: string; code: string; title: string }> | null>(null);
  const [asked, setAsked] = useState(false);
  if (!asked) {
    setAsked(true);
    void api
      .get<{ items: Array<{ id: string; code: string; title: string; status: string; canEdit?: boolean }> }>('/lms/courses', { status: 'LIVE' })
      .then((r) => setData(r.items.filter((c) => c.status !== 'ARCHIVED')))
      .catch(() => setData(null));
  }
  return { data };
}

// ───────────── Create: blank, or generated from a topic ─────────────

function CreateDialog({
  courseId,
  mode,
  place,
  from,
  onClose,
  onBack,
  notion,
  seed,
}: {
  courseId: string;
  mode: Mode;
  place: Place;
  from: string | null;
  onClose: () => void;
  /** Back to the two choices (the lesson's window). */
  onBack?: () => void;
  notion?: string;
  seed?: { title?: string; topic?: string; code?: string };
}) {
  const router = useRouter();
  const toast = useToast();
  const templates = useTemplates().data?.items ?? [];
  const caps = useCapabilities(courseId).data;
  const [title, setTitle] = useState(seed?.title ?? '');
  const [topic, setTopic] = useState(seed?.topic ?? '');
  const [script, setScript] = useState('');
  const [template, setTemplate] = useState('auto');
  const [level, setLevel] = useState<'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'>('BEGINNER');
  const [codeLanguage, setLang] = useState('python');
  const [durationSec, setDuration] = useState(90);
  const [aspect, setAspect] = useState('16:9');
  const [theme, setTheme] = useState('paper');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [drafting, setDrafting] = useState(false);
  // The local AI writes the storyboard when it's switched on and ready (server: ANIMATION_LLM_*).
  const aiReady = !!caps?.llm.enabled;
  const [useAi, setUseAi] = useState(true);
  const [aiMode, setAiMode] = useState<'describe' | 'template'>('describe');
  const [progress, setProgress] = useState<{ stage: string; seconds: number } | null>(null);
  const describing = mode === 'AUTO' && aiReady && useAi && aiMode === 'describe';
  // The teacher's own pictures for the AI to use (uploaded when Generate is pressed), each with its name.
  const [pics, setPics] = useState<Array<{ file: File; url: string; name: string }>>([]);
  const picInput = useRef<HTMLInputElement>(null);
  const picUrls = useRef<string[]>([]);
  picUrls.current = pics.map((x) => x.url);
  useEffect(() => () => picUrls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const create = useMutation({
    mutationFn: async () => {
      // With pictures: a project to keep them in, the pictures uploaded to it, and the editor's AI panel generates the
      // scenes there with them (it runs this request as soon as the editor opens).
      if (describing && pics.length) {
        if (topic.trim().length < 5) throw new ApiError(422, 'VALIDATION_FAILED', 'Say what happens with your pictures', [{ path: 'generator.topic', message: 'Say what happens with your pictures' }]);
        setProgress({ stage: 'Creating the project…', seconds: 0 });
        const p = await api.post<{ id: string }>(`/lms/courses/${courseId}/animations`, { title, method: 'MANUAL', aspect, theme, ...place });
        const pictures: Array<{ assetId: string; name: string }> = [];
        for (const [k, x] of pics.entries()) {
          setProgress({ stage: `Uploading picture ${k + 1} of ${pics.length}…`, seconds: 0 });
          const form = new FormData();
          form.append('file', x.file, x.file.name);
          form.append('source', 'UPLOAD');
          const a = await api.upload<{ id: string }>(`/lms/animations/${p.id}/assets`, form);
          pictures.push({ assetId: a.id, name: x.name.trim() });
        }
        savePendingAi({ projectId: p.id, description: [topic, script].filter((s) => s.trim()).join('\n'), level, codeLanguage, pictures });
        return { id: p.id, notes: [] as string[] };
      }
      const r = await api.post<{ id?: string; notes?: string[]; jobId?: string }>(`/lms/courses/${courseId}/animations`, {
        title,
        method: mode,
        aspect,
        theme,
        ...place,
        ...(mode === 'AUTO' ? { generator: { topic, script: script || null, template: describing || template === 'auto' ? null : template, level, codeLanguage, durationSec, useAi: aiReady && useAi, aiMode, ...(seed?.code?.trim() ? { code: seed.code } : {}) } } : {}),
      });
      if (!r.jobId) return { id: r.id!, notes: r.notes ?? [] };
      // The AI works in the background: ask how it's going every two seconds.
      for (;;) {
        await new Promise((x) => setTimeout(x, 2000));
        const j = await api.get<{ status: 'running' | 'done' | 'failed'; stage: string; seconds: number; projectId: string | null; notes: string[]; error: string | null; fields: Record<string, string> }>(`/lms/animations/generations/${r.jobId}`);
        setProgress({ stage: j.stage, seconds: j.seconds });
        if (j.status === 'done') return { id: j.projectId!, notes: j.notes };
        if (j.status === 'failed') throw new ApiError(422, 'VALIDATION_FAILED', j.error ?? 'Generation failed', Object.entries(j.fields).map(([path, message]) => ({ path, message })));
      }
    },
    onSuccess: (r) => {
      setProgress(null);
      for (const n of r.notes) toast({ message: n });
      router.push(editorHref(courseId, r.id, from, notion));
    },
    onError: (e) => {
      setProgress(null);
      const err = e as ApiError;
      setErrors(err.fieldErrors);
      toast({ message: err.message, tone: 'error' });
    },
  });
  const chosen = templates.find((t) => t.id === template);
  async function draft() {
    setDrafting(true);
    try {
      const r = await api.post<{ steps: string[] }>(`/lms/courses/${courseId}/animations/outline`, { title, topic, level });
      setScript(r.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'));
      toast({ message: 'Draft outline from the local model — check every step before generating' });
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setDrafting(false);
    }
  }
  return (
    <Dialog open onClose={onClose} width={mode === 'AUTO' ? 720 : 480} title={mode === 'AUTO' ? 'Generate an animation' : 'New animation'}
      description={mode === 'AUTO' ? (aiReady && useAi ? 'Give a title and a topic. The local AI drafts the explanation and examples; the studio turns them into editable scenes with diagrams and animation. Review the result before publishing.' : 'The generator splits your text into steps, picks a template, and builds editable scenes with diagrams and animation. It uses only your text and its own written templates — if it can’t map the topic, it builds from your sentences or asks for an outline.') : 'A blank project. You can add a template’s scenes from inside the editor too.'}
      footer={<>{onBack && !create.isPending && <Button variant="ghost" icon="arrowLeft" onClick={onBack} className="mr-auto">Back</Button>}{create.isPending && mode === 'AUTO' && aiReady && useAi && <span role="status" className="mr-auto text-12 text-ink-3">{progress ? `${progress.stage} ${progress.seconds} s` : 'Starting…'} {describing ? '— about 1–3 minutes' : ''}</span>}<Button onClick={onClose} disabled={create.isPending}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate()}>{mode === 'AUTO' ? (aiReady && useAi ? 'Generate with AI' : 'Generate animation') : 'Create'}</Button></>}>
      <label className="text-13 font-medium">
        Animation title
        <Input value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder="How Python Variables Work" className="mt-1" invalid={!!errors.title} />
        {errors.title && <span className="text-12 text-danger">{errors.title}</span>}
      </label>
      {mode === 'AUTO' && (
        <>
          <div className={cx('flex items-start gap-2.5 rounded-10 border p-3', aiReady ? 'border-accent-soft bg-accent-row' : 'border-card bg-subtle')}>
            <Toggle checked={aiReady && useAi} disabled={!aiReady} onChange={setUseAi} label="Write it with AI" />
            <span className="text-13">
              <span className="font-semibold">Write it with AI</span>
              <span className="block text-12 text-ink-3">
                {aiReady
                  ? `The local AI (${caps?.llm.model}) writes the explanation steps, picks a template and fills in examples — just give a title and topic. Everything stays editable; check it before publishing.`
                  : `Not available: ${caps?.llm.reason ?? 'checking…'} The rules below are used instead.`}
              </span>
            </span>
          </div>
          {aiReady && useAi && (
            <div role="radiogroup" aria-label="How the AI works" className="grid grid-cols-2 gap-2 max-[640px]:grid-cols-1">
              {([
                ['describe', 'Follow my description', 'Say what to show or work out — or describe each scene yourself. English, Tamil or Tanglish.'],
                ['template', 'Use a template', 'Give a topic; the AI picks a ready-made lesson template and fills in the explanation and examples.'],
              ] as const).map(([id, name, hint]) => (
                <button key={id} type="button" role="radio" aria-checked={aiMode === id} onClick={() => setAiMode(id)} className={cx('rounded-10 border p-2.5 text-left', aiMode === id ? 'border-accent bg-accent-sel' : 'border-card hover:border-ink')}>
                  <span className="block text-13 font-semibold">{name}</span>
                  <span className="block text-12 text-ink-3">{hint}</span>
                </button>
              ))}
            </div>
          )}
          <label className="text-13 font-medium">
            {describing ? 'Describe the animation' : 'Topic / description'}
            <Textarea rows={describing ? 9 : 3} value={topic} onChange={(ev) => setTopic(ev.target.value)} placeholder={describing ? undefined : 'Explain how variables store references to values, how assignments work, and what happens when a variable is updated.'} className={cx('mt-1', describing && 'text-13')} invalid={!!errors['generator.topic']} />
            {errors['generator.topic'] && <span className="text-12 text-danger">{errors['generator.topic']}</span>}
          </label>
          {describing && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-13 font-medium">
                  Pictures <span className="font-normal text-ink-3">· optional</span>
                </span>
                <Button size="sm" icon="upload" disabled={create.isPending || pics.length >= 12} onClick={() => picInput.current?.click()}>
                  Add pictures
                </Button>
              </div>
              <input
                ref={picInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                hidden
                onChange={(ev) => {
                  const files = Array.from(ev.target.files ?? []);
                  ev.target.value = '';
                  setPics((x) => [...x, ...files.slice(0, 12 - x.length).map((f) => ({ file: f, url: URL.createObjectURL(f), name: pictureName(f.name) }))]);
                }}
              />
              {pics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pics.map((x, i) => (
                    <PictureCard
                      key={x.url}
                      src={x.url}
                      name={x.name}
                      disabled={create.isPending}
                      onName={(v) => setPics((p) => p.map((q, j) => (j === i ? { ...q, name: v } : q)))}
                      onRemove={() => {
                        URL.revokeObjectURL(x.url);
                        setPics((p) => p.filter((_, j) => j !== i));
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          <label className="text-13 font-medium">
            Script or outline <span className="font-normal text-ink-3">· optional — one step per line; code, numbers like [5, 1, 4] and lines like “2019: …” are used</span>
            <Textarea rows={5} value={script} onChange={(ev) => setScript(ev.target.value)} className="mt-1 font-mono text-12" invalid={!!errors['generator.script']} />
            {errors['generator.script'] && <span className="text-12 text-danger">{errors['generator.script']}</span>}
          </label>
          {caps?.llm.enabled && (
            <Button size="sm" loading={drafting} disabled={!title || topic.length < 5} onClick={() => void draft()}>
              Draft an outline with the local model
            </Button>
          )}
          <div className="grid grid-cols-3 gap-2 max-[640px]:grid-cols-1">
            {!describing && (
              <label className="text-13 font-medium">
                Template
                <Select value={template} onChange={(ev) => setTemplate(ev.target.value)} className="mt-1">
                  <option value="auto">Pick from the topic</option>
                  <optgroup label="Programming">{templates.filter((t) => t.category === 'programming').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
                  <optgroup label="General education">{templates.filter((t) => t.category === 'general').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
                </Select>
              </label>
            )}
            <label className="text-13 font-medium">
              Level
              <Select value={level} onChange={(ev) => setLevel(ev.target.value as typeof level)} className="mt-1">
                <option value="BEGINNER">Beginner</option>
                <option value="INTERMEDIATE">Intermediate</option>
                <option value="ADVANCED">Advanced</option>
              </Select>
            </label>
            <label className="text-13 font-medium">
              Code language
              <Select value={codeLanguage} onChange={(ev) => setLang(ev.target.value)} className="mt-1">
                <option value="python">Python</option>
                <option value="javascript">JavaScript</option>
                <option value="c">C</option>
                <option value="cpp">C++</option>
                <option value="java">Java</option>
              </Select>
            </label>
            <label className="text-13 font-medium">
              About how long
              <Select value={durationSec} onChange={(ev) => setDuration(Number(ev.target.value))} className="mt-1">
                {[45, 60, 90, 120, 180, 240, 300].map((s) => <option key={s} value={s}>{s < 60 ? `${s} seconds` : `${s / 60} minute${s === 60 ? '' : 's'}`}</option>)}
              </Select>
            </label>
            <AspectTheme aspect={aspect} theme={theme} onAspect={setAspect} onTheme={setTheme} />
          </div>
          {chosen && <p className="text-12 text-ink-3">{chosen.description}{chosen.category === 'general' ? ' Builds only from your own points — put them in the script, one per line.' : ''}</p>}
          <p className="text-12 text-ink-4">Captions are written in English; the code examples use the language picked.</p>
        </>
      )}
      {mode === 'MANUAL' && <div className="grid grid-cols-2 gap-2"><AspectTheme aspect={aspect} theme={theme} onAspect={setAspect} onTheme={setTheme} /></div>}
    </Dialog>
  );
}

function AspectTheme({ aspect, theme, onAspect, onTheme }: { aspect: string; theme: string; onAspect: (v: string) => void; onTheme: (v: string) => void }) {
  return (
    <>
      <label className="text-13 font-medium">
        Aspect ratio
        <Select value={aspect} onChange={(ev) => onAspect(ev.target.value)} className="mt-1">
          <option value="16:9">16:9 widescreen</option>
          <option value="4:3">4:3 classic</option>
          <option value="1:1">1:1 square</option>
          <option value="9:16">9:16 vertical</option>
        </Select>
      </label>
      <label className={cx('text-13 font-medium')}>
        Visual theme
        <Select value={theme} onChange={(ev) => onTheme(ev.target.value)} className="mt-1">
          <option value="paper">Paper</option>
          <option value="slate">Slate (dark)</option>
          <option value="chalk">Chalkboard</option>
          <option value="ocean">Ocean</option>
          <option value="contrast">High contrast</option>
        </Select>
      </label>
    </>
  );
}
