/** How many nights the call history shows before the reader asks for the rest. */
export const HISTORY_LIMIT = 6

/**
 * How many of the newest-first nights to show. The selected night always stays on screen, so picking an old
 * night (from a link, or the chart) never hides the row that is loaded below.
 */
export function visibleCount(total: number, selectedIndex: number, expanded: boolean, limit = HISTORY_LIMIT): number {
  if (expanded) return total
  return Math.min(total, Math.max(limit, selectedIndex + 1))
}
