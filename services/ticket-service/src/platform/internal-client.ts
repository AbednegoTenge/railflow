import { AppError } from './errors';
import { currentRequestId } from './request-context';

/** Small HTTP client for service-to-service calls: timeouts, retries on GET, internal token, request ID. */
export async function internalRequest<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const retries = options.retries ?? (method === 'GET' ? 2 : 0);
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-internal-token': process.env.INTERNAL_TOKEN ?? '',
          'x-request-id': currentRequestId() ?? '',
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : undefined;
      if (res.ok) return data as T;
      if (res.status < 500) {
        const err = data?.error ?? {};
        throw new AppError(res.status, err.code ?? 'UPSTREAM_ERROR', err.message ?? `Upstream returned ${res.status}`);
      }
      lastError = new Error(`${baseUrl}${path} returned ${res.status}`);
    } catch (err) {
      if (err instanceof AppError) throw err;
      lastError = err;
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
  }
  throw new AppError(502, 'UPSTREAM_UNAVAILABLE', `Could not reach ${baseUrl}: ${(lastError as Error)?.message}`);
}
