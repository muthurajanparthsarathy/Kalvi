'use client';

/**
 * The canvas: the scene drawn by the shared renderer at the playhead, with an editing layer on top — select (click, Shift
 * for more, drag a box), move with alignment guides and grid snapping, resize from eight handles, rotate from the top
 * handle (Shift: 15° steps), double-click text to edit it in place. Locked objects can be picked but not moved.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import { connectorEnds, drawScene, sceneFrames, type SceneObject } from '@motion/index';
import { cx } from '@/lib/format';
import { editBox, hits, mapObjects, setBox, withGroups } from './ops';
import type { BrowserHost } from './host';
import { useEditor } from './store';

type Box = ReturnType<typeof editBox>;
type Drag =
  | { kind: 'move'; x0: number; y0: number; start: Map<string, Box> }
  | { kind: 'resize'; id: string; hx: number; hy: number; x0: number; y0: number; b: Box }
  | { kind: 'rotate'; id: string; b: Box }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; add: boolean };

const HANDLES: Array<[number, number]> = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const TEXT_TYPES = new Set(['text', 'callout', 'rect', 'ellipse', 'flow', 'diamond', 'triangle']);

export function Stage({ host, zoom, onZoom, grid, guidesOn, redrawKey }: { host: BrowserHost; zoom: number | 'fit'; onZoom: (z: number) => void; grid: boolean; guidesOn: boolean; redrawKey: number }) {
  const e = useEditor();
  const { doc, scene: si, sel, time } = e.s;
  const scene = doc.scenes[si]!;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 450 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [editing, setEditing] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = Math.max(0.05, Math.min((size.w - 48) / doc.width, (size.h - 48) / doc.height));
  const k = zoom === 'fit' ? fit : zoom;
  useEffect(() => {
    if (zoom === 'fit') onZoom(fit);
  }, [fit, zoom, onZoom]);

  // Draw with the shared renderer.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(doc.width * k * dpr);
    c.height = Math.round(doc.height * k * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
    drawScene(ctx as never, doc, scene, time, host, editing ? { skip: new Set([editing]) } : {});
    if (grid) {
      ctx.strokeStyle = 'rgba(29,93,82,0.07)';
      ctx.lineWidth = 1 / k;
      for (let x = 40; x < doc.width; x += 40) (ctx.beginPath(), ctx.moveTo(x, 0), ctx.lineTo(x, doc.height), ctx.stroke());
      for (let y = 40; y < doc.height; y += 40) (ctx.beginPath(), ctx.moveTo(0, y), ctx.lineTo(doc.width, y), ctx.stroke());
    }
  }, [doc, scene, time, k, host, grid, editing, redrawKey]);

  const frames = sceneFrames(doc, scene, time);
  const boxes = scene.objects.map((o) => ({ o, b: editBox(o, scene, doc, time), shown: frames.get(o.id)?.visible ?? false }));
  const at = (ev: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k };
  };

  function pick(x: number, y: number): SceneObject | null {
    for (let i = boxes.length - 1; i >= 0; i--) {
      const { o, b } = boxes[i]!;
      if (o.hidden) continue;
      if (o.type === 'connector') {
        const ends = connectorEnds(frames, o);
        if (ends && segDist(x, y, ends.a, ends.b) < 8 / Math.min(1, k)) return o;
        continue;
      }
      if (hits(b, x, y)) return o;
    }
    return null;
  }

  function down(ev: RPE) {
    if (ev.button !== 0 || editing) return;
    const p = at(ev);
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    const o = pick(p.x, p.y);
    if (!o) {
      setDrag({ kind: 'marquee', x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: ev.shiftKey });
      if (!ev.shiftKey) e.select([]);
      return;
    }
    const ids = ev.altKey ? [o.id] : withGroups(scene, [o.id]);
    const next = ev.shiftKey ? (sel.includes(o.id) ? sel.filter((x) => !ids.includes(x)) : [...new Set([...sel, ...ids])]) : sel.includes(o.id) ? sel : ids;
    e.select(next);
    const movable = next.filter((id) => !scene.objects.find((x) => x.id === id)?.locked);
    if (movable.length) setDrag({ kind: 'move', x0: p.x, y0: p.y, start: new Map(boxes.filter((x) => movable.includes(x.o.id)).map((x) => [x.o.id, x.b])) });
  }

  function snap(x: number, y: number, w: number, h: number, skip: Set<string>) {
    const tol = 6 / k;
    const vx = [0, doc.width / 2, doc.width];
    const hy = [0, doc.height / 2, doc.height];
    if (guidesOn)
      for (const { o, b } of boxes) {
        if (skip.has(o.id) || o.type === 'connector' || o.hidden) continue;
        vx.push(b.x, b.x + b.w / 2, b.x + b.w);
        hy.push(b.y, b.y + b.h / 2, b.y + b.h);
      }
    const gv: number[] = [];
    const gh: number[] = [];
    let dx = 0;
    let dy = 0;
    let best = tol;
    for (const c of vx) for (const edge of [x, x + w / 2, x + w]) if (Math.abs(c - edge) < best) ((best = Math.abs(c - edge)), (dx = c - edge), gv.splice(0, gv.length, c));
    best = tol;
    for (const c of hy) for (const edge of [y, y + h / 2, y + h]) if (Math.abs(c - edge) < best) ((best = Math.abs(c - edge)), (dy = c - edge), gh.splice(0, gh.length, c));
    if (grid && !gv.length) dx = Math.round(x / 10) * 10 - x;
    if (grid && !gh.length) dy = Math.round(y / 10) * 10 - y;
    return { dx, dy, gv, gh };
  }

  function move(ev: RPE) {
    if (!drag) return;
    const p = at(ev);
    if (drag.kind === 'marquee') return setDrag({ ...drag, x1: p.x, y1: p.y });
    if (drag.kind === 'move') {
      let dx = p.x - drag.x0;
      let dy = p.y - drag.y0;
      const all = [...drag.start.values()];
      const L = Math.min(...all.map((b) => b.x)) + dx;
      const T = Math.min(...all.map((b) => b.y)) + dy;
      const R = Math.max(...all.map((b) => b.x + b.w)) + dx;
      const B = Math.max(...all.map((b) => b.y + b.h)) + dy;
      const s = snap(L, T, R - L, B - T, new Set(drag.start.keys()));
      dx += s.dx;
      dy += s.dy;
      setGuides({ v: s.gv, h: s.gh });
      e.live((d) => mapObjects(d, si, [...drag.start.keys()], (o) => setBox(o, { x: Math.round(drag.start.get(o.id)!.x + dx), y: Math.round(drag.start.get(o.id)!.y + dy) }, time)));
      return;
    }
    if (drag.kind === 'resize') {
      const { b, hx, hy } = drag;
      const a = (b.rotation * Math.PI) / 180;
      const gx = p.x - drag.x0;
      const gy = p.y - drag.y0;
      // Pointer movement in the object's own axes.
      const lx = gx * Math.cos(a) + gy * Math.sin(a);
      const ly = -gx * Math.sin(a) + gy * Math.cos(a);
      let w = Math.max(8, b.w + hx * lx);
      let h = Math.max(8, b.h + hy * ly);
      if (ev.shiftKey && hx && hy) {
        const r = b.w / b.h;
        if (w / h > r) h = w / r;
        else w = h * r;
      }
      const dw = (w - b.w) * hx;
      const dh = (h - b.h) * hy;
      const cx = b.x + b.w / 2 + (dw / 2) * Math.cos(a) - (dh / 2) * Math.sin(a);
      const cy = b.y + b.h / 2 + (dw / 2) * Math.sin(a) + (dh / 2) * Math.cos(a);
      e.live((d) => mapObjects(d, si, [drag.id], (o) => setBox(o, { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) }, time)));
      return;
    }
    if (drag.kind === 'rotate') {
      const cx = drag.b.x + drag.b.w / 2;
      const cy = drag.b.y + drag.b.h / 2;
      let deg = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      e.live((d) => mapObjects(d, si, [drag.id], (o) => setBox(o, { rotation: Math.round(((deg + 540) % 360) - 180) }, time)));
    }
  }

  function up() {
    if (drag?.kind === 'marquee') {
      const L = Math.min(drag.x0, drag.x1);
      const R = Math.max(drag.x0, drag.x1);
      const T = Math.min(drag.y0, drag.y1);
      const B = Math.max(drag.y0, drag.y1);
      if (R - L > 3 || B - T > 3) {
        const inside = boxes.filter(({ o, b }) => !o.hidden && o.type !== 'connector' && b.x >= L && b.y >= T && b.x + b.w <= R && b.y + b.h <= B).map((x) => x.o.id);
        e.select(drag.add ? [...new Set([...sel, ...withGroups(scene, inside)])] : withGroups(scene, inside));
      }
    }
    setDrag(null);
    setGuides({ v: [], h: [] });
    e.end();
  }

  const one = sel.length === 1 ? boxes.find((x) => x.o.id === sel[0]) : undefined;
  const editObj = editing ? scene.objects.find((o) => o.id === editing) : undefined;
  const editBoxNow = editObj ? editBox(editObj, scene, doc, time) : null;

  return (
    <div ref={wrap} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto bg-[#E9E8E4]" onPointerDown={(ev) => ev.target === wrap.current && (e.select([]), setEditing(null))}>
      <div className="relative shrink-0 shadow-[0_1px_3px_rgba(0,0,0,.12),0_8px_24px_rgba(0,0,0,.08)]" style={{ width: doc.width * k, height: doc.height * k }}>
        <canvas ref={canvas} aria-label={`${scene.name} — canvas`} className="block h-full w-full" />
        <div
          className={cx('absolute inset-0', drag?.kind === 'move' ? 'cursor-grabbing' : 'cursor-default')}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onDoubleClick={(ev) => {
            const p = at(ev);
            const o = pick(p.x, p.y);
            if (o && TEXT_TYPES.has(o.type) && !o.locked) {
              e.select([o.id]);
              setEditing(o.id);
            }
          }}
        >
          {/* Objects not visible at the playhead: a faint outline, so they can still be found and picked. */}
          {boxes.map(({ o, b, shown }) =>
            o.type === 'connector' || o.hidden || shown ? null : (
              <div key={o.id} className="pointer-events-none absolute border border-dashed border-[#8a8e95]/50" style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: `rotate(${b.rotation}deg)` }} />
            ),
          )}
          {boxes
            .filter(({ o }) => sel.includes(o.id))
            .map(({ o, b }) => {
              if (o.type === 'connector') {
                const ends = connectorEnds(frames, o);
                return ends ? (
                  <svg key={o.id} className="pointer-events-none absolute inset-0 overflow-visible" width={doc.width * k} height={doc.height * k}>
                    <line x1={ends.a.x * k} y1={ends.a.y * k} x2={ends.b.x * k} y2={ends.b.y * k} stroke="#1D5D52" strokeWidth={2} strokeDasharray="4 3" />
                  </svg>
                ) : null;
              }
              const solo = sel.length === 1;
              return (
                <div key={o.id} className={cx('absolute outline-2 outline-accent', o.locked ? 'outline-dashed' : 'outline')} style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k, transform: `rotate(${b.rotation}deg)` }}>
                  {solo && !o.locked && (
                    <>
                      {HANDLES.map(([hx, hy]) => (
                        <span
                          key={`${hx}${hy}`}
                          role="presentation"
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            (ev.target as Element).setPointerCapture(ev.pointerId);
                            const p = at(ev);
                            setDrag({ kind: 'resize', id: o.id, hx, hy, x0: p.x, y0: p.y, b });
                          }}
                          onPointerMove={move}
                          onPointerUp={up}
                          className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border-[1.5px] border-accent bg-white"
                          style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%`, cursor: `${hy === 0 ? '' : hy < 0 ? 'n' : 's'}${hx === 0 ? '' : hx < 0 ? 'w' : 'e'}-resize` }}
                        />
                      ))}
                      <span
                        role="presentation"
                        title="Rotate (Shift: 15° steps)"
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          (ev.target as Element).setPointerCapture(ev.pointerId);
                          setDrag({ kind: 'rotate', id: o.id, b });
                        }}
                        onPointerMove={move}
                        onPointerUp={up}
                        className="absolute left-1/2 -top-7 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border-[1.5px] border-accent bg-white"
                      />
                    </>
                  )}
                </div>
              );
            })}
          {guides.v.map((x) => (
            <div key={`v${x}`} className="pointer-events-none absolute top-0 h-full w-px bg-[#E5484D]" style={{ left: x * k }} />
          ))}
          {guides.h.map((y) => (
            <div key={`h${y}`} className="pointer-events-none absolute left-0 h-px w-full bg-[#E5484D]" style={{ top: y * k }} />
          ))}
          {drag?.kind === 'marquee' && (
            <div className="pointer-events-none absolute border border-accent bg-accent/10" style={{ left: Math.min(drag.x0, drag.x1) * k, top: Math.min(drag.y0, drag.y1) * k, width: Math.abs(drag.x1 - drag.x0) * k, height: Math.abs(drag.y1 - drag.y0) * k }} />
          )}
          {one && !drag && sel.length === 1 && (
            <span className="pointer-events-none absolute rounded-4 bg-ink px-1.5 py-0.5 font-mono text-10 text-white" style={{ left: one.b.x * k, top: (one.b.y + one.b.h) * k + 8 }}>
              {Math.round(one.b.x)}, {Math.round(one.b.y)} · {Math.round(one.b.w)}×{Math.round(one.b.h)}
            </span>
          )}
        </div>
        {editObj && editBoxNow && (
          <textarea
            autoFocus
            aria-label="Edit text"
            defaultValue={editObj.props.text ?? ''}
            onBlur={(ev) => {
              const v = ev.target.value;
              setEditing(null);
              if (v !== (editObj.props.text ?? '')) e.commit((d) => mapObjects(d, si, [editObj.id], (o) => ({ ...o, props: { ...o.props, text: v } })));
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Escape') (ev.currentTarget as HTMLTextAreaElement).blur();
              ev.stopPropagation();
            }}
            className="absolute resize-none rounded-4 border-2 border-accent bg-white/95 p-1 text-ink outline-none"
            style={{ left: editBoxNow.x * k, top: editBoxNow.y * k, width: Math.max(120, editBoxNow.w * k), height: Math.max(48, editBoxNow.h * k), fontSize: (editObj.style.fontSize ?? 24) * k, fontFamily: editObj.style.fontFamily === 'mono' ? 'Motion Mono' : 'Motion Sans', fontWeight: editObj.style.fontWeight ?? 500, lineHeight: 1.3 }}
          />
        )}
      </div>
    </div>
  );
}

function segDist(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}
