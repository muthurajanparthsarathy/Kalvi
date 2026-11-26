'use client';

/**
 * The animation studio's editor — one full workspace inside the LMS (no shell around it, a clear Back to course).
 * Top: name, save state, undo / redo, aspect, preview, export, publish. Left: the library. Centre: the canvas. Right:
 * properties. Bottom: the timeline. Changes save on their own a moment after you stop (and before export / leaving).
 */
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { cloneObject, docDuration, drawProject, sceneStarts, type AnimationDoc, type Aspect } from '@motion/index';
import { Button, Dialog, Input, Notice, Select, Status, Textarea, Toggle, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { backHref, courseHref, fmtMs, STATUS_LABEL, useCapabilities, type Asset, type ProjectDetail, type Render } from '@/lib/studio';
import { formatOf } from '@/lib/tabFormats';
import { AudioSync, BrowserHost, loadFonts } from './host';
import { browserFormat, exportInBrowser, type BrowserExport } from './browserExport';
import { Library, LIB_TABS, type LibTab } from './Library';
import { changeAspect, duplicateObjects, group, mapObjects, mapScene, removeObjects, setBox, ungroup, withGroups } from './ops';
import { peekPendingAi } from './Pictures';
import { Properties, type PanelTab } from './Properties';
import { Stage } from './Stage';
import { EditorCtx, useEditorState, type Editor as EditorT } from './store';
import { Timeline } from './Timeline';

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict';

export function Editor({ data }: { data: ProjectDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const params = useSearchParams();
  const st = useEditorState(data.doc);
  const [assets, setAssetsRaw] = useState<Asset[]>(data.assets);
  const [title, setTitle] = useState(data.project.title);
  // Opened by the Generate window with pictures: the AI panel, where that request runs.
  const [lib, setLib] = useState<LibTab>(() => (peekPendingAi(data.project.id) ? 'ai' : data.project.method === 'AUTO' ? 'scenes' : 'templates'));
  const [panel, setPanel] = useState<PanelTab>('design');
  const [focusAnim, setFocusAnim] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [scale, setScale] = useState(1);
  const [grid, setGrid] = useState(false);
  const [guides, setGuides] = useState(true);
  const [save, setSave] = useState<SaveState>('saved');
  const [revision, setRevision] = useState(data.project.revision);
  const [modal, setModal] = useState<'preview' | 'export' | 'publish' | 'page' | null>(null);
  const [redraw, setRedraw] = useState(0);
  const [ready, setReady] = useState(false);
  const caps = useCapabilities(data.project.courseId).data;
  const host = useMemo(() => new BrowserHost(), []);
  const audio = useMemo(() => new AudioSync(data.assets), [data.assets]);
  const savedTitle = useRef(data.project.title);
  const clip = useRef<{ objects: AnimationDoc['scenes'][number]['objects'] } | null>(null);

  const setAssets = useCallback((fn: (a: Asset[]) => Asset[]) => setAssetsRaw((x) => fn(x)), []);
  useEffect(() => {
    host.onLoad = () => setRedraw((n) => n + 1);
    host.setAssets(assets);
    audio.setAssets(assets);
  }, [assets, host, audio]);
  useEffect(() => {
    void loadFonts().then(() => (setReady(true), setRedraw((n) => n + 1)));
    return () => audio.dispose();
  }, [audio]);

  const editor: EditorT = { ...st, courseId: data.project.courseId, projectId: data.project.id, assets, setAssets };
  const { doc, scene: si, time, playing, sel, changes } = st.s;

  // ── Saving ──
  const saving = useRef<Promise<boolean> | null>(null);
  const latest = useRef({ doc, title, revision, changes });
  latest.current = { doc, title, revision, changes };
  const savedChanges = useRef(0);
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saving.current) await saving.current;
    const cur = latest.current;
    if (cur.changes === savedChanges.current && cur.title === savedTitle.current) return true;
    setSave('saving');
    const run = (async () => {
      try {
        const r = await api.put<{ revision: number }>(`/lms/animations/${data.project.id}`, { revision: cur.revision, doc: cur.doc, ...(cur.title !== savedTitle.current && cur.title.trim().length >= 2 ? { title: cur.title.trim() } : {}) });
        savedChanges.current = cur.changes;
        savedTitle.current = cur.title;
        setRevision(r.revision);
        latest.current.revision = r.revision;
        setSave(latest.current.changes === cur.changes ? 'saved' : 'unsaved');
        return true;
      } catch (err) {
        const e = err as ApiError;
        setSave(e.status === 409 ? 'conflict' : 'error');
        toast({ message: e.status === 422 ? `Not saved: ${Object.values(e.fieldErrors)[0] ?? e.message}` : e.message, tone: 'error' });
        return false;
      }
    })();
    saving.current = run;
    const ok = await run;
    saving.current = null;
    return ok;
  }, [data.project.id, toast]);

  useEffect(() => {
    if (changes === savedChanges.current && title === savedTitle.current) return;
    if (save === 'conflict') return;
    setSave('unsaved');
    const t = setTimeout(() => void saveNow(), 1800);
    return () => clearTimeout(t);
  }, [changes, title, saveNow]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving with unsaved work: the browser asks.
  useEffect(() => {
    const warn = (ev: BeforeUnloadEvent) => {
      if (latest.current.changes !== savedChanges.current || saving.current) {
        ev.preventDefault();
        ev.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // ── Playing the current scene ──
  const starts = sceneStarts(doc);
  useEffect(() => {
    if (!playing) {
      audio.stop();
      return;
    }
    let raf = 0;
    let last = performance.now();
    let t = st.s.time >= doc.scenes[si]!.duration ? 0 : st.s.time;
    const tick = (now: number) => {
      t += now - last;
      last = now;
      const d = doc.scenes[si]!.duration;
      if (t >= d) {
        st.setTime(d);
        st.play(false);
        return;
      }
      st.setTime(t);
      audio.update(doc, (starts[si] ?? 0) + t, true);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => (cancelAnimationFrame(raf), audio.stop());
  }, [playing, si]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Keyboard ──
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      if ((t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) || modal) return;
      const mod = ev.ctrlKey || ev.metaKey;
      const s = st.s;
      if (mod && ev.key.toLowerCase() === 'z') (ev.preventDefault(), ev.shiftKey ? st.redo() : st.undo());
      else if (mod && ev.key.toLowerCase() === 'y') (ev.preventDefault(), st.redo());
      else if (mod && ev.key.toLowerCase() === 's') (ev.preventDefault(), void saveNow());
      else if (mod && ev.key.toLowerCase() === 'd' && s.sel.length) {
        ev.preventDefault();
        let ids: string[] = [];
        st.commit((d) => {
          const r = duplicateObjects(d, s.scene, s.sel);
          ids = r.ids;
          return r.doc;
        });
        setTimeout(() => st.select(ids));
      } else if (mod && ev.key.toLowerCase() === 'g' && s.sel.length) (ev.preventDefault(), st.commit((d) => (ev.shiftKey ? ungroup(d, s.scene, s.sel) : group(d, s.scene, s.sel))));
      else if (mod && ev.key.toLowerCase() === 'c' && s.sel.length) clip.current = { objects: s.doc.scenes[s.scene]!.objects.filter((o) => s.sel.includes(o.id)) };
      else if (mod && ev.key.toLowerCase() === 'v' && clip.current) {
        const map = new Map<string, string>();
        const copies = clip.current.objects.map((o) => cloneObject(o, map));
        copies.forEach((c) => ((c.x += 20), (c.y += 20)));
        st.commit((d) => mapScene(d, s.scene, (sc) => ({ ...sc, objects: [...sc.objects, ...copies] })), { sel: copies.map((c) => c.id) });
      } else if (mod && ev.key.toLowerCase() === 'a') (ev.preventDefault(), st.select(s.doc.scenes[s.scene]!.objects.map((o) => o.id)));
      else if ((ev.key === 'Delete' || ev.key === 'Backspace') && s.sel.length) (ev.preventDefault(), st.commit((d) => removeObjects(d, s.scene, s.sel), { sel: [] }));
      else if (ev.key === ' ') (ev.preventDefault(), st.play(!s.playing, false));
      else if (ev.key === 'Escape') st.select([]);
      else if (ev.key.startsWith('Arrow') && s.sel.length) {
        ev.preventDefault();
        const n = ev.shiftKey ? 10 : 1;
        const dx = ev.key === 'ArrowLeft' ? -n : ev.key === 'ArrowRight' ? n : 0;
        const dy = ev.key === 'ArrowUp' ? -n : ev.key === 'ArrowDown' ? n : 0;
        const scene = s.doc.scenes[s.scene]!;
        st.commit((d) => mapObjects(d, s.scene, withGroups(scene, s.sel), (o) => (o.locked ? o : setBox(o, { x: o.x + dx, y: o.y + dy }, s.time))));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st, modal, saveNow]);

  const saveLabel = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', error: 'Not saved — retrying on the next change', conflict: 'Changed elsewhere — reload' }[save];
  const total = docDuration(doc);
  // Back: to the page the studio was opened from — else this animation's own topic and tab in the course.
  const back = backHref(data.project.courseId, data.course.layout, { from: params.get('from'), nodeId: data.project.nodeId, element: data.project.element, folderId: data.project.folderId });

  return (
    <EditorCtx.Provider value={editor}>
      <div className="flex h-[var(--app-h,100vh)] min-h-[560px] flex-col bg-shell text-ink">
        {/* ── Top toolbar ── */}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-white px-2">
          <Link href={back} onClick={() => void saveNow()} className="flex h-8 items-center gap-1.5 rounded-7 px-2 text-13 font-medium text-ink-2 hover:bg-shell">
            <Icon name="chevLeft" size={14} /> Back
          </Link>
          <span className="h-5 w-px bg-line" />
          <input aria-label="Animation name" value={title} onChange={(ev) => setTitle(ev.target.value.slice(0, 160))} className="h-8 w-[min(320px,28vw)] truncate rounded-7 border border-transparent px-2 text-14 font-semibold hover:border-control focus:border-accent focus:outline-none" />
          <span className={cx('flex items-center gap-1.5 text-12', save === 'error' || save === 'conflict' ? 'text-danger' : 'text-ink-3')} role="status" aria-live="polite">
            {save === 'saving' ? <Icon name="rotate" size={12} className="animate-spin" /> : save === 'saved' ? <Icon name="check" size={12} /> : <span className="h-1.5 w-1.5 rounded-full bg-warn" />}
            {saveLabel}
          </span>
          {save === 'conflict' && (
            <Button size="sm" onClick={() => window.location.reload()}>
              Reload
            </Button>
          )}
          <div className="ml-2 flex items-center">
            <Button size="icon" variant="ghost" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!st.s.past.length} onClick={st.undo}>
              <Icon d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" size={14} />
            </Button>
            <Button size="icon" variant="ghost" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!st.s.future.length} onClick={st.redo}>
              <Icon d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" size={14} />
            </Button>
          </div>
          <Select aria-label="Aspect ratio" value={doc.aspect} onChange={(ev) => st.commit((d) => changeAspect(d, ev.target.value as Aspect))} className="h-8 w-[92px] px-2 text-12">
            <option value="16:9">16:9</option>
            <option value="4:3">4:3</option>
            <option value="1:1">1:1</option>
            <option value="9:16">9:16</option>
          </Select>
          <span className="num ml-1 hidden text-12 text-ink-4 lg:inline">
            {doc.scenes.length} scenes · {fmtMs(total)}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Status tone={STATUS_LABEL[data.project.status].tone} className="mr-1 hidden text-12 md:inline-flex">
              {STATUS_LABEL[data.project.status].label}
            </Status>
            <Button size="sm" icon="play" onClick={() => (st.play(false), setModal('preview'))}>
              Preview
            </Button>
            <Button size="sm" icon="download" onClick={() => setModal('export')}>
              Export video
            </Button>
            {/* Started from a Notion page (its Animate, or Add a block → Animation): published back onto that page. */}
            {params.get('notion') ? (
              <Button size="sm" variant="primary" icon="upload" disabled={!data.can.publish} onClick={() => setModal('page')}>
                Publish to page
              </Button>
            ) : (
              <Button size="sm" variant="primary" icon="upload" disabled={!data.can.publish} onClick={() => setModal('publish')}>
                Publish to lesson
              </Button>
            )}
          </div>
        </header>
        {data.docIssues.length > 0 && (
          <Notice tone="danger" className="m-2">
            This project has parts that can’t be read ({data.docIssues[0]!.message}). Saving is blocked until they’re fixed — undo recent changes or remove the object named in {data.docIssues[0]!.path}.
          </Notice>
        )}
        <div className="flex min-h-0 flex-1">
          {/* ── Left: library ── */}
          <nav aria-label="Library" className="flex w-12 shrink-0 flex-col items-center gap-0.5 border-r border-hairline bg-white py-2">
            {LIB_TABS.map((t) => (
              <button key={t.id} type="button" aria-label={t.label} title={t.label} aria-pressed={lib === t.id} onClick={() => setLib(t.id)} className={cx('flex h-9 w-9 items-center justify-center rounded-8', lib === t.id ? 'bg-ink text-white' : 'text-ink-3 hover:bg-shell hover:text-ink')}>
                <Icon name={t.icon} size={16} />
              </button>
            ))}
          </nav>
          <aside aria-label={LIB_TABS.find((t) => t.id === lib)?.label} className="flex w-[244px] shrink-0 flex-col border-r border-hairline bg-white">
            <h2 className="shrink-0 border-b border-line px-3 py-2.5 text-13 font-semibold">{LIB_TABS.find((t) => t.id === lib)?.label}</h2>
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">{ready && <Library tab={lib} host={host} caps={caps} />}</div>
          </aside>
          {/* ── Centre: canvas + timeline ── */}
          <main className="flex min-w-0 flex-1 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-1 border-b border-hairline bg-white px-2 text-12">
              <span className="font-medium text-ink-2">
                {si + 1}. {doc.scenes[si]?.name}
              </span>
              <span className="mx-1 text-ink-5">·</span>
              <span className="text-ink-4">{sel.length ? `${sel.length} selected` : 'Click an object to edit it'}</span>
              <div className="ml-auto flex items-center gap-1">
                <Toggle checked={grid} onChange={setGrid} label="Snap to grid" />
                <span className="mr-2 text-ink-3">Grid</span>
                <Toggle checked={guides} onChange={setGuides} label="Alignment guides" />
                <span className="mr-2 text-ink-3">Guides</span>
                <Button size="icon" variant="ghost" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.1, scale / 1.25))}>
                  <Icon name="minus" size={13} />
                </Button>
                <button type="button" onClick={() => setZoom('fit')} title="Fit to screen" className="num w-14 rounded-6 py-1 text-center font-mono text-11 hover:bg-shell">
                  {zoom === 'fit' ? 'Fit' : `${Math.round(scale * 100)}%`}
                </button>
                <Button size="icon" variant="ghost" aria-label="Zoom in" onClick={() => setZoom(Math.min(4, scale * 1.25))}>
                  <Icon name="plus" size={13} />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setZoom(1)}>
                  100%
                </Button>
              </div>
            </div>
            {ready ? (
              <Stage host={host} zoom={zoom} onZoom={(z) => setScale(z)} grid={grid} guidesOn={guides} redrawKey={redraw} />
            ) : (
              <div className="flex flex-1 items-center justify-center text-13 text-ink-3">Loading fonts…</div>
            )}
            <div className="h-[232px] shrink-0">
              <Timeline onPickAnim={(_o, a) => (setPanel('animate'), setFocusAnim(a))} />
            </div>
          </main>
          {/* ── Right: properties ── */}
          <aside aria-label="Properties" className="w-[296px] shrink-0 overflow-y-auto border-l border-hairline bg-white">
            <Properties tab={panel} onTab={setPanel} focusAnim={focusAnim} />
          </aside>
        </div>
      </div>
      {modal === 'preview' && <Preview doc={doc} host={host} assets={assets} onClose={() => setModal(null)} />}
      {modal === 'export' && <ExportDialog data={data} doc={doc} assets={assets} title={title} saveNow={saveNow} onPublish={() => setModal('publish')} onClose={() => (setModal(null), void qc.invalidateQueries({ queryKey: ['studio', 'list', data.project.courseId] }))} />}
      {modal === 'publish' && <PublishDialog data={data} title={title} saveNow={saveNow} onExport={() => setModal('export')} onClose={() => setModal(null)} />}
      {modal === 'page' && <PagePublishDialog data={data} title={title} target={params.get('notion') ?? 'block'} back={back} saveNow={saveNow} onClose={() => setModal(null)} />}
    </EditorCtx.Provider>
  );
}

