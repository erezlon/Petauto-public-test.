import type { MessageKey } from './i18n/messages.js';

export interface FieldError {
  path: string;
  message: string;
}

/** Errors we expect and translate to RFC 9457 problem+json. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: MessageKey,
    detail?: string,
    readonly errors?: FieldError[],
  ) {
    super(detail ?? code);
  }
}

export const badRequest = (errors: FieldError[], detail?: string) =>
  new AppError(400, 'validation_failed', detail, errors);
export const unauthenticated = (
  code: 'unauthenticated' | 'invalid_credentials' | 'invalid_token' = 'unauthenticated',
) => new AppError(401, code);
export const forbidden = (code: 'forbidden' | 'account_suspended' = 'forbidden') => new AppError(403, code);
// Used instead of 403 when revealing existence would leak information.
export const notFound = () => new AppError(404, 'not_found');
export const conflict = (code: MessageKey = 'conflict', detail?: string) => new AppError(409, code, detail);
