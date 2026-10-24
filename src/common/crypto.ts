import { createHash, randomBytes, timingSafeEqual } from 'crypto';

const API_KEY_PREFIX = 'ltk_';

export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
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
