import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { MulterError } from 'multer';
import { dbUnavailable } from '../db/prisma.js';
import { AppError, errors } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/** Consistent error format: { error: { code, message, details } } */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details ?? null } });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'That value is already in use', details: { fields: err.meta?.target ?? null } } });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found', details: null } });
      return;
    }
    if (err.code === 'P2003') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'This record is still in use elsewhere', details: null } });
      return;
    }
  }

  // The database busy or out of reach (pooler full …): 503, so the page tries again instead of showing a failure.
  if (dbUnavailable(err)) {
    logger.warn({ err, path: req.path, method: req.method }, 'database unavailable');
    const e = errors.unavailable();
    res.status(e.status).json({ error: { code: e.code, message: e.message, details: null } });
    return;
  }

  if (err instanceof MulterError) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : err.message, details: null } });
    return;
  }

  if (err instanceof SyntaxError && 'body' in (err as object)) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Malformed JSON body', details: null } });
    return;
  }

  logger.error({ err, path: req.path, method: req.method }, 'unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side', details: null } });
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `No route for ${req.method} ${req.path}`, details: null } });
}
