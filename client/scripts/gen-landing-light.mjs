// Generates the landing page light theme from the dark stylesheets.
// Every rule that uses a colour is copied under .k-site[data-theme=light] with the colour mapped:
// dark surfaces -> near-white, light text -> dark ink, pastel accents -> deeper accents,
// white hairlines -> ink hairlines, black shadows -> soft tinted shadows.
// Run after editing kalvi-landing.css or product-journeys.css:
//   node client/scripts/gen-landing-light.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/components/marketing');
const sources = ['kalvi-landing.css', 'product-journeys.css', 'coding-mosaic.css', 'lesson-resources.css', 'platform-mosaic.css', 'scroll-depth.css', 'nav-modules.css', 'chapters.css'];
const SCOPE = '.k-site[data-theme=light]';
// Code editors stay dark in the light theme (they read as a real IDE), and lesson paper / file badges / the video player
// look the same in both themes, so their rules are not mapped.
const KEEP_DARK = /\.k-(editor|code-(?!art)|line-no|console|run(?![\w-])|replay|language-switch|caret|token)|\.kr-(doc|badge)/;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb(h, s, l) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
function lerpPoints(x, pts) {
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  return pts[pts.length - 1][1];
}
const fmt = (r, g, b, a) => a >= 0.999 ? '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('') : `rgba(${r},${g},${b},${+a.toFixed(3)})`;

function mapColor(r, g, b, a = 1, prop = '') {
  const [h, s, l] = rgbToHsl(r, g, b);
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  // black overlays / shadows
  if (Math.max(r, g, b) < 12 && a < 1) return fmt(46, 36, 92, clamp(a * 0.4, 0.03, 0.22));
  // white hairlines and glass fills
  if (l > 0.85 && chroma < 0.12 && a < 1) return fmt(28, 22, 52, clamp(a * 1.15, 0, 1));
  // dark surfaces -> light surfaces (elevated dark = whiter light)
  if (l <= 0.25) {
    const nl = clamp(0.962 + (l / 0.25) * 0.05, 0, 1);
    const [nr, ng, nb] = hslToRgb(h, Math.min(s, 0.35), nl);
    return fmt(nr, ng, nb, a);
  }
  // saturated accents -> deeper accents with readable contrast
  // softly tinted text (lavender greys) reads as plain ink in light mode
  const tintedText = prop === 'color' && chroma < 0.2 && l > 0.45;
  if (chroma >= 0.12 && !tintedText) {
    const nl = clamp(1.1 - l * 0.7, 0.36, 0.54);
    const [nr, ng, nb] = hslToRgb(h, clamp(s * 0.72, 0.3, 0.62), nl);
    return fmt(nr, ng, nb, a);
  }
  // neutral greys / text -> ink
  const nl = lerpPoints(l, [[0.25, 0.86], [0.5, 0.56], [0.65, 0.42], [0.8, 0.28], [1, 0.1]]);
  const [nr, ng, nb] = hslToRgb(h, Math.min(s, tintedText ? 0.1 : 0.18), nl);
  return fmt(nr, ng, nb, a);
}

const NAMED = { white: [255, 255, 255], black: [0, 0, 0] };
function mapValue(value, prop) {
  let changed = false;
  const toRgb = hex => { if (hex.length <= 4) hex = hex.split('').map(c => c + c).join(''); const n = [0, 2, 4, 6].map(i => parseInt(hex.slice(i, i + 2) || 'ff', 16)); return [n[0], n[1], n[2], n[3] / 255]; };
  // one pass, so a mapped colour is never mapped again
  let out = value.replace(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+%?))?\s*\)|(?<=^|[\s:,(])(white|black)(?=$|[\s;,)!])/g, (m, hex, r, g, b, a, name) => {
    changed = true;
    if (hex) return mapColor(...toRgb(hex), prop);
    if (name) return mapColor(...NAMED[name], 1, prop);
    const alpha = a === undefined ? 1 : a.endsWith('%') ? parseFloat(a) / 100 : parseFloat(a);
    return mapColor(+r, +g, +b, alpha, prop);
  });
  // "--x-rgb:183,165,239" channel triples
  if (/-rgb$/.test(prop)) {
    const t = value.match(/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/);
    if (t) { changed = true; const c = mapColor(+t[1], +t[2], +t[3]); const n = c.slice(1).match(/../g).map(x => parseInt(x, 16)); out = n.join(','); }
  }
  // accents set inline from the components: deepen them for light backgrounds
  out = out.replace(/var\(--(feature-color|journey-accent|platform-color|c|p|g|m)\)/g, (m) => { changed = true; return `oklch(from ${m} min(l, 0.5) calc(c * 1.7) h)`; });
  return changed ? out : null;
}

