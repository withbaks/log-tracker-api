import { apiKeyPrefix, apiKeysMatch, generateApiKey, hashApiKey } from './crypto';

describe('crypto', () => {
  it('generates prefixed API keys and stable hashes', () => {
    const key = generateApiKey();
    expect(key.startsWith('ltk_')).toBe(true);
    expect(apiKeyPrefix(key)).toHaveLength(12);

    const hash = hashApiKey(key, 'pepper');
    expect(apiKeysMatch(hash, hashApiKey(key, 'pepper'))).toBe(true);
    expect(apiKeysMatch(hash, hashApiKey('other', 'pepper'))).toBe(false);
  });
});
