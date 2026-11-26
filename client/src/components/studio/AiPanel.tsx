'use client';

/**
 * AI inside the editor: describe scenes (English, Tamil or Tanglish) and the local AI builds them — added after the
 * current scene, or replacing it. They arrive as ordinary editable scenes: undo with Ctrl+Z, and they autosave.
 *
 * With the project's pictures (each named — "basket", "apple"; left empty, the AI looks and names it) the AI's program
 * uses them: a list holding their names is drawn with the pictures, and the program moves them step by step. A request
 * handed over by the Generate window (its pictures uploaded there) runs as soon as the editor opens.
 */
import { useEffect, useRef, useState } from 'react';
import type { Scene } from '@motion/index';
import { Button, Select, Textarea, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import type { Asset, Capabilities } from '@/lib/studio';
import { PictureCard, pictureName, takePendingAi } from './Pictures';
import { useEditor } from './store';

type Job = { status: 'running' | 'done' | 'failed'; stage: string; seconds: number; scenes: Scene[] | null; notes: string[]; error: string | null };
type Where = 'after' | 'replace' | 'end';
type Request = { description: string; level: string; codeLanguage: string; pictures: Array<{ assetId: string; name: string }>; where: Where };

const EXAMPLES = [
  'Show a box named count with value 0, then count changes to 1, 2 and 3 as a loop runs. Background light blue.',
  'A flowchart: start, then a decision "n % 2 == 0?", yes goes to "Even", no goes to "Odd".',
  'oru stack kaattu: 10, 20, 30 push pannu, apram 30 pop aagum. Stack green colour la.',
  'With basket and fruit pictures: 5 baskets, one fruit in each — go through them one by one and take out every apple.',
];

export function AiPanel({ caps }: { caps: Capabilities | undefined }) {
  const e = useEditor();
  const toast = useToast();
  const [text, setText] = useState('');
  const [where, setWhere] = useState<Where>('after');
  const [level, setLevel] = useState('BEGINNER');
  const [lang, setLang] = useState('python');
  const [busy, setBusy] = useState<{ stage: string; seconds: number } | null>(null);
  // The project's pictures: used or left out, and the name each goes by in the program.
  const [picks, setPicks] = useState<Record<string, { on: boolean; name: string }>>({});
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  const ready = !!caps?.llm.enabled;
  const { scene: cur, doc } = e.s;
  const images = e.assets.filter((a) => a.kind === 'IMAGE');
  const pickOf = (a: Asset) => picks[a.id] ?? { on: true, name: pictureName(a.fileName) };
  const setPick = (a: Asset, p: Partial<{ on: boolean; name: string }>) => setPicks((x) => ({ ...x, [a.id]: { ...(x[a.id] ?? { on: true, name: pictureName(a.fileName) }), ...p } }));

  async function go(req?: Request) {
    const r: Request = req ?? { description: text, level, codeLanguage: lang, pictures: images.filter((a) => pickOf(a).on).map((a) => ({ assetId: a.id, name: pickOf(a).name.trim() })), where };
    setBusy({ stage: 'Starting…', seconds: 0 });
    try {
      const { jobId } = await api.post<{ jobId: string }>(`/lms/animations/${e.projectId}/ai-scenes`, { description: r.description, level: r.level, codeLanguage: r.codeLanguage, durationSec: 45, pictures: r.pictures });
      let j: Job;
      for (;;) {
        await new Promise((x) => setTimeout(x, 2000));
        j = await api.get<Job>(`/lms/animations/generations/${jobId}`);
        setBusy({ stage: j.stage, seconds: j.seconds });
        if (j.status !== 'running') break;
      }
      if (j.status === 'failed' || !j.scenes?.length) throw new Error(j.error ?? 'The AI made no scenes');
      const add = j.scenes;
      const at = r.where === 'end' ? doc.scenes.length : cur + 1;
      e.commit(
        (d) => {
          const scenes = [...d.scenes];
          if (r.where === 'replace') scenes.splice(cur, 1, ...add);
          else scenes.splice(at, 0, ...add);
          return { ...d, scenes };
        },
        { scene: r.where === 'replace' ? cur : at, sel: [] },
      );
      for (const n of j.notes) toast({ message: n });
      setText('');
    } catch (err) {
      toast({ message: (err as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  // Handed over by the Generate window: run it once the AI is known to be there. A new project's empty first scene is
  // replaced; in a project with scenes, they go at the end.
  useEffect(() => {
    if (started.current || !ready) return;
    const p = takePendingAi(e.projectId);
    if (!p) return;
    started.current = true;
    setText(p.description);
    setLevel(p.level);
    setLang(p.codeLanguage);
    setPicks((x) => ({ ...x, ...Object.fromEntries(p.pictures.map((q) => [q.assetId, { on: true, name: q.name }])) }));
    const blank = doc.scenes.length === 1 && !doc.scenes[0]!.objects.length;
    void go({ description: p.description, level: p.level, codeLanguage: p.codeLanguage, pictures: p.pictures, where: blank ? 'replace' : 'end' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  async function addPictures(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    for (const f of files) {
      const form = new FormData();
      form.append('file', f, f.name);
      form.append('source', 'UPLOAD');
      try {
        const a = await api.upload<Asset>(`/lms/animations/${e.projectId}/assets`, form);
        e.setAssets((x) => [...x, a]);
      } catch (err) {
        toast({ message: `${f.name}: ${(err as Error).message}`, tone: 'error' });
      }
    }
    setUploading(false);
  }

  if (!ready)
    return (
      <div className="flex flex-col gap-2 text-12 text-ink-3">
        <p className="font-medium text-ink">The AI isn’t available right now.</p>
        <p>{caps?.llm.reason ?? 'Checking…'}</p>
      </div>
    );

  return (
    <div className="flex flex-col gap-2">
      <p className="text-12 text-ink-3">Describe the scenes you want — what to show, values, code, arrows, colours. English, Tamil or Tanglish.</p>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-12 font-medium text-ink">Pictures{images.length ? ` · ${images.filter((a) => pickOf(a).on).length}` : ''}</span>
          <Button size="sm" icon="upload" loading={uploading} disabled={!!busy} onClick={() => fileInput.current?.click()}>
            Add
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          onChange={(ev) => {
            const files = Array.from(ev.target.files ?? []);
            ev.target.value = '';
            void addPictures(files);
          }}
        />
        {images.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {images.map((a) => (
              <PictureCard key={a.id} src={a.url} name={pickOf(a).name} on={pickOf(a).on} onToggle={() => setPick(a, { on: !pickOf(a).on })} onName={(v) => setPick(a, { name: v })} disabled={!!busy} />
            ))}
          </div>
        )}
      </div>
      <Textarea rows={8} value={text} onChange={(ev) => setText(ev.target.value)} disabled={!!busy} placeholder="Scene 1: a box named age with value 21 …&#10;Scene 2: age changes to 22 …" className="text-12" />
      <div className="flex flex-col gap-1">
        {EXAMPLES.map((x) => (
          <button key={x} type="button" disabled={!!busy} onClick={() => setText(x)} className="rounded-6 px-1.5 py-1 text-left text-11 text-ink-3 hover:bg-hover hover:text-ink">
            “{x.length > 70 ? `${x.slice(0, 70)}…` : x}”
          </button>
        ))}
      </div>
      <label className="text-12 text-ink-3">
        Put them
        <Select value={where} onChange={(ev) => setWhere(ev.target.value as Where)} disabled={!!busy} className="mt-1 h-8 text-12">
          <option value="after">After “{doc.scenes[cur]?.name}”</option>
          <option value="replace">In place of “{doc.scenes[cur]?.name}”</option>
          <option value="end">At the end</option>
        </Select>
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        <Select aria-label="Level" value={level} onChange={(ev) => setLevel(ev.target.value)} disabled={!!busy} className="h-8 text-12">
          <option value="BEGINNER">Beginner</option>
          <option value="INTERMEDIATE">Intermediate</option>
          <option value="ADVANCED">Advanced</option>
        </Select>
        <Select aria-label="Code language" value={lang} onChange={(ev) => setLang(ev.target.value)} disabled={!!busy} className="h-8 text-12">
          <option value="python">Python</option>
          <option value="javascript">JavaScript</option>
          <option value="c">C</option>
          <option value="cpp">C++</option>
          <option value="java">Java</option>
        </Select>
      </div>
      <Button variant="primary" loading={!!busy} disabled={text.trim().length < 5 || uploading} onClick={() => void go()}>
        Generate scenes
      </Button>
      {busy && (
        <p role="status" className={cx('text-12 text-ink-3')}>
          {busy.stage} {busy.seconds} s
        </p>
      )}
      <p className="text-11 text-ink-4">Ctrl+Z undoes it. A small model can get details wrong — check each scene.</p>
    </div>
  );
}