// ───────────── Preview: the whole project, with sound ─────────────

function Preview({ doc, host, assets, onClose }: { doc: AnimationDoc; host: BrowserHost; assets: Asset[]; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [T, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const total = docDuration(doc);
  const audio = useMemo(() => new AudioSync(assets), [assets]);
  useEffect(() => () => audio.dispose(), [audio]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.width = doc.width;
    c.height = doc.height;
    drawProject(c.getContext('2d') as never, doc, T, host);
  }, [T, doc, host]);
  useEffect(() => {
    if (!playing) {
      audio.stop();
      return;
    }
    let raf = 0;
    let last = performance.now();
    let t = T >= total ? 0 : T;
    const tick = (now: number) => {
      t = Math.min(total, t + (now - last));
      last = now;
      setT(t);
      audio.update(doc, t, true);
      if (t >= total) return setPlaying(false);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => (cancelAnimationFrame(raf), audio.stop());
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open onClose={onClose} title="Preview" description="The whole animation with its narration, exactly as the video will play." width={1040} confirmDiscard={false}>
      <div ref={frame} className="flex flex-col gap-2 bg-black p-0">
        <canvas ref={canvas} className="mx-auto block max-h-[62vh] w-full object-contain" style={{ aspectRatio: `${doc.width} / ${doc.height}` }} />
      </div>
      <div className="flex items-center gap-2">
        <Button size="icon" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)}>
          <Icon name={playing ? 'pause' : 'play'} size={14} />
        </Button>
        <input type="range" aria-label="Position" min={0} max={total} value={T} onChange={(ev) => (setPlaying(false), setT(Number(ev.target.value)))} className="flex-1 accent-[#1D5D52]" />
        <span className="num w-28 text-right font-mono text-12">
          {fmtMs(T)} / {fmtMs(total)}
        </span>
        <Button size="icon" aria-label="Full screen" onClick={() => void frame.current?.requestFullscreen?.()}>
          <Icon name="expand" size={14} />
        </Button>
      </div>
    </Dialog>
  );
}

// ───────────── Export ─────────────

/**
 * Export: on the server (FFmpeg) when it can; when it can't, in this browser (browserExport.ts) — the animation played
 * once and recorded, then downloaded. `doc`, `assets`, `title`: what's in the editor now (saved first all the same).
 */
function ExportDialog({ data, doc, assets, title, saveNow, onPublish, onClose }: { data: ProjectDetail; doc: AnimationDoc; assets: Asset[]; title: string; saveNow: () => Promise<boolean>; onPublish: () => void; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const caps = useCapabilities(data.project.courseId).data;
  const [render, setRender] = useState<Render | null>(data.renders[0] ?? null);
  const [ahead, setAhead] = useState(0);
  const [url, setUrl] = useState<string | null>(data.output?.url ?? null);
  const [busy, setBusy] = useState(false);
  const active = render && (render.status === 'QUEUED' || render.status === 'RUNNING');
  // The server can't (no FFmpeg there): this browser makes it.
  const inBrowser = !!caps && !caps.export.ok;
  const format = useMemo(() => browserFormat(), []);
  const [local, setLocal] = useState<{ state: 'idle' | 'running' | 'done' | 'failed'; progress: number; url?: string; ext?: string; size?: number; error?: string }>({ state: 'idle', progress: 0 });
  const job = useRef<BrowserExport | null>(null);
  // Closing the window stops a recording; a made file's address is let go.
  useEffect(() => () => job.current?.cancel(), []);
  useEffect(() => () => void (local.url && URL.revokeObjectURL(local.url)), [local.url]);
  async function startInBrowser() {
    if (!(await saveNow())) return;
    if (local.url) URL.revokeObjectURL(local.url);
    setLocal({ state: 'running', progress: 0 });
    const run = exportInBrowser(doc, assets, { height: caps?.export.height ?? 720, fps: caps?.export.fps ?? 24, onProgress: (p) => setLocal((x) => (x.state === 'running' ? { ...x, progress: p } : x)) });
    job.current = run;
    try {
      const { blob, ext } = await run.done;
      setLocal({ state: 'done', progress: 1, url: URL.createObjectURL(blob), ext, size: blob.size });
    } catch (err) {
      const message = (err as Error).message;
      setLocal(message === 'Cancelled' ? { state: 'idle', progress: 0 } : { state: 'failed', progress: 0, error: message });
    } finally {
      job.current = null;
    }
  }
  const fileName = `${(title.trim() || 'animation').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${local.ext ?? 'mp4'}`;
  useEffect(() => {
    if (!render || !active) return;
    const t = setInterval(async () => {
      try {
        const r = await api.get<{ render: Render; ahead: number; output: { url: string } | null }>(`/lms/animations/${data.project.id}/renders/${render.id}`);
        setRender(r.render);
        setAhead(r.ahead);
        if (r.output) setUrl(r.output.url);
        // Finished: the project's details (its export, status) are fetched again — the document being edited isn't touched.
        if (['DONE', 'FAILED', 'CANCELLED'].includes(r.render.status)) void qc.invalidateQueries({ queryKey: ['studio', 'project', data.project.id] });
      } catch {
        /* next tick */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [render?.id, active, data.project.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setBusy(true);
    try {
      if (!(await saveNow())) return;
      const r = await api.post<{ render: Render; reused: boolean; ahead?: number }>(`/lms/animations/${data.project.id}/export`);
      setRender(r.render);
      setAhead(r.ahead ?? 0);
      if (r.reused && r.render.status === 'DONE') toast({ message: 'This version is already exported' });
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  const stats = render?.stats as { wallMs?: number; bytes?: number } | null;
  return (
    <Dialog
      open
      onClose={onClose}
      title="Export video"
      description={
        inBrowser
          ? `${format?.ext === 'webm' ? 'WebM' : 'MP4 (H.264 video, AAC audio)'} at ${caps?.export.height ?? 720}p, ${caps?.export.fps ?? 24} fps — made in this browser as the animation plays (${fmtMs(docDuration(doc))}). Keep this tab open until it finishes.`
          : `MP4 (H.264 video, AAC audio) at ${caps ? `${caps.export.height}p, ${caps.export.fps} fps` : '720p'} — made on the server in the background. You can keep editing; a new export is needed to include later changes.`
      }
      width={560}
      confirmDiscard={false}
      footer={
        inBrowser ? (
          <>
            <Button onClick={onClose}>Close</Button>
            {local.state === 'running' && (
              <Button variant="danger" onClick={() => job.current?.cancel()}>
                Cancel export
              </Button>
            )}
            {local.state === 'done' && local.url && (
              <a href={local.url} download={fileName} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
                <Icon name="download" size={14} /> Download {local.ext === 'webm' ? 'WebM' : 'MP4'}
              </a>
            )}
            {local.state !== 'running' && (
              <Button variant={local.state === 'done' ? 'default' : 'primary'} disabled={!format} onClick={() => void startInBrowser()}>
                {local.state === 'done' ? 'Export again' : local.state === 'failed' ? 'Try again' : 'Start export'}
              </Button>
            )}
          </>
        ) : (
        <>
          <Button onClick={onClose}>Close</Button>
          {render?.status === 'DONE' && url && (
            <>
              <a href={`/api/lms/animations/${data.project.id}/download`} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover">
                <Icon name="download" size={14} /> Download MP4
              </a>
              <Button variant="primary" icon="upload" onClick={onPublish}>
                Publish to lesson
              </Button>
            </>
          )}
          {!active && render?.status !== 'DONE' && (
            <Button variant="primary" loading={busy} disabled={caps ? !caps.export.ok : false} onClick={() => void start()}>
              {render?.status === 'FAILED' || render?.status === 'CANCELLED' ? 'Try again' : 'Start export'}
            </Button>
          )}
          {render?.status === 'DONE' && (
            <Button loading={busy} onClick={() => void start()}>
              Export again
            </Button>
          )}
        </>
        )
      }
    >
      {inBrowser ? (
        // Made in this browser: how far it's got, then the video to watch and download.
        <div className="flex flex-col gap-2">
          {!format && <Notice tone="danger">This browser can’t record video — open the studio in Chrome or Edge.</Notice>}
          {format && local.state === 'idle' && <p className="text-13 text-ink-3">Nothing exported yet. Starting saves your latest changes first.</p>}
          {local.state !== 'idle' && (
            <div className="flex flex-col gap-2 rounded-10 border border-card p-3">
              <div className="flex items-center justify-between text-13">
                <span className="font-semibold">{local.state === 'running' ? 'Recording… keep this tab open' : local.state === 'done' ? 'Ready' : 'Failed'}</span>
                {local.state === 'running' && <span className="num text-12 text-ink-3">{Math.round(local.progress * 100)}%</span>}
              </div>
              {local.state !== 'failed' && (
                <div className="h-2 overflow-hidden rounded-full bg-shell" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(local.progress * 100)}>
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(local.progress * 100)}%` }} />
                </div>
              )}
              {local.state === 'failed' && <p className="text-13 text-danger">{local.error}</p>}
              {local.state === 'done' && local.url && (
                <>
                  <video controls src={local.url} className="w-full rounded-8 bg-black" />
                  <p className="num text-12 text-ink-3">
                    {fileName} · {fmtMs(docDuration(doc))} · {Math.round(((local.size ?? 0) / 1048576) * 10) / 10} MB
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
      {!render && <p className="text-13 text-ink-3">Nothing exported yet. Starting saves your latest changes first.</p>}
      {render && (
        <div className="flex flex-col gap-2 rounded-10 border border-card p-3">
          <div className="flex items-center justify-between text-13">
            <span className="font-semibold">
              {render.status === 'QUEUED' ? (ahead ? `Waiting — ${ahead} export${ahead === 1 ? '' : 's'} ahead` : 'Waiting to start') : render.status === 'RUNNING' ? 'Rendering…' : render.status === 'DONE' ? 'Ready' : render.status === 'FAILED' ? 'Failed' : 'Cancelled'}
            </span>
            <span className="num text-12 text-ink-3">Version {render.revision}</span>
          </div>
          {(active || render.status === 'DONE') && (
            <div className="h-2 overflow-hidden rounded-full bg-shell" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(render.progress * 100)}>
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round((render.status === 'DONE' ? 1 : render.progress) * 100)}%` }} />
            </div>
          )}
          {render.status === 'FAILED' && <p className="text-13 text-danger">{render.error}</p>}
          {render.status === 'DONE' && (
            <>
              {url && <video controls src={url} className="w-full rounded-8 bg-black" />}
              <p className="num text-12 text-ink-3">
                {render.width}×{render.height} · {render.fps} fps · {fmtMs(render.durationMs ?? 0)} · {Math.round(((render.outputSize ?? stats?.bytes ?? 0) / 1048576) * 10) / 10} MB{stats?.wallMs ? ` · rendered in ${Math.round(stats.wallMs / 100) / 10} s` : ''}
              </p>
              {render.revision < data.project.revision && <Notice tone="info">You’ve edited since this export. Export again to include those changes.</Notice>}
            </>
          )}
          {active && (
            <Button size="sm" variant="danger" onClick={async () => (await api.post(`/lms/animations/${data.project.id}/renders/${render.id}/cancel`), setRender({ ...render, cancelRequested: true }))} disabled={render.cancelRequested}>
              {render.cancelRequested ? 'Cancelling…' : 'Cancel export'}
            </Button>
          )}
        </div>
      )}
        </>
      )}
    </Dialog>
  );
}

// ───────────── Publish to a Notion page ─────────────

/**
 * Publish to page — for an animation started from a Notion page: it goes on that page, under the part it was made for
 * ("View animation", a click opens it large) or as a block of its own the teacher moves up and down. Students play the
 * copy published now; publishing again updates it.
 */
function PagePublishDialog({ data, title, target, back, saveNow, onClose }: { data: ProjectDetail; title: string; target: string; back: string; saveNow: () => Promise<boolean>; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState(title);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // "part:intro" — under that part; "block" / "block:after:intro" — a block of its own (after that part).
  const part = target.startsWith('part:') ? target.slice(5) : null;
  const after = target.startsWith('block:after:') ? target.slice(12) : null;
  const tab = data.project.element ?? '';
  const partTitle = part ? (formatOf(tab).sections.find((x) => x.key === part)?.title ?? part) : '';
  const topic = data.outline.find((n) => n.id === data.project.nodeId)?.title ?? 'the course';
  async function go() {
    setBusy(true);
    try {
      await saveNow();
      await api.post(`/lms/animations/${data.project.id}/publish-page`, { title: name, part, after });
      setDone(true);
      void qc.invalidateQueries({ queryKey: ['lms', 'tabPages', data.project.courseId] });
      void qc.invalidateQueries({ queryKey: ['studio', 'project', data.project.id] });
      toast({ message: 'Published to the page' });
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={520}
      title="Publish to page"
      description={part ? `It goes under “${partTitle}” on ${topic} › ${tab}, as View animation — a click opens it large.` : `It goes on ${topic} › ${tab} as a block of its own — move it up or down like any part.`}
      footer={
        done ? (
          <>
            <Button onClick={onClose}>Keep editing</Button>
            <Link href={back} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
              Back to the page
            </Link>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!name.trim() || !tab} onClick={() => void go()}>
              Publish
            </Button>
          </>
        )
      }
    >
      {done ? (
        <Notice tone="ok">“{name}” is on the page. Edits you make now reach students when you publish again.</Notice>
      ) : (
        <label className="text-13 font-medium">
          Title
          <Input value={name} onChange={(ev) => setName(ev.target.value)} className="mt-1" />
        </label>
      )}
    </Dialog>
  );
}

// ───────────── Publish to a lesson ─────────────

function PublishDialog({ data, title, saveNow, onExport, onClose }: { data: ProjectDetail; title: string; saveNow: () => Promise<boolean>; onExport: () => void; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const c = data.course;
  const elements = c.layout === 'TABS' ? (c.tabs.length ? c.tabs : ['Learn', 'Why', 'Deep', 'Visual', 'Try', 'Challenge', 'Project', 'Recall']) : (c.pedagogy?.iDo ?? []);
  const [nodeId, setNode] = useState(data.project.nodeId ?? '');
  const [element, setElement] = useState(data.project.element ?? (c.layout === 'TABS' ? 'Visual' : (elements.find((x) => /video/i.test(x)) ?? '')));
  const [folderId, setFolder] = useState(data.project.folderId ?? '');
  const [name, setName] = useState(title);
  const [description, setDescription] = useState('');
  const [visible, setVisible] = useState(true);
  const [studentView, setStudentView] = useState<'STEPS' | 'VIDEO'>('STEPS');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const folders = data.folders.filter((f) => (f.nodeId ?? '') === nodeId && (f.element ?? '') === element);
  const depth = (id: string | null): number => (id ? 1 + depth(data.outline.find((n) => n.id === id)?.parentId ?? null) : 0);
  const ordered: typeof data.outline = [];
  const walk = (parent: string | null) => data.outline.filter((n) => n.parentId === parent).sort((a, b) => a.sortOrder - b.sortOrder).forEach((n) => (ordered.push(n), walk(n.id)));
  walk(null);
  const stale = data.output && data.output.revision !== null && data.output.revision < data.project.revision;
  async function go() {
    setBusy(true);
    try {
      await saveNow();
      const r = await api.post<{ resourceId: string; updated: boolean }>(`/lms/animations/${data.project.id}/publish`, { title: name, description: description || null, nodeId: nodeId || null, element: element || null, folderId: folderId || null, visible, studentView });
      setDone(r.resourceId);
      void qc.invalidateQueries({ queryKey: ['lms', 'resources', c.id] });
      void qc.invalidateQueries({ queryKey: ['studio', 'project', data.project.id] });
      toast({ message: r.updated ? 'The lesson video is updated — students’ progress is kept' : 'Published to the lesson' });
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={560} title={data.project.resourceId ? 'Update the lesson video' : 'Publish to lesson'} description={`It becomes a video resource in ${c.code}, played in the course's own viewer with its progress tracking, seen by the course's students (its batch and section).`}
      footer={done ? (
        <>
          <Button onClick={onClose}>Keep editing</Button>
          <Link href={courseHref(c.id, c.layout)} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">Open the course</Link>
        </>
      ) : (
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void go()}>
            {data.project.resourceId ? 'Update video' : 'Publish'}
          </Button>
        </>
      )}
    >
      {/* No export needed: without a video file students play the animation itself (the step-through player). */}
      {!data.output && !done && <Notice tone="info">Students play the animation itself in the lesson — Next, Back and Play all. No video file needed.</Notice>}
      {stale && <Notice tone="info" action={<Button size="sm" onClick={onExport}>Export again</Button>}>The exported video is older than your latest edits.</Notice>}
      {c.layout !== 'TABS' && !c.video && <Notice tone="warn">This course doesn’t take videos yet — turn on Video in its Resource types (course details) first.</Notice>}
      {done ? (
        <Notice tone="ok">“{name}” is in the course{visible ? ' and students can watch it' : ', hidden from students until you show it'}.</Notice>
      ) : (
        <>
          <label className="text-13 font-medium">
            Title
            <Input value={name} onChange={(ev) => setName(ev.target.value)} className="mt-1" />
          </label>
          <label className="text-13 font-medium">
            Description <span className="font-normal text-ink-3">· optional</span>
            <Textarea rows={2} value={description} onChange={(ev) => setDescription(ev.target.value)} className="mt-1" />
          </label>
          <label className="text-13 font-medium">
            Lesson ({c.levelNames.join(' / ')})
            <Select value={nodeId} onChange={(ev) => (setNode(ev.target.value), setFolder(''))} className="mt-1">
              <option value="">The whole course</option>
              {ordered.map((n) => (
                <option key={n.id} value={n.id}>
                  {'  '.repeat(Math.max(0, depth(n.parentId)))}
                  {n.title}
                </option>
              ))}
            </Select>
          </label>
          <label className="text-13 font-medium">
            {c.layout === 'TABS' ? 'Tab' : 'Teaching element'}
            <Select value={element} onChange={(ev) => (setElement(ev.target.value), setFolder(''))} className="mt-1">
              <option value="">None in particular</option>
              {elements.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </Select>
          </label>
          {folders.length > 0 && (
            <label className="text-13 font-medium">
              Folder
              <Select value={folderId} onChange={(ev) => setFolder(ev.target.value)} className="mt-1">
                <option value="">Not in a folder</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </Select>
            </label>
          )}
          {/* Full video needs an exported video; without one it's step by step (Play all runs it through). */}
          {data.output && (
          <div role="radiogroup" aria-label="How students see it" className="grid grid-cols-2 gap-2">
            {([
              ['STEPS', 'Step by step', 'Students click Next to play one step at a time (the video is one click away).'],
              ['VIDEO', 'Full video', 'Students watch it as a normal video.'],
            ] as const).map(([id, name, hint]) => (
              <button key={id} type="button" role="radio" aria-checked={studentView === id} onClick={() => setStudentView(id)} className={cx('rounded-10 border p-2.5 text-left', studentView === id ? 'border-accent bg-accent-sel' : 'border-card hover:border-ink')}>
                <span className="block text-13 font-semibold">{name}</span>
                <span className="block text-12 text-ink-3">{hint}</span>
              </button>
            ))}
          </div>
          )}
          <div className="flex items-center gap-2 text-13">
            <Toggle checked={visible} onChange={setVisible} label="Students see it" /> Students see it now
          </div>
        </>
      )}
    </Dialog>
  );
}
