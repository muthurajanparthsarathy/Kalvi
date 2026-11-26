'use client';

/**
 * The teacher's own pictures for "Generate with AI": each picture with the name the AI's program uses for it ("basket",
 * "apple"). A list in the program holding those names is drawn with the pictures — a holder ("basket") as each place,
 * the things in it moving as the program runs (server: engine/generator/trace/scenes.ts). A picture left unnamed is
 * named by the AI, which looks at it.
 */
import { Icon } from '@/lib/icons';

/** A picture's name as programs use it: lowercase words only, at most three; '' for a camera name (IMG_2034) — the AI names those. Same rules as the server. */
export function pictureName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/, '')
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^(img|image|dsc|pic|photo|screenshot|whatsapp|copy|png|jpe?g|webp|final|new|untitled)$/.test(w))
    .slice(0, 3)
    .join(' ');
}

/** "Generate with AI" started from the Generate window with pictures: what the editor's AI panel runs when it opens. */
export type PendingAi = { projectId: string; description: string; level: string; codeLanguage: string; pictures: Array<{ assetId: string; name: string }> };
const PENDING = 'kalvi.studio.pendingAi';

export function savePendingAi(p: PendingAi) {
  try {
    sessionStorage.setItem(PENDING, JSON.stringify(p));
  } catch {
    /* private window: the teacher generates from the AI panel themselves */
  }
}

/** The request waiting for this project, if any (left in place — takePendingAi removes it). */
export function peekPendingAi(projectId: string): PendingAi | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as PendingAi | null;
    return p?.projectId === projectId ? p : null;
  } catch {
    return null;
  }
}

export function takePendingAi(projectId: string): PendingAi | null {
  const p = peekPendingAi(projectId);
  if (p)
    try {
      sessionStorage.removeItem(PENDING);
    } catch {
      /* nothing kept */
    }
  return p;
}

/** One picture: its thumbnail, the name the program will use (empty: the AI names it), and a way to leave it out. */
export function PictureCard({ src, name, onName, on = true, onToggle, onRemove, disabled }: { src: string; name: string; onName: (v: string) => void; on?: boolean; onToggle?: () => void; onRemove?: () => void; disabled?: boolean }) {
  return (
    <div className={`flex w-[104px] shrink-0 flex-col gap-1 rounded-8 border p-1.5 ${on ? 'border-card bg-white' : 'border-card bg-subtle opacity-55'}`}>
      <div className="relative flex h-[64px] items-center justify-center overflow-hidden rounded-6 bg-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={name || 'Picture'} className="max-h-full max-w-full object-contain" />
        {onToggle && (
          <button type="button" onClick={onToggle} disabled={disabled} aria-pressed={on} aria-label={on ? `Leave out ${name || 'this picture'}` : `Use ${name || 'this picture'}`} title={on ? 'Used — click to leave it out' : 'Left out — click to use it'} className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border ${on ? 'border-accent bg-accent text-white' : 'border-check bg-white text-transparent'}`}>
            <Icon name="check" size={11} strokeWidth={3} />
          </button>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove} disabled={disabled} aria-label={`Remove ${name || 'this picture'}`} title="Remove" className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-ink-2 shadow-sm hover:text-ink">
            <Icon name="x" size={11} strokeWidth={2.5} />
          </button>
        )}
      </div>
      <input value={name} onChange={(ev) => onName(ev.target.value)} disabled={disabled || !on} placeholder="AI names it" aria-label="Picture name" className="h-7 w-full rounded-6 border border-control bg-white px-1.5 text-12 outline-none focus:border-accent" />
    </div>
  );
}
