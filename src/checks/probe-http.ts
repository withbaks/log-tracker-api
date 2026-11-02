import { percentile } from '../projects/pulse';

export type ProbeResponse = {
  status: number;
  durationMs: number;
  headers: Record<string, string>;
  bodyText: string;
  ok: boolean;
  error?: string;
};

export const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'upgrade',
  'cookie',
]);

export function sanitizeHeaders(
  input: Record<string, string> | undefined,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!input) {
    return headers;
  }
  for (const [rawName, rawValue] of Object.entries(input).slice(0, 8)) {
    const name = rawName.trim();
    const value = rawValue.trim();
    if (!name || !value) {
      continue;
    }
    if (BLOCKED_HEADERS.has(name.toLowerCase())) {
      continue;
    }
    if (name.length > 64 || value.length > 512) {
      continue;
    }
    headers[name] = value;
  }
  return headers;
}

export function sanitizeBody(method: string, raw?: string): string {
  if (!BODY_METHODS.has(method) || !raw?.trim()) {
    return '';
  }
  const trimmed = raw.trim();
  if (trimmed.length > 4096) {
    throw new Error('body must be 4096 characters or fewer.');
  }
  try {
    JSON.parse(trimmed);
  } catch {
    throw new Error('JSON body must be valid JSON.');
  }
  return trimmed;
}

export async function probeUrl(
  url: string,
  init: {
    method: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
    extraHeaders?: Record<string, string>;
    body?: string;
  },
): Promise<ProbeResponse> {
  const started = Date.now();
  const headers = { ...(init.headers ?? {}), ...(init.extraHeaders ?? {}) };
  const body = BODY_METHODS.has(init.method) && init.body ? init.body : undefined;
  if (body && !Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const response = await fetch(url, {
      method: init.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(init.timeoutMs ?? 8000),
    });
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });
    const bodyText =
      init.method === 'HEAD' ? '' : (await response.text()).slice(0, 32_768);
    return {
      status: response.status,
      durationMs: Date.now() - started,
      headers: responseHeaders,
      bodyText,
      ok: true,
    };
  } catch (error) {
    return {
      status: 0,
      durationMs: Date.now() - started,
      headers: {},
      bodyText: '',
      ok: false,
      error: error instanceof Error ? error.message : 'request failed',
    };
  }
}

export function summarizeLatencies(values: number[]): { p50: number; p95: number } {
  if (values.length === 0) {
    return { p50: 0, p95: 0 };
  }
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
  };
}