function scopeSelector(sel) {
  return sel.split(',').map(part => {
    const s = part.trim();
    if (!s) return s;
    if (/^(html|body):has\(\.k-site\)/.test(s)) return s.replace('.k-site)', `${SCOPE})`);
    if (s.startsWith('.k-site') && !/^\.k-site-/.test(s)) return SCOPE + s.slice('.k-site'.length);
    return `${SCOPE} ${s}`;
  }).join(',');
}

// minimal CSS block parser for minified stylesheets
function parse(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  function block() {
    const items = [];
    while (i < css.length) {
      while (i < css.length && /\s/.test(css[i])) i++;
      if (css[i] === '}') { i++; return items; }
      if (i >= css.length) break;
      const start = i;
      while (i < css.length && css[i] !== '{' && css[i] !== ';' && css[i] !== '}') i++;
      const head = css.slice(start, i).trim();
      if (css[i] === ';') { i++; items.push({ at: head }); continue; }
      if (css[i] === '}') continue;
      i++; // {
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@container')) items.push({ head, children: block() });
      else if (head.startsWith('@')) { // keyframes / font-face: copy raw
        let depth = 1; const s = i;
        while (i < css.length && depth) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
        items.push({ head, raw: css.slice(s, i - 1) });
      } else {
        const s = i; while (i < css.length && css[i] !== '}') i++;
        items.push({ sel: head, body: css.slice(s, i) }); i++;
      }
    }
    return items;
  }
  return block();
}

function splitDecls(body) {
  const out = []; let depth = 0, cur = '';
  for (const ch of body) {
    if (ch === '(') depth++; if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map(d => d.trim()).filter(Boolean);
}

const lightKeyframes = [];
function emit(items) {
  let out = '';
  for (const it of items) {
    if (it.children) { const inner = emit(it.children); if (inner) out += `${it.head}{${inner}}\n`; }
    else if (it.raw !== undefined && it.head.startsWith('@keyframes')) {
      const name = it.head.split(/\s+/)[1];
      const mapped = it.raw.replace(/([^{}]+)\{([^}]*)\}/g, (m, k, b) => `${k}{${splitDecls(b).map(d => { const p = d.slice(0, d.indexOf(':')).trim(); const v = mapValue(d.slice(d.indexOf(':') + 1), p); return `${p}:${v ?? d.slice(d.indexOf(':') + 1)}`; }).join(';')}}`);
      if (mapped !== it.raw) lightKeyframes.push(name), out += `@keyframes ${name}-light{${mapped}}\n`;
    } else if (it.sel) {
      if (/^@/.test(it.sel)) continue;
      if (KEEP_DARK.test(it.sel)) continue;
      const decls = [];
      for (const d of splitDecls(it.body)) {
        const c = d.indexOf(':'); if (c < 0) continue;
        const prop = d.slice(0, c).trim(), val = d.slice(c + 1);
        if (prop === 'color-scheme') { decls.push('color-scheme:light'); continue; }
        if (/^(animation|animation-name)$/.test(prop) && lightKeyframes.some(k => new RegExp(`\\b${k}\\b`).test(val))) {
          decls.push(`${prop}:${lightKeyframes.reduce((v, k) => v.replace(new RegExp(`\\b${k}\\b`), `${k}-light`), val)}`); continue;
        }
        const mapped = mapValue(val, prop);
        if (mapped !== null) decls.push(`${prop}:${mapped}`);
      }
      // a re-declared `background` shorthand resets background-clip: keep gradient text clipped to the text
      if (decls.some(d => d.startsWith('background:'))) {
        for (const d of splitDecls(it.body)) if (/^\s*(-webkit-)?background-clip\s*:/.test(d)) decls.push(d.trim());
      }
      if (decls.length) out += `${scopeSelector(it.sel)}{${decls.join(';')}}\n`;
    }
  }
  return out;
}

let result = '/* GENERATED by client/scripts/gen-landing-light.mjs from the dark stylesheets. Do not edit; hand tweaks live in kalvi-landing-light-tune.css. */\n';
for (const file of sources) {
  const items = parse(readFileSync(join(dir, file), 'utf8'));
  // keyframes first so rules referencing them can be renamed
  const kf = items.filter(x => x.raw !== undefined && x.head.startsWith('@keyframes'));
  const kfOut = emit(kf);
  const rest = emit(items.filter(x => !(x.raw !== undefined)).filter(x => !(x.children && /print/.test(x.head))));
  result += `\n/* from ${file} */\n` + kfOut + rest;
}
writeFileSync(join(dir, 'kalvi-landing-light.css'), result);
console.log('wrote kalvi-landing-light.css', result.length, 'bytes; light keyframes:', lightKeyframes.join(', ') || 'none');
