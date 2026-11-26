'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import './campus-hero.css';

const spreads = [
  { id: 0, name: 'Learning', title: ['Inside an', 'array.'], label: 'COMPUTING', section: 'LESSON', caption: 'A student follows an index to find a value in an array.' },
  { id: 1, name: 'Hall booking', title: ['Before the', 'doors open.'], label: 'CAMPUS OPERATIONS', section: 'FLOOR PLAN', caption: 'A hall in-charge approves the booking and the team prepares the room.' },
  { id: 2, name: 'Career', title: ['Ready for', 'the role.'], label: 'CAREER SERVICES', section: 'SKILL REVIEW', caption: 'A placement team compares the skills a drive needs with the skills students have.' },
] as const;

type SpreadIndex = typeof spreads[number]['id'];
type Pen = CanvasRenderingContext2D;
const INK = '#332145';
const VIOLET = '#7953ba';
const CORAL = '#f18a75';

function shape(p: Pen, color: string, points: [number, number][]) {
  p.beginPath();
  points.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y));
  p.closePath();
  p.fillStyle = color;
  p.fill();
}

function label(p: Pen, value: string, x: number, y: number, size = 8.5, color = INK, face = 'KalviCode, monospace') {
  p.font = `${size}px ${face}`;
  p.fillStyle = color;
  p.fillText(value, x, y);
}

function rule(p: Pen, x: number, y: number, x2: number, y2: number, color = '#635769', width = 1) {
  p.strokeStyle = color;
  p.lineWidth = width;
  p.beginPath();
  p.moveTo(x, y);
  p.lineTo(x2, y2);
  p.stroke();
}

function leftPrint(p: Pen, index: SpreadIndex) {
  const spread = spreads[index];
  label(p, 'kalvi.', 16, 33, 28, INK, 'KalviDisplay, sans-serif');
  rule(p, 16, 43, 190, 43);
  label(p, spread.label, 17, 62);
  p.save();
  p.font = 'italic 46px Georgia, serif';
  p.fillStyle = INK;
  spread.title.forEach((line, i) => p.fillText(line, 14, 134 + i * 47, 176));
  p.restore();
  rule(p, 17, 208, 190, 208, '#9c8792');
  label(p, (['VALUES & INDICES', 'MAIN AUDITORIUM', 'FRONTEND DEVELOPER'] as const)[index], 17, 227, 9);
  label(p, (['Sample lesson', 'Sample booking', 'Sample cohort'] as const)[index], 17, 245, 12, '#5f5064', 'Georgia, serif');
  // Small printer's ornament on the contents page.
  for (let i = 0; i < 9; i++) {
    p.save();
    p.translate(166, 264);
    p.rotate(i * Math.PI / 9);
    rule(p, -16, 0, 16, 0, VIOLET, 1.25);
    p.restore();
  }
  label(p, '0' + (index * 2 + 1), 17, 287, 9);
}

function arrayPrint(p: Pen) {
  label(p, 'Index lookup', 15, 78, 24, INK, 'Georgia, serif');
  const values = [12, 24, 36, 48];
  values.forEach((v, i) => {
    const x = 16 + i * 44;
    label(p, String(i), x + 14, 125, 9);
    p.fillStyle = i === 2 ? '#7447b4' : '#f2e9e1';
    p.strokeStyle = i === 2 ? '#7447b4' : INK;
    p.lineWidth = 1.2;
    p.fillRect(x, 134, 39, 42);
    p.strokeRect(x, 134, 39, 42);
    label(p, String(v), x + 7, 162, 20, i === 2 ? '#fff7e9' : INK, 'Georgia, serif');
  });
  rule(p, 123, 182, 123, 195, VIOLET, 1.5);
  rule(p, 123, 195, 57, 195, VIOLET, 1.5);
  rule(p, 57, 195, 57, 206, VIOLET, 1.5);
  label(p, 'values[2] = 36', 24, 228, 15, INK);
  rule(p, 24, 236, 152, 236, CORAL, 3);
}

function hallPrint(p: Pen) {
  label(p, 'Seat plan', 15, 78, 24, INK, 'Georgia, serif');
  p.fillStyle = VIOLET;
  p.fillRect(57, 96, 99, 12);
  label(p, 'STAGE', 94, 105, 7, '#fff');
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 12; col++) {
      const x = 23 + col * 13 + (col > 5 ? 9 : 0);
      const y = 122 + row * 15 + Math.abs(5.5 - col) * 1.1;
      p.fillStyle = row % 2 ? '#8967ae' : '#b49bc8';
      p.fillRect(x, y, 9, 8);
      rule(p, x, y + 9, x + 9, y + 9, INK, 1.3);
    }
  }
  rule(p, 19, 208, 190, 208);
  label(p, 'AV + facilities ready', 20, 229, 12, INK);
}

