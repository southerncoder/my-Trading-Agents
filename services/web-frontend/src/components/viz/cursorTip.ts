import { useCallback, useState } from 'react'
import type { FocusEvent, PointerEvent } from 'react'

/**
 * The one hover-tooltip standard for every chart: the box follows the pointer instead of sitting in a corner.
 * Wrap the chart in a `relative` element marked `data-tip-root`, call `useCursorTip`, put `tip.show(data)` on
 * each hoverable mark, `tip.hide` on the chart's pointer-leave, and render `<CursorTip tip={tip.state}>`.
 */

const OFFSET = 14
const FLIP_AT = 0.6

export type TipPlacement = { left: number; top: number; flipX: boolean; flipY: boolean }

/** Where to put the box, in the wrapper's own pixels: beside the pointer, flipped to its other side near the far edges. */
export function tipPlacement(x: number, y: number, w: number, h: number): TipPlacement {
  const flipX = x > w * FLIP_AT
  const flipY = y > h * FLIP_AT
  return { left: flipX ? x - OFFSET : x + OFFSET, top: flipY ? y - OFFSET : y + OFFSET, flipX, flipY }
}

export type TipState<T> = TipPlacement & { data: T }

function rootOf(el: Element): Element {
  return el.closest('[data-tip-root]') ?? el.parentElement ?? el
}

/** Hover state for one chart: the hovered item plus where the pointer is inside the chart wrapper. */
export function useCursorTip<T>() {
  const [state, setState] = useState<TipState<T> | null>(null)

  const place = useCallback((data: T, el: Element, cx: number, cy: number) => {
    const r = rootOf(el).getBoundingClientRect()
    setState({ data, ...tipPlacement(cx - r.left, cy - r.top, r.width, r.height) })
  }, [])

  /** Handler for onPointerEnter / onPointerMove on a mark. Keyboard focus anchors to the mark's centre instead. */
  const show = useCallback(
    (data: T) => (e: PointerEvent<Element> | FocusEvent<Element>) => {
      const el = e.currentTarget
      if ('clientX' in e) return place(data, el, e.clientX, e.clientY)
      const b = el.getBoundingClientRect()
      place(data, el, b.left + b.width / 2, b.top + b.height / 2)
    },
    [place],
  )

  const hide = useCallback(() => setState(null), [])
  return { state, show, hide }
}
