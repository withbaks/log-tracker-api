import { evaluateExpect, sanitizeExpect } from './expect';

describe('sanitizeExpect', () => {
  it('keeps a dotted JSON path', () => {
    expect(
      sanitizeExpect({
        expectJsonPath: ' $.data.id ',
        expectJsonValue: '12',
      }),
    ).toEqual({
      expectHeader: '',
      expectValue: '',
      expectJsonPath: '$.data.id',
      expectJsonValue: '12',
    });
  });

  it('rejects a header value without a name', () => {
    expect(() => sanitizeExpect({ expectValue: 'Bearer x' })).toThrow(
      'Set a header name before an expected header value.',
    );
  });
});

describe('evaluateExpect', () => {
  it('matches a header and a JSON path', () => {
    expect(
      evaluateExpect({
        headers: { 'content-type': 'application/json' },
        bodyText: '{"ok":true,"data":{"id":12}}',
        expectHeader: 'Content-Type',
        expectValue: 'application/json',
        expectJsonPath: 'data.id',
        expectJsonValue: '12',
      }),
    ).toBeNull();
  });

  it('fails when the JSON path is missing', () => {
    expect(
      evaluateExpect({
        headers: {},
        bodyText: '{"ok":true}',
        expectHeader: '',
        expectValue: '',
        expectJsonPath: 'data.id',
        expectJsonValue: '',
      }),
    ).toBe('JSON path data.id was missing');
  });
});
