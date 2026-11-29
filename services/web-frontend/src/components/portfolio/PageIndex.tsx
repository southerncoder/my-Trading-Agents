import { useEffect, useState } from 'react'
import { muted } from '../viz'
import type { IndexEntry } from './analysisStages'

/** Sticky "on this page" list: a side rail on wide screens, a bar under the header on narrow ones. The current section is highlighted. */
export function PageIndex({ entries }: { entries: IndexEntry[] }) {
  const [current, setCurrent] = useState(entries[0]?.id ?? '')
  const ids = entries.map((e) => e.id).join(',')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const seen = new Map<string, boolean>()
    const io = new IntersectionObserver(
      (list) => {
        for (const e of list) seen.set(e.target.id, e.isIntersecting)
        const first = ids.split(',').find((id) => seen.get(id))
        if (first) setCurrent(first)
      },
      { rootMargin: '-10% 0px -70% 0px' },
    )
    for (const id of ids.split(',')) {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    }
    return () => io.disconnect()
  }, [ids])
  const go = (id: string) => {
    const el = document.getElementById(id)
    // A folded report group opens when you jump to it, otherwise you land on a closed row.
    if (el instanceof HTMLDetailsElement) el.open = true
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setCurrent(id)
  }
  return (
    <nav aria-label="On this page" className="sticky top-0 z-10 -mx-3 overflow-x-auto bg-[var(--color-bg,transparent)] px-3 py-2 sm:-mx-4 sm:px-4 lg:top-4 lg:mx-0 lg:self-start lg:px-0 lg:py-0">
      <p className="mb-1 hidden text-xs lg:block" style={muted}>On this page</p>
      <ul className="flex gap-1 lg:flex-col">
        {entries.map((e) => (
          <li key={e.id} className="shrink-0">
            <button
              type="button"
              onClick={() => go(e.id)}
              aria-current={current === e.id ? 'true' : undefined}
              className="w-full whitespace-nowrap rounded-md px-2 py-1 text-left text-sm lg:whitespace-normal"
              style={current === e.id ? { background: 'color-mix(in srgb, var(--color-primary, #2563eb) 14%, transparent)', fontWeight: 600 } : muted}
            >
              {e.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
