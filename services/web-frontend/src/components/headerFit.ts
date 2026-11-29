export type HeaderLevel = 0 | 1 | 2

export interface HeaderFit {
  /** Width the header row has to work with. */
  available: number
  /** Width of the header with everything inline. */
  full: number
  /** Width with the switch and Layouts folded into one menu button. */
  compact: number
}

const SLACK = 1 // sub-pixel rounding must not flip the layout

/**
 * 0 = everything inline, 1 = switch + Layouts folded into one menu,
 * 2 = page links folded into the menu too. Unmeasured (0 widths) keeps the
 * full header so nothing flashes a menu before the first measurement.
 */
export function chooseHeaderLevel({ available, full, compact }: HeaderFit): HeaderLevel {
  if (full <= 0) return 0
  if (full <= available + SLACK) return 0
  if (compact <= 0 || compact <= available + SLACK) return 1
  return 2
}
