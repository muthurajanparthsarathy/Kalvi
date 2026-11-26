'use client';

/**
 * Placing logos on report pages the way an Office document does. Click a logo for a small toolbar beside it —
 * Left, Centre, Right or Both sides of its header (or footer), its size, and once it's been dragged: first page or
 * every page, and mirrored on the other side. Or drag it anywhere on the page: it snaps to the page's centre line and
 * margins (guides show; hold Alt to place it freely), and arrow keys nudge a dragged logo (Shift: 10 px).
 * Sits over the pages of the print preview and of Report settings; the canvas must be `position: relative`.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { cx } from '@/lib/format';
import { pageZoom } from '@/lib/zoom';
import { Icon } from '@/lib/icons';
import { A4 } from './printSheet';
import { everyPageFrom, logoPlace, MARGINS, placeLogo, type Block, type LogoPlace, type ReportTemplate } from './template';
import type { Selection } from './settings/Outline';
import styles from './designer.module.css';

type Props = {
  t: ReportTemplate;
  sel: Selection;
  /** Re-measure when the pages are zoomed. */
  scale: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  sheetsRef: RefObject<HTMLDivElement | null>;
  disabled?: boolean;
  onSelect: (s: Selection) => void;
  onChange: (t: ReportTemplate) => void;
};
type Bar = { top: number; bottom: number; center: number };
/** A drag in progress, in page px (96 dpi) on the sheet it started on. */
type Drag = { id: string; page: number; mirror: boolean; w: number; h: number; x: number; y: number; k: number; html: string; origin: { left: number; top: number }; guides: { v: number[]; h: number[] } };

const PLACES: Array<{ value: LogoPlace; label: string; title: string }> = [
  { value: 'left', label: 'Left', title: 'Left of the header' },
  { value: 'center', label: 'Centre', title: 'Centre of the header' },
  { value: 'right', label: 'Right', title: 'Right of the header' },
  { value: 'both', label: 'Both sides', title: 'On the left and the right' },
];
const SIZES: Array<{ value: Block['size']; label: string }> = [
  { value: 'sm', label: 'S' },
  { value: 'md', label: 'M' },
  { value: 'lg', label: 'L' },
];
const round = (n: number) => Math.round(n * 10000) / 10000;
const typing = (el: EventTarget | null) => el instanceof Element && !!el.closest('input, textarea, select, [contenteditable="true"]');

