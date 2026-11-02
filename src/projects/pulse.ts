import {
  isAuthFail,
  isNotFound,
  isScannerProbe,
  parseStoredMetadata,
} from '../common/metadata';

export type PulseSuggestion = {
  id: string;
  title: string;
  detail: string;
};

export type Gauge = {
  latest: number;
  max24h: number;
};

export type LatencyPulse = {
  p50: number;
  p95: number;
  samples: number;
};

export type WindowCount = {
  last5m: number;
  prev5m: number;
  last24h: number;
};

export type ProjectPulse = {
  latency: LatencyPulse | null;
  cpu: Gauge | null;
  rssMb: Gauge | null;
  errorBurst: WindowCount;
  authFails: WindowCount;
  notFound: WindowCount;
  checkFails: WindowCount;
  suggestions: PulseSuggestion[];
};

type PulseRow = {
  receivedAt: Date;
  level: string;
  metadata: string;
};

export function buildPulse(
  rows: PulseRow[],
  now = Date.now(),
  lastReceivedAt?: Date | null,
): ProjectPulse {
  const durations: number[] = [];
  const cpuValues: number[] = [];
  const rssValues: number[] = [];
  let latestCpu: number | undefined;
  let latestRss: number | undefined;
  const errorBurst = emptyWindow();
  const authFails = emptyWindow();
  const notFound = emptyWindow();
  const checkFails = emptyWindow();
  const scanners = emptyWindow();
  const corsRejects = emptyWindow();
  const rateLimited = emptyWindow();
  let deployGaps = false;
  let pressureBreak = false;
  const slowRoutes = new Map<string, number[]>();

  const t5 = now - 5 * 60_000;
  const t10 = now - 10 * 60_000;

  for (const row of rows) {
    const ts = row.receivedAt.getTime();
    const signals = parseStoredMetadata(row.metadata);
    const isError = row.level === 'error' || row.level === 'fatal';
    bumpWindow(errorBurst, ts, t5, t10, isError);
    bumpWindow(authFails, ts, t5, t10, isAuthFail(signals));
    bumpWindow(notFound, ts, t5, t10, isNotFound(signals));
    bumpWindow(checkFails, ts, t5, t10, signals.event === 'check.fail');
    bumpWindow(scanners, ts, t5, t10, isScannerProbe(signals, row.metadata));
    bumpWindow(corsRejects, ts, t5, t10, signals.event === 'cors.reject');
    bumpWindow(rateLimited, ts, t5, t10, signals.event === 'rate_limited');
    if (signals.event === 'deploy.scan' && row.level === 'warn') {
      deployGaps = true;
    }
    if (signals.event === 'pressure.run' && row.level === 'warn') {
      pressureBreak = true;
    }

    if (signals.durationMs !== undefined) {
      durations.push(signals.durationMs);
      if (signals.route) {
        const list = slowRoutes.get(signals.route) ?? [];
        list.push(signals.durationMs);
        slowRoutes.set(signals.route, list);
      }
    }
    if (signals.cpu !== undefined) {
      cpuValues.push(signals.cpu);
      if (latestCpu === undefined) {
        latestCpu = signals.cpu;
      }
    }
    if (signals.rssMb !== undefined) {
      rssValues.push(signals.rssMb);
      if (latestRss === undefined) {
        latestRss = signals.rssMb;
      }
    }
  }

  const latency =
    durations.length >= 1
      ? {
          p50: percentile(durations, 0.5),
          p95: percentile(durations, 0.95),
          samples: durations.length,
        }
      : null;
  const cpu = gaugeFrom(latestCpu, cpuValues);
  const rssMb = gaugeFrom(latestRss, rssValues);
  const suggestions = buildSuggestions({
    latency,
    cpu,
    rssMb,
    errorBurst,
    authFails,
    notFound,
    checkFails,
    scanners,
    corsRejects,
    rateLimited,
    deployGaps,
    pressureBreak,
    slowRoutes,
    rows,
    now,
    lastReceivedAt: lastReceivedAt ?? rows[0]?.receivedAt ?? null,
  });

  return {
    latency,
    cpu,
    rssMb,
    errorBurst,
    authFails,
    notFound,
    checkFails,
    suggestions,
  };
}

