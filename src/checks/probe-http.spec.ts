import { sanitizeBody, sanitizeHeaders } from './probe-http';

describe('sanitizeBody', () => {
  it('keeps valid JSON for POST', () => {
    expect(sanitizeBody('POST', ' {"ok":true} ')).toBe('{"ok":true}');
  });

  it('drops a body on GET', () => {
    expect(sanitizeBody('GET', '{"ok":true}')).toBe('');
  });

  it('keeps valid JSON for PUT', () => {
    expect(sanitizeBody('PUT', '{"name":"x"}')).toBe('{"name":"x"}');
  });

  it('rejects invalid JSON', () => {
    expect(() => sanitizeBody('POST', '{oops')).toThrow('JSON body must be valid JSON.');
  });
});

describe('sanitizeHeaders', () => {
  it('keeps a bearer header and drops host', () => {
    expect(
      sanitizeHeaders({
        Authorization: 'Bearer token',
        Host: 'evil.example',
      }),
    ).toEqual({ Authorization: 'Bearer token' });
  });
});
