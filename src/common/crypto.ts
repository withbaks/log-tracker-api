import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'crypto';

const API_KEY_PREFIX = 'ltk_';
const ORG_KEY_PREFIX = 'lto_';
const READ_KEY_PREFIX = 'ltr_';

export function generateApiKey(): string {
  return `${API_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
}

/** Read-only project key: lets tools like CI read logs and stats, never write or manage. */
export function generateReadKey(): string {
  return `${READ_KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
}

export function isReadKey(token: string): boolean {
  return token.startsWith(READ_KEY_PREFIX);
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

export function encryptSecret(plain: string, pepper: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(pepper), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string, pepper: string): string {
  const [ivHex, tagHex, dataHex] = stored.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Secret is malformed.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    secretKey(pepper),
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

function secretKey(pepper: string): Buffer {
  return createHash('sha256').update(`webhook:${pepper}`).digest();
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