function careerPrint(p: Pen) {
  label(p, 'Skill coverage', 15, 78, 23, INK, 'Georgia, serif');
  const bars = [['HTML', 35], ['CSS', 30], ['JavaScript', 28], ['React', 18]] as const;
  bars.forEach(([name, covered], i) => {
    const y = 102 + 34 * i;
    label(p, name, 17, y + 7, 9);
    label(p, `${covered}/40`, 155, y + 7, 9);
    p.fillStyle = '#ddd1dd';
    p.fillRect(17, y + 13, 171, 8);
    p.fillStyle = i === 3 ? '#a64d46' : '#7c5d98';
    p.fillRect(17, y + 13, 171 * covered / 40, 8);
  });
  label(p, 'Students with each skill', 17, 251, 10, INK, 'Georgia, serif');
}

// Local page coordinates keep the print, edge shadows and curved paper on the same plane.
function paperPath(p: Pen, left: boolean) {
  p.beginPath();
  p.moveTo(0, 6);
  p.quadraticCurveTo(100, left ? -13 : -19, 207, 6);
  p.lineTo(207, 298);
  p.quadraticCurveTo(98, left ? 277 : 270, 0, 298);
  p.closePath();
}

// The flat pages and the turning leaf share the exact same printed artwork.
const PAGE_WIDTH = 207;
const PAGE_TOP = -12;
const TEXTURE_HEIGHT = 312;
const TEXTURE_SCALE = 2;
type PageTextures = Map<string, HTMLCanvasElement>;

function pageTexture(textures: PageTextures, left: boolean, index: SpreadIndex) {
  const key = `${index}-${left}`;
  const cached = textures.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_WIDTH * TEXTURE_SCALE;
  canvas.height = TEXTURE_HEIGHT * TEXTURE_SCALE;
  const p = canvas.getContext('2d');
  if (!p) return canvas;
  p.scale(TEXTURE_SCALE, TEXTURE_SCALE);
  p.translate(0, -PAGE_TOP);
  paperPath(p, left);
  const paper = p.createLinearGradient(0, 0, 207, 0);
  if (left) {
    paper.addColorStop(0, '#f0e3cd'); paper.addColorStop(.52, '#fffae8');
    paper.addColorStop(.9, '#f1e7d6'); paper.addColorStop(1, '#b0a093');
  } else {
    paper.addColorStop(0, '#b4a198'); paper.addColorStop(.11, '#f4e6d4');
    paper.addColorStop(.45, '#fff6e2'); paper.addColorStop(1, '#efe0ca');
  }
  p.fillStyle = paper;
  p.fill();
  p.save();
  p.clip();
  // Deterministic paper tooth stays stationary while the book opens.
  p.fillStyle = '#5a402817';
  for (let g = 0; g < 950; g++) p.fillRect((g * 173.59) % 208, (g * 71.63) % 300, 1.2, .65);
  if (left) leftPrint(p, index);
  else {
    label(p, spreads[index].section, 16, 31, 8.5);
    rule(p, 16, 43, 190, 43);
    ([arrayPrint, hallPrint, careerPrint] as const)[index](p);
    label(p, '0' + (2 + index * 2), 175, 286, 9);
  }
  p.restore();
  textures.set(key, canvas);
  return canvas;
}

function drawFace(p: Pen, textures: PageTextures, left: boolean, index: SpreadIndex) {
  p.drawImage(pageTexture(textures, left, index), 0, PAGE_TOP, PAGE_WIDTH, TEXTURE_HEIGHT);
}

type PageTurn = { from: SpreadIndex; to: SpreadIndex; fraction: number };

