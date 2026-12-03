import { describe, it, expect } from 'vitest';
import { hasUsableTitle, normalizeTitle } from './title';

describe('normalizeTitle', () => {
  it('strips whitespace from a normal title', () => {
    expect(normalizeTitle(' 凡人 修仙 传 ')).toBe('凡人修仙传');
  });

  it('returns an empty string for undefined — the crash that took down the page', () => {
    // Douban mixes `{}` placeholders into its lists; those arrive as undefined
    // and the old code called .replace() on them directly.
    expect(normalizeTitle(undefined)).toBe('');
  });

  it('returns an empty string for null and other non-strings', () => {
    expect(normalizeTitle(null)).toBe('');
    expect(normalizeTitle(42)).toBe('');
    expect(normalizeTitle({})).toBe('');
    expect(normalizeTitle([])).toBe('');
  });

  it('returns an empty string for a whitespace-only title', () => {
    expect(normalizeTitle('    ')).toBe('');
  });

  it('keeps punctuation and non-ASCII text', () => {
    expect(normalizeTitle('《繁花》2024')).toBe('《繁花》2024');
  });
});

describe('hasUsableTitle', () => {
  it('accepts a real title', () => {
    expect(hasUsableTitle('繁花')).toBe(true);
  });

  it('rejects the placeholder shapes seen in the wild', () => {
    expect(hasUsableTitle(undefined)).toBe(false);
    expect(hasUsableTitle('')).toBe(false);
    expect(hasUsableTitle('   ')).toBe(false);
    expect(hasUsableTitle(null)).toBe(false);
  });
});
