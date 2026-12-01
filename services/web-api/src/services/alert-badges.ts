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
  notes?: string[]
}

export interface AlertBadges {
  /** Tickers with something to notice. */
  badges: Record<string, AlertBadge>
  /** Tickers that could not be fully checked and have nothing to show, so the page must not read them as quiet. */
  unavailable: string[]
}

/**
 * Quiet stocks are left out so the page shows a badge only where there is one. A stock whose lookup failed, or whose
 * report skipped a source and found nothing, is listed as unavailable instead, because "could not check" is not "all clear".
 */
export async function loadAlertBadges(d: BadgeDeps, tickers: string[], date: string): Promise<AlertBadges> {
  const badges: Record<string, AlertBadge> = {}
  const unavailable: string[] = []
  let next = 0
  const worker = async () => {
    for (let i = next++; i < tickers.length; i = next++) {
      const t = tickers[i]!
      try {
        const r = JSON.parse(await d.fetchText(`${d.governmentDataUrl}/api/company/${encodeURIComponent(t)}/regulatory?asOf=${date}`)) as Report
        const count = (r.flags ?? []).filter((f) => f.level === 'alert' || f.level === 'watch').length
        if ((r.level === 'alert' || r.level === 'watch') && count > 0) badges[t] = { level: r.level, count }
        else if (r.notes?.length) unavailable.push(t)
      } catch (error) {
        // No SEC filing history (an ETF, say) means nothing to check; anything else is a failed check. Either way one company must not blank the rest.
        if (!/answered 404/.test(String((error as Error)?.message))) unavailable.push(t)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, tickers.length) }, worker))
  return { badges, unavailable: unavailable.sort() }
}