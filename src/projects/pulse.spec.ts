import { buildPulse } from './pulse';

describe('buildPulse', () => {
  it('computes latency and an error-burst suggestion', () => {
    const now = Date.parse('2026-11-02T14:00:00.000Z');
    const rows = [
      {
        receivedAt: new Date(now - 30_000),
        level: 'error',
        metadata: '{"durationMs":1800,"route":"/checkout"}',
      },
      {
        receivedAt: new Date(now - 40_000),
        level: 'error',
        metadata: '{"durationMs":1900,"route":"/checkout"}',
      },
      {
        receivedAt: new Date(now - 50_000),
        level: 'error',
        metadata: '{"durationMs":2100,"route":"/checkout"}',
      },
      {
        receivedAt: new Date(now - 60_000),
        level: 'error',
        metadata: '{"durationMs":1600,"route":"/checkout"}',
      },
      {
        receivedAt: new Date(now - 70_000),
        level: 'error',
        metadata: '{"durationMs":1500,"route":"/checkout"}',
      },
    ];
    const pulse = buildPulse(rows, now);
    expect(pulse.errorBurst.last5m).toBe(5);
    expect(pulse.latency?.p95).toBeGreaterThanOrEqual(1500);
    expect(pulse.suggestions.some((item) => item.id === 'error_burst')).toBe(true);
  });

  it('suggests a failing saved check', () => {
    const now = Date.parse('2026-11-02T14:00:00.000Z');
    const pulse = buildPulse(
      [
        {
          receivedAt: new Date(now - 20_000),
          level: 'error',
          metadata: '{"event":"check.fail","route":"/health","statusCode":500}',
        },
      ],
      now,
    );
    expect(pulse.suggestions.some((item) => item.id === 'check_fail')).toBe(true);
  });
});
