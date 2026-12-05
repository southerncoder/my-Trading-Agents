import { z } from 'zod'

/** Things an everyday investor could easily miss, as the web-api reports them. Every flag carries its own plain-English reason. */
export const alertFlagSchema = z.object({
  level: z.enum(['alert', 'watch', 'info']),
  source: z.string(),
  title: z.string(),
  detail: z.string(),
  why: z.string(),
  date: z.string().nullish(),
  /** Where to read it at the source: the SEC filing, or the agency's own search page. */
  url: z.string().nullish(),
})
export type AlertFlag = z.infer<typeof alertFlagSchema>
export type AlertLevel = AlertFlag['level']

export const alertsSchema = z.object({
  level: z.enum(['alert', 'watch', 'none']),
  flags: z.array(alertFlagSchema),
  notes: z.array(z.string()).default([]),
})
export type Alerts = z.infer<typeof alertsSchema>

export type AlertBadge = { level: 'alert' | 'watch'; count: number }

const badgeSchema = z.object({ level: z.enum(['alert', 'watch']), count: z.number().int().min(1) })

/** Keeps the well-formed badges from the `/alerts` reply and drops anything else. */
export function parseAlertBadges(data: unknown): Record<string, AlertBadge> {
  if (!data || typeof data !== 'object') return {}
  const out: Record<string, AlertBadge> = {}
  for (const [ticker, v] of Object.entries(data)) {
    const r = badgeSchema.safeParse(v)
    if (r.success) out[ticker] = r.data
  }
  return out
}

/** Words, not just color: "Alert" or "Watch", with a count when there are several. */
export function badgeLabel(b: AlertBadge): string {
  const word = b.level === 'alert' ? 'Alert' : 'Watch'
  return b.count > 1 ? `${word} Ã—${b.count}` : word
}

/** The tooltip: what the badge means and what to do about it. */
export function badgeHint(b: AlertBadge): string {
  if (b.level === 'alert') {
    return `${b.count} serious item${b.count === 1 ? '' : 's'} in the last 90 days that an everyday investor could easily miss. Open the stock page to see what each one is and why it matters.`
  }
  return `${b.count} item${b.count === 1 ? '' : 's'} in the last 90 days worth a look. Open the stock page to see what each one is and why it matters.`
}

/** What the link on a flag leads to, in words, so nobody has to guess before they click. */
export function sourceLinkLabel(source: string, url?: string | null): string {
  // A link into the agency's data service is the record behind the finding, not just its search page.
  const records = !!url && /^https:\/\/api\.(fda|nhtsa)\.gov\/|\/search\/api\//.test(url)
  if (records && source === 'nhtsa') return 'See the recall record at NHTSA'
  if (records && source.startsWith('fda')) return 'See the FDA records behind this'
  if (records && source === 'cfpb') return 'See the CFPB complaints behind this'
  if (source === 'sec-8k') return 'Read the filing at the SEC'
  if (source === 'sec-form4') return 'See the insider filings at the SEC'
  if (source === 'sec-enforcement') return 'Look it up at the SEC'
  if (source === 'cfpb') return 'Look it up at the CFPB'
  if (source === 'nhtsa') return 'Look it up at NHTSA'
  if (source.startsWith('fda')) return 'Look it up at the FDA'
  return 'Open the source'
}

const ORDER: AlertLevel[] = ['alert', 'watch', 'info']

export function groupFlags(flags: AlertFlag[]): Array<{ level: AlertLevel; flags: AlertFlag[] }> {
  return ORDER.map((level) => ({ level, flags: flags.filter((f) => f.level === level) })).filter((g) => g.flags.length > 0)
}

/** Whether the panel has a report, is waiting for one, or has none because the lookup failed (which is not "all clear"). */
export function panelState(alerts: Alerts | null | undefined, loading: boolean): 'loading' | 'unavailable' | 'ok' {
  if (alerts) return 'ok'
  return loading ? 'loading' : 'unavailable'
}

/** True only when every source was checked and nothing needs noticing. A skipped source is never an all-clear. */
export function isAllClear(a: Alerts): boolean {
  return a.level === 'none' && a.notes.length === 0
}

/** Tickers the `/alerts` reply says it could not fully check. */
export function parseUnavailable(data: unknown): string[] {
  return Array.isArray(data) ? data.filter((t): t is string => typeof t === 'string') : []
}