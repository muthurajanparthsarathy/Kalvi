/**
 * The renderer: draws one moment of a project onto any Canvas 2D context. The editor calls it for its live canvas and
 * preview; the exporter calls it for every video frame on the server. No DOM, no Node — only the Ctx2D and RenderHost.
 */
import { ICONS } from './icons.js';
import { FONT, themeOf, type Theme } from './themes.js';
import { evaluate, locate, type Frame } from './timeline.js';
import type { AnimationDoc, Ctx2D, RenderHost, Scene, SceneObject } from './types.js';

const TAU = Math.PI * 2;

export function font(size: number, weight = 500, family: 'sans' | 'mono' = 'sans', italic = false) {
  return `${italic ? 'italic ' : ''}${weight} ${Math.max(1, Math.round(size * 10) / 10)}px "${family === 'mono' ? FONT.mono : FONT.sans}"`;
}

function roundRect(c: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr);
  c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr);
  c.quadraticCurveTo(x, y, x + rr, y);
  c.closePath();
}

/** Wraps text to a width: explicit line breaks first, then words (very long words are cut). */
export function wrapLines(c: Ctx2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = '';
    for (const w of words) {
      const next = line + w;
      if (c.measureText(next).width <= width || !line.trim()) {
        if (c.measureText(next).width > width && !line.trim()) {
          // One word wider than the box: break it.
          let part = '';
          for (const ch of next) {
            if (c.measureText(part + ch).width > width && part) {
              out.push(part);
              part = ch;
            } else part += ch;
          }
          line = part;
        } else line = next;
      } else {
        out.push(line.trimEnd());
        line = w.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

function textIn(c: Ctx2D, text: string, x: number, y: number, w: number, h: number, size: number, opts: { weight?: number; color: string; align?: 'left' | 'center' | 'right'; valign?: 'top' | 'middle'; family?: 'sans' | 'mono'; italic?: boolean; lineHeight?: number; typed?: number }) {
  c.font = font(size, opts.weight ?? 500, opts.family ?? 'sans', opts.italic);
  c.fillStyle = opts.color;
  c.textBaseline = 'alphabetic';
  const align = opts.align ?? 'center';
  c.textAlign = align;
  let lines = wrapLines(c, text, Math.max(4, w));
  const lh = size * (opts.lineHeight ?? 1.3);
  if (opts.typed != null && opts.typed < 1) {
    // Typewriter: only the first share of the characters.
    let left = Math.floor(text.replace(/\n/g, '').length * opts.typed);
    lines = lines.map((l) => {
      const take = Math.max(0, Math.min(l.length, left));
      left -= take;
      return l.slice(0, take);
    });
  }
  const total = lines.length * lh;
  let ty = opts.valign === 'top' ? y + size * 0.95 : y + (h - total) / 2 + size * 0.95 + (lh - size) / 2;
  const tx = align === 'left' ? x : align === 'right' ? x + w : x + w / 2;
  for (const l of lines) {
    c.fillText(l, tx, ty);
    ty += lh;
  }
}

type Ctx = { c: Ctx2D; theme: Theme; host: RenderHost; frames: Map<string, Frame>; scene: Scene };

const partOf = (f: Frame, i: number) => (f.parts ? Math.max(0, Math.min(1, f.parts(i))) : 1);
const hlOn = (f: Frame, i: number, active?: number[]) => Math.min(1, (active?.includes(i) ? 1 : 0) + (f.partHl[i] ?? 0));

/** Draws a box part that fades / rises in by its stagger share. */
function withPart(c: Ctx2D, p: number, body: () => void) {
  if (p <= 0) return;
  c.save();
  c.globalAlpha *= p;
  c.translate(0, (1 - p) * 14);
  body();
  c.restore();
}

function drawArrowHead(c: Ctx2D, x: number, y: number, angle: number, size: number) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x - size * Math.cos(angle - 0.45), y - size * Math.sin(angle - 0.45));
  c.lineTo(x - size * Math.cos(angle + 0.45), y - size * Math.sin(angle + 0.45));
  c.closePath();
  c.fill();
}

/** A line from a to b, drawn up to `drawn` of its length, with optional heads. */
function line(c: Ctx2D, ax: number, ay: number, bx: number, by: number, drawn: number, color: string, width: number, heads: { start?: boolean; end?: boolean }, dash = false) {
  if (drawn <= 0) return;
  const ex = ax + (bx - ax) * drawn;
  const ey = ay + (by - ay) * drawn;
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.setLineDash(dash ? [width * 3, width * 2.5] : []);
  const ang = Math.atan2(by - ay, bx - ax);
  const head = Math.max(8, width * 3.2);
  const shorten = heads.end && drawn >= 1 ? head * 0.6 : 0;
  c.beginPath();
  c.moveTo(ax + (heads.start ? Math.cos(ang) * head * 0.6 : 0), ay + (heads.start ? Math.sin(ang) * head * 0.6 : 0));
  c.lineTo(ex - Math.cos(ang) * shorten, ey - Math.sin(ang) * shorten);
  c.stroke();
  c.setLineDash([]);
  if (heads.end && drawn > 0.05) drawArrowHead(c, ex, ey, ang, head);
  if (heads.start) drawArrowHead(c, ax, ay, ang + Math.PI, head);
}

/** Where the line between two boxes' centres leaves box a. */
function edgePoint(a: Frame, toward: { x: number; y: number }) {
  const cx = a.x + a.w / 2;
  const cy = a.y + a.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? a.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? a.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

export function connectorEnds(frames: Map<string, Frame>, o: SceneObject): { a: { x: number; y: number }; b: { x: number; y: number } } | null {
  const fa = o.props.from ? frames.get(o.props.from) : undefined;
  const fb = o.props.to ? frames.get(o.props.to) : undefined;
  if (!fa || !fb) return null;
  const ca = { x: fa.x + fa.w / 2, y: fa.y + fa.h / 2 };
  const cb = { x: fb.x + fb.w / 2, y: fb.y + fb.h / 2 };
  return { a: edgePoint(fa, cb), b: edgePoint(fb, ca) };
}

// ───────────── Code tinting (display only — nothing is ever run) ─────────────

const KEYWORDS = new Set(
  'def return if elif else for while in not and or is None True False class import from as with try except finally raise lambda pass break continue yield global nonlocal print function const let var new this null undefined true false int float double char void struct public private static boolean string String include using namespace std cout cin endl'.split(
    ' ',
  ),
);
function tokens(lineText: string): Array<{ t: string; k: 'kw' | 'str' | 'num' | 'com' | 'txt' }> {
  const out: Array<{ t: string; k: 'kw' | 'str' | 'num' | 'com' | 'txt' }> = [];
  const re = /(#.*$|\/\/.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+|.)/g;
  for (let m = re.exec(lineText); m; m = re.exec(lineText)) {
    if (m[1]) out.push({ t: m[1], k: 'com' });
    else if (m[2]) out.push({ t: m[2], k: 'str' });
    else if (m[3]) out.push({ t: m[3], k: 'num' });
    else if (m[4]) out.push({ t: m[4], k: KEYWORDS.has(m[4]) ? 'kw' : 'txt' });
    else out.push({ t: m[0], k: 'txt' });
    if (!m[0].length) break;
  }
  return out;
}

// ───────────── Objects ─────────────

function drawObject(x: Ctx, o: SceneObject, f: Frame) {
  const { c, theme: th } = x;
  const s = o.style;
  const W = f.w;
  const H = f.h;
  const fill = f.fill ?? s.fill;
  const stroke = s.stroke ?? th.line;
  const sw = s.strokeWidth ?? 2;
  const ink = s.color ?? th.ink;
  const accent = s.accent ?? th.accent;
  const fs = s.fontSize ?? 24;
  const fam = s.fontFamily ?? 'sans';
  const p = o.props;

  // Highlight glow behind the whole object (part highlights are drawn by the part).
  if (f.highlight > 0) {
    c.save();
    c.globalAlpha *= f.highlight * 0.9;
    c.fillStyle = f.highlightColor ?? th.warmWash;
    roundRect(c, -10, -10, W + 20, H + 20, (s.radius ?? 8) + 8);
    c.fill();
    c.strokeStyle = f.highlightColor ?? th.warm;
    c.lineWidth = 3;
    c.stroke();
    c.restore();
  }

  switch (o.type) {
    case 'text':
      textIn(c, p.text ?? '', 0, 0, W, H, fs, { weight: s.fontWeight ?? 500, color: ink, align: s.align ?? 'left', valign: 'top', family: fam, italic: s.italic, lineHeight: s.lineHeight, typed: f.typed });
      break;

    case 'rect':
    case 'ellipse':
    case 'triangle':
    case 'diamond': {
      c.beginPath();
      if (o.type === 'rect') roundRect(c, 0, 0, W, H, s.radius ?? 10);
      else if (o.type === 'ellipse') c.ellipse(W / 2, H / 2, Math.abs(W / 2), Math.abs(H / 2), 0, 0, TAU);
      else if (o.type === 'triangle') (c.moveTo(W / 2, 0), c.lineTo(W, H), c.lineTo(0, H), c.closePath());
      else (c.moveTo(W / 2, 0), c.lineTo(W, H / 2), c.lineTo(W / 2, H), c.lineTo(0, H / 2), c.closePath());
      if (fill !== 'none') {
        c.save();
        c.globalAlpha *= f.drawn;
        c.fillStyle = fill ?? th.accentWash;
        c.fill();
        c.restore();
      }
      if (sw > 0 && stroke !== 'none') {
        const per = o.type === 'ellipse' ? Math.PI * (W + H) / 2 : 2 * (W + H);
        c.strokeStyle = stroke;
        c.lineWidth = sw;
        c.setLineDash(f.drawn < 1 ? [per * f.drawn, per] : s.dash ? [sw * 4, sw * 3] : []);
        c.stroke();
        c.setLineDash([]);
      }
      if (p.text) textIn(c, p.text, 12, 8, W - 24, H - 16, fs, { weight: s.fontWeight ?? 600, color: ink, align: s.align ?? 'center', valign: 'middle', family: fam, typed: f.typed });
      break;
    }

    case 'line':
    case 'arrow': {
      const ax = (p.x1 ?? 0) * W;
      const ay = (p.y1 ?? 0.5) * H;
      const bx = (p.x2 ?? 1) * W;
      const by = (p.y2 ?? 0.5) * H;
      line(c, ax, ay, bx, by, f.drawn, s.stroke ?? th.ink, sw || 3, { start: !!p.headStart, end: o.type === 'arrow' ? p.headEnd !== false : !!p.headEnd }, s.dash);
      if (p.text) {
        c.font = font(Math.max(12, fs * 0.7), 600, fam);
        c.fillStyle = ink;
        c.textAlign = 'center';
        c.fillText(p.text, (ax + bx) / 2, (ay + by) / 2 - 10);
      }
      break;
    }

    case 'icon': {
      const d = ICONS[p.icon ?? 'star']?.d ?? ICONS.star!.d;
      const k = Math.min(W, H) / 24;
      c.save();
      c.translate((W - 24 * k) / 2, (H - 24 * k) / 2);
      c.scale(k, k);
      c.strokeStyle = s.stroke ?? accent;
      c.lineWidth = (sw || 2) / Math.max(0.5, k * 0.5) / 2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      if (f.drawn < 1) c.setLineDash([120 * f.drawn, 200]);
      c.stroke(x.host.path(d));
      c.setLineDash([]);
      c.restore();
      break;
    }

    case 'image': {
      const img = p.assetId ? x.host.image(p.assetId) : null;
      c.save();
      roundRect(c, 0, 0, W, H, s.radius ?? 8);
      c.clip();
      if (img && img.width && img.height) {
        const r = p.fit === 'cover' ? Math.max(W / img.width, H / img.height) : Math.min(W / img.width, H / img.height);
        const iw = img.width * r;
        const ih = img.height * r;
        c.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
      } else {
        c.fillStyle = th.accentWash;
        c.fillRect(0, 0, W, H);
        c.font = font(14, 500);
        c.fillStyle = th.muted;
        c.textAlign = 'center';
        c.fillText('Image', W / 2, H / 2 + 5);
      }
      c.restore();
      if (sw > 0 && s.stroke) {
        roundRect(c, 0, 0, W, H, s.radius ?? 8);
        c.strokeStyle = s.stroke;
        c.lineWidth = sw;
        c.stroke();
      }
      break;
    }

    case 'variable': {
      // name  →  [ value ]   (type)
      const labelH = Math.min(H * 0.32, fs * 1.4);
      c.font = font(fs * 0.85, 600, 'mono');
      c.fillStyle = ink;
      c.textAlign = 'left';
      c.fillText(p.name ?? 'x', 2, labelH * 0.8);
      if (p.dataType) {
        c.font = font(fs * 0.6, 500, 'sans');
        c.fillStyle = th.muted;
        c.textAlign = 'right';
        c.fillText(p.dataType, W - 2, labelH * 0.8);
      }
      const by = labelH + 6;
      roundRect(c, 0, by, W, H - by, s.radius ?? 10);
      c.fillStyle = fill ?? th.surface;
      c.fill();
      c.strokeStyle = f.highlight > 0 ? (f.highlightColor ?? th.warm) : (s.stroke ?? accent);
      c.lineWidth = sw + (f.highlight > 0 ? 1.5 : 0);
      c.stroke();
      textIn(c, p.value ?? '', 8, by, W - 16, H - by, fs, { weight: 600, color: ink, family: 'mono', typed: f.typed });
      break;
    }

    case 'memory': {
      const top = fs * 0.9;
      c.font = font(fs * 0.55, 500, 'mono');
      c.fillStyle = th.muted;
      c.textAlign = 'left';
      c.fillText(p.address ?? '0x0000', 2, top * 0.75);
      roundRect(c, 0, top, W, H - top - (p.label ? fs : 0), s.radius ?? 6);
      c.fillStyle = fill ?? th.accentWash;
      c.fill();
      c.strokeStyle = s.stroke ?? accent;
      c.lineWidth = sw;
      c.stroke();
      textIn(c, p.value ?? '', 6, top, W - 12, H - top - (p.label ? fs : 0), fs, { weight: 600, color: ink, family: 'mono', typed: f.typed });
      if (p.label) {
        c.font = font(fs * 0.6, 600, 'sans');
        c.fillStyle = ink;
        c.textAlign = 'center';
        c.fillText(p.label, W / 2, H - fs * 0.2);
      }
      break;
    }

    case 'array': {
      const vals = p.values ?? [];
      const n = Math.max(1, vals.length);
      const idxH = p.showIndex === false ? 0 : Math.min(26, H * 0.25);
      const labelW = p.label ? Math.min(W * 0.25, fs * 0.7 * (p.label.length + 1)) : 0;
      if (p.label) {
        c.font = font(fs * 0.8, 600, 'mono');
        c.fillStyle = ink;
        c.textAlign = 'left';
        c.fillText(p.label, 0, (H - idxH) / 2 + fs * 0.3);
      }
      const cw = (W - labelW) / n;
      const ch = H - idxH;
      vals.forEach((v, i) => {
        withPart(c, partOf(f, i), () => {
          const cx = labelW + i * cw;
          const hl = hlOn(f, i, p.active);
          roundRect(c, cx + 2, 0, cw - 4, ch, s.radius ?? 6);
          c.fillStyle = hl > 0 ? th.warmWash : (fill ?? th.surface);
          c.fill();
          c.strokeStyle = hl > 0 ? (f.highlightColor ?? th.warm) : (s.stroke ?? accent);
          c.lineWidth = sw + (hl > 0 ? 1 : 0);
          c.stroke();
          textIn(c, v, cx + 4, 0, cw - 8, ch, Math.min(fs, ch * 0.45), { weight: 600, color: ink, family: 'mono' });
          if (idxH) {
            c.font = font(Math.min(14, idxH * 0.6), 500, 'mono');
            c.fillStyle = th.muted;
            c.textAlign = 'center';
            c.fillText(String(i), cx + cw / 2, ch + idxH * 0.8);
          }
        });
      });
      break;
    }

    case 'linkedlist': {
      const vals = p.values ?? [];
      const n = Math.max(1, vals.length);
      const tailW = Math.min(70, W * 0.12);
      const gap = Math.min(60, (W - tailW) / n * 0.32);
      const nw = (W - tailW - gap * n) / n;
      const nh = Math.min(H, nw * 0.7);
      const ny = (H - nh) / 2;
      vals.forEach((v, i) => {
        withPart(c, partOf(f, i), () => {
          const nx = i * (nw + gap);
          const hl = hlOn(f, i, p.active);
          roundRect(c, nx, ny, nw, nh, s.radius ?? 8);
          c.fillStyle = hl > 0 ? th.warmWash : (fill ?? th.surface);
          c.fill();
          c.strokeStyle = hl > 0 ? th.warm : (s.stroke ?? accent);
          c.lineWidth = sw;
          c.stroke();
          // data | next
          c.beginPath();
          c.moveTo(nx + nw * 0.68, ny);
          c.lineTo(nx + nw * 0.68, ny + nh);
          c.stroke();
          textIn(c, v, nx + 4, ny, nw * 0.64 - 4, nh, Math.min(fs, nh * 0.42), { weight: 600, color: ink, family: 'mono' });
          c.fillStyle = s.stroke ?? accent;
          c.beginPath();
          c.arc(nx + nw * 0.84, ny + nh / 2, Math.max(3, nh * 0.07), 0, TAU);
          c.fill();
          line(c, nx + nw * 0.84, ny + nh / 2, nx + nw + gap - 2, ny + nh / 2, 1, s.stroke ?? accent, Math.max(2, sw), { end: true });
          if (i === 0 && p.label !== '') {
            c.font = font(Math.min(15, fs * 0.6), 600, 'sans');
            c.fillStyle = th.muted;
            c.textAlign = 'left';
            c.fillText(p.label || 'head', nx, ny - 8);
          }
        });
      });
      withPart(c, partOf(f, vals.length - 1), () => {
        c.font = font(Math.min(fs * 0.8, nh * 0.4), 600, 'mono');
        c.fillStyle = th.muted;
        c.textAlign = 'left';
        c.fillText('null', n * (nw + gap) + 2, ny + nh / 2 + fs * 0.25);
      });
      break;
    }

    case 'stack':
    case 'queue': {
      const vals = p.values ?? [];
      const n = Math.max(1, vals.length);
      const stack = o.type === 'stack';
      c.strokeStyle = s.stroke ?? th.ink;
      c.lineWidth = sw + 1;
      c.beginPath();
      if (stack) {
        c.moveTo(0, 0);
        c.lineTo(0, H);
        c.lineTo(W * 0.7, H);
        c.lineTo(W * 0.7, 0);
      } else {
        c.moveTo(0, H * 0.18);
        c.lineTo(W, H * 0.18);
        c.moveTo(0, H * 0.82);
        c.lineTo(W, H * 0.82);
      }
      c.stroke();
      const cap = Math.max(n, stack ? 5 : 6);
      vals.forEach((v, i) => {
        withPart(c, partOf(f, i), () => {
          const hl = hlOn(f, i, p.active);
          let bx: number, by: number, bw: number, bh: number;
          if (stack) {
            bh = (H - 8) / cap;
            bw = W * 0.7 - 12;
            bx = 6;
            by = H - 4 - (i + 1) * bh;
          } else {
            bw = (W - 8) / cap;
            bh = H * 0.64 - 12;
            bx = 4 + i * bw;
            by = H * 0.18 + 6;
          }
          roundRect(c, bx + 2, by + 2, bw - 4, bh - 4, 6);
          c.fillStyle = hl > 0 ? th.warmWash : (fill ?? th.accentWash);
          c.fill();
          c.strokeStyle = hl > 0 ? th.warm : accent;
          c.lineWidth = sw;
          c.stroke();
          textIn(c, v, bx + 4, by, bw - 8, bh, Math.min(fs, bh * 0.45), { weight: 600, color: ink, family: 'mono' });
        });
      });
      c.font = font(Math.min(16, fs * 0.65), 600, 'sans');
      c.fillStyle = th.muted;
      if (stack && vals.length) {
        const bh = (H - 8) / cap;
        const ty = H - 4 - vals.length * bh + bh / 2;
        c.textAlign = 'left';
        line(c, W, ty, W * 0.72, ty, 1, th.warm, 2.5, { end: true });
        c.fillStyle = th.warm;
        c.fillText('top', W * 0.78, ty - 8);
      } else if (!stack) {
        c.textAlign = 'left';
        c.fillText(p.label ? `${p.label} · front` : 'front', 0, H * 0.12);
        c.textAlign = 'right';
        c.fillText('rear', W, H * 0.95);
      }
      break;
    }

    case 'flow': {
      const shape = p.shape ?? 'process';
      c.beginPath();
      if (shape === 'decision') (c.moveTo(W / 2, 0), c.lineTo(W, H / 2), c.lineTo(W / 2, H), c.lineTo(0, H / 2), c.closePath());
      else if (shape === 'terminator') roundRect(c, 0, 0, W, H, H / 2);
      else if (shape === 'io') (c.moveTo(W * 0.15, 0), c.lineTo(W, 0), c.lineTo(W * 0.85, H), c.lineTo(0, H), c.closePath());
      else if (shape === 'data') {
        c.ellipse(W / 2, H * 0.12, W / 2, H * 0.12, 0, Math.PI, TAU);
        c.lineTo(W, H * 0.88);
        c.ellipse(W / 2, H * 0.88, W / 2, H * 0.12, 0, 0, Math.PI);
        c.closePath();
      } else roundRect(c, 0, 0, W, H, s.radius ?? 8);
      c.save();
      c.globalAlpha *= f.drawn;
      c.fillStyle = fill ?? (shape === 'decision' ? th.warmWash : shape === 'terminator' ? th.accentWash : th.surface);
      c.fill();
      c.restore();
      const per = 2 * (W + H);
      c.strokeStyle = f.highlight > 0 ? th.warm : (s.stroke ?? (shape === 'decision' ? th.warm : accent));
      c.lineWidth = sw + (f.highlight > 0 ? 1.5 : 0);
      c.setLineDash(f.drawn < 1 ? [per * f.drawn, per] : []);
      c.stroke();
      c.setLineDash([]);
      const pad = shape === 'decision' ? W * 0.2 : 12;
      textIn(c, p.text ?? '', pad, 4, W - pad * 2, H - 8, fs, { weight: 600, color: ink, family: fam, typed: f.typed });
      break;
    }

    case 'code': {
      const lines = (p.code ?? '').split('\n');
      const pad = 16;
      const head = 26;
      roundRect(c, 0, 0, W, H, s.radius ?? 10);
      c.fillStyle = fill ?? th.codeBg;
      c.fill();
      // window dots + language
      ['#FF5F57', '#FEBC2E', '#28C840'].forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        c.arc(pad + i * 16, head / 2 + 2, 4.5, 0, TAU);
        c.fill();
      });
      if (p.language) {
        c.font = font(12, 500, 'mono');
        c.fillStyle = '#8A8E95';
        c.textAlign = 'right';
        c.fillText(p.language, W - pad, head / 2 + 6);
      }
      const size = fs;
      const lh = size * 1.5;
      const gutter = p.lineNumbers === false ? 0 : size * 2.2;
      c.font = font(size, 400, 'mono');
      let left = f.typed < 1 ? Math.floor((p.code ?? '').replace(/\n/g, '').length * f.typed) : Infinity;
      lines.forEach((ln, i) => {
        const y = head + pad * 0.5 + i * lh;
        if (y + lh > H) return;
        withPart(c, partOf(f, i), () => {
          const hl = hlOn(f, i, p.active);
          if (hl > 0) {
            c.save();
            c.globalAlpha *= Math.min(1, hl);
            c.fillStyle = 'rgba(245,215,110,0.18)';
            c.fillRect(4, y, W - 8, lh);
            c.fillStyle = '#F5D76E';
            c.fillRect(4, y, 3, lh);
            c.restore();
          }
          if (gutter) {
            c.font = font(size * 0.85, 400, 'mono');
            c.fillStyle = '#6B6F76';
            c.textAlign = 'right';
            c.fillText(String(i + 1), pad + gutter - size * 0.8, y + lh * 0.72);
          }
          c.font = font(size, 400, 'mono');
          c.textAlign = 'left';
          let tx = pad + gutter;
          const show = left === Infinity ? ln : ln.slice(0, Math.max(0, left));
          if (left !== Infinity) left -= Math.min(ln.length, Math.max(0, left));
          let shown = 0;
          for (const tk of tokens(ln)) {
            if (shown >= show.length) break;
            const part = tk.t.slice(0, show.length - shown);
            shown += tk.t.length;
            c.fillStyle = tk.k === 'kw' ? '#C8A6FF' : tk.k === 'str' ? '#9BD39A' : tk.k === 'num' ? '#F2B26B' : tk.k === 'com' ? '#7C808A' : (s.color ?? th.codeInk);
            c.fillText(part, tx, y + lh * 0.72);
            tx += c.measureText(part).width;
          }
        });
      });
      break;
    }

    case 'table': {
      const rows = p.rows ?? [];
      const nr = Math.max(1, rows.length);
      const nc = Math.max(1, ...rows.map((r) => r.length));
      const rh = H / nr;
      const cw = W / nc;
      roundRect(c, 0, 0, W, H, s.radius ?? 8);
      c.fillStyle = fill ?? th.surface;
      c.fill();
      rows.forEach((r, i) => {
        withPart(c, partOf(f, i), () => {
          const head = p.header !== false && i === 0;
          const hl = hlOn(f, i, p.active);
          if (head || hl > 0) {
            c.fillStyle = head ? th.accentWash : th.warmWash;
            c.fillRect(0, i * rh, W, rh);
          }
          r.forEach((cell, j) => textIn(c, cell, j * cw + 8, i * rh, cw - 16, rh, Math.min(fs, rh * 0.42), { weight: head ? 700 : 500, color: ink, family: fam }));
          c.strokeStyle = th.line;
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(0, (i + 1) * rh);
          c.lineTo(W, (i + 1) * rh);
          c.stroke();
        });
      });
      c.strokeStyle = th.line;
      for (let j = 1; j < nc; j++) {
        c.beginPath();
        c.moveTo(j * cw, 0);
        c.lineTo(j * cw, H);
        c.stroke();
      }
      roundRect(c, 0, 0, W, H, s.radius ?? 8);
      c.strokeStyle = s.stroke ?? th.line;
      c.lineWidth = sw;
      c.stroke();
      break;
    }

    case 'chart': {
      const data = p.data ?? [];
      const labels = p.labels ?? [];
      const max = Math.max(1, ...data.map((v) => Math.abs(v)));
      const type = p.chartType ?? 'column';
      const series = th.series;
      if (type === 'pie') {
        const total = data.reduce((a, b) => a + Math.max(0, b), 0) || 1;
        const r = Math.min(W * 0.32, H / 2 - 4);
        let a0 = -Math.PI / 2;
        data.forEach((v, i) => {
          const share = (Math.max(0, v) / total) * TAU * partOf(f, i);
          c.beginPath();
          c.moveTo(r + 4, H / 2);
          c.arc(r + 4, H / 2, r, a0, a0 + share);
          c.closePath();
          c.fillStyle = series[i % series.length]!;
          c.fill();
          a0 += (Math.max(0, v) / total) * TAU;
          c.fillStyle = series[i % series.length]!;
          c.fillRect(r * 2 + 30, 10 + i * 30, 14, 14);
          c.font = font(Math.min(18, fs * 0.7), 500);
          c.fillStyle = ink;
          c.textAlign = 'left';
          c.fillText(`${labels[i] ?? ''} · ${v}`, r * 2 + 52, 22 + i * 30);
        });
        break;
      }
      const base = H - 28;
      c.strokeStyle = th.line;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(0, base);
      c.lineTo(W, base);
      c.stroke();
      const n = Math.max(1, data.length);
      const slot = W / n;
      if (type === 'line') {
        c.strokeStyle = series[0]!;
        c.lineWidth = 3;
        c.beginPath();
        let started = false;
        data.forEach((v, i) => {
          const pp = partOf(f, i);
          if (pp <= 0) return;
          const px = slot * i + slot / 2;
          const py = base - (v / max) * (base - 20) * pp;
          if (!started) (c.moveTo(px, py), (started = true));
          else c.lineTo(px, py);
        });
        c.stroke();
      }
      data.forEach((v, i) => {
        const pp = partOf(f, i);
        const px = slot * i;
        const bh = (v / max) * (base - 24) * pp;
        const hl = hlOn(f, i, p.active);
        if (type !== 'line') {
          roundRect(c, px + slot * 0.18, base - bh, slot * 0.64, bh, 4);
          c.fillStyle = hl > 0 ? th.warm : series[i % series.length]!;
          c.fill();
        } else if (pp > 0) {
          c.fillStyle = series[0]!;
          c.beginPath();
          c.arc(px + slot / 2, base - bh, 5, 0, TAU);
          c.fill();
        }
        c.font = font(Math.min(16, fs * 0.6), 500);
        c.textAlign = 'center';
        c.fillStyle = th.muted;
        c.fillText(labels[i] ?? '', px + slot / 2, H - 6);
        if (pp > 0.6) {
          c.fillStyle = ink;
          c.font = font(Math.min(16, fs * 0.6), 600);
          c.fillText(String(v), px + slot / 2, base - bh - 8);
        }
      });
      break;
    }

    case 'timeline': {
      const items = p.items ?? [];
      const n = Math.max(1, items.length);
      const ly = H * 0.38;
      c.strokeStyle = s.stroke ?? th.line;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, ly);
      c.lineTo(W * f.drawn, ly);
      c.stroke();
      const slot = W / n;
      items.forEach((it, i) => {
        withPart(c, partOf(f, i), () => {
          const cx = slot * i + slot / 2;
          const hl = hlOn(f, i, p.active);
          c.fillStyle = hl > 0 ? th.warm : accent;
          c.beginPath();
          c.arc(cx, ly, 9, 0, TAU);
          c.fill();
          c.fillStyle = th.surface;
          c.beginPath();
          c.arc(cx, ly, 4, 0, TAU);
          c.fill();
          textIn(c, it.title, cx - slot / 2 + 6, 0, slot - 12, ly - 16, Math.min(fs, 26), { weight: 700, color: ink });
          if (it.text) textIn(c, it.text, cx - slot / 2 + 6, ly + 20, slot - 12, H - ly - 20, Math.min(fs * 0.7, 18), { weight: 500, color: th.muted, valign: 'top' });
        });
      });
      break;
    }

    case 'steps': {
      const items = p.items ?? [];
      const n = Math.max(1, items.length);
      const rh = H / n;
      items.forEach((it, i) => {
        withPart(c, partOf(f, i), () => {
          const y = i * rh;
          const hl = hlOn(f, i, p.active);
          if (hl > 0) {
            c.save();
            c.globalAlpha *= Math.min(1, hl);
            roundRect(c, 0, y + 3, W, rh - 6, 10);
            c.fillStyle = th.warmWash;
            c.fill();
            c.restore();
          }
          const r = Math.min(rh * 0.32, 18);
          c.fillStyle = hl > 0 ? th.warm : accent;
          c.beginPath();
          c.arc(r + 8, y + rh / 2, r, 0, TAU);
          c.fill();
          c.font = font(r, 700);
          c.fillStyle = '#FFFFFF';
          c.textAlign = 'center';
          c.fillText(String(i + 1), r + 8, y + rh / 2 + r * 0.35);
          const tx = r * 2 + 24;
          if (it.text) {
            textIn(c, it.title, tx, y + 2, W - tx - 8, rh * 0.5, Math.min(fs, rh * 0.32), { weight: 700, color: ink, align: 'left' });
            textIn(c, it.text, tx, y + rh * 0.45, W - tx - 8, rh * 0.5, Math.min(fs * 0.75, rh * 0.25), { weight: 500, color: th.muted, align: 'left' });
          } else textIn(c, it.title, tx, y, W - tx - 8, rh, Math.min(fs, rh * 0.4), { weight: 600, color: ink, align: 'left' });
        });
      });
      break;
    }

    case 'tree': {
      const vals = p.values ?? [];
      const parents = p.parents ?? vals.map((_, i) => (i === 0 ? -1 : Math.floor((i - 1) / 2)));
      const depth = vals.map((_, i) => {
        let d = 0;
        for (let k = parents[i] ?? -1; k >= 0 && d < 20; k = parents[k] ?? -1) d++;
        return d;
      });
      const levels = Math.max(1, ...depth.map((d) => d + 1));
      const byLevel: number[][] = Array.from({ length: levels }, () => []);
      depth.forEach((d, i) => byLevel[d]!.push(i));
      const pos = new Map<number, { x: number; y: number }>();
      const r = Math.min(H / levels / 3, W / Math.max(...byLevel.map((l) => l.length)) / 3, 34);
      byLevel.forEach((ids, d) => ids.forEach((id, k) => pos.set(id, { x: (W / ids.length) * (k + 0.5), y: r + d * ((H - 2 * r) / Math.max(1, levels - 1)) })));
      vals.forEach((_, i) => {
        const pi = parents[i] ?? -1;
        const a = pos.get(i)!;
        const b = pi >= 0 ? pos.get(pi) : undefined;
        if (b) withPart(c, partOf(f, i), () => line(c, b.x, b.y + r, a.x, a.y - r, 1, th.line, 2.5, {}));
      });
      vals.forEach((v, i) => {
        const a = pos.get(i)!;
        withPart(c, partOf(f, i), () => {
          const hl = hlOn(f, i, p.active);
          c.beginPath();
          c.arc(a.x, a.y, r, 0, TAU);
          c.fillStyle = hl > 0 ? th.warmWash : (fill ?? th.surface);
          c.fill();
          c.strokeStyle = hl > 0 ? th.warm : accent;
          c.lineWidth = sw;
          c.stroke();
          textIn(c, v, a.x - r, a.y - r, r * 2, r * 2, Math.min(fs, r * 0.8), { weight: 600, color: ink, family: 'mono' });
        });
      });
      break;
    }

    case 'callout': {
      const tail = p.tail ?? 'down';
      const t = 16;
      roundRect(c, 0, 0, W, H, s.radius ?? 12);
      c.fillStyle = fill ?? th.warmWash;
      c.fill();
      c.beginPath();
      if (tail === 'down') (c.moveTo(W * 0.2, H - 1), c.lineTo(W * 0.2 + t, H - 1), c.lineTo(W * 0.2 + 2, H + t));
      else if (tail === 'up') (c.moveTo(W * 0.2, 1), c.lineTo(W * 0.2 + t, 1), c.lineTo(W * 0.2 + 2, -t));
      else if (tail === 'left') (c.moveTo(1, H * 0.4), c.lineTo(1, H * 0.4 + t), c.lineTo(-t, H * 0.4 + 2));
      else (c.moveTo(W - 1, H * 0.4), c.lineTo(W - 1, H * 0.4 + t), c.lineTo(W + t, H * 0.4 + 2));
      c.closePath();
      c.fill();
      c.fillStyle = s.stroke ?? th.warm;
      c.fillRect(0, 8, 4, H - 16);
      textIn(c, p.text ?? '', 18, 8, W - 30, H - 16, fs, { weight: 500, color: ink, align: s.align ?? 'left', family: fam, typed: f.typed });
      break;
    }

    case 'connector':
      break; // drawn in scene space (drawConnector)
  }
}

