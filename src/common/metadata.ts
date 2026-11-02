export const SIGNAL_EVENTS = ['auth.fail', 'rate_limited', 'cors.reject'] as const;

export type LogSignals = {
  durationMs?: number;
  statusCode?: number;
  route?: string;
  cpu?: number;
  rssMb?: number;
  event?: string;
};

const KNOWN_KEYS = [
  'durationMs',
  'statusCode',
  'route',
  'cpu',
  'rssMb',
  'memoryMb',
  'event',
] as const;

export function normalizeMetadata(
  metadata: unknown,
  extras: Record<string, unknown> = {},
): { json: Record<string, unknown>; serialized: string; signals: LogSignals } {
  const json: Record<string, unknown> =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata)
      ? { ...(metadata as Record<string, unknown>) }
      : {};

  for (const key of KNOWN_KEYS) {
    if (json[key] === undefined && extras[key] !== undefined) {
      json[key] = extras[key];
    }
  }

  const signals = extractSignals(json);
  if (signals.durationMs !== undefined) {
    json.durationMs = signals.durationMs;
  } else {
    delete json.durationMs;
  }
  if (signals.statusCode !== undefined) {
    json.statusCode = signals.statusCode;
  } else {
    delete json.statusCode;
  }
  if (signals.route !== undefined) {
    json.route = signals.route;
  } else {
    delete json.route;
  }
  if (signals.cpu !== undefined) {
    json.cpu = signals.cpu;
  } else {
    delete json.cpu;
  }
  if (signals.rssMb !== undefined) {
    json.rssMb = signals.rssMb;
  } else {
    delete json.rssMb;
  }
  delete json.memoryMb;
  if (signals.event !== undefined) {
    json.event = signals.event;
  } else {
    delete json.event;
  }

  return {
    json,
    serialized: JSON.stringify(json),
    signals,
  };
}

export function parseStoredMetadata(serialized: string): LogSignals {
  try {
    const value: unknown = JSON.parse(serialized);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }
    return extractSignals(value as Record<string, unknown>);
  } catch {
    return {};
  }
}

export function extractSignals(json: Record<string, unknown>): LogSignals {
  const durationMs = asFiniteNumber(json.durationMs, 0, 86_400_000);
  const statusCode = asStatusCode(json.statusCode);
  const route = asTrimmed(json.route, 256);
  const cpu = asFiniteNumber(json.cpu, 0, 100);
  const rssMb =
    asFiniteNumber(json.rssMb, 0, 1_000_000) ??
    asFiniteNumber(json.memoryMb, 0, 1_000_000);
  const event = asTrimmed(json.event, 64)?.toLowerCase();

  return {
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(route ? { route } : {}),
    ...(cpu !== undefined ? { cpu } : {}),
    ...(rssMb !== undefined ? { rssMb } : {}),
    ...(event ? { event } : {}),
  };
}

export function isAuthFail(signals: LogSignals): boolean {
  if (signals.event === 'auth.fail') {
    return true;
  }
  return signals.statusCode === 401 || signals.statusCode === 403;
}

export function isNotFound(signals: LogSignals): boolean {
  return signals.statusCode === 404;
}

const SCANNER_UA =
  /nikto|sqlmap|nmap|masscan|zgrab|dirbuster|gobuster|nuclei|wpscan|acunetix|openvas/i;

export function isScannerProbe(signals: LogSignals, serialized?: string): boolean {
  if (signals.event === 'scan.probe') {
    return true;
  }
  if (!serialized) {
    return false;
  }
  try {
    const value: unknown = JSON.parse(serialized);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const record = value as Record<string, unknown>;
    const ua =
      (typeof record.userAgent === 'string' && record.userAgent) ||
      (typeof record.ua === 'string' && record.ua) ||
      '';
    return Boolean(ua) && SCANNER_UA.test(ua);
  } catch {
    return false;
  }
}

function asFiniteNumber(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) {
    return undefined;
  }
  return n;
}

function asStatusCode(value: unknown): number | undefined {
  const n = asFiniteNumber(value, 100, 599);
  if (n === undefined) {
    return undefined;
  }
  return Math.round(n);
}

function asTrimmed(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const next = value.trim();
  if (!next) {
    return undefined;
  }
  return next.length > max ? next.slice(0, max) : next;
}
