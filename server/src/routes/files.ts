import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { errors } from '../lib/errors.js';
import { h, parse } from '../lib/http.js';
import { localStorage } from '../services/storage.js';

/** Serves signed URLs for the local-disk storage fallback (dev without Supabase). */
export const filesRouter = Router();

filesRouter.get(
  '/files',
  h(async (req, res) => {
    if (env.storageMode !== 'local') throw errors.notFound();
    const q = parse(z.object({ key: z.string().min(1), exp: z.string(), sig: z.string(), name: z.string().optional() }), req.query);
    if (!localStorage.verify(q.key, q.exp, q.sig)) throw errors.forbidden('This file link has expired');
    const ext = q.key.split('.').pop()?.toLowerCase() ?? '';
    const type = (
      {
        pdf: 'application/pdf',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        csv: 'text/csv',
        mp4: 'video/mp4',
        webm: 'video/webm',
        mov: 'video/quicktime',
        mp3: 'audio/mpeg',
        wav: 'audio/wav',
        m4a: 'audio/mp4',
        ogg: 'audio/ogg',
        aac: 'audio/aac',
      } as Record<string, string>
    )[ext];
    // Anything else stays a plain download: an uploaded page or SVG must not run on this origin.
    res.setHeader('Content-Type', type ?? 'application/octet-stream');
    if (q.name) res.setHeader('Content-Disposition', `attachment; filename="${q.name.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    // sendFile answers Range requests: a video needs them to jump to a time.
    await new Promise<void>((done, fail) => {
      res.sendFile(q.key, { root: localStorage.root, cacheControl: false }, (err) => {
        // A player that jumps ahead drops its request half way, which isn't an error.
        if (err && !res.headersSent) fail(errors.notFound('File'));
        else done();
      });
    });
  }),
);
