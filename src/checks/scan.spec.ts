import { buildScanItems } from './scan';
import type { ProbeResponse } from './probe-http';

const empty: ProbeResponse = {
  status: 0,
  durationMs: 12,
  headers: {},
  bodyText: '',
  ok: false,
  error: 'timeout',
};

describe('buildScanItems', () => {
  it('passes a tidy https health endpoint', () => {
    const get: ProbeResponse = {
      status: 200,
      durationMs: 40,
      headers: {
        'strict-transport-security': 'max-age=31536000',
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
        'x-ratelimit-limit': '60',
      },
      bodyText: '{"ok":true}',
      ok: true,
    };
    const options: ProbeResponse = {
      status: 204,
      durationMs: 20,
      headers: { 'access-control-allow-origin': 'https://app.example' },
      bodyText: '',
      ok: true,
    };
    const items = buildScanItems({
      url: 'https://api.example/health',
      expectedStatus: 200,
      get,
      options,
    });
    expect(items.find((item) => item.id === 'https')?.ok).toBe(true);
    expect(items.find((item) => item.id === 'health')?.ok).toBe(true);
    expect(items.find((item) => item.id === 'cors')?.ok).toBe(true);
    expect(items.find((item) => item.id === 'rate_limit')?.ok).toBe(true);
  });

  it('flags a failed probe', () => {
    const items = buildScanItems({
      url: 'https://api.example/health',
      expectedStatus: 200,
      get: empty,
      options: empty,
    });
    expect(items.find((item) => item.id === 'health')?.ok).toBe(false);
    expect(items.find((item) => item.id === 'cors')?.ok).toBe(false);
  });
});