// Project a flexible sheet in narrow strips, measuring each strip from the binding.
// Strips that roll past vertical show the print on the reverse of this same leaf.
function drawTurningLeaf(p: Pen, textures: PageTextures, turn: PageTurn) {
  const forward = turn.to > turn.from;
  const direction = forward ? 1 : -1;
  const time = turn.fraction;
  const eased = time * time * (3 - 2 * time);
  const curl = Math.sin(Math.PI * eased);
  const front = pageTexture(textures, !forward, turn.from);
  const back = pageTexture(textures, forward, turn.to);
  const count = 64;
  const step = PAGE_WIDTH / count;
  let x = 0, y = 0;
  const strips = [];
  for (let i = 0; i < count; i++) {
    const u = (i + .5) / count;
    const theta = Math.PI * eased + curl * (u - .36) * 1.04;
    const facing = Math.cos(theta);
    const dx = direction * 1.04 * step * facing;
    const tilt = .205 + direction * .015 * facing;
    const dy = -step * (tilt + .33 * Math.sin(theta));
    strips.push({ i, x, y, dx, dy, facing, lift: Math.sin(theta) });
    x += dx;
    y += dy;
  }
  p.save();
  // Cast an angled shadow onto the open spread as the outer edge rises.
  p.beginPath();
  p.moveTo(0, 6);
  const shadowX = x + direction * curl * 53;
  p.quadraticCurveTo(shadowX * .55, -31 * curl, shadowX, -Math.abs(x) * .19 + 5);
  p.lineTo(shadowX, 319 - Math.abs(x) * .19);
  p.quadraticCurveTo(shadowX * .55, 293, 0, 321);
  p.closePath();
  p.shadowColor = 'rgba(52, 26, 49, .28)';
  p.shadowBlur = 14 * curl;
  p.fillStyle = `rgba(58, 29, 48, ${curl * .24})`;
  p.fill();
  p.restore();

  for (const strip of strips) {
    if (Math.abs(strip.dx) < .002) continue;
    const frontVisible = strip.facing >= 0;
    const left = frontVisible ? !forward : forward;
    const texture = frontVisible ? front : back;
    const pixelStart = (left ? count - strip.i - 1 : strip.i) * step;
    p.save();
    // u travels away from the spine. A left face's ink reads towards it.
    const startX = left ? strip.x + strip.dx : strip.x;
    const startY = left ? strip.y + strip.dy : strip.y;
    const sign = left ? -1 : 1;
    p.transform(sign * strip.dx / step, sign * strip.dy / step, 0, 1.08, startX, startY);
    // A subpixel overlap prevents hairline gaps along projected adjacent strips.
    p.drawImage(texture, pixelStart * TEXTURE_SCALE, 0, step * TEXTURE_SCALE, texture.height,
      0, PAGE_TOP, step + .16, TEXTURE_HEIGHT);
    const middle = (pixelStart + step * .5) / PAGE_WIDTH;
    const arc = 4 * middle * (1 - middle);
    const top = 6 - arc * (left ? 9.5 : 12.5);
    const bottom = 298 - arc * (left ? 10.5 : 14);
    p.fillStyle = frontVisible
      ? `rgba(82, 53, 83, ${strip.lift * .21})`
      : `rgba(253, 238, 210, ${strip.lift * .38})`;
    p.fillRect(0, top, step + .16, bottom - top);
    p.restore();
  }
  if (curl > .01) rule(p, x, y + 6.5, x, y + 321, `rgba(255, 245, 217, ${curl * .94})`, 1.5);
}

function drawBook(p: Pen, textures: PageTextures, index: SpreadIndex, progress: number, turn?: PageTurn) {
  const forward = turn && turn.to > turn.from;
  const leftIndex = turn ? (forward ? turn.from : turn.to) : index;
  const rightIndex = turn ? (forward ? turn.to : turn.from) : index;
  const ease = 1 - (1 - progress) ** 3;
  p.save();
  p.translate(365, 126 + (1 - ease) * 16);
  p.rotate(-.12 + (1 - ease) * .03);
  const open = .58 + .42 * ease;
  // Outer folio and uneven stepped leaves under the printed spread.
  p.save();
  p.shadowColor = '#170833bd';
  p.shadowBlur = 21;
  p.shadowOffsetY = 20;
  shape(p, '#c95752', [[-232, -35], [-5, 2], [220, -51], [220, 289], [0, 344], [-232, 302]]);
  p.restore();
  shape(p, '#ff9d87', [[-230, -39], [-3, -3], [221, -55], [221, 283], [0, 336], [-230, 295]]);
  for (const left of [true, false]) {
    p.save();
    const tilt = left ? .19 : -.22;
    p.transform(1.04 * (left ? open : 1), tilt, 0, 1.08, 0, 0);
    if (left) p.translate(-207, 0);
    for (let edge = 9; edge > 0; edge--) {
      p.save();
      p.translate(0, edge * 1.1);
      paperPath(p, left);
      p.fillStyle = edge % 2 ? '#baac9e' : '#e9dac8';
      p.fill();
      p.restore();
    }
    drawFace(p, textures, left, left ? leftIndex : rightIndex);
    p.restore();
  }
  if (turn) drawTurningLeaf(p, textures, turn);
  // A stitched coral ribbon trails from the binding.
  shape(p, '#aa4547', [[4, 317], [17, 314], [20, 357], [12, 352], [6, 359]]);
  p.restore();
}