function buildSuggestions(input: {
  latency: LatencyPulse | null;
  cpu: Gauge | null;
  rssMb: Gauge | null;
  errorBurst: WindowCount;
  authFails: WindowCount;
  notFound: WindowCount;
  checkFails: WindowCount;
  scanners: WindowCount;
  corsRejects: WindowCount;
  rateLimited: WindowCount;
  deployGaps: boolean;
  pressureBreak: boolean;
  slowRoutes: Map<string, number[]>;
  rows: PulseRow[];
  now: number;
  lastReceivedAt: Date | null;
}): PulseSuggestion[] {
  const items: PulseSuggestion[] = [];
  const last = input.lastReceivedAt?.getTime() ?? input.rows[0]?.receivedAt.getTime();

  if (input.checkFails.last5m >= 1) {
    items.push({
      id: 'check_fail',
      title: 'A saved check is failing',
      detail: `${Math.round(input.checkFails.last5m)} failed run${input.checkFails.last5m === 1 ? '' : 's'} in 5 minutes. Open Checks.`,
    });
  }

  if (input.errorBurst.last5m >= 5 && input.errorBurst.last5m > input.errorBurst.prev5m) {
    items.push({
      id: 'error_burst',
      title: 'Error rate jumped',
      detail: `${Math.round(input.errorBurst.last5m)} errors in 5 minutes, up from ${Math.round(input.errorBurst.prev5m)} in the 5 minutes before that.`,
    });
  }

  if (last && input.now - last >= 10 * 60_000) {
    const minutes = Math.max(1, Math.round((input.now - last) / 60_000));
    items.push({
      id: 'silent_ingest',
      title: 'Ingest is quiet',
      detail: `No logs in ${minutes} minute${minutes === 1 ? '' : 's'}. The app may be down, or ingest may have stopped.`,
    });
  }

  if (input.latency && input.latency.samples >= 5 && input.latency.p95 >= 1000) {
    const slowest = slowestRoute(input.slowRoutes);
    items.push({
      id: 'latency_p95',
      title: `p95 is ${formatMs(input.latency.p95)}`,
      detail: slowest
        ? `${slowest.route} is the slowest route in this window (${formatMs(slowest.p95)} p95).`
        : 'Requests are taking longer than 1 second. Check the slowest handlers first.',
    });
  }

  if (input.authFails.last5m >= 10) {
    items.push({
      id: 'auth_spike',
      title: 'Auth failures are spiking',
      detail: `${Math.round(input.authFails.last5m)} failed sign-ins or forbidden responses in 5 minutes.`,
    });
  }

  if (input.corsRejects.last5m >= 5) {
    items.push({
      id: 'cors',
      title: 'CORS rejections',
      detail: `${Math.round(input.corsRejects.last5m)} cors.reject events in 5 minutes. The browser origin may be missing from Allow-Origin.`,
    });
  }

  if (input.rateLimited.last5m >= 8) {
    items.push({
      id: 'rate_limited',
      title: 'Rate limiting is firing',
      detail: `${Math.round(input.rateLimited.last5m)} rate_limited events in 5 minutes. Clients may be polling too hard, or the limiter is too tight.`,
    });
  }

  if (input.notFound.last5m >= 20) {
    items.push({
      id: 'not_found',
      title: '404 storm',
      detail: `${Math.round(input.notFound.last5m)} missing-route responses in 5 minutes. That can be a scan or a broken client.`,
    });
  }

  if (input.scanners.last5m >= 5) {
    items.push({
      id: 'scanner',
      title: 'Scanner-like traffic',
      detail: `${Math.round(input.scanners.last5m)} requests in 5 minutes look like a probe (user agent or scan.probe). That is from your logs, not a scan we ran.`,
    });
  }

  if (input.deployGaps) {
    items.push({
      id: 'deploy_scan',
      title: 'Deploy scan found gaps',
      detail: 'CORS, rate-limit, TLS, or security headers are missing on a saved URL. Open Checks.',
    });
  }

  if (input.pressureBreak) {
    items.push({
      id: 'pressure',
      title: 'Pressure test found stress',
      detail: 'A confirmed run against a saved URL showed errors or a slow p95. Open Checks for the estimate.',
    });
  }

  if (input.cpu && input.cpu.latest >= 85) {
    items.push({
      id: 'cpu',
      title: 'CPU is hot',
      detail: `Latest sample is ${Math.round(input.cpu.latest)}% (max ${Math.round(input.cpu.max24h)}% in 24 hours).`,
    });
  }

  if (input.rssMb && input.rssMb.latest >= 1024) {
    items.push({
      id: 'memory',
      title: 'Memory is climbing',
      detail: `Latest RSS is ${Math.round(input.rssMb.latest)} MB.`,
    });
  }

  if (
    input.rows.length >= 200 &&
    input.latency &&
    input.latency.p95 < 80 &&
    input.errorBurst.last5m === 0
  ) {
    items.push({
      id: 'polling',
      title: 'High volume, low latency',
      detail: 'A lot of cheap requests arrived in this window. Check clients that poll too often.',
    });
  }

  return items.slice(0, 3);
}

function emptyWindow(): WindowCount {
  return { last5m: 0, prev5m: 0, last24h: 0 };
}

function bumpWindow(
  window: WindowCount,
  ts: number,
  t5: number,
  t10: number,
  hit: boolean,
) {
  if (!hit) {
    return;
  }
  window.last24h += 1;
  if (ts >= t5) {
    window.last5m += 1;
  } else if (ts >= t10) {
    window.prev5m += 1;
  }
}

function gaugeFrom(latest: number | undefined, values: number[]): Gauge | null {
  if (latest === undefined || values.length === 0) {
    return null;
  }
  return { latest, max24h: Math.max(...values) };
}

export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function slowestRoute(routes: Map<string, number[]>): { route: string; p95: number } | null {
  let best: { route: string; p95: number } | null = null;
  for (const [route, values] of routes) {
    if (values.length < 3) {
      continue;
    }
    const p95 = percentile(values, 0.95);
    if (!best || p95 > best.p95) {
      best = { route, p95 };
    }
  }
  return best;
}

export function formatMs(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}s`;
  }
  return `${Math.round(value)}ms`;
}
