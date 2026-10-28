import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const API_KEY_PREFIX = 'ltk_';
const ORG_KEY_PREFIX = 'lto_';

export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
}

export function generateOrgKey(): string {
  return `${ORG_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
}

export function apiKeyPrefix(apiKey: string): string {
  return apiKey.slice(0, 12);
}

export function hashApiKey(apiKey: string, pepper: string): string {
  return createHash('sha256').update(`${pepper}:${apiKey}`).digest('hex');
}

export function apiKeysMatch(
  providedHash: string,
  storedHash: string,
): boolean {
  const provided = Buffer.from(providedHash);
  const stored = Buffer.from(storedHash);
  if (provided.length !== stored.length) {
    return false;
  }
  return timingSafeEqual(provided, stored);
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) {
    return false;
  }
  const next = scryptSync(password, salt, 32);
  const previous = Buffer.from(hash, 'hex');
  if (next.length !== previous.length) {
    return false;
  }
  return timingSafeEqual(next, previous);
}

export function extractApiKey(
  authorization?: string,
  apiKeyHeader?: string,
): string | null {
  if (apiKeyHeader?.trim()) {
    return apiKeyHeader.trim();
  }
  if (!authorization) {
    return null;
  }
  const [scheme, token] = authorization.split(' ');
  if (!scheme || !token) {
    return null;
  }
  if (scheme.toLowerCase() !== 'bearer') {
    return null;
  }
  return token.trim() || null;
}
