/**
 * One badge per stock for the lists: the most serious regulatory level and how many alert/watch items sit behind it.
 * The detail and the reasons live on the stock page; a list only needs to say "look here".
 */
export interface AlertBadge {
  level: 'alert' | 'watch'
  count: number
}

export interface BadgeDeps {
  governmentDataUrl: string
  fetchText: (url: string) => Promise<string>
}

/** The government-data service reads agency APIs on a cold lookup, so list pages never fan out wider than this. */
const AT_ONCE = 4

interface Report {
  level?: string
  flags?: Array<{ level?: string }>
}

/** Quiet stocks and stocks whose lookup failed are left out, so the page shows a badge only where there is one. */
export async function loadAlertBadges(d: BadgeDeps, tickers: string[], date: string): Promise<Record<string, AlertBadge>> {
  const out: Record<string, AlertBadge> = {}
  let next = 0
  const worker = async () => {
    for (let i = next++; i < tickers.length; i = next++) {
      const t = tickers[i]!
      try {
        const r = JSON.parse(await d.fetchText(`${d.governmentDataUrl}/api/company/${encodeURIComponent(t)}/regulatory?asOf=${date}`)) as Report
        const count = (r.flags ?? []).filter((f) => f.level === 'alert' || f.level === 'watch').length
        if ((r.level === 'alert' || r.level === 'watch') && count > 0) out[t] = { level: r.level, count }
      } catch {
        // One company the agencies cannot answer for must not blank the badges for the rest.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, tickers.length) }, worker))
  return out
}