export function LogoDesigner({ t, sel, scale, canvasRef, sheetsRef, disabled, onSelect, onChange }: Props) {
  const [bar, setBar] = useState<Bar | null>(null);
  // The toolbar's own width, so it stays inside the canvas.
  const barRef = useRef<HTMLDivElement>(null);
  const [barW, setBarW] = useState(420);
  useLayoutEffect(() => {
    const w = barRef.current?.offsetWidth;
    if (w && w !== barW) setBarW(w);
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  // Handlers attached once read the latest template through refs.
  const live = useRef({ t, onChange, onSelect, disabled });
  live.current = { t, onChange, onSelect, disabled };
  const block = sel.type === 'block' ? t.blocks.find((b) => b.id === sel.id && b.kind === 'logo' && b.slot !== 'hidden') : undefined;
  const update = (patch: Partial<Block>) => block && onChange({ ...t, blocks: t.blocks.map((x) => (x.id === block.id ? { ...x, ...patch } : x)) });

  const dragging = !!drag;

  // ── The toolbar follows the selected logo ──
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const sheets = sheetsRef.current;
    if (!canvas || !sheets || !block || disabled || dragging) {
      setBar(null);
      return;
    }
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = sheets.querySelector<HTMLElement>(`[data-b="${block.id}"][data-k="logo"]:not([data-mirror])`) ?? sheets.querySelector<HTMLElement>(`[data-b="${block.id}"][data-k="logo"]`);
        const mark = box?.querySelector<HTMLElement>('.rp-logo-img, .rp-logo') ?? box;
        if (!mark) return setBar(null);
        // On screen → page pixels inside the canvas (the page may be scaled to the screen).
        const z = pageZoom(canvas);
        const r = mark.getBoundingClientRect();
        const c = canvas.getBoundingClientRect();
        const top = (r.top - c.top) / z + canvas.scrollTop;
        setBar({ top, bottom: top + r.height / z, center: (r.left - c.left) / z + canvas.scrollLeft + r.width / z / 2 });
      });
    };
    measure();
    // Pages repaginate and zoom (with a short transition) — measure again when they settle.
    const later = setTimeout(measure, 260);
    const mo = new MutationObserver(measure);
    mo.observe(sheets, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(later);
      mo.disconnect();
      ro.disconnect();
    };
  }, [block, t, scale, disabled, dragging, canvasRef, sheetsRef]);

  // ── Drag a logo anywhere on the page ──
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onDown = (e: PointerEvent) => {
      if (live.current.disabled || e.button !== 0) return;
      const target = e.target as HTMLElement;
      const mark = target.closest<HTMLElement>('.rp-logo-img, .rp-logo');
      const box = mark?.closest<HTMLElement>('[data-k="logo"]');
      const sheet = box?.closest<HTMLElement>('.rp-sheet');
      const sheets = sheetsRef.current;
      if (!mark || !box || !sheet || !sheets?.contains(sheet)) return;
      e.preventDefault();
      const id = box.dataset.b!;
      const mirror = !!target.closest('[data-mirror]');
      // Everything below in page pixels: the pointer and the rects are on screen, the page may be scaled to it.
      const z = pageZoom(canvas);
      const rect = (el: Element) => {
        const b = el.getBoundingClientRect();
        return { left: b.left / z, top: b.top / z, width: b.width / z, height: b.height / z };
      };
      const x0 = e.clientX / z;
      const y0 = e.clientY / z;
      let d: Drag | null = null;
      let grab = { x: 0, y: 0 };
      const move = (ev: PointerEvent) => {
        const tpl = live.current.t;
        const size = A4[tpl.page.orientation];
        const pad = MARGINS[tpl.page.margins];
        const s = rect(sheet);
        const k = s.width / size.w;
        const px = ev.clientX / z;
        const py = ev.clientY / z;
        if (!d) {
          if (Math.hypot(px - x0, py - y0) < 4) return;
          const m = rect(mark);
          grab = { x: (x0 - m.left) / k, y: (y0 - m.top) / k };
          d = { id, page: Array.from(sheets.children).indexOf(sheet), mirror, w: m.width / k, h: m.height / k, x: 0, y: 0, k, html: mark.outerHTML, origin: { left: 0, top: 0 }, guides: { v: [], h: [] } };
        }
        let x = Math.max(0, Math.min(size.w - d.w, (px - s.left) / k - grab.x));
        let y = Math.max(0, Math.min(size.h - d.h, (py - s.top) / k - grab.y));
        // Snap to the margins and the centre lines (Alt places it freely).
        const guides = { v: [] as number[], h: [] as number[] };
        if (!ev.altKey) {
          const near = 6 / k;
          const xs = [
            { at: pad.x, line: pad.x },
            { at: size.w / 2 - d.w / 2, line: size.w / 2 },
            { at: size.w - pad.x - d.w, line: size.w - pad.x },
          ];
          const ys = [
            { at: pad.top, line: pad.top },
            { at: size.h / 2 - d.h / 2, line: size.h / 2 },
            { at: size.h - pad.bottom - d.h, line: size.h - pad.bottom },
          ];
          const bx = xs.reduce((a, c) => (Math.abs(c.at - x) < Math.abs(a.at - x) ? c : a));
          const by = ys.reduce((a, c) => (Math.abs(c.at - y) < Math.abs(a.at - y) ? c : a));
          if (Math.abs(bx.at - x) <= near) (x = bx.at), guides.v.push(bx.line);
          if (Math.abs(by.at - y) <= near) (y = by.at), guides.h.push(by.line);
        }
        const c = rect(canvas);
        d = { ...d, x, y, k, guides, origin: { left: s.left - c.left + canvas.scrollLeft, top: s.top - c.top + canvas.scrollTop } };
        setDrag(d);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!d) return;
        const tpl = live.current.t;
        const size = A4[tpl.page.orientation];
        const b = tpl.blocks.find((x) => x.id === d!.id);
        setDrag(null);
        if (!b) return;
        // The mirrored copy was dragged: the logo itself goes to the matching spot on the other side.
        const x = d.mirror ? size.w - d.x - d.w : d.x;
        const every = d.page > 0 || (b.pos ? b.pos.every : everyPageFrom(tpl, b.slot));
        live.current.onChange({ ...tpl, blocks: tpl.blocks.map((z) => (z.id === b.id ? { ...z, pos: { x: round(x / size.w), y: round(d!.y / size.h), every } } : z)) });
        live.current.onSelect({ type: 'block', id: b.id });
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    };
    canvas.addEventListener('pointerdown', onDown);
    return () => canvas.removeEventListener('pointerdown', onDown);
  }, [canvasRef, sheetsRef]);

  // ── Arrow keys nudge a dragged logo ──
  const freeId = block?.pos && !disabled ? block.id : null;
  useEffect(() => {
    if (!freeId) return;
    const onKey = (e: KeyboardEvent) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!dir || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const tpl = live.current.t;
      const b = tpl.blocks.find((x) => x.id === freeId);
      if (!b?.pos) return;
      e.preventDefault();
      const size = A4[tpl.page.orientation];
      const step = e.shiftKey ? 10 : 1;
      const pos = { ...b.pos, x: round(Math.max(0, Math.min(0.98, b.pos.x + (dir[0]! * step) / size.w))), y: round(Math.max(0, Math.min(0.98, b.pos.y + (dir[1]! * step) / size.h))) };
      live.current.onChange({ ...tpl, blocks: tpl.blocks.map((x) => (x.id === b.id ? { ...x, pos } : x)) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [freeId]);

  const place = block ? logoPlace(block) : null;
  const below = !!bar && bar.top < 60;
  const scrollW = canvasRef.current?.scrollWidth ?? 0;
  const half = barW / 2 + 8;
  return (
    <div className={styles.layer} aria-hidden={!bar && !drag}>
      {!disabled && <style>{`[data-k="logo"] .rp-logo-img, [data-k="logo"] .rp-logo { cursor: grab; } [data-k="logo"]:hover { outline: 1px dashed rgb(29 93 82 / .55); outline-offset: 3px; }`}</style>}
      {drag && (
        <>
          <style>{`[data-b="${drag.id}"][data-k="logo"] { opacity: .28; } * { cursor: grabbing !important; }`}</style>
          {drag.guides.v.map((v) => <i key={`v${v}`} className={styles.guideV} style={{ left: drag.origin.left + v * drag.k, top: drag.origin.top, height: A4[t.page.orientation].h * drag.k }} />)}
          {drag.guides.h.map((h) => <i key={`h${h}`} className={styles.guideH} style={{ top: drag.origin.top + h * drag.k, left: drag.origin.left, width: A4[t.page.orientation].w * drag.k }} />)}
          <div className={styles.ghost} style={{ left: drag.origin.left + drag.x * drag.k, top: drag.origin.top + drag.y * drag.k, width: drag.w * drag.k, height: drag.h * drag.k }}>
            <div style={{ width: drag.w, height: drag.h, transform: `scale(${drag.k})`, transformOrigin: '0 0' }} dangerouslySetInnerHTML={{ __html: drag.html }} />
          </div>
        </>
      )}
      {bar && block && (
        <div
          role="toolbar"
          aria-label={`${block.name} position`}
          className={cx(styles.bar, below && styles.barBelow)}
          ref={barRef}
          style={{ top: below ? bar.bottom + 10 : bar.top - 10, left: Math.max(half, Math.min(scrollW - half, bar.center)) }}
          onClick={(e) => e.stopPropagation()}
        >
          <span className={styles.grip} title="Drag the logo to place it anywhere on the page">
            <Icon name="grip" size={12} strokeWidth={3} />
            {block.pos ? 'Placed freely' : 'Drag to move'}
          </span>
          <span className={styles.group} role="radiogroup" aria-label="Position">
            {PLACES.map((p) => (
              <button key={p.value} type="button" role="radio" aria-checked={place === p.value} title={p.title} className={cx(styles.opt, place === p.value && styles.optOn)} onClick={() => onChange(placeLogo(t, block.id, p.value))}>
                {p.label}
              </button>
            ))}
          </span>
          <span className={styles.group} role="radiogroup" aria-label="Size">
            {SIZES.map((sz) => (
              <button key={sz.value} type="button" role="radio" aria-checked={block.size === sz.value} title={{ sm: 'Small', md: 'Medium', lg: 'Large' }[sz.value]} className={cx(styles.opt, styles.optSize, block.size === sz.value && styles.optOn)} onClick={() => update({ size: sz.value })}>
                {sz.label}
              </button>
            ))}
          </span>
          {block.pos && (
            <>
              <button type="button" aria-pressed={block.pos.every} className={cx(styles.toggle, block.pos.every && styles.toggleOn)} title="Show it on every page, or only the first" onClick={() => update({ pos: { ...block.pos!, every: !block.pos!.every } })}>
                <Icon name="file" size={12} />
                Every page
              </button>
              <button type="button" aria-pressed={!!block.pair} className={cx(styles.toggle, block.pair && styles.toggleOn)} title="The same logo at the matching spot on the other side" onClick={() => update({ pair: !block.pair })}>
                <Icon name="swap" size={12} />
                Mirror
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
