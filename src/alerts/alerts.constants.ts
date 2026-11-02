export const ALERT_KINDS = [
  'silent_ingest',
  'error_burst',
  'latency_p95',
  'auth_spike',
  'check_fail',
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number];

export const ALERT_CHANNELS = ['discord', 'slack', 'whatsapp'] as const;

export type AlertChannel = (typeof ALERT_CHANNELS)[number];

export const DEFAULT_THRESHOLDS: Record<AlertKind, number> = {
  silent_ingest: 10,
  error_burst: 5,
  latency_p95: 1000,
  auth_spike: 10,
  check_fail: 1,
};

export const DIGEST_MS = 15 * 60_000;
export const SILENT_CHECK_MS = 60_000;