function Workbook({ index }: { index: SpreadIndex }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const selectSpread = useRef<((next: SpreadIndex) => void) | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const p = canvas?.getContext('2d');
    if (!canvas || !p) return;
    let frame = 0;
    let disposed = false;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const textures: PageTextures = new Map();
    const openedAt = performance.now();
    let settled: SpreadIndex = 0, selected: SpreadIndex = 0;
    let turn: PageTurn | undefined;
    let lastFrame = openedAt;
    let opening = true;
    function draw(now: number) {
      if (!canvas || !p || disposed) return;
      cancelAnimationFrame(frame);
      const elapsed = Math.max(0, now - lastFrame);
      lastFrame = now;
      if (motion.matches) {
        settled = selected;
        turn = undefined;
        opening = false;
      } else {
        if (turn) {
          // A tap on the source page reverses the same sheet. A third choice is
          // held until this leaf lands, then the latest requested spread opens.
          const sign = selected === turn.from ? -1 : 1;
          turn.fraction = Math.max(0, Math.min(1, turn.fraction + sign * elapsed / 1480));
          if ((sign > 0 && turn.fraction === 1) || (sign < 0 && turn.fraction === 0)) {
            settled = sign > 0 ? turn.to : turn.from;
            turn = undefined;
          }
        }
        if (!turn && selected !== settled) {
          opening = false;
          turn = { from: settled, to: selected, fraction: 0 };
        }
      }
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const px = Math.round(width * dpr), py = Math.round(height * dpr);
      if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
      p.setTransform(px / 650, 0, 0, py / 520, 0, 0);
      p.clearRect(0, 0, 650, 520);
      const progress = opening ? Math.min(1, Math.max(0, (now - openedAt) / 930)) : 1;
      if (progress === 1) opening = false;
      drawBook(p, textures, settled, progress, turn);
      if (opening || turn) frame = requestAnimationFrame(draw);
    }
    const redraw = () => draw(performance.now());
    selectSpread.current = next => {
      if (selected === next) return;
      selected = next;
      redraw();
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    motion.addEventListener('change', redraw);
    document.fonts.ready.then(() => { if (!disposed) { textures.clear(); redraw(); } });
    redraw();
    return () => {
      disposed = true;
      selectSpread.current = null;
      textures.clear();
      observer.disconnect();
      motion.removeEventListener('change', redraw);
      cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => { selectSpread.current?.(index); }, [index]);
  return <canvas ref={canvasRef} width={650} height={520} className="ch-book" role="img" aria-label={[
    'An illustrated textbook shows the value 36 at index two of a four-element array.',
    'An open facilities handbook shows a labelled stage and auditorium seats arranged in two blocks.',
    'An open careers report compares HTML, CSS, JavaScript and React coverage for a cohort of forty students.',
  ][index]} />;
}

export function CampusHero() {
  const [index, setIndex] = useState<SpreadIndex>(0);
  return <section className="ch-hero" aria-labelledby="ch-title">
    <div className="ch-layout">
      <div className="ch-copy">
        <span className="ch-overline">The Kalvi campus workspace</span>
        <h1 id="ch-title">From class<br /><em>to career.</em></h1>
        <p>Teach a lesson, book a hall and prepare students for their next role. Bring the people who run your campus into one workspace.</p>
        <div className="ch-actions">
          <a className="ch-primary" href="#learning-resources">Explore a lesson <span aria-hidden="true">↘</span></a>
          <Link className="ch-secondary" href="/sign-in">Login to Kalvi <span aria-hidden="true">↗</span></Link>
        </div>
      </div>
      <figure className="ch-figure">
        <div className="ch-stage" data-scene={index}>
          <div className="ch-print-ring" aria-hidden="true" />
          <Workbook index={index} />
        </div>
        <figcaption>
          <div className="ch-switch" role="group" aria-label="Choose a workbook spread">{spreads.map(s => <button type="button" key={s.name} aria-pressed={index === s.id} onClick={() => setIndex(s.id)}>{s.name}</button>)}</div>
          <p aria-live="polite" aria-atomic="true">{spreads[index].caption}</p>
        </figcaption>
      </figure>
    </div>
  </section>;
}