function drawConnector(x: Ctx, o: SceneObject, f: Frame) {
  const ends = connectorEnds(x.frames, o);
  if (!ends) return;
  const { c, theme } = x;
  c.save();
  c.globalAlpha *= f.opacity;
  line(c, ends.a.x, ends.a.y, ends.b.x, ends.b.y, f.drawn, o.style.stroke ?? theme.ink, o.style.strokeWidth ?? 3, { end: o.props.headEnd !== false, start: !!o.props.headStart }, o.style.dash);
  if (o.props.text) {
    c.font = font(Math.max(12, (o.style.fontSize ?? 18) * 0.8), 600);
    c.fillStyle = o.style.color ?? theme.ink;
    c.textAlign = 'center';
    c.fillText(o.props.text, (ends.a.x + ends.b.x) / 2, (ends.a.y + ends.b.y) / 2 - 10);
  }
  c.restore();
}

/** Everything's frame at scene time t (connectors need the frames of what they join). */
export function sceneFrames(doc: AnimationDoc, scene: Scene, t: number) {
  const frames = new Map<string, Frame>();
  for (const o of scene.objects) frames.set(o.id, evaluate(o, scene, doc.width, doc.height, t));
  return frames;
}

export function drawScene(c: Ctx2D, doc: AnimationDoc, scene: Scene, t: number, host: RenderHost, opts: { skip?: Set<string> } = {}) {
  const theme = themeOf(doc.theme);
  c.save();
  c.fillStyle = scene.background || theme.background;
  c.fillRect(0, 0, doc.width, doc.height);
  const frames = sceneFrames(doc, scene, t);
  const x: Ctx = { c, theme, host, frames, scene };
  for (const o of scene.objects) {
    const f = frames.get(o.id)!;
    if (!f.visible || f.opacity <= 0 || opts.skip?.has(o.id)) continue;
    if (o.type === 'connector') {
      drawConnector(x, o, f);
      continue;
    }
    c.save();
    c.globalAlpha = f.opacity;
    c.translate(f.x + f.w / 2, f.y + f.h / 2);
    if (f.rotation) c.rotate((f.rotation * Math.PI) / 180);
    if (f.scaleX !== 1 || f.scaleY !== 1) c.scale(f.scaleX || 0.0001, f.scaleY || 0.0001);
    c.translate(-f.w / 2, -f.h / 2);
    if (f.reveal < 1) {
      const r = Math.max(0, f.reveal);
      c.beginPath();
      if (f.revealDir === 'right') c.rect(-20, -20, (f.w + 40) * r, f.h + 40);
      else if (f.revealDir === 'left') c.rect(f.w + 20 - (f.w + 40) * r, -20, (f.w + 40) * r, f.h + 40);
      else if (f.revealDir === 'down') c.rect(-20, -20, f.w + 40, (f.h + 40) * r);
      else c.rect(-20, f.h + 20 - (f.h + 40) * r, f.w + 40, (f.h + 40) * r);
      c.clip();
    }
    drawObject(x, o, f);
    c.restore();
  }
  c.restore();
  return frames;
}

