import { useState } from 'react'

const KEY = 'trading-agents-side-by-side'

/** Stacked (one column) or side by side (two columns on wide screens). Remembered in this browser. */
export function useSideBySide(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })
  const set = (v: boolean) => {
    setOn(v)
    try {
      localStorage.setItem(KEY, v ? '1' : '0')
    } catch {
      /* storage unavailable: the choice lasts until reload */
    }
  }
  return [on, set]
}

/** Only shown on wide screens, where two columns fit. */
export function SideBySideToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div role="group" aria-label="Page layout" className="hidden gap-1 text-sm xl:flex">
      {([false, true] as const).map((v) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={on === v}
          onClick={() => onChange(v)}
          className="rounded border px-3 py-1"
          style={{ background: 'var(--color-surface, #fff)', border: '1px solid var(--color-border, #e2e8f0)', fontWeight: on === v ? 700 : 400, color: on === v ? 'var(--color-primary, #2563eb)' : 'inherit' }}
        >
          {v ? 'Side by side' : 'Stacked'}
        </button>
      ))}
    </div>
  )
}
