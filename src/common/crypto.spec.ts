import {
  apiKeyPrefix,
  apiKeysMatch,
  generateApiKey,
  generateOrgKey,
  hashApiKey,
  hashPassword,
  verifyPassword,
} from './crypto';

describe('crypto', () => {
  it('generates prefixed API keys and stable hashes', () => {
    const key = generateApiKey();
    const orgKey = generateOrgKey();
    expect(key.startsWith('ltk_')).toBe(true);
    expect(orgKey.startsWith('lto_')).toBe(true);
    expect(apiKeyPrefix(key)).toHaveLength(12);

    const hash = hashApiKey(key, 'pepper');
    expect(apiKeysMatch(hash, hashApiKey(key, 'pepper'))).toBe(true);
    expect(apiKeysMatch(hash, hashApiKey('other', 'pepper'))).toBe(false);
  });

  it('hashes and verifies passwords', () => {
    const stored = hashPassword('correct-horse');
    expect(verifyPassword('correct-horse', stored)).toBe(true);
    expect(verifyPassword('wrong-phrase', stored)).toBe(false);
  });
});
