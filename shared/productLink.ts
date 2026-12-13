/** Only direct web links to a product. Missing or invalid links render as plain text. */
export function productLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (raw.length > 2048 || !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(raw)) return null;
  if (/[\s\p{Cc}\\]|%(?:0[0-9a-f]|1[0-9a-f]|7f)/iu.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port === '0' || url.href.length > 2048) return null;
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}
