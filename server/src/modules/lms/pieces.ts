/**
 * Big files arrive in pieces. Sent in one request, a 500 MB video would sit whole in the web server's memory (Next keeps
 * a request's body while it passes it on), and one dropped connection would lose all of it. So the browser sends 20 MB
 * at a time, a piece that failed is sent again, and the pieces build up in a temp file here until the upload finishes.
 * It's on this server's disk, so with several servers an upload must stay on one.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errors } from '../../lib/errors.js';

export const PIECE_BYTES = 20 * 1024 * 1024;

const DIR = join(tmpdir(), 'kalvi-uploads');
const STALE_MS = 24 * 3600 * 1000;

type Upload = { userId: string; courseId: string; name: string; size: number; type: string; received: number };
const uploads = new Map<string, Upload>();
const pathOf = (id: string) => join(DIR, id);

/** Uploads left unfinished: a tab closed half way, or a server restart. */
async function sweep() {
  for (const id of await readdir(DIR).catch(() => [])) {
    const s = await stat(pathOf(id)).catch(() => null);
    if (s && Date.now() - s.mtimeMs > STALE_MS) await dropUpload(id);
  }
}

export async function openUpload(u: Omit<Upload, 'received'>) {
  await mkdir(DIR, { recursive: true });
  await sweep();
  const id = randomUUID();
  await writeFile(pathOf(id), '');
  uploads.set(id, { ...u, received: 0 });
  return id;
}

/** Only the person who started it, in that course. */
export function uploadOf(id: string, userId: string, courseId: string) {
  const u = uploads.get(id);
  if (!u || u.userId !== userId || u.courseId !== courseId) throw errors.notFound('Upload');
  return u;
}

export async function writePiece(id: string, userId: string, courseId: string, offset: number, piece: Buffer) {
  const u = uploadOf(id, userId, courseId);
  // Sent again because its answer was lost, a piece lands on itself. Nothing may leave a gap or run past the end.
  if (offset > u.received || offset + piece.length > u.size) throw errors.badRequest('That piece doesn’t fit this upload');
  const file = await open(pathOf(id), 'r+');
  try {
    await file.write(piece, 0, piece.length, offset);
  } finally {
    await file.close();
  }
  u.received = Math.max(u.received, offset + piece.length);
  return { received: u.received };
}

/** The whole file, once every piece is in. */
export function finishedUpload(id: string, userId: string, courseId: string) {
  const u = uploadOf(id, userId, courseId);
  if (u.received !== u.size) throw errors.badRequest('Part of the file is missing. Upload it again.');
  return { ...u, path: pathOf(id) };
}

export async function dropUpload(id: string) {
  uploads.delete(id);
  await rm(pathOf(id), { force: true }).catch(() => null);
}
