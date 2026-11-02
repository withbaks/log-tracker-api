export const PRESSURE_CONCURRENCY = [1, 5, 20] as const;
export const PRESSURE_DURATIONS = [15, 30, 60] as const;
export const MAX_PRESSURE_REQUESTS = 200;

export function estimateCrashPoint(input: {
  concurrency: number;
  requests: number;
  errors: number;
  p95: number;
  durationSeconds: number;
}): { breakingAt: number | null; summary: string } {
  const { concurrency, requests, errors, p95, durationSeconds } = input;
  if (requests === 0) {
    return {
      breakingAt: concurrency,
      summary: `No responses at ${concurrency} concurrent. The target did not hold.`,
    };
  }
  const errorRate = errors / requests;
  if (errorRate >= 0.2 || p95 >= 5000) {
    return {
      breakingAt: concurrency,
      summary: `Likely breaking around ${concurrency} concurrent (${Math.round(errorRate * 100)}% errors, p95 ${Math.round(p95)}ms).`,
    };
  }
  if (errorRate >= 0.05 || p95 >= 2000) {
    return {
      breakingAt: concurrency,
      summary: `Stress showing at ${concurrency} concurrent (${Math.round(errorRate * 100)}% errors, p95 ${Math.round(p95)}ms).`,
    };
  }
  return {
    breakingAt: null,
    summary: `Held at ${concurrency} concurrent for ${durationSeconds}s.`,
  };
}
