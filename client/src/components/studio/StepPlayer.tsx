'use client';

/**
 * The step-through player — how students learn from a published animation: each Next plays one step (a code line runs,
 * a value changes, a diagram moves) and stops; Back returns to the step before. Drawn live in the browser by the same
 * engine as the editor and the video (no video file needed), from the copy published to the lesson.
 * Keys: → or Space = Next, ← = Back, Home = start, F = full screen (where it's offered).
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { docDuration, drawProject, locate, stepPoints, themeOf, type AnimationDoc } from '@motion/index';
import { openPanels } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Asset } from '@/lib/studio';
import { AudioSync, BrowserHost, loadFonts } from './host';

type PlayerData = { title: string; doc: AnimationDoc; assets: Asset[]; publishedAt: string | null };

/** fit: on the topic page — as wide as the page, like its video player; else it fits the viewer's space. */
export function StepPlayer({ courseId, resourceId, onVideo, fit = false }: { courseId: string; resourceId: string; onVideo?: () => void; fit?: boolean }) {
  const q = useQuery({ queryKey: ['studio', 'player', resourceId], queryFn: () => api.get<PlayerData>(`/lms/courses/${courseId}/resources/${resourceId}/animation`), staleTime: 5 * 60_000 });
  const [fonts, setFonts] = useState(false);
  useEffect(() => void loadFonts().then(() => setFonts(true)), []);
  if (q.error) return <Message>This animation can’t be played here.{onVideo && <Link onClick={onVideo}>Watch the video instead</Link>}</Message>;
  if (!q.data || !fonts) return <Message>Loading the animation…</Message>;
  return <Player data={q.data} onVideo={onVideo} fit={fit} />;
}

/** The same player for an animation from elsewhere — a Notion page's: `src` is the API path that gives it. */
export function PlayAnimation({ src }: { src: string }) {
  const q = useQuery({ queryKey: ['studio', 'player', src], queryFn: () => api.get<PlayerData>(src), staleTime: 60_000 });
  const [fonts, setFonts] = useState(false);
  useEffect(() => void loadFonts().then(() => setFonts(true)), []);
  if (q.error) return <Message>This animation can’t be played here.</Message>;
  if (!q.data || !fonts) return <Message>Loading the animation…</Message>;
  return <Player data={q.data} fit={false} canFull />;
}

