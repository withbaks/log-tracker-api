export type CheckExpect = {
  expectHeader: string;
  expectValue: string;
  expectJsonPath: string;
  expectJsonValue: string;
};

const PATH_PATTERN = /^[A-Za-z0-9_$][A-Za-z0-9_$.]{0,127}$/;

export function sanitizeExpect(input: {
  expectHeader?: string;
  expectValue?: string;
  expectJsonPath?: string;
  expectJsonValue?: string;
}): CheckExpect {
  const expectHeader = (input.expectHeader ?? '').trim().slice(0, 64);
  const expectValue = (input.expectValue ?? '').trim().slice(0, 256);
  const expectJsonPath = (input.expectJsonPath ?? '').trim().slice(0, 128);
  const expectJsonValue = (input.expectJsonValue ?? '').trim().slice(0, 256);
  if (expectJsonPath && !PATH_PATTERN.test(expectJsonPath.replace(/^\$\.?/, ''))) {
    throw new Error('JSON path must be a dotted path like ok or data.id.');
  }
  if (expectValue && !expectHeader) {
    throw new Error('Set a header name before an expected header value.');
  }
  if (expectJsonValue && !expectJsonPath) {
    throw new Error('Set a JSON path before an expected JSON value.');
  }
  return { expectHeader, expectValue, expectJsonPath, expectJsonValue };
}

export function evaluateExpect(
  input: CheckExpect & {
    headers: Record<string, string>;
    bodyText: string;
  },
): string | null {
  if (input.expectHeader) {
    const actual = input.headers[input.expectHeader.toLowerCase()] ?? '';
    if (!actual) {
      return `missing header ${input.expectHeader}`;
    }
    if (
      input.expectValue &&
      actual !== input.expectValue &&
      actual.split(';')[0].trim() !== input.expectValue
    ) {
      return `header ${input.expectHeader} was ${actual}`;
    }
  }
  if (!input.expectJsonPath) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.bodyText || 'null');
  } catch {
    return 'response body was not JSON';
  }
  const found = readPath(parsed, input.expectJsonPath);
  if (found === undefined) {
    return `JSON path ${input.expectJsonPath} was missing`;
  }
  if (input.expectJsonValue && !valuesMatch(found, input.expectJsonValue)) {
    return `JSON path ${input.expectJsonPath} was ${stringifyValue(found)}`;
  }
  return null;
}

function readPath(value: unknown, path: string): unknown {
  const parts = path.replace(/^\$\.?/, '').split('.').filter(Boolean);
  if (parts.length === 0 || parts.length > 8) {
    return undefined;
  }
  let current: unknown = value;
  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
      continue;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function valuesMatch(actual: unknown, expectedRaw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(expectedRaw);
    return JSON.stringify(actual) === JSON.stringify(parsed);
  } catch {
    return String(actual) === expectedRaw;
  }
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return 'unreadable';
  }
}
