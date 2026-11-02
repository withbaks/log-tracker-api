import type { ProbeResponse } from './probe-http';

export type ScanItem = {
  id: string;
  ok: boolean;
  title: string;
  detail: string;
};

export function buildScanItems(input: {
  url: string;
  expectedStatus: number;
  get: ProbeResponse;
  options: ProbeResponse;
}): ScanItem[] {
  const headers = {
    ...input.get.headers,
    ...input.options.headers,
  };
  let parsed: URL | null = null;
  try {
    parsed = new URL(input.url);
  } catch {
    parsed = null;
  }
  const cors = header(headers, 'access-control-allow-origin');
  const rate =
    header(headers, 'ratelimit-limit') ||
    header(headers, 'x-ratelimit-limit') ||
    header(headers, 'retry-after');
  const hsts = header(headers, 'strict-transport-security');
  const frame =
    header(headers, 'x-frame-options') ||
    cspDirective(header(headers, 'content-security-policy'), 'frame-ancestors');
  const nosniff = header(headers, 'x-content-type-options');
  const server = header(headers, 'server');
  const healthOk =
    input.get.ok && input.get.status === input.expectedStatus;

  return [
    {
      id: 'https',
      ok: parsed?.protocol === 'https:',
      title: 'HTTPS',
      detail:
        parsed?.protocol === 'https:'
          ? 'The saved URL uses https.'
          : 'The saved URL is not https.',
    },
    {
      id: 'health',
      ok: healthOk,
      title: 'Health response',
      detail: healthOk
        ? `Returned ${input.get.status} in ${input.get.durationMs}ms.`
        : input.get.error
          ? `Request failed: ${input.get.error}`
          : `Returned ${input.get.status || 'no status'}, expected ${input.expectedStatus}.`,
    },
    {
      id: 'cors',
      ok: Boolean(cors),
      title: 'CORS',
      detail: cors
        ? `Access-Control-Allow-Origin is ${cors}.`
        : 'No Access-Control-Allow-Origin on OPTIONS. Browsers may block cross-origin calls.',
    },
    {
      id: 'rate_limit',
      ok: Boolean(rate),
      title: 'Rate limit headers',
      detail: rate
        ? `Saw ${rate}.`
        : 'No RateLimit, X-RateLimit, or Retry-After header. Add a limiter before public traffic.',
    },
    {
      id: 'hsts',
      ok: Boolean(hsts),
      title: 'HSTS',
      detail: hsts
        ? 'Strict-Transport-Security is set.'
        : 'No Strict-Transport-Security header.',
    },
    {
      id: 'clickjack',
      ok: Boolean(frame),
      title: 'Clickjacking',
      detail: frame
        ? `Frame policy: ${frame}.`
        : 'No X-Frame-Options or CSP frame-ancestors.',
    },
    {
      id: 'content_type',
      ok: Boolean(nosniff && nosniff.toLowerCase().includes('nosniff')),
      title: 'MIME sniffing',
      detail:
        nosniff && nosniff.toLowerCase().includes('nosniff')
          ? 'X-Content-Type-Options is nosniff.'
          : 'No X-Content-Type-Options: nosniff.',
    },
    {
      id: 'server',
      ok: !server || !/\d/.test(server),
      title: 'Server header',
      detail: server
        ? `Server is ${server}. Hide versions in production.`
        : 'No Server version advertised.',
    },
  ];
}

function header(headers: Record<string, string>, name: string): string | undefined {
  return headers[name] || headers[name.toLowerCase()];
}

function cspDirective(csp: string | undefined, name: string): string | undefined {
  if (!csp) {
    return undefined;
  }
  const match = csp
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().startsWith(`${name} `));
  return match;
}
