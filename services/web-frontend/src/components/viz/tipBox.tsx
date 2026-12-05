import type { CSSProperties, ReactNode } from 'react'
import type { TipState } from './cursorTip'

const BASE: CSSProperties = { background: 'var(--color-surface, #fff)', border: '1px solid var(--color-border, #e2e8f0)' }

/** The floating box. Never takes pointer events, so it can't steal the hover it is describing. */
export function CursorTip<T>({ tip, children, className = 'rounded px-2 py-1 text-xs shadow', style }: { tip: TipState<T> | null; children: (data: T) => ReactNode; className?: string; style?: CSSProperties }) {
  if (!tip) return null
  return (
    <div
      className={`pointer-events-none absolute z-10 ${className}`}
      style={{ ...BASE, ...style, left: tip.left, top: tip.top, transform: `translate(${tip.flipX ? '-100%' : '0'}, ${tip.flipY ? '-100%' : '0'})` }}
    >
      {children(tip.data)}
    </div>
  )
}
