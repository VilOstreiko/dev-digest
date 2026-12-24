export type LlmTransportErrorKind = 'rate_limited' | 'server_error' | 'network' | 'rejected';

export class LlmTransportError extends Error {
  readonly kind: LlmTransportErrorKind;
  readonly status: number | null;

  constructor(
    kind: LlmTransportErrorKind,
    message: string,
    options: { status?: number; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'LlmTransportError';
    this.kind = kind;
    this.status = options.status ?? null;
  }
}

export interface SendWithRetriesOptions {
  retries: number;
  signal?: AbortSignal;
  onAttempt?: (n: number) => void;
  isConnectionError: (err: unknown) => boolean;
}

const BASE_DELAY_MS = 1000;
const DELAY_FACTOR = 4;

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' ? status : undefined;
}

function kindForStatus(status: number): LlmTransportErrorKind {
  if (status === 429) return 'rate_limited';
  return status >= 500 ? 'server_error' : 'rejected';
}

function isBrokenBody(err: unknown): boolean {
  const failure = err as { name?: unknown; message?: unknown } | null | undefined;
  if (failure?.name === 'SyntaxError') return true;
  return failure?.name === 'TypeError' && failure.message === 'terminated';
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function sendWithRetries<T>(
  send: () => Promise<T>,
  { retries, signal, onAttempt, isConnectionError }: SendWithRetriesOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    onAttempt?.(attempt);
    try {
      return await send();
    } catch (err) {
      if (signal?.aborted) throw err;
      const status = statusOf(err);
      const disconnected = status === undefined && (isConnectionError(err) || isBrokenBody(err));
      const unanswered = disconnected || status === 429 || (status !== undefined && status >= 500);
      let failure = err;
      if (!(err instanceof LlmTransportError) && (status !== undefined || disconnected)) {
        const kind = status === undefined ? 'network' : kindForStatus(status);
        failure = new LlmTransportError(kind, (err as Error).message, { status, cause: err });
      }
      if (!unanswered || attempt > retries) throw failure;
      await pause(BASE_DELAY_MS * DELAY_FACTOR ** (attempt - 1), signal);
    }
  }
}
