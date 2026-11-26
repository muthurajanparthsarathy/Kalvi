/**
 * Office files for the resource viewer. A browser can't show one, so LibreOffice converts it, once:
 *   Slides (PowerPoint): a PDF, which the viewer draws a slide at a time (client: ResourceStage.tsx), and for a deck with
 *     animations or transitions, a slide show too: an SVG with LibreOffice's own player inside, which plays them step by
 *     step, as PowerPoint does. A PDF has no animations, so such a deck needs this.
 *   Pages (a Word document or a spreadsheet): a PDF, which the viewer shows a page at a time, as SmartCliff LMS does.
 * Both are kept in storage (previewKey, and for a slide show the same name ending .svg), so only the first opening waits:
 * uploading a file starts this straight away, and older files are done when first opened.
 *
 * SVG pictures are read from the PNG copies Office keeps of them (pngPictures) — LibreOffice is very slow at drawing
 * large SVGs. The PDF is what the viewer waits for, so it's made first and on its own. The slide show is made after, in the
 * background: until it's ready (and for good, if the deck has no animations or LibreOffice can't make one in time) the
 * slides are the PDF's, as SmartCliff LMS shows a deck by default. Each has its own LibreOffice profile and queue, so a
 * heavy deck's slide show never holds up another file's PDF.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { errors } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { storage, tenantKey } from '../../services/storage.js';

/** Where LibreOffice usually is. LIBREOFFICE_PATH wins; plain `soffice` on the PATH is the last try. */
const INSTALLED = [
  'C:/Program Files/LibreOffice/program/soffice.exe',
  'C:/Program Files (x86)/LibreOffice/program/soffice.exe',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/bin/libreoffice',
  '/usr/local/bin/soffice',
];
const soffice = () => env.LIBREOFFICE_PATH || INSTALLED.find((p) => existsSync(p)) || 'soffice';

/**
 * How long LibreOffice gets. LMS gives a PDF 2 minutes, as its request waits for it; here the viewer asks again while
 * it's made (previewSoon), so a heavy file gets 5. A slide show, made in the background: 3, as LMS gives its show.
 */
const PDF_MS = 300_000;
const SHOW_MS = 180_000;
/** How long a request waits for a preview still being made before answering "not yet" — the viewer asks again. */
const WAIT_MS = 20_000;

/** Profiles of their own, so a LibreOffice someone has open doesn't get in the way — one for PDFs, one for slide shows. */
const PROFILE = { pdf: pathToFileURL(join(tmpdir(), 'kalvi-libreoffice')).href, show: pathToFileURL(join(tmpdir(), 'kalvi-libreoffice-show')).href };

/** What the viewer shows a file as, by extension (the client keeps the same lists: lib/lms.ts officeView). */
const SLIDES = ['ppt', 'pptx', 'pps', 'ppsx', 'odp'];
const PAGES = ['doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods'];
export type OfficeView = 'slides' | 'pages';
export function officeView(name: string | null | undefined): OfficeView | null {
  const ext = name?.split('.').pop()?.toLowerCase() ?? '';
  return SLIDES.includes(ext) ? 'slides' : PAGES.includes(ext) ? 'pages' : null;
}

/** One run at a time per profile: two runs can't share one, and each is heavy. */
const turns: Record<keyof typeof PROFILE, Promise<unknown>> = { pdf: Promise.resolve(), show: Promise.resolve() };
function inTurn<T>(queue: keyof typeof PROFILE, job: () => Promise<T>): Promise<T> {
  const mine = turns[queue].then(job);
  turns[queue] = mine.catch(() => null);
  return mine;
}

/**
 * Runs LibreOffice. Out of time, its whole process tree is killed: `soffice` is only a launcher, and killing just that
 * (as execFile's timeout does) leaves the real LibreOffice running on — using the CPU, and holding the profile, so the
 * next run waits on it — after the run was given up. As SmartCliff LMS runs it.
 */
