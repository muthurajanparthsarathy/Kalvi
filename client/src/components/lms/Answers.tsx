'use client';

/**
 * How the newer question types read once answered — on a student's hand-in and in the marking drawer: a question's
 * picture, an ordering (their order, each place right or not), a matching (each left side with their pick), a number
 * (and the accepted range), and the files handed in. `reveal`: the right answers show.
 */
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { fileSize, type HandedFile, type Option, type Proctor, type QuestionImage } from '@/lib/lms';

export function QuestionPicture({ image, className }: { image: QuestionImage | null; className?: string }) {
  if (!image?.url) return null;
  return (
    <div className={cx('flex', image.align === 'left' ? 'justify-start' : image.align === 'right' ? 'justify-end' : 'justify-center', className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={image.name ?? ''} style={{ width: `${image.size}%` }} className="max-h-80 rounded-8 border border-card object-contain" />
    </div>
  );
}

/** Their order of the items — with each place marked right / wrong, and the right order, when revealed. */
export function OrderView({ items, given, right, reveal }: { items: Option[]; given: string[] | undefined; right?: string[] | null; reveal: boolean }) {
  const text = (id: string) => items.find((o) => o.id === id)?.text ?? '—';
  if (!given?.length) return <p className="text-13 text-ink-4">Not answered</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <ol className="flex flex-col gap-1">
        {given.map((id, i) => {
          const ok = reveal && right ? right[i] === id : null;
          return (
            <li key={id} className={cx('flex items-center gap-2 rounded-6 px-2 py-1 text-13', ok === true ? 'bg-accent-row text-accent-ink' : ok === false ? 'bg-danger-wash text-danger' : 'bg-shell text-ink')}>
              <span className="num w-5 text-right text-12 opacity-70">{i + 1}</span>
              {text(id)}
            </li>
          );
        })}
      </ol>
      {reveal && right && right.some((id, i) => given[i] !== id) && <span className="text-12 text-ok">Right order: {right.map(text).join(' → ')}</span>}
    </div>
  );
}

/** Each left side with their pick — right / wrong, and the right match, when revealed. */
export function MatchView({ pairs, choices, given, reveal }: { pairs: Array<{ id: string; left: string; right: string }>; choices: Option[] | null; given: string[] | undefined; reveal: boolean }) {
  const pick = (id: string | undefined) => (id ? (choices?.find((c) => c.id === id)?.text ?? pairs.find((p) => p.id === id)?.right ?? '—') : 'Not matched');
  return (
    <ul className="flex flex-col gap-1">
      {pairs.map((p, i) => {
        const g = given?.[i];
        const ok = reveal ? g === p.id : null;
        return (
          <li key={p.id} className={cx('grid grid-cols-[1fr_16px_1fr] items-center gap-2 rounded-6 px-2 py-1 text-13', ok === true ? 'bg-accent-row text-accent-ink' : ok === false ? 'bg-danger-wash text-danger' : 'bg-shell text-ink')}>
            <span>{p.left}</span>
            <Icon name="swap" size={12} className="opacity-60" />
            <span>
              {pick(g)}
              {reveal && !ok && p.right && <span className="block text-115 text-ok">Right: {p.right}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Their number — and the accepted answer (± tolerance) when revealed. */
export function NumberView({ given, answer, tolerance, reveal }: { given: string | undefined; answer?: string | string[] | null; tolerance: number | null; reveal: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <p className={cx('num text-13', given ? 'text-ink' : 'text-ink-4')}>{given || 'Not answered'}</p>
      {reveal && typeof answer === 'string' && (
        <span className="num text-12 text-ok">
          Right answer: {answer}
          {tolerance ? ` ± ${tolerance}` : ''}
        </span>
      )}
    </div>
  );
}

/** The files handed in for a file-upload question. */
export function FilesView({ files }: { files: HandedFile[] | undefined }) {
  if (!files?.length) return <p className="text-13 text-ink-4">No file handed in</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) =>
        f.url ? (
          <a key={i} href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-8 border border-control px-3 py-1.5 text-13 hover:bg-hover">
            <Icon name="file" size={14} /> {f.name} <span className="text-12 text-ink-4">{fileSize(f.size)}</span>
          </a>
        ) : (
          <span key={i} className="inline-flex items-center gap-2 rounded-8 border border-card px-3 py-1.5 text-13 text-ink-3">
            <Icon name="file" size={14} /> {f.name}
          </span>
        ),
      )}
    </div>
  );
}

/** What the student's browser saw under the exercise's security rules — "Left the page 2× · handed in automatically (time up)". */
export function ProctorLine({ p, className }: { p: Proctor; className?: string }) {
  const bits = [
    p.tabSwitches ? `left the page ${p.tabSwitches}×` : null,
    p.copyBlocked ? `copy / paste tried ${p.copyBlocked}×` : null,
    p.fullscreenExits ? `left full screen ${p.fullscreenExits}×` : null,
    p.forced ? `handed in automatically (${p.forced === 'TIME' ? 'time up' : 'left the page too often'})` : null,
  ].filter(Boolean) as string[];
  if (!bits.length) return <span className={cx('text-115 text-ink-4', className)}>Security: nothing seen</span>;
  return (
    <span className={cx('inline-flex items-center gap-1 text-115 text-warn-text', className)}>
      <Icon name="warn" size={11} />
      {bits.join(' · ').replace(/^./, (c) => c.toUpperCase())}
    </span>
  );
}
