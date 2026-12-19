import { momodoEditChars, momodoMaxChars } from './momodo_max_chars';

describe('momodoMaxChars', () => {
  it('uses the server limit for new posts', () => {
    expect(momodoMaxChars(1000, null, 3000)).toBe(1000);
  });

  it('falls back to 500 without server info', () => {
    expect(momodoMaxChars(undefined, null, undefined)).toBe(500);
  });

  it('allows the original length when editing a longer post', () => {
    expect(momodoMaxChars(100, '123', 900)).toBe(900);
  });

  it('keeps the server limit when editing a shorter post', () => {
    expect(momodoMaxChars(1000, '123', 50)).toBe(1000);
  });
});

describe('momodoEditChars', () => {
  it('counts text and content warning', () => {
    expect(momodoEditChars('hello', 'cw')).toBe(7);
  });

  it('counts a URL as 23 characters like the server', () => {
    expect(
      momodoEditChars(`see https://example.com/${'a'.repeat(100)}`, ''),
    ).toBe(4 + 23);
  });
});