function runSoffice(args: string[], ms: number) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(soffice(), args, { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => null);
        else if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* gone already */
      }
    }, ms);
    child.on('error', (err) => (clearTimeout(timer), reject(err)));
    // LibreOffice's exit code says little; whether the file it should have written is there says it all.
    child.on('close', () => (clearTimeout(timer), late ? reject(new Error(`LibreOffice stopped after ${ms / 1000} s`)) : resolve()));
  });
}

/**
 * A picture PowerPoint (or Word, or Excel) keeps as SVG has a PNG copy beside it. LibreOffice draws the SVG, and a deck
 * of large, detailed ones can take it many minutes (a 14-slide deck of 1 MB drawings: over 6); pointed at the PNG
 * copies instead it takes seconds (that deck: 25), and the slides look the same. So an Office file's SVG pictures are
 * switched to their copies before it's converted — only the copy LibreOffice reads; the file itself is untouched. One
 * that isn't a zip (an old .ppt), or has no SVG, goes as it is.
 */
const SVG_PICTURE = '96DAC541-7B7A-43D3-8B79-37D633B846F1';
const SVG_EXT = new RegExp(`<a:ext uri="\\{${SVG_PICTURE}\\}">[\\s\\S]*?</a:ext>`, 'g');
function pngPictures(file: Buffer, ext: string): Buffer {
  if (!['pptx', 'ppsx', 'docx', 'xlsx'].includes(ext)) return file;
  try {
    const parts = unzipSync(new Uint8Array(file));
    let changed = false;
    for (const [name, data] of Object.entries(parts)) {
      if (!name.endsWith('.xml')) continue;
      const xml = strFromU8(data);
      if (!xml.includes(SVG_PICTURE)) continue;
      parts[name] = strToU8(xml.replace(SVG_EXT, ''));
      changed = true;
    }
    return changed ? Buffer.from(zipSync(parts)) : file;
  } catch {
    return file;
  }
}

