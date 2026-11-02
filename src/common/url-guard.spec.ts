import { assertSafeTargetUrl } from './url-guard';

describe('assertSafeTargetUrl', () => {
  const env = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  it('rejects private hosts in production', async () => {
    process.env.NODE_ENV = 'production';
    await expect(assertSafeTargetUrl('http://127.0.0.1/health')).rejects.toThrow();
    await expect(assertSafeTargetUrl('https://169.254.169.254/latest')).rejects.toThrow();
  });

  it('rejects credentials in the URL', async () => {
    await expect(
      assertSafeTargetUrl('https://user:pass@example.com/health'),
    ).rejects.toThrow();
  });
});
