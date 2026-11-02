import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { BadRequestException } from '@nestjs/common';

const MAX_URL_LENGTH = 2048;

export async function assertSafeTargetUrl(raw: string): Promise<URL> {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw badUrl('That URL is missing or too long.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw badUrl('That URL is not valid.');
  }
  const allowLoopback = process.env.NODE_ENV !== 'production';
  if (parsed.protocol !== 'https:') {
    if (!(allowLoopback && parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) {
      throw badUrl('Checks must use https.');
    }
  }
  if (parsed.username || parsed.password) {
    throw badUrl('URLs cannot include credentials.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === 'metadata.google.internal') {
    if (!(allowLoopback && isLoopbackHost(host))) {
      throw badUrl('That host is not allowed.');
    }
  }

  const addresses = isIP(host)
    ? [host]
    : (await lookup(host, { all: true })).map((row) => row.address);
  if (addresses.length === 0) {
    throw badUrl('That host could not be resolved.');
  }
  for (const address of addresses) {
    if (isBlockedAddress(address, allowLoopback)) {
      throw badUrl('That host resolves to a private or blocked address.');
    }
  }
  return parsed;
}

function isLoopbackHost(host: string): boolean {
  const value = host.toLowerCase();
  return (
    value === 'localhost' ||
    value.endsWith('.localhost') ||
    value === '127.0.0.1' ||
    value === '::1'
  );
}

function isBlockedAddress(address: string, allowLoopback: boolean): boolean {
  if (address.includes(':')) {
    const compact = address.toLowerCase();
    if (compact === '::1' || compact === '0:0:0:0:0:0:0:1') {
      return !allowLoopback;
    }
    if (
      compact.startsWith('fc') ||
      compact.startsWith('fd') ||
      compact.startsWith('fe80') ||
      compact === '::'
    ) {
      return true;
    }
    return false;
  }
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }
  const [a, b] = parts;
  if (a === 127 || a === 0) {
    return !allowLoopback;
  }
  if (a === 10) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  return false;
}

function badUrl(message: string): BadRequestException {
  return new BadRequestException({
    error: 'invalid_payload',
    message,
  });
}
