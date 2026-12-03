import { AlertOctagon, Eye } from 'lucide-react'
import { badgeHint, badgeLabel, type AlertBadge as Badge } from './alertModel'
import { useAlertBadge } from './alertStore'

const TONE = { alert: '#B91C1C', watch: '#B45309' } as const

/** A small pill with an icon and a word (never color alone). Shows nothing when there is nothing to notice. */
export function AlertPill({ badge }: { badge: Badge }) {
  const Icon = badge.level === 'alert' ? AlertOctagon : Eye
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-[0.7rem] font-semibold leading-5"
      style={{ color: TONE[badge.level], border: `1px solid ${TONE[badge.level]}` }}
      title={badgeHint(badge)}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {badgeLabel(badge)}
    </span>
  )
}

export function TickerAlertBadge({ ticker }: { ticker: string }) {
  const badge = useAlertBadge(ticker)
  return badge ? <AlertPill badge={badge} /> : null
}
