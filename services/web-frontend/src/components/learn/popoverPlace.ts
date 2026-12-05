/** Where a definition card goes relative to the word it explains. Pure; the component measures and applies it. */

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const GAP = 8
const MARGIN = 8

/**
 * Just below the word with the left edges lined up, slid sideways to stay inside the window. When it would run
 * off the bottom it goes above instead, if there is room there; otherwise it stays below.
 */
export function placePopover(
  trigger: Box,
  viewport: { width: number; height: number },
  size: { width: number; height: number },
): { left: number; top: number; above: boolean } {
  const left = Math.max(MARGIN, Math.min(trigger.left, viewport.width - size.width - MARGIN))
  const below = trigger.bottom + GAP
  const fitsBelow = below + size.height <= viewport.height - MARGIN
  const aboveTop = trigger.top - GAP - size.height
  if (!fitsBelow && aboveTop >= MARGIN) return { left, top: aboveTop, above: true }
  return { left, top: below, above: false }
}
