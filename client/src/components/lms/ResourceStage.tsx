'use client';

/**
 * The full-page viewer, as SmartCliff LMS opens each kind of resource. Staff and students get the same one.
 *   Slides: one at a time, with Prev / Next, a slide number to jump to, zoom and the arrow keys. A browser can't show a
 *           PowerPoint file, so the server makes a PDF of it once (server: modules/lms/preview.ts). A deck with animations
 *           or transitions plays as a slide show instead, Next taking it one animation on, as in PowerPoint.
 *   Word documents and spreadsheets: made into a PDF on the server the same way, and shown a page at a time at the
 *           page's width, with the same bar.
 *   PDF:    every page down the screen, drawn as it comes near, with the same bar.
 *   Video:  a file plays in our own player (speed, volume, 10 seconds back and on, the keyboard); a YouTube or Vimeo
 *           link plays in its own, on the same page.
 *   Image:  zoomed, turned a quarter at a time, dragged about when zoomed in, and Reset.
 *   Text:   a text or code file as it is, a CSV as a table.
 *   ZIP:    its folders and files down the side; one picked there shows beside them — a PDF, image, video, audio or text
 *           file in its viewer, anything else to download (when downloads are on). Only the list is read at first.
 *   Links:  shown by what they point at — a video, a PDF or an image here; a Google Docs, Slides, Sheets or Drive file in
 *           Google's preview; an Office file in Office Online's viewer. Any other opens in a new tab (Resources.tsx).
 * Full view (the button on the toolbar, or F) takes the whole screen: the toolbar stays on top — where the file is
 * (Course › Module › Topic › Learn › PPT) across it, ‹ Prev, the slide or page, Next › in its middle — its Full view
 * button now Exit full view, and the file on black under it. Esc leaves it too.
 *
 * Pages are drawn on canvases by pdf.js, so a view-only file shows no browser save button.
 *
 * The slide show is an SVG with LibreOffice's player inside, so it runs scripts. It sits in a sandboxed frame with no
 * origin of its own: nothing in it can reach the signed-in session or this page, only post messages to it.
 *
 * public/pdf.worker.min.mjs is pdf.js's worker. It must be the same version as pdfjs-dist in package.json, so if that
 * changes, copy node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs there again.
 */
import { useQuery } from '@tanstack/react-query';
import { unzip, unzipSync } from 'fflate';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { StepPlayer } from '@/components/studio/StepPlayer';
import { createPortal } from 'react-dom';
import { Button, CloseButton, Spinner, useConfirm } from '@/components/ui';
import { useOverlay } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { embedOf, fileSize, type Resource } from '@/lib/lms';
import { Trail } from './Bits';
import { NotesPanel, useNotes, type Note, type NoteAnchor } from './NotesPanel';
import { ResourceMcqs, useStaffMcqs, type PlaceKind } from './ResourceMcqs';
import { ResourceQuiz, useQuizMcqs } from './ResourceQuiz';

export type Stage = 'slides' | 'pages' | 'pdf' | 'video' | 'embed' | 'site' | 'image' | 'text' | 'zip';
/** How the viewer shows a resource: its stage, and for a link what that loads. */
export type View = { stage: Stage; src: string | null };

