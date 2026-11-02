import { estimateCrashPoint } from './pressure';

describe('estimateCrashPoint', () => {
  it('marks a clean run as holding', () => {
    expect(
      estimateCrashPoint({
        concurrency: 5,
        requests: 80,
        errors: 0,
        p95: 120,
        durationSeconds: 15,
      }),
    ).toEqual({
      breakingAt: null,
      summary: 'Held at 5 concurrent for 15s.',
    });
  });

  it('flags a high error rate as the crash point', () => {
    const result = estimateCrashPoint({
      concurrency: 20,
      requests: 100,
      errors: 40,
      p95: 800,
      durationSeconds: 15,
    });
    expect(result.breakingAt).toBe(20);
    expect(result.summary).toContain('Likely breaking around 20');
  });
});
