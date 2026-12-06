import type { InsightLink } from './links'

/** The stock page: the call's own words about levels and confidence point at the charts that show them. */
export function stockLinkTargets(): InsightLink[] {
  return [
    { match: 'trigger', href: '#levels-heading' },
    { match: 'walk away', href: '#levels-heading' },
    { match: 'walk-away', href: '#levels-heading' },
    { match: 'confidence', href: '#timeline-heading' },
  ]
}

const ANCHOR_TAB: Record<string, string> = {
  'call-heading': 'overview',
  'price-heading': 'overview',
  'levels-heading': 'overview',
  'timeline-heading': 'overview',
  'history-heading': 'overview',
  'trail-heading': 'overview',
}

/** The stock-page tab an anchor lives on, so a link followed from another tab can switch there before it scrolls. */
export function stockAnchorTab(id: string): string | undefined {
  return ANCHOR_TAB[id]
}

/** A Today row's detail. Rows can be open side by side, so every anchor carries the row's own prefix. */
export function rowLinkTargets(prefix: string, hasRisks: boolean): InsightLink[] {
  const levels = `#${prefix}-levels`
  return [
    { match: 'trigger', href: levels },
    { match: 'walk away', href: levels },
    { match: 'walk-away', href: levels },
    { match: 'typical days', href: levels },
    ...(hasRisks ? [{ match: 'risks', href: `#${prefix}-risks` }] : []),
  ]
}