/**
 * One moment of the whole project on the project clock. A scene's transition plays over its first `transition.duration`
 * ms, over the previous scene's last frame — so the total length is just the scenes added up.
 */
export function drawProject(c: Ctx2D, doc: AnimationDoc, T: number, host: RenderHost) {
  if (!doc.scenes.length) {
    c.fillStyle = themeOf(doc.theme).background;
    c.fillRect(0, 0, doc.width, doc.height);
    return;
  }
  const { index, t } = locate(doc, T);
  const scene = doc.scenes[index]!;
  const tr = scene.transition;
  const prev = index > 0 ? doc.scenes[index - 1]! : null;
  if (!prev || tr.type === 'none' || tr.duration <= 0 || t >= tr.duration) {
    drawScene(c, doc, scene, t, host);
    return;
  }
  const p = Math.min(1, Math.max(0, t / tr.duration));
  const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  drawScene(c, doc, prev, prev.duration, host);
  c.save();
  const W = doc.width;
  const H = doc.height;
  const dir = tr.direction ?? 'left';
  if (tr.type === 'fade') c.globalAlpha = e;
  else if (tr.type === 'slide') c.translate(dir === 'left' ? W * (1 - e) : dir === 'right' ? -W * (1 - e) : 0, dir === 'up' ? H * (1 - e) : dir === 'down' ? -H * (1 - e) : 0);
  else if (tr.type === 'wipe') {
    c.beginPath();
    c.rect(0, 0, W * e, H);
    c.clip();
  } else if (tr.type === 'zoom') {
    c.globalAlpha = e;
    const k = 0.85 + 0.15 * e;
    c.translate((W * (1 - k)) / 2, (H * (1 - k)) / 2);
    c.scale(k, k);
  }
  drawScene(c, doc, scene, t, host);
  c.restore();
}
