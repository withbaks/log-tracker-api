import {
  extractSignals,
  isAuthFail,
  isNotFound,
  isScannerProbe,
  normalizeMetadata,
} from './metadata';

describe('metadata signals', () => {
  it('lifts known keys and aliases memoryMb', () => {
    const result = normalizeMetadata(
      { durationMs: '12.4', memoryMb: 80 },
      { statusCode: 200, route: '/health', event: 'Auth.Fail' },
    );
    expect(result.signals).toEqual({
      durationMs: 12.4,
      statusCode: 200,
      route: '/health',
      rssMb: 80,
      event: 'auth.fail',
    });
    expect(result.json.rssMb).toBe(80);
    expect(result.json.memoryMb).toBeUndefined();
  });

  it('drops invalid known keys and keeps the rest', () => {
    const result = normalizeMetadata({
      durationMs: -1,
      cpu: 140,
      extra: true,
    });
    expect(result.signals).toEqual({});
    expect(result.json.extra).toBe(true);
    expect(result.json.durationMs).toBeUndefined();
  });

  it('detects auth and 404 from status codes', () => {
    expect(isAuthFail(extractSignals({ statusCode: 401 }))).toBe(true);
    expect(isNotFound(extractSignals({ statusCode: 404 }))).toBe(true);
  });

  it('detects scanner-like user agents from stored metadata', () => {
    expect(isScannerProbe({}, '{"userAgent":"sqlmap/1.7"}')).toBe(true);
    expect(isScannerProbe({ event: 'scan.probe' })).toBe(true);
    expect(isScannerProbe({}, '{"userAgent":"Mozilla/5.0"}')).toBe(false);
  });
});
