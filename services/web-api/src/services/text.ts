/**
 * The first `n` UTF-16 units of `text`, never ending on the first half of a surrogate pair.
 *
 * Cutting an emoji in two leaves a lone surrogate. JSON.stringify writes that as an escape such as \ud83d, and
 * Postgres refuses it as "invalid input syntax for type json", so one clipped post cost a stock its whole night's
 * snapshot. Cut text with this wherever the result is stored or sent on.
 */
export function cutText(text: string, n: number): string {
  if (n <= 0) return ''
  if (text.length <= n) return text
  const last = text.charCodeAt(n - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? n - 1 : n)
}