/** One LibreOffice run on a file: it as `format`, read back (`out`: the name LibreOffice gives it). */
async function convert(file: Buffer, ext: string, queue: keyof typeof PROFILE, format: string, out: string, ms: number) {
  const dir = await mkdtemp(join(tmpdir(), 'kalvi-office-'));
  try {
    const input = join(dir, `file.${ext}`);
    await writeFile(input, pngPictures(file, ext));
    await runSoffice([`-env:UserInstallation=${PROFILE[queue]}`, '--headless', '--norestore', '--convert-to', format, '--outdir', dir, input], ms);
    return await readFile(join(dir, out));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}

type Office = { id: string; collegeId: string; fileKey: string | null; fileName: string | null; previewKey: string | null; animated: boolean | null; updatedAt: Date };
export type Preview = { pdf: string; show: string | null };

const showKey = (pdf: string) => pdf.replace(/\.pdf$/, '.svg');
const preview = (pdf: string, animated: boolean | null): Preview => ({ pdf, show: animated ? showKey(pdf) : null });
/** All that was made from a file, to remove with it. */
export const previewKeys = (r: { previewKey: string | null }) => (r.previewKey ? [r.previewKey, showKey(r.previewKey)] : []);
const extOf = (r: Office) => r.fileName?.split('.').pop()?.toLowerCase() ?? 'pptx';
const isDeck = (r: Office) => officeView(r.fileName) === 'slides';

/**
 * Making the preview isn't an edit, so the resource keeps its updated time — read as it is now, as it may have been
 * edited while LibreOffice ran. False: it was deleted meanwhile.
 */
async function record(id: string, data: { previewKey?: string; animated: boolean | null }) {
  const now = await prisma.lmsResource.findUnique({ where: { id }, select: { updatedAt: true } });
  if (!now) return false;
  const { count } = await prisma.lmsResource.updateMany({ where: { id }, data: { ...data, updatedAt: now.updatedAt } });
  return count > 0;
}

/** The PDF. A deck's slide show is still to be looked at (animated: null); a document has none. */
async function makePdf(r: Office) {
  if (!r.fileKey) throw new Error('No file');
  const fileKey = r.fileKey;
  const deck = isDeck(r);
  const pdf = await inTurn('pdf', async () => convert(await storage.get(fileKey), extOf(r), 'pdf', 'pdf', 'file.pdf', PDF_MS));
  const key = tenantKey(r.collegeId, 'lms', `${r.id}-${deck ? 'slides' : 'pages'}.pdf`);
  await storage.put(key, pdf, 'application/pdf');
  if (!(await record(r.id, { previewKey: key, animated: deck ? null : false }))) {
    for (const k of previewKeys({ previewKey: key })) await storage.remove(k).catch(() => null);
    throw errors.notFound('Resource');
  }
  if (deck) makeShow({ ...r, previewKey: key });
  return preview(key, false);
}

/**
 * A deck's slide show, in the background: kept only when it has animations or transitions (a PDF shows the rest as
 * well). One LibreOffice can't make in time, or at all, is given up for good — the deck shows as its PDF.
 */
const showing = new Set<string>();
function makeShow(r: Office & { previewKey: string }) {
  if (showing.has(r.id) || !r.fileKey) return;
  const fileKey = r.fileKey;
  const key = r.previewKey;
  showing.add(r.id);
  void inTurn('show', async () => convert(await storage.get(fileKey), extOf(r), 'show', 'svg:impress_svg_Export', 'file.svg', SHOW_MS))
    .then((svg) => (svg.includes('<anim:') ? svg : null))
    .catch((err: unknown) => {
      logger.warn({ err, resource: r.id }, 'could not make a slide show');
      return null;
    })
    .then(async (show) => {
      if (show) await storage.put(showKey(key), show, 'image/svg+xml');
      if (!(await record(r.id, { animated: !!show })) && show && !(await prisma.lmsResource.count({ where: { previewKey: key } }))) await storage.remove(showKey(key)).catch(() => null);
    })
    .catch((err: unknown) => logger.warn({ err, resource: r.id }, 'could not keep a slide show'))
    .finally(() => showing.delete(r.id));
}

const making = new Map<string, Promise<Preview>>();

/**
 * Where an Office file's preview is, made now if it isn't yet. Asking again while it's being made joins that run. A deck
 * whose slide show is still being made gets its PDF meanwhile.
 */
export function previewOf(r: Office): Promise<Preview> {
  if (r.previewKey) {
    if (r.animated === null && isDeck(r)) makeShow({ ...r, previewKey: r.previewKey });
    return Promise.resolve(preview(r.previewKey, r.animated));
  }
  const running = making.get(r.id);
  if (running) return running;
  const deck = isDeck(r);
  const job = makePdf(r)
    .catch((err: NodeJS.ErrnoException) => {
      logger.warn({ err, resource: r.id }, 'could not make a preview');
      const missing = err.code === 'ENOENT' && err.syscall?.startsWith('spawn');
      if (missing) throw errors.badRequest(`${deck ? 'Slides' : 'Documents'} can’t be shown yet: LibreOffice isn’t installed on the server.`);
      if (/stopped after/.test(err.message)) throw errors.badRequest(`This ${deck ? 'presentation' : 'file'} is too large to show — LibreOffice took longer than ${PDF_MS / 60_000} minutes. Try a smaller copy of it.`);
      throw errors.badRequest(deck ? 'This file couldn’t be turned into slides. Check that it opens in PowerPoint.' : 'This file couldn’t be turned into pages. Check that it opens in Word or Excel.');
    });
  making.set(r.id, job);
  // A failure is kept a minute, so the viewer asking again gets it rather than starting LibreOffice over.
  const done = () => making.get(r.id) === job && making.delete(r.id);
  job.then(done, () => setTimeout(done, 60_000).unref());
  return job;
}

/**
 * The preview, or null when it's still being made after a short wait — the request answers well inside the web proxy's
 * time limit, and the viewer asks again, joining the run.
 */
export async function previewSoon(r: Office): Promise<Preview | null> {
  const job = previewOf(r);
  let timer: NodeJS.Timeout | undefined;
  const wait = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), WAIT_MS)));
  try {
    return await Promise.race([job, wait]);
  } finally {
    clearTimeout(timer);
  }
}

/** Starts on an Office file just uploaded, so it's ready when someone opens it. Any other file: nothing to do. */
export function preparePreview(r: Office) {
  if (officeView(r.fileName)) previewOf(r).catch(() => null);
}
