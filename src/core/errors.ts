export type ApiErrorKind = 'auth' | 'not-found' | 'rate-limit' | 'transient';

export class WolvesvilleError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(kind: ApiErrorKind, status: number, message: string, retryAfterMs: number | null = null) {
    super(message);
    this.name = 'WolvesvilleError';
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}
