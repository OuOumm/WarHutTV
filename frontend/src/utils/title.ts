/**
 * Normalise an upstream title into the text used for display and search.
 *
 * Douban/Bangumi responses occasionally contain placeholder objects (`{}`)
 * mixed into otherwise valid lists — 20 items where 2 are empty. Those arrive
 * as `title: undefined`, and the old code called `.replace()` on them directly,
 * which threw inside render and took the whole page down to the error boundary.
 *
 * Every caller that turns an upstream title into a string must go through this,
 * so a malformed record degrades to an empty string instead of an exception.
 */
export function normalizeTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, '').trim();
}

/**
 * Whether an upstream record is worth rendering.
 *
 * A record without a usable title cannot be searched for and cannot be
 * labelled, so it is dropped at the mapping boundary rather than rendered as a
 * blank card.
 */
export function hasUsableTitle(value: unknown): boolean {
  return normalizeTitle(value).length > 0;
}
