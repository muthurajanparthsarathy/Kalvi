'use client';

/** The left sidebar: what can be added to a scene, and the scenes themselves. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { anim, drawScene, generate, ICONS, listTemplates, makeObject, NeedsOutline, OBJECT_DEFAULTS, uid, type Anim, type ObjectType, type PresetId, type Scene, type SceneObject } from '@motion/index';
import { Button, Select, Textarea, Input, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { fmtMs, type Asset, type Capabilities } from '@/lib/studio';
import type { BrowserHost } from './host';
import { addScene, duplicateScene, mapObjects, mapScene, moveScene } from './ops';
import { AiPanel } from './AiPanel';
import { useEditor } from './store';

export type LibTab = 'ai' | 'scenes' | 'templates' | 'text' | 'shapes' | 'icons' | 'images' | 'diagrams' | 'connectors' | 'presets' | 'audio' | 'uploads';
export const LIB_TABS: Array<{ id: LibTab; label: string; icon: IconName }> = [
  { id: 'ai', label: 'Generate with AI', icon: 'brain' },
  { id: 'scenes', label: 'Scenes', icon: 'layers' },
  { id: 'templates', label: 'Educational templates', icon: 'cap' },
  { id: 'text', label: 'Text', icon: 'edit' },
  { id: 'shapes', label: 'Shapes', icon: 'columns' },
  { id: 'icons', label: 'Icons', icon: 'help' },
  { id: 'images', label: 'Images', icon: 'image' },
  { id: 'diagrams', label: 'Diagrams', icon: 'code' },
  { id: 'connectors', label: 'Arrows and connectors', icon: 'chevRight' },
  { id: 'presets', label: 'Animation presets', icon: 'play' },
  { id: 'audio', label: 'Audio', icon: 'volume' },
  { id: 'uploads', label: 'Uploaded assets', icon: 'upload' },
];

function useInsert() {
  const e = useEditor();
  return (type: ObjectType, over: Partial<SceneObject> = {}) => {
    const d = OBJECT_DEFAULTS[type];
    const { doc, scene } = e.s;
    const w = over.w ?? d.w;
    const h = over.h ?? d.h;
    const o = makeObject(type, { x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h }, { start: 0, ...over });
    e.commit((x) => mapScene(x, scene, (s) => ({ ...s, objects: [...s.objects, o] })), { sel: [o.id] });
    return o;
  };
}

function Tile({ label, onClick, children, hint }: { label: string; onClick: () => void; children?: ReactNode; hint?: string }) {
  return (
    <button type="button" onClick={onClick} title={hint ?? label} className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-8 border border-card bg-white p-2 text-center text-11 font-medium text-ink-2 hover:border-ink hover:bg-subtle focus-visible:shadow-focus">
      {children}
      <span className="line-clamp-2">{label}</span>
    </button>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-1.5">{children}</div>;
const Head = ({ children }: { children: ReactNode }) => <h3 className="mb-1.5 mt-3 text-11 font-semibold uppercase tracking-[.05em] text-ink-4 first:mt-0">{children}</h3>;

export function Library({ tab, host, caps }: { tab: LibTab; host: BrowserHost; caps: Capabilities | undefined }) {
  const insert = useInsert();
  switch (tab) {
    case 'ai':
      return <AiPanel caps={caps} />;
    case 'scenes':
      return <ScenesPanel host={host} />;
    case 'templates':
      return <TemplatesPanel />;
    case 'text':
      return (
        <div className="flex flex-col gap-1.5">
          {[
            { label: 'Title', text: 'Lesson title', fontSize: 52, fontWeight: 700 as const, w: 760, h: 80 },
            { label: 'Heading', text: 'Heading', fontSize: 36, fontWeight: 700 as const, w: 600, h: 56 },
            { label: 'Body text', text: 'Explain one idea in a sentence or two.', fontSize: 24, fontWeight: 500 as const, w: 560, h: 90 },
            { label: 'Caption', text: 'A short caption', fontSize: 18, fontWeight: 500 as const, w: 400, h: 34 },
            { label: 'Code text', text: 'x = 5', fontSize: 26, fontWeight: 500 as const, w: 300, h: 44, mono: true },
          ].map((t) => (
            <button key={t.label} type="button" onClick={() => insert('text', { w: t.w, h: t.h, name: t.label, props: { text: t.text }, style: { fontSize: t.fontSize, fontWeight: t.fontWeight, ...(t.mono ? { fontFamily: 'mono' as const } : {}) } })} className="rounded-8 border border-card bg-white px-3 py-2 text-left hover:border-ink">
              <span className={cx('block truncate text-ink', t.mono && 'font-mono')} style={{ fontSize: Math.min(22, t.fontSize / 2), fontWeight: t.fontWeight }}>
                {t.label}
              </span>
            </button>
          ))}
          <Head>Notes</Head>
          <Grid>
            <Tile label="Callout" onClick={() => insert('callout')}>
              <Icon name="info" size={18} />
            </Tile>
          </Grid>
        </div>
      );
    case 'shapes':
      return (
        <Grid>
          {(['rect', 'ellipse', 'triangle', 'diamond', 'line'] as ObjectType[]).map((t) => (
            <Tile key={t} label={OBJECT_DEFAULTS[t].label} onClick={() => insert(t)}>
              <ShapeGlyph type={t} />
            </Tile>
          ))}
        </Grid>
      );
    case 'icons':
      return (
        <div className="grid grid-cols-4 gap-1.5">
          {Object.entries(ICONS).map(([id, ic]) => (
            <button key={id} type="button" title={ic.label} aria-label={ic.label} onClick={() => insert('icon', { name: ic.label, props: { icon: id } })} className="flex aspect-square items-center justify-center rounded-8 border border-card bg-white text-accent hover:border-ink">
              <Icon d={ic.d} size={20} />
            </button>
          ))}
        </div>
      );
    case 'images':
      return <ImagesPanel />;
    case 'diagrams':
      return (
        <>
          <Head>Programming</Head>
          <Grid>
            {(['variable', 'memory', 'array', 'linkedlist', 'stack', 'queue', 'code', 'tree'] as ObjectType[]).map((t) => (
              <Tile key={t} label={OBJECT_DEFAULTS[t].label} onClick={() => insert(t)}>
                <Icon name={t === 'code' ? 'code' : t === 'tree' ? 'layers' : 'columns'} size={18} />
              </Tile>
            ))}
          </Grid>
          <Head>Flowchart</Head>
          <Grid>
            {(['process', 'decision', 'terminator', 'io', 'data'] as const).map((shape) => (
              <Tile key={shape} label={shape === 'io' ? 'Input / output' : shape === 'decision' ? 'Decision' : shape === 'terminator' ? 'Start / end' : shape === 'data' ? 'Data store' : 'Process'} onClick={() => insert('flow', { props: { shape, text: shape === 'decision' ? 'x > 5 ?' : shape === 'terminator' ? 'Start' : shape === 'io' ? 'Read x' : 'Process' }, ...(shape === 'decision' ? { w: 220, h: 120 } : {}) })}>
                <Icon d={shape === 'decision' ? 'M12 3l9 9-9 9-9-9z' : shape === 'terminator' ? 'M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7z' : shape === 'io' ? 'M6 6h15l-3 12H3z' : 'M4 6h16v12H4z'} size={18} />
              </Tile>
            ))}
          </Grid>
          <Head>Data</Head>
          <Grid>
            {(['table', 'chart', 'timeline', 'steps'] as ObjectType[]).map((t) => (
              <Tile key={t} label={OBJECT_DEFAULTS[t].label} onClick={() => insert(t)}>
                <Icon name={t === 'chart' ? 'chart' : t === 'timeline' ? 'clock' : t === 'steps' ? 'clipboard' : 'columns'} size={18} />
              </Tile>
            ))}
          </Grid>
        </>
      );
    case 'connectors':
      return <ConnectorsPanel />;
    case 'presets':
      return <PresetsPanel />;
    case 'audio':
      return <AudioPanel caps={caps} />;
    case 'uploads':
      return <UploadsPanel />;
  }
}

function ShapeGlyph({ type }: { type: ObjectType }) {
  const d = type === 'rect' ? 'M4 6h16v12H4z' : type === 'ellipse' ? 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z' : type === 'triangle' ? 'M12 4l9 16H3z' : type === 'diamond' ? 'M12 3l9 9-9 9-9-9z' : 'M4 12h16';
  return <Icon d={d} size={20} />;
}

// ───────────── Scenes ─────────────

function Thumb({ scene, host }: { scene: Scene; host: BrowserHost }) {
  const e = useEditor();
  const ref = useRef<HTMLCanvasElement>(null);
  const { doc } = e.s;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const w = 112;
    const k = w / doc.width;
    c.width = w * 2;
    c.height = Math.round(doc.height * k) * 2;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(k * 2, 0, 0, k * 2, 0, 0);
    // Late in the scene, when most of it is on screen.
    drawScene(ctx as never, doc, scene, Math.round(scene.duration * 0.85), host);
  }, [scene, doc, host]);
  return <canvas ref={ref} aria-hidden="true" className="w-[112px] shrink-0 rounded-4 border border-card" style={{ aspectRatio: `${doc.width} / ${doc.height}` }} />;
}

function ScenesPanel({ host }: { host: BrowserHost }) {
  const e = useEditor();
  const confirm = useConfirm();
  const { doc, scene: cur } = e.s;
  return (
    <div className="flex flex-col gap-1.5">
      {doc.scenes.map((s, i) => (
        <div key={s.id} className={cx('group flex items-center gap-2 rounded-8 border p-1.5', i === cur ? 'border-accent bg-accent-row' : 'border-transparent hover:bg-hover')}>
          <button type="button" onClick={() => e.setScene(i)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-current={i === cur ? 'true' : undefined}>
            <Thumb scene={s} host={host} />
            <span className="min-w-0">
              <span className="block truncate text-12 font-semibold text-ink">
                {i + 1}. {s.name}
              </span>
              <span className="num block text-11 text-ink-4">{fmtMs(s.duration)}</span>
            </span>
          </button>
          <span className="flex flex-col opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <button type="button" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => e.commit((d) => moveScene(d, i, i - 1), { scene: i - 1 })} className="rounded-4 p-0.5 text-ink-3 hover:bg-shell disabled:opacity-30">
              <Icon name="chevUp" size={12} />
            </button>
            <button type="button" aria-label={`Move ${s.name} down`} disabled={i === doc.scenes.length - 1} onClick={() => e.commit((d) => moveScene(d, i, i + 1), { scene: i + 1 })} className="rounded-4 p-0.5 text-ink-3 hover:bg-shell disabled:opacity-30">
              <Icon name="chevDown" size={12} />
            </button>
          </span>
        </div>
      ))}
      <div className="mt-1 grid grid-cols-3 gap-1">
        <Button size="sm" icon="plus" onClick={() => e.commit((d) => addScene(d, cur).doc, { scene: cur + 1, sel: [] })}>
          New
        </Button>
        <Button size="sm" icon="layers" onClick={() => e.commit((d) => duplicateScene(d, cur), { scene: cur + 1, sel: [] })}>
          Copy
        </Button>
        <Button
          size="sm"
          variant="danger"
          icon="trash"
          disabled={doc.scenes.length < 2}
          onClick={async () => (await confirm({ title: `Remove “${doc.scenes[cur]!.name}”?`, body: 'Its objects and narration go with it. You can undo this.', action: 'Remove' })) && e.commit((d) => ({ ...d, scenes: d.scenes.filter((_, k) => k !== cur) }), { scene: Math.max(0, cur - 1), sel: [] })}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

// ───────────── Templates (the same registry as the generator) ─────────────

function TemplatesPanel() {
  const e = useEditor();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const all = listTemplates();
  const t = all.find((x) => x.id === open);
  function insertTemplate() {
    if (!t) return;
    try {
      const r = generate({ title: title || t.name, topic: title || t.name, template: t.id, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v.trim())), level: 'BEGINNER', codeLanguage: 'python', durationSec: 60, aspect: e.s.doc.aspect, theme: e.s.doc.theme });
      const at = e.s.scene;
      e.commit((d) => ({ ...d, scenes: [...d.scenes.slice(0, at + 1), ...r.doc.scenes, ...d.scenes.slice(at + 1)] }), { scene: at + 1, sel: [] });
      toast({ message: `Added ${r.doc.scenes.length} scenes from “${t.name}” — every object in them can be edited` });
      for (const n of r.notes) toast({ message: n });
      setOpen(null);
    } catch (err) {
      toast({ message: err instanceof NeedsOutline ? err.message : (err as Error).message, tone: 'error' });
    }
  }
  if (t)
    return (
      <div className="flex flex-col gap-2">
        <button type="button" onClick={() => setOpen(null)} className="flex items-center gap-1 text-12 text-ink-3 hover:text-ink">
          <Icon name="chevLeft" size={12} /> All templates
        </button>
        <h3 className="text-13 font-semibold">{t.name}</h3>
        <p className="text-12 text-ink-3">{t.description}</p>
        <label className="text-12 font-medium">
          Title
          <Input value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder={t.name} className="mt-1 h-8" />
        </label>
        {t.fields.map((f) => (
          <label key={f.key} className="text-12 font-medium">
            {f.label}
            {f.kind === 'list' || f.kind === 'code' ? (
              <Textarea rows={4} value={fields[f.key] ?? ''} onChange={(ev) => setFields({ ...fields, [f.key]: ev.target.value })} placeholder={f.hint} className={cx('mt-1 text-12', f.kind === 'code' && 'font-mono')} />
            ) : (
              <Input value={fields[f.key] ?? ''} onChange={(ev) => setFields({ ...fields, [f.key]: ev.target.value })} placeholder={f.hint} className="mt-1 h-8" />
            )}
          </label>
        ))}
        <Button variant="primary" icon="plus" onClick={insertTemplate}>
          Insert scenes
        </Button>
      </div>
    );
  return (
    <>
      {(['programming', 'general'] as const).map((cat) => (
        <div key={cat}>
          <Head>{cat === 'programming' ? 'Programming' : 'General education'}</Head>
          <div className="flex flex-col gap-1">
            {all
              .filter((x) => x.category === cat)
              .map((x) => (
                <button key={x.id} type="button" onClick={() => (setOpen(x.id), setTitle(''), setFields({}))} className="rounded-7 px-2 py-1.5 text-left hover:bg-hover">
                  <span className="block text-12 font-semibold text-ink">{x.name}</span>
                  <span className="line-clamp-2 block text-11 text-ink-3">{x.description}</span>
                </button>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}

// ───────────── Images and uploads ─────────────

export function useUpload() {
  const e = useEditor();
  const toast = useToast();
  return async (file: Blob, name: string, source: 'UPLOAD' | 'RECORDING' = 'UPLOAD') => {
    const form = new FormData();
    form.append('file', file, name);
    form.append('source', source);
    try {
      const a = await api.upload<Asset>(`/lms/animations/${e.projectId}/assets`, form);
      e.setAssets((x) => [...x, a]);
      return a;
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
      return null;
    }
  };
}

function ImagesPanel() {
  const e = useEditor();
  const insert = useInsert();
  const upload = useUpload();
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const images = e.assets.filter((a) => a.kind === 'IMAGE');
  const place = (a: Asset) => {
    const max = 480;
    const r = a.width && a.height ? Math.min(max / a.width, max / a.height, 1) : 1;
    insert('image', { name: a.fileName, w: Math.round((a.width ?? 320) * r), h: Math.round((a.height ?? 220) * r), props: { assetId: a.id, fit: 'contain' } });
  };
  return (
    <div className="flex flex-col gap-2">
      <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (ev) => {
        const f = ev.target.files?.[0];
        ev.target.value = '';
        if (!f) return;
        setBusy(true);
        const a = await upload(f, f.name);
        setBusy(false);
        if (a) place(a);
      }} />
      <Button icon="upload" loading={busy} onClick={() => pick.current?.click()}>
        Upload picture
      </Button>
      <p className="text-11 text-ink-4">PNG, JPG or WebP. It stays with this project.</p>
      <div className="grid grid-cols-2 gap-1.5">
        {images.map((a) => (
          <button key={a.id} type="button" onClick={() => place(a)} title={a.fileName} className="overflow-hidden rounded-8 border border-card bg-white hover:border-ink">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.url} alt={a.fileName} className="aspect-video w-full object-contain" />
          </button>
        ))}
      </div>
    </div>
  );
}

function UploadsPanel() {
  const e = useEditor();
  const toast = useToast();
  const confirm = useConfirm();
  const remove = async (a: Asset) => {
    if (!(await confirm({ title: `Remove “${a.fileName}”?`, body: 'Only if no scene uses it — save first if you just took it out.', action: 'Remove' }))) return;
    try {
      await api.del(`/lms/animations/${e.projectId}/assets/${a.id}`);
      e.setAssets((x) => x.filter((y) => y.id !== a.id));
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    }
  };
  if (!e.assets.length) return <p className="text-12 text-ink-3">Pictures and audio you add to this project appear here.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {e.assets.map((a) => (
        <li key={a.id} className="flex items-center gap-2 rounded-7 px-1.5 py-1 hover:bg-hover">
          <Icon name={a.kind === 'IMAGE' ? 'image' : 'volume'} size={14} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-12 text-ink">{a.fileName}</span>
            <span className="block text-11 text-ink-4">
              {a.source === 'RECORDING' ? 'Recorded' : a.source === 'TTS' ? 'Text to speech' : 'Uploaded'} · {Math.ceil(a.size / 1024)} KB{a.durationMs ? ` · ${fmtMs(a.durationMs)}` : ''}
            </span>
          </span>
          <button type="button" aria-label={`Remove ${a.fileName}`} onClick={() => void remove(a)} className="rounded-5 p-1 text-ink-4 hover:bg-shell hover:text-danger">
            <Icon name="trash" size={13} />
          </button>
        </li>
      ))}
    </ul>
  );
}

// ───────────── Connectors ─────────────

function ConnectorsPanel() {
  const e = useEditor();
  const insert = useInsert();
  const { sel, doc, scene } = e.s;
  const two = sel.filter((id) => doc.scenes[scene]!.objects.find((o) => o.id === id)?.type !== 'connector');
  return (
    <div className="flex flex-col gap-2">
      <Grid>
        <Tile label="Arrow" onClick={() => insert('arrow')}>
          <Icon name="arrowRight" d="M5 12h14M13 6l6 6-6 6" size={18} />
        </Tile>
        <Tile label="Two-way arrow" onClick={() => insert('arrow', { name: 'Two-way arrow', props: { headStart: true, headEnd: true } })}>
          <Icon d="M5 12h14M9 8l-4 4 4 4M15 8l4 4-4 4" size={18} />
        </Tile>
        <Tile label="Line" onClick={() => insert('line')}>
          <Icon d="M4 12h16" size={18} />
        </Tile>
        <Tile label="Dashed arrow" onClick={() => insert('arrow', { name: 'Dashed arrow', style: { dash: true, strokeWidth: 3 } })}>
          <Icon d="M4 12h3M10 12h3M16 12h4M15 8l4 4-4 4" size={18} />
        </Tile>
      </Grid>
      <Head>Connect objects</Head>
      <p className="text-12 text-ink-3">A connector follows the two objects it joins, wherever they move. Pick two objects (Shift-click), then:</p>
      <Button
        icon="chevRight"
        disabled={two.length !== 2}
        onClick={() => {
          const c = makeObject('connector', { x: 0, y: 0, w: 10, h: 10 }, { name: 'Connector', props: { from: two[0], to: two[1], headEnd: true }, anims: [anim('draw', e.s.time, 700)] });
          e.commit((d) => mapScene(d, scene, (s) => ({ ...s, objects: [...s.objects, c] })), { sel: [c.id] });
        }}
      >
        Connect the two selected
      </Button>
    </div>
  );
}

// ───────────── Animation presets ─────────────

export const PRESETS: Array<{ id: PresetId; label: string; group: 'Enter' | 'Exit' | 'Emphasis' | 'Motion'; make: (at: number, o?: SceneObject) => Anim }> = [
  { id: 'fadeIn', label: 'Fade in', group: 'Enter', make: (at) => anim('fadeIn', at, 500) },
  { id: 'slideIn', label: 'Slide in', group: 'Enter', make: (at) => anim('slideIn', at, 600, { direction: 'left', distance: 200 }) },
  { id: 'zoomIn', label: 'Zoom in', group: 'Enter', make: (at) => anim('zoomIn', at, 500, { factor: 0.2 }, 'backOut') },
  { id: 'bounce', label: 'Bounce in', group: 'Enter', make: (at) => anim('bounce', at, 1000, { distance: 140 }, 'linear') },
  { id: 'typewriter', label: 'Typewriter', group: 'Enter', make: (at) => anim('typewriter', at, 1500, undefined, 'linear') },
  { id: 'reveal', label: 'Reveal (wipe)', group: 'Enter', make: (at) => anim('reveal', at, 700, { direction: 'right' }, 'easeInOut') },
  { id: 'draw', label: 'Draw (lines, arrows)', group: 'Enter', make: (at) => anim('draw', at, 800, undefined, 'easeInOut') },
  { id: 'stagger', label: 'Staggered parts', group: 'Enter', make: (at) => anim('stagger', at, 1500, { step: 250 }) },
  { id: 'fadeOut', label: 'Fade out', group: 'Exit', make: (at) => anim('fadeOut', at, 500) },
  { id: 'slideOut', label: 'Slide out', group: 'Exit', make: (at) => anim('slideOut', at, 600, { direction: 'right', distance: 200 }, 'easeIn') },
  { id: 'zoomOut', label: 'Zoom out', group: 'Exit', make: (at) => anim('zoomOut', at, 500, { factor: 0.2 }, 'easeIn') },
  { id: 'highlight', label: 'Highlight', group: 'Emphasis', make: (at) => anim('highlight', at, 1500, undefined, 'linear') },
  { id: 'pulse', label: 'Pulse', group: 'Emphasis', make: (at) => anim('pulse', at, 700, { factor: 1.12 }, 'linear') },
  { id: 'scale', label: 'Scale', group: 'Emphasis', make: (at) => anim('scale', at, 600, { factor: 1.25 }) },
  { id: 'rotate', label: 'Rotate', group: 'Emphasis', make: (at) => anim('rotate', at, 800, { degrees: 360 }, 'easeInOut') },
  { id: 'movePath', label: 'Move along path', group: 'Motion', make: (at) => anim('movePath', at, 1500, { points: [{ x: 160, y: -80 }, { x: 320, y: 0 }] }, 'easeInOut') },
  { id: 'transform', label: 'Transform to…', group: 'Motion', make: (at, o) => anim('transform', at, 800, { to: { x: (o?.x ?? 0) + 200, w: o?.w, h: o?.h } }, 'easeInOut') },
];

function PresetsPanel() {
  const e = useEditor();
  const { sel, scene, time } = e.s;
  const apply = (p: (typeof PRESETS)[number]) => e.commit((d) => mapObjects(d, scene, sel, (o) => ({ ...o, anims: [...o.anims, p.make(time, o)] })));
  return (
    <div className="flex flex-col gap-1">
      {!sel.length && <p className="mb-1 text-12 text-ink-3">Pick an object on the canvas first. A preset starts at the playhead ({fmtMs(time)}).</p>}
      {(['Enter', 'Exit', 'Emphasis', 'Motion'] as const).map((g) => (
        <div key={g}>
          <Head>{g}</Head>
          <Grid>
            {PRESETS.filter((p) => p.group === g).map((p) => (
              <Tile key={p.id} label={p.label} onClick={() => sel.length && apply(p)}>
                <Icon name="play" size={14} />
              </Tile>
            ))}
          </Grid>
        </div>
      ))}
      <Head>Several objects</Head>
      <Button
        size="sm"
        disabled={sel.length < 2}
        onClick={() => {
          const order = e.s.doc.scenes[scene]!.objects.filter((o) => sel.includes(o.id)).map((o) => o.id);
          e.commit((d) => mapObjects(d, scene, sel, (o) => ({ ...o, anims: [...o.anims, anim('fadeIn', time + order.indexOf(o.id) * 300, 500)] })));
        }}
      >
        Stagger the selected (fade in, 0.3 s apart)
      </Button>
    </div>
  );
}

// ───────────── Audio: record, upload, text-to-speech ─────────────

function AudioPanel({ caps }: { caps: Capabilities | undefined }) {
  const e = useEditor();
  const toast = useToast();
  const upload = useUpload();
  const pick = useRef<HTMLInputElement>(null);
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState('');
  const [text, setText] = useState('');
  const { doc, scene, time } = e.s;
  const voices = caps?.tts.flatMap((p) => p.voices.map((v) => ({ ...v, provider: p.provider }))) ?? [];
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setElapsed(Date.now() - rec.started), 200);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => setText(doc.scenes[scene]?.notes ?? ''), [scene, doc.scenes]);

  const attach = (a: Asset, where: 'scene' | 'music') => {
    const clip = { id: uid('c'), assetId: a.id, start: where === 'scene' ? Math.round(time) : 0, trim: 0, duration: a.durationMs ?? 5000, volume: where === 'music' ? 0.35 : 1, label: a.fileName.slice(0, 60) };
    if (where === 'music') e.commit((d) => ({ ...d, music: [...d.music, clip] }));
    else e.commit((d) => mapScene(d, scene, (s) => ({ ...s, narration: [...s.narration, clip] })));
    toast({ message: where === 'music' ? 'Added as background music for the whole video' : `Attached to “${doc.scenes[scene]!.name}” at ${fmtMs(time)}` });
  };

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: r.mimeType });
        setBusy(true);
        const a = await upload(blob, `narration-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.${r.mimeType.includes('mp4') ? 'm4a' : 'webm'}`, 'RECORDING');
        setBusy(false);
        if (a) attach(a, 'scene');
      };
      r.start(250);
      setRec({ r, started: Date.now() });
    } catch {
      toast({ message: 'The microphone could not be opened — allow it in your browser’s site settings', tone: 'error' });
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Head>Narration for “{doc.scenes[scene]?.name}”</Head>
      {rec ? (
        <Button variant="danger" icon="pause" onClick={() => (rec.r.stop(), setRec(null))}>
          Stop recording · {fmtMs(elapsed)}
        </Button>
      ) : (
        <Button variant="primary" icon="volume" loading={busy} onClick={() => void start()}>
          Record with microphone
        </Button>
      )}
      <input ref={pick} type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm" hidden onChange={async (ev) => {
        const f = ev.target.files?.[0];
        ev.target.value = '';
        if (!f) return;
        setBusy(true);
        const a = await upload(f, f.name);
        setBusy(false);
        if (a) attach(a, 'scene');
      }} />
      <Button icon="upload" disabled={busy} onClick={() => pick.current?.click()}>
        Upload audio file
      </Button>
      <p className="text-11 text-ink-4">It starts at the playhead ({fmtMs(time)}); drag it on the timeline to adjust.</p>
      {voices.length > 0 && (
        <>
          <Head>Text to speech</Head>
          <Select value={voice} onChange={(ev) => setVoice(ev.target.value)} className="h-8 text-12">
            <option value="">Pick a voice</option>
            {voices.map((v) => (
              <option key={`${v.provider}:${v.id}`} value={`${v.provider}:${v.id}`}>
                {v.label} {v.language && `(${v.language})`}
              </option>
            ))}
          </Select>
          <Textarea rows={4} value={text} onChange={(ev) => setText(ev.target.value)} className="text-12" placeholder="What to say" />
          <Button
            disabled={!voice || !text.trim() || busy}
            loading={busy}
            onClick={async () => {
              const [provider, v] = voice.split(':');
              setBusy(true);
              try {
                const a = await api.post<Asset>(`/lms/animations/${e.projectId}/tts`, { provider, voice: v, text });
                e.setAssets((x) => [...x, a]);
                attach(a, 'scene');
              } catch (err) {
                toast({ message: (err as Error).message, tone: 'error' });
              } finally {
                setBusy(false);
              }
            }}
          >
            Speak and attach
          </Button>
        </>
      )}
      <Head>Audio in this project</Head>
      {e.assets.filter((a) => a.kind === 'AUDIO').map((a) => (
        <div key={a.id} className="rounded-7 border border-card p-1.5">
          <span className="block truncate text-12 font-medium">{a.fileName}</span>
          <audio controls src={a.url} className="mt-1 h-7 w-full" />
          <div className="mt-1 flex gap-1">
            <Button size="sm" onClick={() => attach(a, 'scene')}>
              To this scene
            </Button>
            <Button size="sm" onClick={() => attach(a, 'music')}>
              As music
            </Button>
          </div>
        </div>
      ))}
      {doc.music.length > 0 && (
        <>
          <Head>Background music</Head>
          {doc.music.map((m) => (
            <div key={m.id} className="flex items-center gap-2 text-12">
              <span className="min-w-0 flex-1 truncate">{m.label ?? 'Music'}</span>
              <label className="flex items-center gap-1 text-11 text-ink-3">
                Vol
                <input type="range" min={0} max={1} step={0.05} value={m.volume} onChange={(ev) => e.commit((d) => ({ ...d, music: d.music.map((x) => (x.id === m.id ? { ...x, volume: Number(ev.target.value) } : x)) }))} className="w-16 accent-[#1D5D52]" />
              </label>
              <button type="button" aria-label="Remove music" onClick={() => e.commit((d) => ({ ...d, music: d.music.filter((x) => x.id !== m.id) }))} className="rounded-5 p-1 text-ink-4 hover:text-danger">
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
