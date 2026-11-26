'use client';

/**
 * The bottom timeline for the current scene: a ruler to scrub (click or drag), one track per object — its visible span
 * (drag to move, drag its ends to trim), its animation presets (drag to retime) and keyframes (diamonds, drag to move) —
 * and the scene's narration track. Drag the scene's end on the ruler to change its length; zoom with the slider.
 */
import { useRef, useState, type PointerEvent as RPE } from 'react';
import { autoSteps, ENTER, EXIT, sceneSteps, type Scene } from '@motion/index';
import { Icon } from '@/lib/icons';
import { cx } from '@/lib/format';
import { fmtMs } from '@/lib/studio';
import { mapObjects, mapScene } from './ops';
import { useEditor } from './store';

const NAME_W = 184;
type Drag = { kind: 'scrub' } | { kind: 'span'; id: string; part: 'move' | 'start' | 'end'; x0: number; s0: number; e0: number } | { kind: 'anim'; id: string; aid: string; x0: number; at0: number } | { kind: 'key'; id: string; kid: string; x0: number; t0: number } | { kind: 'clip'; cid: string; x0: number; s0: number } | { kind: 'length'; x0: number; d0: number };

export function Timeline({ onPickAnim }: { onPickAnim: (objectId: string, animId: string) => void }) {
  const e = useEditor();
  const { doc, scene: si, time, sel, playing } = e.s;
  const scene = doc.scenes[si]!;
  const [pps, setPps] = useState(90); // pixels per second
  const area = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const width = Math.max(600, (scene.duration / 1000) * pps + 80);
  const xOf = (ms: number) => (ms / 1000) * pps;
  const msOf = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return Math.max(0, ((clientX - r.left + area.current!.scrollLeft - NAME_W) / pps) * 1000);
  };
  const snapMs = (ms: number) => Math.round(ms / 50) * 50;

  function begin(ev: RPE, d: Drag) {
    ev.stopPropagation();
    (ev.currentTarget as Element).setPointerCapture(ev.pointerId);
    setDrag(d);
  }
  function move(ev: RPE) {
    if (!drag) return;
    const dms = (x0: number) => snapMs(((ev.clientX - x0) / pps) * 1000);
    switch (drag.kind) {
      case 'scrub':
        return e.setTime(msOf(ev.clientX));
      case 'span': {
        const d = dms(drag.x0);
        const len = drag.e0 - drag.s0;
        e.live((doc0) =>
          mapObjects(doc0, si, [drag.id], (o) => {
            if (drag.part === 'move') {
              const s = Math.max(0, Math.min(scene.duration - len, drag.s0 + d));
              return { ...o, start: s, end: drag.e0 >= scene.duration && o.end == null ? null : s + len };
            }
            if (drag.part === 'start') return { ...o, start: Math.max(0, Math.min(drag.e0 - 100, drag.s0 + d)) };
            const end = Math.max(drag.s0 + 100, Math.min(scene.duration, drag.e0 + d));
            return { ...o, end: end >= scene.duration ? null : end };
          }),
        );
        return;
      }
      case 'anim':
        return e.live((doc0) => mapObjects(doc0, si, [drag.id], (o) => ({ ...o, anims: o.anims.map((a) => (a.id === drag.aid ? { ...a, at: Math.max(0, drag.at0 + dms(drag.x0)) } : a)) })));
      case 'key':
        return e.live((doc0) => mapObjects(doc0, si, [drag.id], (o) => ({ ...o, keyframes: o.keyframes.map((k) => (k.id === drag.kid ? { ...k, t: Math.max(0, Math.min(scene.duration, drag.t0 + dms(drag.x0))) } : k)) })));
      case 'clip':
        return e.live((doc0) => mapScene(doc0, si, (s) => ({ ...s, narration: s.narration.map((c) => (c.id === drag.cid ? { ...c, start: Math.max(0, drag.s0 + dms(drag.x0)) } : c)) })));
      case 'length':
        return e.live((doc0) => mapScene(doc0, si, (s) => ({ ...s, duration: Math.max(500, Math.min(600_000, drag.d0 + dms(drag.x0))) })));
    }
  }
  function up() {
    setDrag(null);
    e.end();
  }

  const ticks: number[] = [];
  const step = pps >= 160 ? 250 : pps >= 60 ? 500 : 1000;
  for (let t = 0; t <= scene.duration; t += step) ticks.push(t);
  const objects = [...scene.objects].reverse();

  return (
    <section aria-label="Timeline" className="flex h-full min-h-0 flex-col border-t border-hairline bg-white">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2 text-12">
        <button type="button" aria-label={playing ? 'Pause' : 'Play scene'} title="Play / pause (Space)" onClick={() => e.play(!playing, false)} className="flex h-7 w-7 items-center justify-center rounded-6 hover:bg-shell">
          <Icon name={playing ? 'pause' : 'play'} size={14} />
        </button>
        <button type="button" aria-label="Back to start" title="To the start" onClick={() => e.setTime(0)} className="flex h-7 w-7 items-center justify-center rounded-6 hover:bg-shell">
          <Icon name="back10" size={14} />
        </button>
        <span className="num font-mono text-12 text-ink">
          {fmtMs(time)} <span className="text-ink-4">/ {fmtMs(scene.duration)}</span>
        </span>
        <span className="ml-2 text-ink-4">{scene.name}</span>
        {/* Step-through player: where students' Next stops in this scene. */}
        <span className="ml-3 h-4 w-px bg-line" />
        <button type="button" title="Students' Next stops here in the step-through player" onClick={() => e.commit((d) => mapScene(d, si, (sc) => ({ ...sc, steps: [...new Set([...(sc.steps ?? autoSteps(sc)), Math.round(time)])].filter((t) => t > 0 && t < sc.duration).sort((a, b) => a - b) })))} disabled={time <= 0 || time >= scene.duration} className="rounded-6 px-2 py-1 text-ink-2 hover:bg-shell disabled:opacity-40">
          ◆ Step here
        </button>
        <span className="text-ink-4">
          {sceneSteps(scene).length + 1} steps{scene.steps ? '' : ' (auto)'}
        </span>
        {scene.steps && (
          <button type="button" title="Go back to automatic steps" onClick={() => e.commit((d) => mapScene(d, si, (sc) => { const { steps: _drop, ...rest } = sc; void _drop; return rest; }))} className="rounded-6 px-2 py-1 text-ink-3 hover:bg-shell">
            Auto steps
          </button>
        )}
        <label className="ml-auto flex items-center gap-1.5 text-ink-3">
          <Icon name="search" size={12} />
          <span className="sr-only">Timeline zoom</span>
          <input type="range" min={30} max={320} value={pps} onChange={(ev) => setPps(Number(ev.target.value))} className="w-28 accent-[#1D5D52]" />
        </label>
      </div>
      <div ref={area} className="relative min-h-0 flex-1 overflow-auto" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="relative" style={{ width: NAME_W + width }}>
          {/* Ruler */}
          <div className="sticky top-0 z-20 flex h-6 border-b border-line bg-subtle">
            <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-subtle px-2 text-10 leading-6 font-semibold uppercase tracking-[.05em] text-ink-4" style={{ width: NAME_W }}>
              Layers
            </div>
            <div className="relative flex-1 cursor-col-resize" onPointerDown={(ev) => (begin(ev, { kind: 'scrub' }), e.setTime(msOf(ev.clientX)))}>
              {ticks.map((t) => (
                <span key={t} className={cx('absolute bottom-0 border-l border-control', t % 1000 === 0 ? 'h-3' : 'h-1.5')} style={{ left: xOf(t) }}>
                  {t % 1000 === 0 && <span className="absolute -top-0.5 left-1 font-mono text-10 text-ink-4">{t / 1000}s</span>}
                </span>
              ))}
              {sceneSteps(scene).map((t) => (
                <span
                  key={`st${t}`}
                  role="button"
                  title={`Step at ${fmtMs(t)} — click to remove`}
                  onPointerDown={(ev) => {
                    ev.stopPropagation();
                    e.commit((d) => mapScene(d, si, (sc) => ({ ...sc, steps: (sc.steps ?? autoSteps(sc)).filter((x) => Math.abs(x - t) > 1) })));
                  }}
                  className={cx('absolute top-0.5 z-10 -translate-x-1/2 cursor-pointer text-[10px] leading-none', scene.steps ? 'text-[#6D3FD1]' : 'text-[#6D3FD1]/45')}
                  style={{ left: xOf(t) }}
                >
                  ◆
                </span>
              ))}
              <span title="Drag to change the scene's length" onPointerDown={(ev) => begin(ev, { kind: 'length', x0: ev.clientX, d0: scene.duration })} className="absolute top-0 z-10 h-6 w-2 -translate-x-1 cursor-ew-resize rounded-2 bg-ink" style={{ left: xOf(scene.duration) }} />
            </div>
          </div>
          {/* Transition at the scene's start */}
          {scene.transition.type !== 'none' && si > 0 && <div className="pointer-events-none absolute top-6 bottom-0 z-0 bg-accent/5" style={{ left: NAME_W, width: xOf(scene.transition.duration) }} title="Transition in" />}
          {objects.map((o) => {
            const end = o.end ?? scene.duration;
            const on = sel.includes(o.id);
            return (
              <div key={o.id} className={cx('flex h-8 border-b border-line-soft', on && 'bg-accent-row')}>
                <button type="button" onClick={(ev) => e.select(ev.shiftKey ? [...new Set([...sel, o.id])] : [o.id])} className={cx('sticky left-0 z-10 flex shrink-0 items-center gap-1.5 truncate border-r border-line px-2 text-left text-12', on ? 'bg-accent-row font-semibold text-ink' : 'bg-white text-ink-2 hover:bg-hover')} style={{ width: NAME_W }}>
                  <span className="truncate">{o.name}</span>
                  {o.locked && <Icon name="lock" size={11} className="shrink-0 text-ink-4" />}
                  {o.hidden && <Icon name="volumeOff" size={11} className="shrink-0 text-ink-4" />}
                </button>
                <div className="relative flex-1">
                  <div
                    onPointerDown={(ev) => (e.select([o.id]), begin(ev, { kind: 'span', id: o.id, part: 'move', x0: ev.clientX, s0: o.start, e0: end }))}
                    className={cx('absolute top-1.5 h-5 cursor-grab rounded-5 border', on ? 'border-accent bg-accent-soft' : 'border-card bg-shell')}
                    style={{ left: xOf(o.start), width: Math.max(6, xOf(end - o.start)) }}
                  >
                    <span onPointerDown={(ev) => begin(ev, { kind: 'span', id: o.id, part: 'start', x0: ev.clientX, s0: o.start, e0: end })} className="absolute left-0 top-0 h-full w-1.5 cursor-ew-resize rounded-l-5 bg-black/10" />
                    <span onPointerDown={(ev) => begin(ev, { kind: 'span', id: o.id, part: 'end', x0: ev.clientX, s0: o.start, e0: end })} className="absolute right-0 top-0 h-full w-1.5 cursor-ew-resize rounded-r-5 bg-black/10" />
                  </div>
                  {o.anims.map((a) => (
                    <span
                      key={a.id}
                      title={`${a.preset} · ${fmtMs(a.at + a.delay)} → ${fmtMs(a.at + a.delay + a.duration)}`}
                      onPointerDown={(ev) => (e.select([o.id]), onPickAnim(o.id, a.id), begin(ev, { kind: 'anim', id: o.id, aid: a.id, x0: ev.clientX, at0: a.at }))}
                      className={cx('absolute top-2.5 h-3 cursor-grab truncate rounded-3 px-1 text-[9px] leading-3 font-semibold text-white', ENTER.has(a.preset) ? 'bg-accent' : EXIT.has(a.preset) ? 'bg-[#B4610F]' : 'bg-[#6D3FD1]')}
                      style={{ left: xOf(a.at + a.delay), width: Math.max(8, xOf(a.duration)) }}
                    >
                      {a.preset}
                    </span>
                  ))}
                  {o.keyframes.map((k) => (
                    <span
                      key={k.id}
                      title={`${k.prop} = ${Math.round(k.value * 100) / 100} at ${fmtMs(k.t)}`}
                      onPointerDown={(ev) => (e.select([o.id]), begin(ev, { kind: 'key', id: o.id, kid: k.id, x0: ev.clientX, t0: k.t }))}
                      className="absolute top-2.5 h-2.5 w-2.5 -translate-x-1/2 rotate-45 cursor-grab border border-white bg-[#F59E0B] shadow-sm"
                      style={{ left: xOf(k.t) }}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          <AudioRow scene={scene} xOf={xOf} onDrag={(ev, cid, s0) => begin(ev, { kind: 'clip', cid, x0: ev.clientX, s0 })} />
          {!objects.length && <p className="px-3 py-4 text-12 text-ink-3">Add objects from the library on the left — each gets a track here.</p>}
          {/* Playhead */}
          <div className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-[#E5484D]" style={{ left: NAME_W + xOf(time) }}>
            <span className="absolute -left-1.5 top-0 h-3 w-3 rounded-b-[3px] bg-[#E5484D]" />
          </div>
        </div>
      </div>
    </section>
  );
}

function AudioRow({ scene, xOf, onDrag }: { scene: Scene; xOf: (ms: number) => number; onDrag: (ev: RPE, cid: string, s0: number) => void }) {
  const e = useEditor();
  const names = new Map(e.assets.map((a) => [a.id, a.fileName]));
  return (
    <div className="flex h-8 border-b border-line-soft bg-subtle">
      <div className="sticky left-0 z-10 flex shrink-0 items-center gap-1.5 border-r border-line bg-subtle px-2 text-12 text-ink-3" style={{ width: NAME_W }}>
        <Icon name="volume" size={12} /> Narration
      </div>
      <div className="relative flex-1">
        {scene.narration.map((c) => (
          <span key={c.id} title={names.get(c.assetId) ?? 'Audio'} onPointerDown={(ev) => onDrag(ev, c.id, c.start)} className="absolute top-1.5 h-5 cursor-grab truncate rounded-5 border border-[#7DB3FF] bg-[#E6F3FF] px-1.5 text-10 leading-5 text-[#1F6CB0]" style={{ left: xOf(c.start), width: Math.max(10, xOf(c.duration)) }}>
            {c.label || names.get(c.assetId) || 'Audio'}
          </span>
        ))}
      </div>
    </div>
  );
}
