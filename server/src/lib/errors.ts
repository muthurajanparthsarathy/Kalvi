export type ErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'GONE'
  | 'RATE_LIMITED'
  | 'MODULE_DISABLED'
  | 'INTERNAL'
  | 'UNAVAILABLE';

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  GONE: 410,
  RATE_LIMITED: 429,
  MODULE_DISABLED: 403,
  INTERNAL: 500,
  UNAVAILABLE: 503,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const errors = {
  badRequest: (m = 'Bad request', d?: unknown) => new AppError('BAD_REQUEST', m, d),
  validation: (m = 'Some fields need attention', d?: unknown) => new AppError('VALIDATION_FAILED', m, d),
  unauthenticated: (m = 'Sign in to continue') => new AppError('UNAUTHENTICATED', m),
  forbidden: (m = 'You don’t have access to this', d?: unknown) => new AppError('FORBIDDEN', m, d),
  notFound: (what = 'Record') => new AppError('NOT_FOUND', `${what} not found`),
  conflict: (m: string, d?: unknown) => new AppError('CONFLICT', m, d),
  gone: (m: string, d?: unknown) => new AppError('GONE', m, d),
  /** The database is busy or out of reach — nothing wrong with the request; try it again shortly. */
  unavailable: (m = 'The server is busy. Try again in a moment') => new AppError('UNAVAILABLE', m),
  moduleDisabled: (moduleKey: string) =>
    new AppError('MODULE_DISABLED', `The ${moduleKey} module is not enabled for this college`, { moduleKey }),
};
