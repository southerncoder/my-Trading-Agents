import { VENUE_COLOR, VENUE_NAME, venueOf, type Venue } from './oddsModel'

/** Which exchange a bet is on: every card, row and tile that shows a bet carries one. */
export function VenueBadge({ m, children }: { m: { venue?: Venue | null }; children?: React.ReactNode }) {
  const v = venueOf(m)
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ border: '1px solid var(--color-border, #e2e8f0)' }} title={'Bet on ' + VENUE_NAME[v]}>
      <span className="h-2 w-2 rounded-sm" style={{ background: VENUE_COLOR[v] }} aria-hidden="true" />
      {VENUE_NAME[v]}{children}
    </span>
  )
}