function Message({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-[260px] w-full flex-col items-center justify-center gap-2 text-13 text-white/80">{children}</div>;
}
function Link({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="text-12 text-white underline">
      {children}
    </button>
  );
}

/**
 * canFull: a full-screen button (the Notion page's window) — the animation then covers the screen; where the browser
 * can't go full screen (an iPhone), the whole window.
 */
function Player({ data, onVideo, fit, canFull = false }: { data: PlayerData; onVideo?: () => void; fit: boolean; canFull?: boolean }) {
  const { doc } = data;
  const points = useMemo(() => stepPoints(doc), [doc]);
  const total = docDuration(doc);
  const host = useMemo(() => new BrowserHost(), []);
  const audio = useMemo(() => new AudioSync(data.assets), [data.assets]);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 640, h: 360 });
  // It opens on the first step already shown (the title), not a blank stage.
  const [k, setK] = useState(() => (points.length > 1 ? 1 : 0)); // steps done
  const [T, setT] = useState(() => (points.length > 1 ? points[0]!.T : 0));
  const [running, setRunning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [redraw, setRedraw] = useState(0);
  const raf = useRef(0);
  const at = (n: number) => (n <= 0 ? 0 : points[Math.min(n, points.length) - 1]!.T);

  // Full screen: the animation covers the screen — its controls float over it and fade while the pointer rests, and any
  // space a screen of another shape leaves is the scene's own background (no black bars). Where the browser can't go
  // full screen (an iPhone, a frame that doesn't allow it), it covers the window instead.
  const [full, setFull] = useState<'off' | 'screen' | 'window'>('off');
  const isFull = full !== 'off';
  const [resting, setResting] = useState(false);
  const restTimer = useRef(0);
  useEffect(() => {
    const on = () => setFull((f) => (box.current && document.fullscreenElement === box.current ? 'screen' : f === 'screen' ? 'off' : f));
    document.addEventListener('fullscreenchange', on);
    return () => (document.removeEventListener('fullscreenchange', on), window.clearTimeout(restTimer.current));
  }, []);
  // While it's full, Esc is its own: it leaves full view (the popup under it stays open — overlay.ts openPanels).
  useEffect(() => {
    const el = box.current;
    if (!isFull || !el) return;
    openPanels.push(el);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || openPanels[openPanels.length - 1] !== el) return;
      e.stopPropagation();
      if (document.fullscreenElement) void document.exitFullscreen();
      else setFull('off');
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      const i = openPanels.indexOf(el);
      if (i >= 0) openPanels.splice(i, 1);
    };
  }, [isFull]);
  const wake = () => {
    setResting(false);
    window.clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(() => setResting(true), 2500);
  };
  const toggleFull = () => {
    const el = box.current;
    if (!el) return;
    if (full === 'window') return setFull('off');
    if (document.fullscreenElement) return void document.exitFullscreen();
    const entered = (how: 'screen' | 'window') => {
      if (how === 'window') setFull('window');
      wake();
      // Keys go to the player from now on — not to this button, which Space or Enter would press again.
      el.focus({ preventScroll: true });
    };
    if (document.fullscreenEnabled && typeof el.requestFullscreen === 'function') {
      // A browser that refuses, or never answers (some app views), gets the window instead — once: a refusal that
      // comes after that doesn't bring it back if the viewer has left it.
      let waiting = true;
      const late = window.setTimeout(() => {
        waiting = false;
        if (!document.fullscreenElement) entered('window');
      }, 1500);
      el.requestFullscreen().then(
        () => (window.clearTimeout(late), entered('screen')),
        () => {
          window.clearTimeout(late);
          if (waiting) entered('window');
        },
      );
    } else entered('window');
  };

  useEffect(() => {
    host.onLoad = () => setRedraw((n) => n + 1);
    host.setAssets(data.assets);
    return () => (cancelAnimationFrame(raf.current), audio.dispose());
  }, [host, audio, data.assets]);

  // Fit the stage into the space it has.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      // On the topic page: the page's whole width, as tall as the animation's own shape makes it (as its videos are —
      // no bars beside it); in full view: the space it has. Full screen: the whole screen — the controls float over it.
      const h = el.clientHeight - (isFull ? 0 : 56);
      const k2 = isFull ? Math.min(w / doc.width, h / doc.height) : fit ? w / doc.width : Math.min(w / doc.width, Math.max(120, h) / doc.height);
      setSize({ w: Math.round(doc.width * k2), h: Math.round(doc.height * k2) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc.width, doc.height, fit, isFull]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform((size.w / doc.width) * dpr, 0, 0, (size.h / doc.height) * dpr, 0, 0);
    drawProject(ctx as never, doc, T, host);
  }, [T, size, doc, host, redraw]);

  /** Plays from the current step to the next pause point. */
  function play(from: number, n: number) {
    cancelAnimationFrame(raf.current);
    const to = at(n);
    setRunning(true);
    let last = performance.now();
    let t = from;
    const tick = (now: number) => {
      t = Math.min(to, t + (now - last));
      last = now;
      setT(t);
      audio.update(doc, t, true);
      if (t < to) raf.current = requestAnimationFrame(tick);
      else {
        audio.stop();
        setRunning(false);
        setK(n);
      }
    };
    raf.current = requestAnimationFrame(tick);
  }

  function next() {
    if (running) {
      // A second press finishes the step at once.
      cancelAnimationFrame(raf.current);
      audio.stop();
      setRunning(false);
      setT(at(k + 1));
      setK(k + 1);
      return;
    }
    if (k >= points.length) return;
    play(T, k + 1);
  }
  function back() {
    cancelAnimationFrame(raf.current);
    audio.stop();
    setRunning(false);
    setAuto(false);
    const n = Math.max(0, k - (running ? 0 : 1));
    setK(n);
    setT(at(n));
  }
  function jump(n: number) {
    cancelAnimationFrame(raf.current);
    audio.stop();
    setRunning(false);
    setK(n);
    setT(at(n));
  }

  // "Play all": go on to the next step after a short pause.
  useEffect(() => {
    if (!auto || running) return;
    if (k >= points.length) return setAuto(false);
    const t = setTimeout(() => play(T, k + 1), 500);
    return () => clearTimeout(t);
  }, [auto, running, k]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = k >= points.length;
  const sceneIdx = points[Math.min(k, points.length - 1)]?.scene ?? 0;
  // Full view: the space around the animation is the background of the scene showing — it reads as one picture.
  const edge = isFull ? doc.scenes[locate(doc, T).index]?.background || themeOf(doc.theme).background : undefined;
  return (
    <div
      ref={box}
      tabIndex={0}
      role="application"
      aria-label={`${data.title} — step-through animation. Right arrow or Space: next step. Left arrow: back.`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') (e.preventDefault(), next());
        else if (e.key === 'ArrowLeft') (e.preventDefault(), back());
        else if (e.key === 'Home') (e.preventDefault(), jump(0));
        else if ((e.key === 'f' || e.key === 'F') && canFull && !e.ctrlKey && !e.metaKey && !e.altKey) (e.preventDefault(), toggleFull());
      }}
      onPointerMove={isFull ? wake : undefined}
      onPointerDown={isFull ? wake : undefined}
      className={cx(
        'flex w-full flex-col items-center justify-center outline-none',
        full === 'screen' ? 'relative h-full' : full === 'window' ? 'fixed inset-0 z-[80]' : fit ? 'gap-0' : 'h-full min-h-[300px] gap-2',
        isFull && resting && 'cursor-none',
      )}
      style={isFull ? { background: edge } : undefined}
    >
      <canvas
        ref={canvas}
        onClick={next}
        className={cx('block', isFull && resting ? 'cursor-none' : 'cursor-pointer', !fit && !isFull && 'rounded-6 shadow-lg')}
        style={{ width: size.w, height: size.h }}
      />
      {/* Its controls: under the animation, as wide as it (on the page, across the whole width); full screen: over it. */}
      <div
        className={cx(
          'flex items-center gap-2 bg-black/60 px-2 py-1.5 text-white',
          isFull ? 'absolute inset-x-0 bottom-0 px-5 py-3 transition-opacity duration-300' : fit ? 'w-full' : 'w-full max-w-[min(100%,900px)] rounded-10',
          isFull && resting && 'pointer-events-none opacity-0',
        )}
        style={fit || isFull ? undefined : { width: size.w }}
      >
        <button type="button" onClick={back} disabled={k === 0 && !running} aria-label="Back one step" title="Back (←)" className="flex h-8 items-center gap-1 rounded-7 px-2.5 text-13 hover:bg-white/15 disabled:opacity-40">
          <Icon name="chevLeft" size={14} /> Back
        </button>
        <button type="button" onClick={next} disabled={done} aria-label="Next step" title="Next (→ or Space)" className="flex h-8 items-center gap-1 rounded-7 bg-white px-3 text-13 font-semibold text-ink hover:bg-white/90 disabled:opacity-40">
          {k === 0 ? 'Start' : 'Next'} <Icon name="chevRight" size={14} />
        </button>
        <button type="button" onClick={() => (done ? (jump(0), setAuto(true)) : setAuto(!auto))} aria-pressed={auto} title="Play every step" className={cx('flex h-8 items-center gap-1 rounded-7 px-2.5 text-13 hover:bg-white/15', auto && 'bg-white/20')}>
          <Icon name={auto ? 'pause' : 'play'} size={13} /> {auto ? 'Pause' : 'Play all'}
        </button>
        {/* Steps: click to jump. */}
        <div className="mx-1 flex h-8 min-w-0 flex-1 items-center" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); jump(Math.round(((e.clientX - r.left) / r.width) * points.length)); }} role="slider" aria-label="Steps" aria-valuemin={0} aria-valuemax={points.length} aria-valuenow={k} tabIndex={-1}>
          <div className="relative h-1.5 w-full cursor-pointer rounded-full bg-white/25">
            <div className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${(T / Math.max(1, total)) * 100}%` }} />
          </div>
        </div>
        <span className="num shrink-0 text-12 text-white/80">
          {done ? 'Finished' : `Step ${k} of ${points.length}`} · {doc.scenes[sceneIdx]?.name}
        </span>
        {onVideo && (
          <button type="button" onClick={onVideo} title="Watch it as a video" className="flex h-8 shrink-0 items-center gap-1 rounded-7 px-2 text-12 hover:bg-white/15">
            <Icon name="play" size={12} /> Video
          </button>
        )}
        {canFull && (
          <button type="button" onClick={toggleFull} aria-label={isFull ? 'Exit full screen' : 'Full screen'} title={isFull ? 'Exit full screen (F)' : 'Full screen (F)'} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-7 hover:bg-white/15">
            <Icon name={isFull ? 'shrink' : 'expand'} size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