/** By extension. Office files are made into PDFs on the server, which keeps the same lists (preview.ts). */
const EXTS = {
  slides: ['ppt', 'pptx', 'pps', 'ppsx', 'odp'],
  pages: ['doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods'],
  video: ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv', 'avi'],
  audio: ['mp3', 'wav', 'm4a', 'ogg', 'oga', 'aac', 'flac'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'],
  text: ['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'log', 'yml', 'yaml', 'ini', 'cfg', 'sql', 'py', 'js', 'jsx', 'ts', 'tsx', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rb', 'php', 'kt', 'swift', 'rs', 'r', 'sh', 'bat', 'html', 'htm', 'css', 'scss'],
};
const extOf = (name: string | null | undefined) => /\.([a-z0-9]+)$/i.exec(name ?? '')?.[1]?.toLowerCase() ?? '';
/** A link's path, without its query or fragment: what its file is called. */
const linkPath = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return '';
  }
};
const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
};
/** A Google Docs, Slides, Sheets or Drive file's link → Google's preview of it (any other link: null). */
function googleOf(url: string) {
  const doc = /^https:\/\/docs\.google\.com\/(document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(url);
  if (doc) return `https://docs.google.com/${doc[1]}/d/${doc[2]}/preview`;
  const drive = /^https:\/\/drive\.google\.com\/(?:u\/\d+\/)?file\/d\/([\w-]+)/.exec(url);
  if (drive) return `https://drive.google.com/file/d/${drive[1]}/preview`;
  return null;
}

/**
 * How the viewer shows a resource. Null: in its window (Resources.tsx) — a written page, audio, a file it can't show (to
 * open or download), a link to any other page (to open in a new tab).
 */
export function viewOf(r: Resource): View | null {
  if (r.kind === 'NOTE') return null;
  if (r.kind === 'FILE') {
    const ext = extOf(r.fileName);
    const mime = r.mimeType ?? '';
    const as = (stage: Stage): View => ({ stage, src: null });
    if (EXTS.slides.includes(ext)) return as('slides');
    if (EXTS.pages.includes(ext)) return as('pages');
    if (mime === 'application/pdf' || ext === 'pdf') return as('pdf');
    if (mime.startsWith('audio/') || EXTS.audio.includes(ext)) return null;
    if (mime.startsWith('video/') || EXTS.video.includes(ext)) return as('video');
    if (mime.startsWith('image/') || EXTS.image.includes(ext)) return as('image');
    if (ext === 'zip') return as('zip');
    if (mime.startsWith('text/') || EXTS.text.includes(ext)) return as('text');
    return null;
  }
  // A link, as SmartCliff LMS routes one: by what it points at.
  const url = r.url ?? '';
  if (!/^https?:\/\//i.test(url)) return null;
  const embed = embedOf(url);
  if (embed) return { stage: 'embed', src: embed };
  const google = googleOf(url);
  if (google) return { stage: 'site', src: google };
  const ext = extOf(linkPath(url));
  if (EXTS.video.includes(ext)) return { stage: 'video', src: url };
  if (ext === 'pdf') return { stage: 'pdf', src: url };
  if (EXTS.image.includes(ext)) return { stage: 'image', src: url };
  if (EXTS.slides.includes(ext) || EXTS.pages.includes(ext)) return { stage: 'site', src: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}` };
  return null;
}

type Full = { on: boolean; can: boolean; toggle: () => void };
type Size = { w: number; h: number };

const ZOOMS = { min: 0.5, max: 3, step: 0.25 };
/** On the page (`inline`): the viewer's box. Its keys work only while it has the focus or the whole screen. */
const Scope = createContext<RefObject<HTMLElement | null> | null>(null);
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
/**
 * On the page (not in full view): Fit to width. Each preview takes the viewer's whole width, with no margins of the
 * viewer's own round it — a slide, an image or a video as tall as its own shape makes it; a PDF's or a document's pages
 * each as wide as the viewer, scrolling down inside it (zoom from there: 100% is the viewer's width).
 */
const FitWidth = createContext(false);
/** The middle of the toolbar over the file, where ‹ the slide or page number › goes — in full view too. */
const PagerSlot = createContext<HTMLElement | null>(null);
/** A video in full view tells the viewer when its controls have stepped aside (playing, the mouse still): the toolbar goes too. */
const Quiet = createContext<((quiet: boolean) => void) | null>(null);

/**
 * The reader's notes, for the slide or page bar (Bar): it says which slide or page is on show (`at`), how many of their
 * notes are on one, opens them (`open`), and lends its way to a page (`go`) for a note's "Slide 4".
 */
type NotesLink = { at: (page: number) => void; count: (page: number) => number; open: (page: number) => void; go: RefObject<((page: number) => void) | null> };
const NotesLink = createContext<NotesLink | null>(null);
/** The viewers that take notes, as SmartCliff LMS's PPT and PDF viewers do: each note tied to its slide or page. */
const NOTE_KIND: Partial<Record<Stage, NoteAnchor['resourceType']>> = { slides: 'ppt', pages: 'doc', pdf: 'pdf' };

/**
 * Where the reader is, for the resource's MCQs (ResourceMcqs.tsx): the slide or page on show (Bar), or the second a video
 * has reached (Player) — told to the viewer; `count` is how many MCQs sit at a page (the chip by the page number), and
 * `video` lets the viewer pause the video (Add MCQ at this moment).
 */
type PlaceLink = { at: (n: number) => void; count: (n: number) => number; video: RefObject<{ pause: () => void; play: () => void } | null> };
const PlaceLink = createContext<PlaceLink | null>(null);

/** How a resource's MCQ places are named: its slides, its pages, the seconds of a video it plays — or after it. */
export function placeKindOf(r: Resource, view: View | null): PlaceKind {
  const stage = view?.stage;
  if (stage === 'slides') return 'slide';
  if (stage === 'pages' || stage === 'pdf') return 'page';
  // A video file in our own player has a time to stop at; a YouTube player or a stepped animation doesn't.
  if (stage === 'video' && !r.stepPlayer) return 'second';
  return 'after';
}
/** The Notes panel's share of the width, as LMS splits it: 30% to start, at least 18%, the slides at least 35%. */
const NOTES = { start: 30, min: 18, stageMin: 35 };

/**
 * `inline`: in the page, at its width (slides: as tall as the slide; the rest: a fixed height), instead of over it; Full
 * view still takes the whole screen. On the page its one toolbar has the file — `picker` to change it, else its name —
 * and its type and size on the left; Download, Notes, Full view and `more` (the staff's menu) on the right.
 */
export function ResourceStage({
  r,
  courseId,
  view,
  actions,
  onClose,
  inline = false,
  trail,
  picker,
  more,
  notes = true,
  mcqEdit = false,
  mcqTake = null,
}: {
  r: Resource;
  courseId: string;
  view: View;
  actions: ReactNode;
  onClose: () => void;
  inline?: boolean;
  /**
   * Where it is — Course › Module › Topic › Tab › its kind (Resources.tsx whereOf): a breadcrumb across the toolbar's top.
   * On the page (`inline`) only in Full view, which hides the page's own crumbs.
   */
  trail?: string[];
  /** On the page: the list to pick another file of its kind (it shows this one's name). */
  picker?: ReactNode;
  /** Last on the toolbar: the staff's menu for the file. */
  more?: ReactNode;
  /** Notes on the file: for the course's own people (students, teachers) — off for an admin with no role in it. */
  notes?: boolean;
  /** Its MCQs can be added and changed here (+ Add MCQ on the toolbar): staff who change the course's resources, in Edit mode. */
  mcqEdit?: boolean;
  /**
   * Its MCQs answered here: `auto` — a student, the quiz comes up by itself at a slide, page or moment with questions;
   * `manual` — staff out of Edit mode, who open it from the toolbar's Quiz (nothing they answer is kept).
   */
  mcqTake?: 'auto' | 'manual' | null;
}) {
  const shell = useRef<HTMLDivElement>(null);
  // An animation from the studio opens as the step-through player; its video is one click away.
  const [asVideo, setAsVideo] = useState(false);
  const confirm = useConfirm();
  // Notes (NotesPanel.tsx): the Notes button opens them beside the slides or pages, which give up the room they take.
  // With notes off there's no kind to note on, so no button, no hint on the page and no notes beside it.
  const noteKind = notes ? (NOTE_KIND[view.stage] ?? null) : null;
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesWidth, setNotesWidth] = useState(NOTES.start);
  const [dragging, setDragging] = useState(false);
  const [page, setPage] = useState(1);
  const [pick, setPick] = useState<string | null>(null);
  // MCQs (ResourceMcqs.tsx): where the reader is — the page or slide, or the video's second — and the window, at a place.
  const kind = placeKindOf(r, view);
  // Only where its tab is ticked for MCQs in the course's details: there, + Add MCQ (staff, Edit mode) and the quiz.
  const editMcq = mcqEdit && !!r.mcqOn;
  const takeMcq = r.mcqOn ? mcqTake : null;
  const [place, setPlace] = useState(kind === 'second' ? 0 : 1);
  const [mcqAt, setMcqAt] = useState<number | null | undefined>(undefined);
  const staffMcqs = useStaffMcqs(courseId, r.id, editMcq);
  const mcqs = staffMcqs.data?.items ?? [];
  const video = useRef<{ pause: () => void; play: () => void } | null>(null);
  // Answering them: the questions (never their right options), the quiz open at a place, and the places it has come up at.
  const taking = !!takeMcq && !editMcq;
  const quizQ = useQuizMcqs(courseId, r.id, taking);
  const quizItems = useMemo(() => (taking ? (quizQ.data?.items ?? []) : []), [taking, quizQ.data]);
  const [quizAt, setQuizAt] = useState<number | null>(null);
  const shown = useRef(new Set<number>());
  const lastPlace = useRef(place);
  const placeLink = useMemo<PlaceLink>(() => ({ at: setPlace, count: (n) => (editMcq ? mcqs.filter((m) => m.position === n).length : 0), video }), [editMcq, mcqs]);
  // A student reaching a slide, page or moment with questions they haven't answered: the quiz comes up (a video pauses).
  // Going back lets the ones after come up again, as in LMS; once answered, a place doesn't come up by itself.
  useEffect(() => {
    const prev = lastPlace.current;
    lastPlace.current = place;
    if (place < prev) for (const p of [...shown.current]) if (p > place) shown.current.delete(p);
    if (takeMcq !== 'auto' || editMcq || quizAt !== null || kind === 'after') return;
    const here = quizItems.filter((m) => m.position === place);
    if (!here.length || shown.current.has(place) || here.every((m) => m.mine)) return;
    shown.current.add(place);
    video.current?.pause();
    setQuizAt(place);
  }, [place, quizItems, takeMcq, editMcq, quizAt, kind]);
  const dirty = useRef(false);
  const onDirty = useCallback((d: boolean) => void (dirty.current = d), []);
  const notesQ = useNotes(notes);
  const here = useRef<Note[]>([]);
  here.current = (notesQ.data?.items ?? []).filter((n) => n.resourceId === r.id);
  const go = useRef<((page: number) => void) | null>(null);
  const link = useMemo<NotesLink | null>(
    () =>
      noteKind
        ? {
            at: setPage,
            count: (p) => here.current.filter((n) => n.page === p).length,
            open: (p) => {
              setPick(here.current.find((n) => n.page === p)?.id ?? null);
              setNotesOpen(true);
            },
            go,
          }
        : null,
    [noteKind],
  );
  /** A note with changes isn't lost without asking. */
  const unsavedOk = async () => !dirty.current || (await confirm({ title: 'Leave without saving your note?', body: 'Its changes aren’t saved.', action: 'Leave' }));
  const close = async () => (await unsavedOk()) && onClose();
  const toggleNotes = async () => (!notesOpen ? setNotesOpen(true) : (await unsavedOk()) && setNotesOpen(false));
  useOverlay(shell, !inline, () => void close());
  const full = useFullscreen(shell);
  const { stage, src } = view;
  const dark = stage === 'video' || stage === 'embed' || full.on;
  // Under its name: what the teacher wrote about it — not its file name, type or size.
  const line = r.description ?? '';
  // On the page everything fits the width (FitWidth). Slides, a video, an image and an embedded player also take their
  // height from their own shape; PDFs, documents, text and other sites scroll inside a viewer of a set height. Full view:
  // the screen.
  const onPage = inline && !full.on;
  const fit = inline && (stage === 'slides' || stage === 'video' || stage === 'image' || stage === 'embed');
  const fitting = fit && !full.on;
  // The edge between the slides and the notes, dragged: the notes' share, in step with the pointer.
  const row = useRef<HTMLDivElement>(null);
  const resize = (e: ReactPointerEvent) => {
    const box = row.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = notesWidth;
    const move = (m: PointerEvent) => setNotesWidth(Math.max(NOTES.min, Math.min(100 - NOTES.stageMin, w0 - ((m.clientX - x0) / box.width) * 100)));
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    setDragging(true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const nudge = (e: ReactKeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? 2 : e.key === 'ArrowRight' ? -2 : 0;
    if (!step) return;
    e.preventDefault();
    setNotesWidth((w) => Math.max(NOTES.min, Math.min(100 - NOTES.stageMin, w + step)));
  };
  const word = stage === 'slides' ? 'Slide' : 'Page';
  // The toolbar's middle, for the pager (Bar) to show in.
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  // A video or slides in full view fill the screen: the toolbar lies over their top and steps aside — with the player's
  // controls for a video, when the mouse rests for slides — coming back as it moves. With notes open it keeps its place.
  const [quiet, setQuiet] = useState(false);
  const floatBar = full.on && !notesOpen && (stage === 'video' || stage === 'slides');
  const resting = useResting(floatBar && stage === 'slides');
  const barCls = cx(floatBar && 'absolute inset-x-0 top-0 z-20 transition-opacity duration-300', floatBar && (stage === 'video' ? quiet : resting) && 'pointer-events-none opacity-0');
  // What the file shows: its slides, pages, video, picture, text, files or site.
  const body =
    stage === 'slides' ? (
      <SlidesFile r={r} courseId={courseId} full={full} onClose={() => void close()} />
    ) : stage === 'pages' ? (
      <OfficePages r={r} courseId={courseId} full={full} />
    ) : stage === 'pdf' ? (
      <PdfFile r={r} src={src} full={full} />
    ) : stage === 'video' ? (
        r.stepPlayer && !asVideo ? (
          // Published without a video file: the animation is all there is to play — no "watch it as a video".
          <StepPlayer courseId={courseId} resourceId={r.id} onVideo={r.fileUrl ? () => setAsVideo(true) : undefined} fit={fitting} />
        ) : (
          <Player r={r} src={src ?? r.fileUrl} full={full} fit={fitting} />
        )
      ) : stage === 'image' ? (
        <ImageView r={r} src={src ?? r.fileUrl} full={full} />
      ) : stage === 'text' ? (
        <TextFile r={r} full={full} />
      ) : stage === 'zip' ? (
        // A ZIP is a file browser: its list and the file picked share its viewer as they always have.
        <FitWidth.Provider value={false}>
          <ZipFile r={r} full={full} />
        </FitWidth.Provider>
      ) : stage === 'site' ? (
        <SiteFrame r={r} src={src} full={full} />
      ) : fitting ? (
        // A YouTube or Vimeo player on the page: the viewer's width, 16:9 (their players' own shape).
        <div className="aspect-video w-full overflow-hidden bg-black">
          <iframe src={src ?? undefined} title={r.title} className="h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowFullScreen />
        </div>
      ) : (
        <div className={cx('relative flex min-h-0 flex-1 items-center justify-center', !full.on && 'p-4')}>
          <div className={cx('aspect-video overflow-hidden bg-black', !full.on && 'rounded-10')} style={{ width: full.on ? 'min(100%, calc(100vh * 16 / 9))' : inline ? 'min(100%, calc((min(75vh, 820px) - 90px) * 16 / 9))' : 'min(100%, calc((var(--app-h) - 96px) * 16 / 9))' }}>
            <iframe src={src ?? undefined} title={r.title} className="h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture" allowFullScreen />
          </div>
        </div>
    );
  // + Add MCQ (staff, Edit mode): at the slide or page on show, at the video's moment (it pauses), or after the resource.
  const at = kind === 'after' ? 0 : place;
  const atHere = mcqs.filter((m) => m.position === at).length;
  const mcqButton = editMcq && (
    <Button
      icon={atHere ? 'edit' : 'plus'}
      title={kind === 'second' ? 'Add an MCQ at this moment of the video' : kind === 'after' ? 'MCQs students answer after this resource' : `MCQs on this ${kind}`}
      onClick={() => {
        video.current?.pause();
        setMcqAt(at);
      }}
    >
      {kind === 'after'
        ? mcqs.length
          ? `MCQs (${mcqs.length})`
          : 'Add MCQ'
        : atHere
          ? `Edit MCQ (${atHere})`
          : `Add MCQ · ${kind === 'second' ? clock(place) : `${kind === 'slide' ? 'Slide' : 'Page'} ${place}`}`}
    </Button>
  );
  // Quiz (n): the questions where they are (or after the resource) — to try them again, or staff's look at them.
  const quizHere = quizItems.filter((m) => m.position === at);
  const quizButton = taking && quizHere.length > 0 && (
    <Button
      icon="check"
      title={kind === 'after' ? 'Questions on this resource' : `Questions on this ${kind === 'second' ? 'moment' : kind}`}
      onClick={() => {
        video.current?.pause();
        setQuizAt(at);
      }}
    >
      {`Quiz (${quizHere.length})`}
    </Button>
  );
  const frame = (
    <div
      ref={shell}
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : true}
      aria-label={r.title}
      tabIndex={-1}
      className={cx(
        '@container flex flex-col outline-none',
        inline ? cx('relative overflow-hidden', !fit && 'h-[min(75vh,820px)] min-h-[420px]', !full.on && 'rounded-12 border border-card') : 'fixed inset-0 z-[60]',
        dark ? 'bg-[#101114]' : fitting || (onPage && stage === 'text') ? 'bg-white' : 'bg-[#E2E5EA]',
      )}
    >
      {inline && (
        // One toolbar over the file: which one (and its type and size) on the left, ‹ 1 of 14 › in the middle, what to
        // do with it on the right.
        <header className={cx('grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-line-soft bg-white @max-[820px]:grid-cols-[minmax(0,1fr)_auto] @max-[480px]:grid-cols-1 px-3 py-2.5 max-[600px]:px-2', barCls)}>
          {/* Full view covers the page and its crumbs: where the file is goes across the toolbar's top instead. */}
          {full.on && !!trail?.length && <Trail items={trail} keep={3} className="col-span-full text-13" />}
          <div className="flex min-w-0 items-center gap-3 @max-[820px]:col-span-2 @max-[480px]:col-span-1">
            {picker ? <div className="min-w-0 max-w-[400px] flex-1">{picker}</div> : <h3 className="min-w-0 truncate text-14 font-semibold text-ink">{r.title}</h3>}
          </div>
          <div ref={setSlot} className="col-start-2 flex min-w-0 items-center justify-center gap-2 @max-[820px]:col-start-1 @max-[820px]:justify-self-start @max-[480px]:justify-self-center" />
          <div className="col-start-3 flex flex-wrap items-center justify-end gap-2 @max-[820px]:col-start-2 @max-[480px]:col-start-1">
            {actions}
            {mcqButton}
            {quizButton}
            {notes && (
              <Button icon="book" variant={notesOpen ? 'primary' : 'default'} aria-pressed={notesOpen} aria-label="Notes" title={notesOpen ? 'Close notes' : 'Your notes on this file'} onClick={() => void toggleNotes()}>
                <span className="max-[600px]:hidden">Notes</span>
              </Button>
            )}
            {full.can && (
              <Button icon={full.on ? 'shrink' : 'expand'} aria-label={full.on ? 'Exit full view' : 'Full view'} title={full.on ? 'Exit full view (Esc)' : 'Full view (F)'} onClick={full.toggle}>
                <span className="max-[600px]:hidden">{full.on ? 'Exit full view' : 'Full view'}</span>
              </Button>
            )}
            {more}
          </div>
        </header>
      )}
      {!inline && (
        <header className={cx('grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-line-soft bg-white @max-[820px]:grid-cols-[minmax(0,1fr)_auto] @max-[480px]:grid-cols-1 min-h-14 px-4 py-1.5 max-[600px]:px-2', barCls)}>
          {/* Where the file is, across the toolbar's top: Course › Module › Topic › Learn › PPT. */}
          {!!trail?.length && <Trail items={trail} keep={3} className="col-span-full pt-1 text-13" />}
          <div className="flex min-w-0 items-center gap-3 @max-[820px]:col-span-2 @max-[480px]:col-span-1">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-14 font-semibold text-ink">{r.title}</h2>
              {line && <p className="truncate text-12 text-ink-3">{line}</p>}
            </div>
          </div>
          <div ref={setSlot} className="col-start-2 flex min-w-0 items-center justify-center gap-2 @max-[820px]:col-start-1 @max-[820px]:justify-self-start @max-[480px]:justify-self-center" />
          <div className="col-start-3 flex flex-wrap items-center justify-end gap-2 @max-[820px]:col-start-2 @max-[480px]:col-start-1">
            {actions}
            {mcqButton}
            {quizButton}
            {notes && (
              <Button icon="book" variant={notesOpen ? 'primary' : 'default'} aria-pressed={notesOpen} aria-label="Notes" title={notesOpen ? 'Close notes' : 'Your notes on this file'} onClick={() => void toggleNotes()}>
                <span className="max-[600px]:hidden">Notes</span>
              </Button>
            )}
            {full.can && (
              <Button icon={full.on ? 'shrink' : 'expand'} aria-label={full.on ? 'Exit full view' : 'Full view'} title={full.on ? 'Exit full view (Esc)' : 'Full view (F)'} onClick={full.toggle}>
                <span className="max-[600px]:hidden">{full.on ? 'Exit full view' : 'Full view'}</span>
              </Button>
            )}
            {more}
            <CloseButton label="Close" onClick={() => void close()} />
          </div>
        </header>
      )}
      {/* The file, and the Notes panel beside it (over it on a narrow screen), the edge between them dragged. */}
      <div ref={row} className={cx('relative flex min-h-0 flex-1', fitting && notesOpen && 'min-h-[480px]')}>
          <div className={cx('relative flex min-w-0 flex-col', fitting && notesOpen && 'justify-center', dragging && 'pointer-events-none select-none')} style={{ flex: `${notesOpen ? 100 - notesWidth : 100} 1 0%` }}>
            <PlaceLink.Provider value={placeLink}>
              <NotesLink.Provider value={link}>{body}</NotesLink.Provider>
            </PlaceLink.Provider>
            {noteKind && !notesOpen && <NotesHint page={page} word={word} count={here.current.filter((n) => n.page === page).length} onOpen={() => link?.open(page)} />}
          </div>
          {notesOpen && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Notes width"
                aria-valuenow={Math.round(notesWidth)}
                aria-valuemin={NOTES.min}
                aria-valuemax={100 - NOTES.stageMin}
                tabIndex={0}
                onPointerDown={resize}
                onKeyDown={nudge}
                className={cx('group flex w-2.5 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none focus-visible:bg-black/5 max-[1023.98px]:hidden', dragging && 'bg-black/5')}
              >
                <span className={cx('h-12 w-0.5 rounded-full bg-black/15 transition-all group-hover:h-14 group-hover:w-[3px] group-hover:bg-[#3E8E5A]', dragging && 'h-14 w-[3px] bg-[#3E8E5A]')} />
              </div>
              <aside aria-label="Notes" className="flex min-h-0 min-w-[180px] flex-col py-2.5 pr-2.5 max-[1023.98px]:absolute max-[1023.98px]:inset-2.5 max-[1023.98px]:z-20 max-[1023.98px]:p-0 max-[1023.98px]:shadow-pop" style={{ flex: `${notesWidth} 1 0%` }}>
                <NotesPanel
                  anchor={{ resourceId: r.id, resourceType: noteKind, page: noteKind ? page : null, word }}
                  pick={pick}
                  onPicked={() => setPick(null)}
                  onGo={(p) => go.current?.(p)}
                  onDirty={onDirty}
                  onClose={() => setNotesOpen(false)}
                />
              </aside>
            </>
          )}
        </div>
    </div>
  );
  return (
    <Scope.Provider value={inline ? shell : null}>
      {mcqAt !== undefined && <ResourceMcqs courseId={courseId} resourceId={r.id} title={r.title} kind={kind} position={mcqAt} onClose={() => setMcqAt(undefined)} />}
      {quizAt !== null && quizItems.some((m) => m.position === quizAt) && (
        <ResourceQuiz
          courseId={courseId}
          resourceId={r.id}
          kind={kind}
          position={quizAt}
          items={quizItems.filter((m) => m.position === quizAt)}
          onDone={() => {
            setQuizAt(null);
            // A video carries on from where it stopped for the questions.
            if (kind === 'second') video.current?.play();
          }}
        />
      )}
      <PagerSlot.Provider value={slot}>
        <Quiet.Provider value={setQuiet}>
          <FitWidth.Provider value={onPage}>{inline ? frame : createPortal(frame, document.body)}</FitWidth.Provider>
        </Quiet.Provider>
      </PagerSlot.Provider>
    </Scope.Provider>
  );
}

// ───────────── Shared ─────────────

function useFullscreen(ref: RefObject<HTMLElement | null>): Full {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
    };
  }, [ref]);
  return {
    on,
    can: typeof document !== 'undefined' && document.fullscreenEnabled,
    toggle: () => void (document.fullscreenElement ? document.exitFullscreen() : ref.current?.requestFullscreen())?.catch(() => null),
  };
}

/** Keys for the viewer. Not while typing, and a focused button keeps its own Space and Enter. */
function useKeys(handler: (e: KeyboardEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  const scope = useContext(Scope);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const box = scope?.current;
      if (box && document.fullscreenElement !== box && !box.contains(document.activeElement)) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey || t?.closest('input, select, textarea') || t?.isContentEditable) return;
      if ((e.key === ' ' || e.key === 'Enter') && t?.closest('button, a')) return;
      latest.current(e);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [scope]);
}

function useBox(ref: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState<Size | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return box;
}

function DownloadLink({ r }: { r: Resource }) {
  if (!r.downloadUrl) return null;
  return (
    <a href={r.downloadUrl} className="inline-flex h-8 items-center gap-1.5 rounded-7 border border-ink bg-ink px-3 text-13 font-medium text-white hover:bg-ink-hover">
      <Icon name="download" size={14} /> Download
    </a>
  );
}

/** The file can't be shown: why, and what's left to do. */
function Blocked({ r, title, message, onRetry }: { r: Resource; title: string; message: string; onRetry?: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
      <div className="flex w-full max-w-[420px] flex-col items-center gap-3 rounded-14 bg-white p-6 text-center shadow-pop">
        <Icon name="warn" size={22} className="text-ink-3" />
        <div>
          <p className="text-14 font-semibold text-ink">{title}</p>
          <p className="mt-1 text-13 text-ink-3">{message}</p>
        </div>
        <div className="flex items-center gap-2">
          {onRetry && <Button onClick={onRetry}>Try again</Button>}
          <DownloadLink r={r} />
        </div>
      </div>
    </div>
  );
}

function Waiting({ text, hint }: { text: string; hint?: string }) {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-ink-2">
      <Spinner size={22} />
      <p className="text-13 font-medium">{text}</p>
      {hint && <p className="text-12 text-ink-3">{hint}</p>}
    </div>
  );
}

// ───────────── Pages (slides and PDFs) ─────────────

function usePdf(url: string | null) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    let off = false;
    let stop: (() => void) | null = null;
    void (async () => {
      // Only when a file is opened: it's a large script, and it needs a browser.
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      if (off) return;
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const task = pdfjs.getDocument({ url });
      stop = () => void task.destroy();
      const opened = await task.promise;
      if (!off) setDoc(opened);
    })().catch(() => {
      if (!off) setFailed(true);
    });
    return () => {
      off = true;
      stop?.();
    };
  }, [url]);
  return { doc, failed };
}

/** A page's size at 100%. Keeps the last answer while `doc` is null. */
function usePageSize(doc: PDFDocumentProxy | null, n: number) {
  const [size, setSize] = useState<Size | null>(null);
  useEffect(() => {
    if (!doc) return;
    let off = false;
    void doc
      .getPage(n)
      .then((p) => {
        const v = p.getViewport({ scale: 1 });
        if (!off) setSize({ w: v.width, h: v.height });
      })
      .catch(() => null);
    return () => {
      off = true;
    };
  }, [doc, n]);
  return size;
}

/** One page. It's drawn off screen and copied over, so turning a page never flashes white. */
function PageCanvas({ doc, n, scale, className }: { doc: PDFDocumentProxy; n: number; scale: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let off = false;
    let task: RenderTask | null = null;
    void doc
      .getPage(n)
      .then(async (p) => {
        if (off) return;
        // Sharp on a high-density screen, without a canvas too large for a phone's memory.
        const css = p.getViewport({ scale });
        const density = Math.min(window.devicePixelRatio || 1, 2, 4096 / css.width);
        const view = p.getViewport({ scale: scale * density });
        const back = document.createElement('canvas');
        back.width = Math.floor(view.width);
        back.height = Math.floor(view.height);
        const ctx = back.getContext('2d');
        if (!ctx) return;
        task = p.render({ canvasContext: ctx, viewport: view });
        await task.promise;
        const c = ref.current;
        if (off || !c) return;
        c.width = back.width;
        c.height = back.height;
        c.style.width = `${css.width}px`;
        c.style.height = `${css.height}px`;
        c.getContext('2d')?.drawImage(back, 0, 0);
      })
      .catch(() => null);
    return () => {
      off = true;
      task?.cancel();
    };
  }, [doc, n, scale]);
  return <canvas ref={ref} className={className} />;
}

function BarButton({ icon, label, disabled, onClick }: { icon: IconName; label: string; disabled?: boolean; onClick: () => void }) {
  return <Button size="icon" variant="ghost" icon={icon} aria-label={label} title={label} disabled={disabled} onClick={onClick} />;
}

/** In full view the bar steps aside: true once the mouse has rested a moment. It says so for moves inside a slide show too. */
function useResting(on: boolean) {
  const [resting, setResting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wake = useCallback(() => {
    setResting(false);
    if (timer.current) clearTimeout(timer.current);
    if (on) timer.current = setTimeout(() => setResting(true), 2500);
  }, [on]);
  useEffect(() => {
    wake();
    if (!on) return;
    const fromShow = (e: MessageEvent) => {
      if ((e.data as { show?: string } | null)?.show === 'moved') wake();
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    window.addEventListener('message', fromShow);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('message', fromShow);
    };
  }, [on, wake]);
  return on && resting;
}

/**
 * ‹ the slide or page number (type one to go to it) of how many › and zoom: in the middle of the toolbar over the file
 * (PagerSlot). In full view, with no toolbar, under the file — over it, stepping aside while the mouse rests.
 */
function Bar({
  word,
  page,
  total,
  onPage,
  step,
  zoom,
  onZoom,
  full,
}: {
  word: string;
  page: number;
  total: number;
  onPage: (n: number) => void;
  /** A slide show: Prev and Next go an animation at a time, not a page. */
  step?: { prev: () => void; next: () => void; atStart: boolean; atEnd: boolean };
  zoom?: number;
  onZoom?: (z: number) => void;
  full: Full;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const resting = useResting(full.on);
  // The viewer's notes: told which slide or page is on show, and lent the way to one (a note's "Slide 4").
  const notes = useContext(NotesLink);
  useEffect(() => notes?.at(page), [notes, page]);
  // The MCQs: told the page too, and how many sit on it (staff in Edit mode).
  const places = useContext(PlaceLink);
  useEffect(() => places?.at(page), [places, page]);
  const mcqsHere = places?.count(page) ?? 0;
  useEffect(() => {
    if (notes) notes.go.current = onPage;
  });
  const onThis = notes?.count(page) ?? 0;
  const slot = useContext(PagerSlot);
  const jump = () => {
    const n = Number(typed);
    if (typed && Number.isInteger(n)) onPage(n);
    setTyped(null);
  };
  const lower = word.toLowerCase();
  const mcqChip = mcqsHere > 0 && (
    <span title={`${mcqsHere} MCQ${mcqsHere === 1 ? '' : 's'} on this ${word.toLowerCase()}`} className="inline-flex h-6 items-center gap-1 rounded-full border border-[#F0D9AD] bg-warn-wash px-2 text-11 font-semibold text-warn-text">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warn" />
      {mcqsHere} MCQ{mcqsHere === 1 ? '' : 's'}
    </span>
  );
  const noteChip = onThis > 0 && (
    <button type="button" onClick={() => notes!.open(page)} title={`${fmt.plural(onThis, 'note')} on ${lower} ${page} — open`} className="inline-flex h-6 items-center gap-1 rounded-full border border-[#D5E6CC] bg-[#F4F8F1] px-2 text-11 font-semibold text-[#2E6B31] hover:bg-[#E8F1E2]">
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#3E8E5A]" />
      {fmt.plural(onThis, 'note')}
    </button>
  );
  if (slot)
    return createPortal(
      // Three columns, the outer two as wide as each other: ‹ n of N › stays in the very middle with zoom and the note
      // count beside it.
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <span aria-hidden="true" />
        <span className="flex items-center gap-2">
        <Button icon="chevLeft" aria-label={`Previous ${lower}`} title={`Previous ${lower}`} disabled={step ? step.atStart : page <= 1} onClick={() => (step ? step.prev() : onPage(page - 1))}>
          Prev
        </Button>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-13 text-ink-3">
          <input
            aria-label={`${word} number`}
            inputMode="numeric"
            value={typed ?? page}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            onBlur={jump}
            onKeyDown={(e) => {
              if (e.key === 'Enter') jump();
            }}
            className="num h-7 w-10 rounded-6 border border-control bg-white text-center text-13 font-semibold text-ink"
          />
          <span className="num">of {total || '…'}</span>
          <span className="sr-only" aria-live="polite">
            {word} {page} of {total}
          </span>
        </span>
        <Button iconRight="chevRight" aria-label={`Next ${lower}`} title={`Next ${lower}`} disabled={step ? step.atEnd : page >= total} onClick={() => (step ? step.next() : onPage(page + 1))}>
          Next
        </Button>
        </span>
        <span className="flex min-w-0 items-center gap-2">
        {zoom !== undefined && onZoom && (
          <span className="flex items-center gap-0.5 border-l border-line-soft pl-1.5 @max-[820px]:hidden">
            <BarButton icon="minus" label="Zoom out" disabled={zoom <= ZOOMS.min} onClick={() => onZoom(Math.max(ZOOMS.min, zoom - ZOOMS.step))} />
            <span className="num w-10 text-center text-12 font-medium text-ink-2">{Math.round(zoom * 100)}%</span>
            <BarButton icon="plus" label="Zoom in" disabled={zoom >= ZOOMS.max} onClick={() => onZoom(Math.min(ZOOMS.max, zoom + ZOOMS.step))} />
          </span>
        )}
        {mcqChip}
        {noteChip}
        </span>
      </div>,
      slot,
    );
  return (
    <div className={cx('grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-line-soft bg-white px-3 max-[600px]:grid-cols-[1fr_auto]', full.on && 'absolute inset-x-0 bottom-0 z-10 transition-opacity', resting && 'opacity-0 hover:opacity-100')}>
      <span className="max-[600px]:hidden" />
      <div className="flex items-center gap-2 max-[600px]:justify-self-start">
        <Button size="sm" icon="chevLeft" disabled={step ? step.atStart : page <= 1} onClick={() => (step ? step.prev() : onPage(page - 1))}>
          Prev
        </Button>
        <span className="flex items-center gap-1.5 text-13 text-ink-3">
          <input
            aria-label={`${word} number`}
            inputMode="numeric"
            value={typed ?? page}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            onBlur={jump}
            onKeyDown={(e) => {
              if (e.key === 'Enter') jump();
            }}
            className="num h-7 w-11 rounded-6 border border-control bg-white text-center text-13 font-semibold text-ink"
          />
          <span className="num">/ {total}</span>
          {mcqChip}
          {noteChip}
        </span>
        <Button size="sm" iconRight="chevRight" disabled={step ? step.atEnd : page >= total} onClick={() => (step ? step.next() : onPage(page + 1))}>
          Next
        </Button>
      </div>
      <div className="flex items-center justify-end gap-0.5">
        {zoom !== undefined && onZoom && (
          <span className="flex items-center gap-0.5 max-[600px]:hidden">
            <BarButton icon="minus" label="Zoom out" disabled={zoom <= ZOOMS.min} onClick={() => onZoom(Math.max(ZOOMS.min, zoom - ZOOMS.step))} />
            <span className="num w-11 text-center text-12 font-medium text-ink-2">{Math.round(zoom * 100)}%</span>
            <BarButton icon="plus" label="Zoom in" disabled={zoom >= ZOOMS.max} onClick={() => onZoom(Math.min(ZOOMS.max, zoom + ZOOMS.step))} />
          </span>
        )}
        {full.can && <BarButton icon={full.on ? 'shrink' : 'expand'} label={full.on ? 'Exit full view' : 'Full view'} onClick={full.toggle} />}
      </div>
    </div>
  );
}

/**
 * "2 notes on this slide", over the slide's corner when the reader stays on one with notes (Notes shut), as SmartCliff
 * LMS's AnchorNoteIndicator: after a moment there, for 8 seconds, not again for the same slide within 10. A click opens
 * them.
 */
function NotesHint({ page, word, count, onOpen }: { page: number; word: string; count: number; onOpen: () => void }) {
  const [shown, setShown] = useState(false);
  const seen = useRef(new Map<number, number>());
  useEffect(() => {
    setShown(false);
    if (!count || Date.now() - (seen.current.get(page) ?? 0) < 10_000) return;
    const show = setTimeout(() => (seen.current.set(page, Date.now()), setShown(true)), 600);
    const hide = setTimeout(() => setShown(false), 8_600);
    return () => (clearTimeout(show), clearTimeout(hide));
  }, [page, count]);
  if (!shown) return null;
  return (
    <div className="absolute bottom-16 right-4 z-10 flex items-center rounded-full bg-[#063314] text-white shadow-pop">
      <button type="button" onClick={() => (setShown(false), onOpen())} className="flex items-center gap-1.5 py-1.5 pl-3 pr-1.5 text-12 font-medium">
        <Icon name="book" size={13} />
        {fmt.plural(count, 'note')} on this {word.toLowerCase()}
      </button>
      <button type="button" aria-label="Dismiss" onClick={() => setShown(false)} className="mr-1 flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15">
        <Icon name="x" size={11} />
      </button>
    </div>
  );
}

/**
 * An Office file's preview, made on the server (preview.ts): a PDF, and a slide show for a deck with animations. Its own
 * key: a change to the resource list must not reload it. Dropped on closing, as its link expires.
 */
function usePreview(courseId: string, id: string) {
  return useQuery({
    queryKey: ['lms', 'preview', courseId, id],
    queryFn: () => api.get<{ pending: boolean; url: string | null; show: string | null }>(`/lms/courses/${courseId}/resources/${id}/preview`),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    // Still being made: asked again at once — the server holds each ask up to 20 s (preview.ts previewSoon).
    refetchInterval: (q) => (q.state.data?.pending ? 1000 : false),
  });
}

function SlidesFile({ r, courseId, full, onClose }: { r: Resource; courseId: string; full: Full; onClose: () => void }) {
  const q = usePreview(courseId, r.id);
  // A slide show that won't start falls back to the plain slides.
  const [plain, setPlain] = useState(false);
  const show = plain ? null : (q.data?.show ?? null);
  const pdf = usePdf(q.data && !show ? q.data.url : null);
  const fitting = useContext(FitWidth);
  const space = (n: ReactNode) => (fitting ? <div className="flex aspect-video max-h-[70vh] min-h-[260px] w-full flex-col">{n}</div> : n);
  if (q.isError) return space(<Blocked r={r} title="These slides can’t be shown" message={(q.error as Error).message} onRetry={() => void q.refetch()} />);
  if (show) return <Show url={show} title={r.title} full={full} onFail={() => setPlain(true)} onClose={onClose} />;
  if (pdf.failed) return space(<Blocked r={r} title="These slides can’t be shown" message="They couldn’t be loaded. Check your connection and open them again." />);
  if (!pdf.doc) return space(<Waiting text="Preparing the slides…" hint="Only the first time — a large deck can take a few minutes." />);
  return <Deck doc={pdf.doc} full={full} />;
}

/** A Word document or spreadsheet: a page at a time, at the page's width, as SmartCliff LMS shows one. */
function OfficePages({ r, courseId, full }: { r: Resource; courseId: string; full: Full }) {
  const q = usePreview(courseId, r.id);
  const pdf = usePdf(q.data?.url ?? null);
  if (q.isError) return <Blocked r={r} title="This document can’t be shown" message={(q.error as Error).message} onRetry={() => void q.refetch()} />;
  if (pdf.failed) return <Blocked r={r} title="This document can’t be shown" message="It couldn’t be loaded. Check your connection and open it again." />;
  if (!pdf.doc) return <Waiting text="Preparing the document…" hint="The first time can take up to a minute." />;
  return <Deck doc={pdf.doc} full={full} word="Page" fit="width" />;
}

/**
 * One page at a time. `fit`: a slide fits the screen; a document's page fits the width and scrolls — up and down scroll
 * it, so only left and right turn the page.
 */
function Deck({ doc, full, word = 'Slide', fit = 'page' }: { doc: PDFDocumentProxy; full: Full; word?: string; fit?: 'page' | 'width' }) {
  const total = doc.numPages;
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const size = usePageSize(doc, page);
  const wide = fit === 'width';
  const go = (n: number) => setPage(Math.min(total, Math.max(1, n)));
  // A page turned to starts at its top.
  useEffect(() => {
    if (stage.current) stage.current.scrollTop = 0;
  }, [page]);
  useKeys((e) => {
    const next = wide ? ['ArrowRight'] : ['ArrowRight', 'ArrowDown', 'PageDown', ' '];
    const back = wide ? ['ArrowLeft'] : ['ArrowLeft', 'ArrowUp', 'PageUp'];
    const step = next.includes(e.key) ? 1 : back.includes(e.key) ? -1 : 0;
    if (step) {
      e.preventDefault();
      go(page + step);
    } else if (e.key === 'f') full.toggle();
  });
  const onPage = useContext(FitWidth);
  const fitting = onPage && !wide;
  const room = full.on ? 0 : 32;
  const fitted = box && size ? (fitting ? box.w / size.w : wide ? (onPage ? Math.floor(box.w) / size.w : Math.min((box.w - 48) / size.w, full.on ? 2 : 1.5)) : Math.min((box.w - room) / size.w, (box.h - room) / size.h)) : null;
  const scale = fitted ? Math.max(0.1, fitted) * (fitting ? 1 : zoom) : null;
  if (fitting)
    return (
      <>
        <div ref={stage} data-autofocus tabIndex={-1} className="relative w-full overflow-hidden bg-white outline-none" style={{ aspectRatio: size ? `${size.w} / ${size.h}` : '16 / 9' }}>
          {scale && <PageCanvas doc={doc} n={page} scale={scale} className="block" />}
        </div>
        <Bar word={word} page={page} total={total} onPage={go} full={full} />
      </>
    );
  return (
    <>
      <div ref={stage} data-autofocus tabIndex={-1} className={cx('min-h-0 flex-1 overflow-auto outline-none', onPage && wide && '[scrollbar-gutter:stable]')}>
        <div className={cx('flex min-h-full w-max min-w-full justify-center', wide ? 'items-start' : 'items-center', !full.on && !onPage && 'p-4')}>{scale && <PageCanvas doc={doc} n={page} scale={scale} className={cx('block bg-white', !full.on && !onPage && 'rounded-4 shadow-pop')} />}</div>
      </div>
      <Bar word={word} page={page} total={total} onPage={go} zoom={zoom} onZoom={setZoom} full={full} />
    </>
  );
}

/**
 * Added to the end of the slide show, so the bar under it can drive it. It takes Next, Back and a slide number, says where
 * the show has got to, and passes up the keys this page acts on. The show's own Next and Back go round at the ends.
 */
const SHOW_BRIDGE = `<script type="text/ecmascript"><![CDATA[
(function () {
  var display = SlideShow.prototype.displaySlide;
  SlideShow.prototype.displaySlide = function (n, skip) {
    if (n >= 0 && n < theMetaDoc.nNumberOfSlides) return display.call(this, n, skip);
  };
  var rewind = SlideShow.prototype.rewindToPreviousSlide;
  SlideShow.prototype.rewindToPreviousSlide = function () {
    if (nCurSlide > 0) rewind.call(this);
  };
  addEventListener('message', function (e) {
    var m = e.data || {};
    if (m.show === 'next') dispatchEffects(1);
    else if (m.show === 'back') aSlideShow.rewindEffect();
    else if (m.show === 'slide') aSlideShow.displaySlide(m.n - 1, true);
  });
  addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'f') parent.postMessage({ show: e.key }, '*');
  });
  var moved = 0;
  addEventListener('pointermove', function () {
    if (Date.now() - moved < 300) return;
    moved = Date.now();
    parent.postMessage({ show: 'moved' }, '*');
  });
  setInterval(function () {
    if (!aSlideShow || nCurSlide === undefined) return;
    var steps = aSlideShow.aNextEffectEventArray;
    parent.postMessage({ show: 'at', slide: nCurSlide + 1, total: theMetaDoc.nNumberOfSlides, step: aSlideShow.nCurrentEffect, steps: steps ? steps.size() : 0 }, '*');
  }, 200);
})();
]]></script>`;

/** A deck with animations, played as a slide show. */
function Show({ url, title, full, onFail, onClose }: { url: string; title: string; full: Full; onFail: () => void; onClose: () => void }) {
  // On the page it waits to be clicked: taking the focus would scroll the page to it.
  const scope = useContext(Scope);
  const frame = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const [src, setSrc] = useState<string | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [at, setAt] = useState({ slide: 1, total: 0, step: 0, steps: 0 });
  const latest = useRef({ full, onFail, onClose, started: false });
  latest.current = { full, onFail, onClose, started: at.total > 0 };
  const tell = (m: { show: string; n?: number }) => frame.current?.contentWindow?.postMessage(m, '*');
  useEffect(() => {
    let off = false;
    let made: string | null = null;
    const fail = () => {
      if (!off) latest.current.onFail();
    };
    void fetch(url)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error('Not found'))))
      .then((svg) => {
        if (off) return;
        const size = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
        if (size) setRatio(Number(size[1]) / Number(size[2]));
        made = URL.createObjectURL(new Blob([svg.replace(/<\/svg>\s*$/, `${SHOW_BRIDGE}</svg>`)], { type: 'image/svg+xml' }));
        setSrc(made);
      })
      .catch(fail);
    const late = setTimeout(() => {
      if (!latest.current.started) fail();
    }, 30_000);
    return () => {
      off = true;
      clearTimeout(late);
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as { show?: string; slide: number; total: number; step: number; steps: number };
      if (m.show === 'Escape') latest.current.onClose();
      else if (m.show === 'f') latest.current.full.toggle();
      else if (m.show === 'at') setAt((was) => (was.slide === m.slide && was.total === m.total && was.step === m.step && was.steps === m.steps ? was : { slide: m.slide, total: m.total, step: m.step, steps: m.steps }));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  // Keys come here only when the focus is outside the frame, as after using the bar. Inside it, the show has them.
  useKeys((e) => {
    const step = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key) ? 'next' : ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key) ? 'back' : null;
    if (step) {
      e.preventDefault();
      tell({ show: step });
    } else if (e.key === 'f') full.toggle();
  });
  const fitting = useContext(FitWidth);
  const room = full.on ? 0 : 32;
  const width = box ? (fitting ? box.w : Math.max(100, Math.min(box.w - room, (box.h - room) * ratio))) : 0;
  return (
    <>
      <div ref={stage} className={cx('relative flex items-center justify-center overflow-hidden', fitting ? 'w-full bg-white' : 'min-h-0 flex-1')} style={fitting ? { aspectRatio: ratio } : undefined}>
        {!at.total && (
          <div className="absolute inset-0 flex flex-col">
            <Waiting text="Starting the slide show…" />
          </div>
        )}
        {src && box && (
          <iframe ref={frame} src={src} title={title} sandbox="allow-scripts" onLoad={() => !scope && frame.current?.focus()} className={cx('bg-white', !full.on && !fitting && 'rounded-4 shadow-pop', !at.total && 'opacity-0')} style={{ width, height: width / ratio }} />
        )}
      </div>
      <Bar
        word="Slide"
        page={at.slide}
        total={at.total}
        onPage={(n) => tell({ show: 'slide', n: Math.min(at.total, Math.max(1, n)) })}
        step={{ prev: () => tell({ show: 'back' }), next: () => tell({ show: 'next' }), atStart: at.slide <= 1 && at.step === 0, atEnd: at.slide >= at.total && at.step >= at.steps }}
        full={full}
      />
    </>
  );
}

/** `src`: a link's PDF, or one from a ZIP. A site that won't let this page read its PDF: the browser's own viewer shows it. */
function PdfFile({ r, src, full }: { r: Resource; src: string | null; full: Full }) {
  const url = src ?? r.fileUrl;
  const pdf = usePdf(url);
  if (src && pdf.failed) return <SiteFrame r={r} src={src} full={full} />;
  if (!url || pdf.failed) return <Blocked r={r} title="This PDF can’t be shown" message="It couldn’t be loaded. Close it and open it again." />;
  if (!pdf.doc) return <Waiting text="Opening the PDF…" />;
  return <Pages doc={pdf.doc} full={full} />;
}

function Pages({ doc, full }: { doc: PDFDocumentProxy; full: Full }) {
  const total = doc.numPages;
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const first = usePageSize(doc, 1);
  const pageEl = (n: number) => stage.current?.querySelector(`[data-page="${n}"]`);
  // Only the pages scroll: on a course page (inline) the page around them stays where it is.
  const toTop = (n: number) => {
    const box = stage.current;
    const el = pageEl(n);
    if (box && el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  };
  const go = (n: number) => {
    const to = Math.min(total, Math.max(1, n));
    setPage(to);
    toTop(to);
  };
  // On the page: Fit to width — every page as wide as the viewer (its scroll bar aside), zoom from there.
  const onPage = useContext(FitWidth);
  const fitW = onPage && box ? Math.floor(box.w) : null;
  const scale = box && first ? (fitW ? fitW / first.w : Math.max(0.1, Math.min((box.w - 48) / first.w, full.on ? 2 : 1.5))) * zoom : null;
  // Zooming or going to full view keeps the same page in front of the reader.
  useEffect(() => {
    toTop(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale]);
  useKeys((e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      go(page + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === 'f') full.toggle();
  });
  // The page number follows the scrolling: the last page whose top has passed a third of the way down.
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const root = stage.current;
      if (!root) return;
      const line = root.getBoundingClientRect().top + root.clientHeight / 3;
      let now = 1;
      for (const el of root.querySelectorAll('[data-page]')) {
        if (el.getBoundingClientRect().top > line) break;
        now = Number(el.getAttribute('data-page'));
      }
      setPage(now);
    });
  };
  return (
    <>
      {/* Fit to width: the scroll bar's room is kept from the start, so the width the pages fit doesn't change under them. */}
      <div ref={stage} data-autofocus tabIndex={-1} onScroll={onScroll} className={cx('min-h-0 flex-1 overflow-auto outline-none', onPage && '[scrollbar-gutter:stable]')}>
        <div className={cx('flex w-max min-w-full flex-col items-center', fitW ? 'gap-2' : 'gap-3 p-4')}>
          {scale && first && Array.from({ length: total }, (_, i) => <LazyPage key={i + 1} doc={doc} n={i + 1} scale={scale} first={first} root={stage} fitW={fitW} zoom={zoom} />)}
        </div>
      </div>
      <Bar word="Page" page={page} total={total} onPage={go} zoom={zoom} onZoom={setZoom} full={full} />
    </>
  );
}

/**
 * A PDF page: drawn when it comes near the screen, let go when it's far away, so a long PDF stays light. `fitW` (Fit to
 * width): its own scale, so a page of another size is as wide as the rest.
 */
function LazyPage({ doc, n, scale, first, root, fitW = null, zoom = 1 }: { doc: PDFDocumentProxy; n: number; scale: number; first: Size; root: RefObject<HTMLElement | null>; fitW?: number | null; zoom?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(n <= 2);
  const own = usePageSize(near ? doc : null, n);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { root: root.current, rootMargin: '900px 0px' });
    if (el.current) watch.observe(el.current);
    return () => watch.disconnect();
  }, [root]);
  const size = own ?? first;
  const s = fitW ? (fitW / size.w) * zoom : scale;
  return (
    <div ref={el} data-page={n} className={cx('shrink-0 overflow-hidden bg-white', !fitW && 'rounded-4 shadow-pop')} style={{ width: size.w * s, height: size.h * s }}>
      {near && <PageCanvas doc={doc} n={n} scale={s} className="block" />}
    </div>
  );
}

// ───────────── Video ─────────────

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

function PlayerButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-7 text-white hover:bg-white/15">
      <Icon name={icon} size={18} />
    </button>
  );
}

/**
 * `src`: the file, a link to a video file, or one from a ZIP (`name`: what that's called). `fit` (on the page): the player
 * is as wide as the card and as tall as the video's own shape makes it — the whole frame, no bars beside it.
 */
function Player({ r, src, name, full, fit = false }: { r: Resource; src: string | null; name?: string; full: Full; fit?: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  // The video's own shape (width ÷ height), once it's known; 16:9 until then. Another video: known afresh.
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => setRatio(null), [src]);
  // The controls step aside while it plays and the mouse rests.
  const [resting, setResting] = useState(false);
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wake = () => {
    setResting(false);
    if (rest.current) clearTimeout(rest.current);
    rest.current = setTimeout(() => setResting(true), 2500);
  };
  useEffect(
    () => () => {
      if (rest.current) clearTimeout(rest.current);
    },
    [],
  );
  // The viewer's MCQs: told the second it has reached, and lent the way to pause it (Add MCQ at this moment).
  const places = useContext(PlaceLink);
  useEffect(() => {
    if (!places) return;
    places.video.current = { pause: () => v.current?.pause(), play: () => void v.current?.play().catch(() => null) };
    return () => void (places.video.current = null);
  }, [places]);
  // Its controls stepping aside (playing, the mouse still) take the viewer's toolbar with them in full view.
  const setQuiet = useContext(Quiet);
  const quiet = playing && resting;
  useEffect(() => setQuiet?.(quiet), [quiet, setQuiet]);
  useEffect(() => () => setQuiet?.(false), [setQuiet]);
  const toggle = () => {
    const el = v.current;
    if (el) void (el.paused ? el.play().catch(() => null) : el.pause());
  };
  const jump = (by: number) => {
    const el = v.current;
    if (el) el.currentTime = Math.min(el.duration || 0, Math.max(0, el.currentTime + by));
    wake();
  };
  const loud = (to: number) => {
    const el = v.current;
    if (!el) return;
    el.volume = Math.min(1, Math.max(0, to));
    el.muted = el.volume === 0;
    wake();
  };
  const mute = () => {
    if (v.current) v.current.muted = !v.current.muted;
  };
  useKeys((e) => {
    if (e.key === ' ' || e.key === 'k') toggle();
    else if (e.key === 'ArrowLeft') jump(-10);
    else if (e.key === 'ArrowRight') jump(10);
    else if (e.key === 'ArrowUp') loud(volume + 0.1);
    else if (e.key === 'ArrowDown') loud(volume - 0.1);
    else if (e.key === 'm') mute();
    else if (e.key === 'f') full.toggle();
    else return;
    e.preventDefault();
  });
  if (!src || failed) {
    const ext = extOf(name ?? r.fileName ?? (r.url ? linkPath(r.url) : null)).toUpperCase();
    return <Blocked r={r} title="This video can’t play here" message={`Browsers play MP4 and WebM videos${ext ? `, and this one is ${ext}` : ''}.${r.downloadUrl ? ' Download it to watch it.' : ''}`} />;
  }
  const hide = playing && resting;
  return (
    <div
      data-autofocus
      tabIndex={-1}
      onMouseMove={wake}
      className={cx('relative flex items-center justify-center overflow-hidden outline-none', fit ? 'w-full bg-black' : 'min-h-0 flex-1', hide && 'cursor-none')}
      style={fit ? { aspectRatio: ratio ?? 16 / 9 } : undefined}
    >
      <video
        ref={v}
        src={src}
        autoPlay
        playsInline
        className={fit ? 'block h-auto w-full' : 'h-full w-full'}
        onLoadedMetadata={(e) => {
          const { videoWidth: w, videoHeight: h } = e.currentTarget;
          if (w > 0 && h > 0) setRatio(w / h);
        }}
        onClick={toggle}
        onDoubleClick={full.toggle}
        onContextMenu={r.mine && !r.download ? (e) => e.preventDefault() : undefined}
        onPlay={() => {
          setPlaying(true);
          wake();
        }}
        onPause={() => {
          setPlaying(false);
          setResting(false);
        }}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          places?.at(Math.floor(e.currentTarget.currentTime));
        }}
        onDurationChange={(e) => setLength(e.currentTarget.duration)}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume);
          setMuted(e.currentTarget.muted);
        }}
        onLoadStart={() => setWaiting(true)}
        onWaiting={() => setWaiting(true)}
        onCanPlay={() => setWaiting(false)}
        onPlaying={() => setWaiting(false)}
        onError={() => setFailed(true)}
      />
      {waiting && (
        <span role="status" aria-label="Loading the video" className="pointer-events-none absolute text-white">
          <Spinner size={32} />
        </span>
      )}
      {!playing && !waiting && (
        <button type="button" aria-label="Play" onClick={toggle} className="absolute flex h-16 w-16 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/70">
          <Icon name="play" size={28} />
        </button>
      )}
      <div className={cx('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-2 pt-10 transition-opacity max-[600px]:px-2', hide && 'pointer-events-none opacity-0')}>
        <input
          type="range"
          aria-label="Position in the video"
          min={0}
          max={length || 0}
          step={0.1}
          value={Math.min(time, length || 0)}
          onChange={(e) => {
            if (v.current) v.current.currentTime = Number(e.target.value);
            setTime(Number(e.target.value));
          }}
          className="block h-1.5 w-full cursor-pointer accent-white"
        />
        <div className="mt-1.5 flex items-center gap-1">
          <PlayerButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} onClick={toggle} />
          <PlayerButton icon="back10" label="Back 10 seconds" onClick={() => jump(-10)} />
          <PlayerButton icon="on10" label="On 10 seconds" onClick={() => jump(10)} />
          <PlayerButton icon={muted || volume === 0 ? 'volumeOff' : 'volume'} label={muted ? 'Sound on' : 'Mute'} onClick={mute} />
          <input type="range" aria-label="Volume" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => loud(Number(e.target.value))} className="h-1 w-20 cursor-pointer accent-white max-[600px]:hidden" />
          <span className="num ml-2 text-12 whitespace-nowrap text-white">
            {clock(time)} / {clock(length)}
          </span>
          <select
            aria-label="Speed"
            value={speed}
            onChange={(e) => {
              const to = Number(e.target.value);
              setSpeed(to);
              if (v.current) v.current.playbackRate = to;
            }}
            className="ml-auto h-7 rounded-6 bg-white/15 px-1.5 text-12 font-medium text-white"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s} className="text-ink">
                {s}×
              </option>
            ))}
          </select>
          {full.can && <PlayerButton icon={full.on ? 'shrink' : 'expand'} label={full.on ? 'Exit full view' : 'Full view'} onClick={full.toggle} />}
        </div>
      </div>
    </div>
  );
}

// ───────────── Another site's page ─────────────

/** At full size: Google's preview of a Docs, Slides, Sheets or Drive file, Office Online's viewer, a PDF in the browser's own. */
function SiteFrame({ r, src, full }: { r: Resource; src: string | null; full: Full }) {
  const onPage = useContext(FitWidth);
  useKeys((e) => {
    if (e.key === 'f') full.toggle();
  });
  if (!src) return <Blocked r={r} title="This link can’t be shown here" message="Open it in a new tab instead." />;
  return (
    <div className="relative min-h-0 flex-1">
      <iframe
        src={src}
        title={r.title}
        allow="autoplay; clipboard-write; encrypted-media; fullscreen"
        allowFullScreen
        className={cx('absolute bg-white', full.on || onPage ? 'inset-0 h-full w-full' : 'left-4 top-4 h-[calc(100%-32px)] w-[calc(100%-32px)] rounded-10 shadow-pop')}
      />
    </div>
  );
}

// ───────────── Image ─────────────

/**
 * An image, as SmartCliff LMS shows one: zoom (50% to 300%), a quarter turn at a time, dragged about when zoomed in, and
 * Reset. It fits the screen first, never larger than it is. Keys: + and − zoom, R turns, 0 resets, F is full view.
 */
function ImageView({ r, src, alt, full }: { r: Resource; src: string | null; alt?: string; full: Full }) {
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const onPage = useContext(FitWidth);
  const [size, setSize] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const from = useRef<{ x: number; y: number; id: number } | null>(null);
  const zoomTo = (z: number) => {
    const to = Math.min(ZOOMS.max, Math.max(ZOOMS.min, z));
    setZoom(to);
    if (to <= 1) setAt({ x: 0, y: 0 });
  };
  const reset = () => {
    setZoom(1);
    setTurn(0);
    setAt({ x: 0, y: 0 });
  };
  const turnOn = () => setTurn((t) => (t + 90) % 360);
  useKeys((e) => {
    if (e.key === '+' || e.key === '=') zoomTo(zoom + ZOOMS.step);
    else if (e.key === '-') zoomTo(zoom - ZOOMS.step);
    else if (e.key === 'r') turnOn();
    else if (e.key === '0') reset();
    else if (e.key === 'f') full.toggle();
    else return;
    e.preventDefault();
  });
  if (!src || failed) return <Blocked r={r} title="This image can’t be shown" message="It couldn’t be loaded. Close it and open it again." />;
  const room = full.on ? 0 : 32;
  const side = turn % 180 !== 0;
  const fit = box && size ? Math.max(0.05, onPage ? box.w / (side ? size.h : size.w) : Math.min(1, (box.w - room) / (side ? size.h : size.w), (box.h - room) / (side ? size.w : size.h))) : null;
  const movable = zoom > 1;
  const stop = () => {
    from.current = null;
    setDragging(false);
  };
  return (
    <>
      <div
        ref={stage}
        data-autofocus
        tabIndex={-1}
        onPointerDown={(e) => {
          if (!movable || e.button !== 0) return;
          from.current = { x: e.clientX - at.x, y: e.clientY - at.y, id: e.pointerId };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // The pointer is already gone: the drag still follows it while it's over the image.
          }
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const f = from.current;
          if (f && f.id === e.pointerId) setAt({ x: e.clientX - f.x, y: e.clientY - f.y });
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        className={cx('relative flex touch-none select-none items-center justify-center overflow-hidden outline-none', onPage ? 'w-full' : 'min-h-0 flex-1', movable && (dragging ? 'cursor-grabbing' : 'cursor-grab'))}
        style={onPage ? { aspectRatio: size ? (side ? size.h / size.w : size.w / size.h) : 16 / 9 } : undefined}
      >
        {!size && (
          <span role="status" aria-label="Loading the image" className="absolute text-ink-3">
            <Spinner size={22} />
          </span>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt ?? r.title}
          draggable={false}
          onLoad={(e) => {
            const i = e.currentTarget;
            setSize({ w: i.naturalWidth || 800, h: i.naturalHeight || 600 });
          }}
          onError={() => setFailed(true)}
          onContextMenu={r.mine && !r.download ? (e) => e.preventDefault() : undefined}
          className={cx('block max-w-none shrink-0 bg-white', !fit && 'invisible absolute', !full.on && !onPage && 'rounded-4 shadow-pop')}
          style={fit && size ? { width: size.w * fit, height: size.h * fit, transform: `translate(${at.x}px, ${at.y}px) rotate(${turn}deg) scale(${zoom})` } : undefined}
        />
      </div>
      <ImageBar zoom={zoom} onZoom={zoomTo} onTurn={turnOn} onReset={reset} changed={zoom !== 1 || turn !== 0 || at.x !== 0 || at.y !== 0} full={full} />
    </>
  );
}

function ImageBar({ zoom, onZoom, onTurn, onReset, changed, full }: { zoom: number; onZoom: (z: number) => void; onTurn: () => void; onReset: () => void; changed: boolean; full: Full }) {
  const resting = useResting(full.on);
  return (
    <div className={cx('grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-line-soft bg-white px-3 max-[600px]:grid-cols-[1fr_auto]', full.on && 'absolute inset-x-0 bottom-0 z-10 transition-opacity', resting && 'opacity-0 hover:opacity-100')}>
      <span className="truncate text-12 text-ink-3 max-[600px]:hidden">{zoom > 1 ? 'Drag the image to move it' : ''}</span>
      <div className="flex items-center gap-0.5 max-[600px]:justify-self-start">
        <BarButton icon="minus" label="Zoom out" disabled={zoom <= ZOOMS.min} onClick={() => onZoom(zoom - ZOOMS.step)} />
        <span className="num w-11 text-center text-12 font-medium text-ink-2">{Math.round(zoom * 100)}%</span>
        <BarButton icon="plus" label="Zoom in" disabled={zoom >= ZOOMS.max} onClick={() => onZoom(zoom + ZOOMS.step)} />
        <span className="mx-1.5 h-5 w-px bg-line" />
        <BarButton icon="rotate" label="Turn a quarter (R)" onClick={onTurn} />
        <Button size="sm" variant="ghost" disabled={!changed} onClick={onReset}>
          Reset
        </Button>
      </div>
      <div className="flex items-center justify-end">{full.can && <BarButton icon={full.on ? 'shrink' : 'expand'} label={full.on ? 'Exit full view' : 'Full view'} onClick={full.toggle} />}</div>
    </div>
  );
}

// ───────────── Text ─────────────

/** Past this, a text file is only a download: the browser would stall drawing it. */
const TEXT_MAX = 2 * 1024 * 1024;
/** A CSV shows this many rows at most. */
const CSV_ROWS = 1000;

/** A file's text or bytes, fetched once for the viewer. */
function useFetched<T>(url: string | null, read: (res: Response) => Promise<T>) {
  const [got, setGot] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    setGot({ data: null, failed: false });
    void fetch(url, { signal: stop.signal })
      .then((res) => (res.ok ? reader.current(res) : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => setGot({ data, failed: false }))
      .catch(() => {
        if (!stop.signal.aborted) setGot({ data: null, failed: true });
      });
    return () => stop.abort();
  }, [url]);
  return got;
}

/** A text or code file as it is, as SmartCliff LMS shows one; a CSV as a table. */
function TextFile({ r, full }: { r: Resource; full: Full }) {
  const big = (r.fileSize ?? 0) > TEXT_MAX;
  const text = useFetched(big ? null : r.fileUrl, (res) => res.text());
  useKeys((e) => {
    if (e.key === 'f') full.toggle();
  });
  if (big) return <Blocked r={r} title="This file is too large to show here" message={`Text files over ${TEXT_MAX / 1024 / 1024} MB open as downloads.`} />;
  if (!r.fileUrl || text.failed) return <Blocked r={r} title="This file can’t be shown" message="It couldn’t be loaded. Close it and open it again." />;
  if (text.data === null) return <Waiting text="Opening the file…" />;
  // A last line break doesn't start another line.
  const lines = Math.max(1, text.data.split('\n').length - (text.data.endsWith('\n') ? 1 : 0));
  return (
    <>
      <TextBody name={r.fileName ?? ''} text={text.data} />
      <InfoBar info={`${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}`} full={full} />
    </>
  );
}

function TextBody({ name, text }: { name: string; text: string }) {
  const onPage = useContext(FitWidth);
  const clean = text.replace(/^﻿/, '');
  const ext = extOf(name);
  const rows = ext === 'csv' || ext === 'tsv' ? rowsOf(clean, ext === 'tsv' ? '\t' : ',') : null;
  return (
    <div data-autofocus tabIndex={-1} className="min-h-0 flex-1 overflow-auto outline-none">
      {!clean.trim() ? (
        <p className="p-6 text-center text-13 text-ink-3">This file is empty.</p>
      ) : rows ? (
        <div className="w-max min-w-full p-4">
          <CsvTable rows={rows} />
        </div>
      ) : (
        <div className={onPage ? undefined : 'mx-auto max-w-[980px] p-4'}>
          <pre className={cx('whitespace-pre-wrap break-words bg-white p-5 font-mono text-13 leading-[1.75] text-ink', !onPage && 'rounded-10 shadow-pop')}>{clean}</pre>
        </div>
      )}
    </div>
  );
}

/** A CSV's rows: fields in quotes may hold the separator, a quote ("") or a line break. */
function rowsOf(text: string, sep: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The first row heads the table. */
function CsvTable({ rows }: { rows: string[][] }) {
  const [head = [], ...body] = rows;
  const shown = body.slice(0, CSV_ROWS);
  const cols = Math.max(head.length, ...shown.map((x) => x.length));
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-10 bg-white shadow-pop">
        <table className="text-13">
          <thead>
            <tr className="border-b border-line bg-subtle text-left">
              {Array.from({ length: cols }, (_, i) => (
                <th key={i} className="whitespace-nowrap px-3 py-2 font-semibold text-ink">
                  {head[i] ?? ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, n) => (
              <tr key={n} className="border-b border-line-soft last:border-0">
                {Array.from({ length: cols }, (_, i) => (
                  <td key={i} className="max-w-[420px] px-3 py-1.5 align-top text-ink-2">
                    {row[i] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {body.length > CSV_ROWS && (
        <p className="text-12 text-ink-3">
          The first {CSV_ROWS.toLocaleString()} of {body.length.toLocaleString()} rows — download the file for the rest.
        </p>
      )}
    </div>
  );
}

/** Under a text file: what it holds, and full view. In full view it lies over the text. */
function InfoBar({ info, full }: { info: string; full: Full }) {
  const resting = useResting(full.on);
  return (
    <div className={cx('flex h-12 shrink-0 items-center justify-between gap-2 border-t border-line-soft bg-white px-3', full.on && 'absolute inset-x-0 bottom-0 z-10 transition-opacity', resting && 'opacity-0 hover:opacity-100')}>
      <span className="num text-12 text-ink-3">{info}</span>
      {full.can && <BarButton icon={full.on ? 'shrink' : 'expand'} label={full.on ? 'Exit full view' : 'Full view'} onClick={full.toggle} />}
    </div>
  );
}

// ───────────── ZIP ─────────────

type Entry = { path: string; name: string; size: number };
type Folder = { name: string; path: string; folders: Folder[]; files: Entry[] };
type Inner = 'pdf' | 'image' | 'video' | 'audio' | 'text';
/** Past this, a file in a ZIP is only listed: unpacking it could use up the browser's memory. */
const INNER_MAX = 150 * 1024 * 1024;
const INNER_ICON: Record<Inner | 'other', IconName> = { pdf: 'file', image: 'image', video: 'play', audio: 'volume', text: 'code', other: 'file' };
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
};
/** What a file in a ZIP shows as; null: it's only a download. */
function innerOf(name: string): Inner | null {
  const ext = extOf(name);
  if (ext === 'pdf') return 'pdf';
  if (EXTS.image.includes(ext)) return 'image';
  if (EXTS.video.includes(ext)) return 'video';
  if (EXTS.audio.includes(ext)) return 'audio';
  if (EXTS.text.includes(ext)) return 'text';
  return null;
}

/** The ZIP's folders and files, A to Z, folders first. Left out: what macOS adds to a ZIP. */
function foldersOf(entries: { name: string; originalSize: number }[]) {
  const root: Folder = { name: '', path: '', folders: [], files: [] };
  let count = 0;
  let size = 0;
  const into = (parts: string[]) => {
    let at = root;
    for (const part of parts) {
      let next = at.folders.find((f) => f.name === part);
      if (!next) {
        next = { name: part, path: `${at.path}${part}/`, folders: [], files: [] };
        at.folders.push(next);
      }
      at = next;
    }
    return at;
  };
  for (const e of entries) {
    const parts = e.name.split('/').filter(Boolean);
    if (!parts.length || parts[0] === '__MACOSX' || parts[parts.length - 1] === '.DS_Store') continue;
    if (e.name.endsWith('/')) into(parts);
    else {
      into(parts.slice(0, -1)).files.push({ path: e.name, name: parts[parts.length - 1]!, size: e.originalSize });
      count += 1;
      size += e.originalSize;
    }
  }
  const sort = (f: Folder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name));
    f.files.sort((a, b) => a.name.localeCompare(b.name));
    f.folders.forEach(sort);
  };
  sort(root);
  return { root, count, size };
}

/** A file in the ZIP, unpacked. */
function unpack(data: Uint8Array, path: string, done: (bytes: Uint8Array | null) => void) {
  return unzip(data, { filter: (f) => f.name === path }, (err, out) => done(err ? null : (out[path] ?? null)));
}

/** A ZIP, as SmartCliff LMS opens one: its folders and files down the side, the one picked beside them. */
function ZipFile({ r, full }: { r: Resource; full: Full }) {
  const bytes = useFetched(r.fileUrl, async (res) => new Uint8Array(await res.arrayBuffer()));
  // Only the list is read now; a file is unpacked when it's picked.
  const [listed, setListed] = useState<ReturnType<typeof foldersOf> | 'failed' | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Entry | null>(null);
  useEffect(() => {
    if (!bytes.data) return;
    try {
      const all: { name: string; originalSize: number }[] = [];
      unzipSync(bytes.data, {
        filter: (f) => {
          all.push(f);
          return false;
        },
      });
      const made = foldersOf(all);
      setListed(made);
      // The folders at the top start open.
      setOpen(new Set(made.root.folders.map((f) => f.path)));
    } catch {
      setListed('failed');
    }
  }, [bytes.data]);
  const can = !!r.downloadUrl;
  const save = (e: Entry) => {
    if (!bytes.data) return;
    unpack(bytes.data, e.path, (b) => {
      if (!b) return;
      const url = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>]));
      const a = document.createElement('a');
      a.href = url;
      a.download = e.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  };
  if (!r.fileUrl || bytes.failed) return <Blocked r={r} title="This ZIP can’t be opened" message="It couldn’t be loaded. Close it and open it again." />;
  if (listed === 'failed') return <Blocked r={r} title="This ZIP can’t be opened here" message="It may be damaged, or packed in a way the browser can’t read." />;
  if (!bytes.data || !listed) return <Waiting text="Opening the ZIP…" />;
  const rows: ReactNode[] = [];
  const walk = (f: Folder, depth: number) => {
    for (const d of f.folders) {
      const isOpen = open.has(d.path);
      rows.push(
        <li key={d.path}>
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() =>
              setOpen((was) => {
                const next = new Set(was);
                if (isOpen) next.delete(d.path);
                else next.add(d.path);
                return next;
              })
            }
            className="flex h-8 w-full items-center gap-1.5 pr-2 text-left text-13 text-ink hover:bg-hover"
            style={{ paddingLeft: 8 + depth * 14 }}
          >
            <Icon name="chevRight" size={12} className={cx('shrink-0 text-ink-3 transition-transform', isOpen && 'rotate-90')} />
            <Icon name="folder" size={15} className="shrink-0 text-ink-3" />
            <span className="truncate">{d.name}</span>
          </button>
        </li>,
      );
      if (isOpen) walk(d, depth + 1);
    }
    for (const e of f.files) {
      const on = picked?.path === e.path;
      rows.push(
        <li key={e.path} className={cx('group flex items-center', on ? 'bg-accent-row' : 'hover:bg-hover')}>
          <button type="button" aria-current={on || undefined} onClick={() => setPicked(e)} className="flex h-8 min-w-0 flex-1 items-center gap-1.5 pr-1 text-left text-13" style={{ paddingLeft: 26 + depth * 14 }}>
            <Icon name={INNER_ICON[innerOf(e.name) ?? 'other']} size={15} className="shrink-0 text-ink-3" />
            <span className={cx('truncate', on ? 'font-medium text-accent-ink' : 'text-ink')}>{e.name}</span>
            <span className="num ml-auto shrink-0 pl-2 text-11 text-ink-4">{fileSize(e.size)}</span>
          </button>
          {can && (
            <button type="button" aria-label={`Download ${e.name}`} title="Download" onClick={() => save(e)} className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-6 text-ink-3 opacity-0 hover:bg-white hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
              <Icon name="download" size={14} />
            </button>
          )}
        </li>,
      );
    }
  };
  walk(listed.root, 0);
  return (
    <div className="relative flex min-h-0 flex-1 max-[700px]:flex-col">
      <nav aria-label="In this ZIP" className="flex w-[300px] shrink-0 flex-col border-r border-line-soft bg-white max-[700px]:max-h-[40%] max-[700px]:w-full max-[700px]:border-b max-[700px]:border-r-0">
        <p className="num flex h-11 shrink-0 items-center border-b border-line-soft px-3 text-12 text-ink-3">
          {listed.count} {listed.count === 1 ? 'file' : 'files'} · {fileSize(listed.size) || '0 KB'}
        </p>
        {rows.length ? (
          <ul className="min-h-0 flex-1 overflow-auto py-1">{rows}</ul>
        ) : (
          <p className="p-4 text-13 text-ink-3">This ZIP is empty.</p>
        )}
      </nav>
      <section className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {picked ? (
          <ZipEntry key={picked.path} r={r} data={bytes.data} entry={picked} onSave={can ? () => save(picked) : null} full={full} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 p-6 text-center">
            <Icon name="folder" size={26} className="text-ink-4" />
            <p className="text-13 font-medium text-ink-2">Pick a file to see it here</p>
            <p className="text-12 text-ink-3">PDFs, images, videos, audio and text files show here{can ? '; anything else downloads' : ''}.</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** The file picked in a ZIP: its name and size over it, then the file in its viewer. */
function ZipEntry({ r, data, entry, onSave, full }: { r: Resource; data: Uint8Array; entry: Entry; onSave: (() => void) | null; full: Full }) {
  const kind = innerOf(entry.name);
  const tooBig = entry.size > (kind === 'text' ? TEXT_MAX : INNER_MAX);
  const [got, setGot] = useState<{ url: string | null; text: string | null } | 'failed' | null>(null);
  useEffect(() => {
    if (!kind || tooBig) return;
    let off = false;
    let made: string | null = null;
    const stop = unpack(data, entry.path, (b) => {
      if (off) return;
      if (!b) return setGot('failed');
      if (kind === 'text') return setGot({ url: null, text: new TextDecoder().decode(b) });
      made = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: MIME[extOf(entry.name)] ?? '' }));
      setGot({ url: made, text: null });
    });
    return () => {
      off = true;
      stop();
      if (made) URL.revokeObjectURL(made);
    };
  }, [data, entry.path, entry.name, kind, tooBig]);
  const note = (title: string, message: string) => (
    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
      <div className="flex w-full max-w-[400px] flex-col items-center gap-2 rounded-14 bg-white p-6 text-center shadow-pop">
        <Icon name="file" size={22} className="text-ink-3" />
        <p className="text-14 font-semibold text-ink">{title}</p>
        <p className="text-13 text-ink-3">{message}</p>
        {onSave && (
          <Button icon="download" onClick={onSave}>
            Download
          </Button>
        )}
      </div>
    </div>
  );
  let body: ReactNode;
  if (!kind) body = note('This file can’t be shown here', onSave ? 'Download it to open it on your computer.' : 'PDFs, images, videos, audio and text files show here.');
  else if (tooBig) body = note('This file is too large to show here', onSave ? 'Download it to open it on your computer.' : 'Only smaller files show here.');
  else if (got === 'failed') body = note('This file can’t be opened', 'It may be packed in a way the browser can’t read.');
  else if (!got) body = <Waiting text="Opening the file…" />;
  else if (kind === 'text') body = <TextBody name={entry.name} text={got.text ?? ''} />;
  else if (kind === 'pdf') body = <PdfFile r={r} src={got.url} full={full} />;
  else if (kind === 'image') body = <ImageView r={r} src={got.url} alt={entry.name} full={full} />;
  else if (kind === 'video')
    body = (
      <div className="flex min-h-0 flex-1 flex-col bg-[#101114]">
        <Player r={r} src={got.url} name={entry.name} full={full} />
      </div>
    );
  else
    body = (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <audio src={got.url ?? undefined} controls autoPlay controlsList={onSave ? undefined : 'nodownload'} className="w-full max-w-[520px]" />
      </div>
    );
  return (
    <>
      {!full.on && (
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line-soft bg-white px-3">
          <Icon name={INNER_ICON[kind ?? 'other']} size={15} className="shrink-0 text-ink-3" />
          <span className="min-w-0 truncate text-13 font-medium text-ink" title={entry.path}>
            {entry.path}
          </span>
          <span className="num shrink-0 text-12 text-ink-3">{fileSize(entry.size)}</span>
          {onSave && (
            <Button size="sm" icon="download" className="ml-auto" onClick={onSave}>
              Download
            </Button>
          )}
        </div>
      )}
      {body}
    </>
  );
}
