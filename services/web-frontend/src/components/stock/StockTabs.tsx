import { useEffect, useRef } from 'react'
import { STOCK_TABS, nextTab, revealOffset, type StockLayout, type StockTab } from './stockLayout'

const accent = 'var(--color-primary, #2563eb)'
const border = 'var(--color-border, #e2e8f0)'
const muted = { color: 'var(--color-text-muted, #64748b)' }

/** The stock page's tab bar. On a narrow screen it scrolls sideways instead of wrapping onto several rows. */
export function StockTabBar({
  tab,
  onTab,
  counts = {},
}: {
  tab: StockTab
  onTab: (t: StockTab) => void
  /** A small number beside a tab, e.g. how many things to notice. */
  counts?: Partial<Record<StockTab, number>>
}) {
  const refs = useRef<Partial<Record<StockTab, HTMLButtonElement | null>>>({})
  const bar = useRef<HTMLDivElement | null>(null)
  // A count arriving late widens its tab, so the scroll position is worked out again when counts change.
  const countKey = STOCK_TABS.map((t) => counts[t.id] ?? 0).join(',')
  // On a phone the bar scrolls sideways; keep the chosen tab (or one from a ?tab= link) in view.
  useEffect(() => {
    const el = bar.current
    const btn = refs.current[tab]
    if (!el || !btn) return
    const left = revealOffset({ scrollLeft: el.scrollLeft, width: el.clientWidth }, { left: btn.offsetLeft, width: btn.offsetWidth })
    if (left !== el.scrollLeft) el.scrollLeft = left
  }, [tab, countKey])
  const onKey = (e: React.KeyboardEvent) => {
    const next = nextTab(tab, e.key)
    if (!next) return
    e.preventDefault()
    onTab(next)
    refs.current[next]?.focus()
  }
  return (
    <div ref={bar} role="tablist" aria-label="Sections of this stock page" onKeyDown={onKey} className="relative flex gap-1 overflow-x-auto" style={{ borderBottom: `1px solid ${border}` }}>
      {STOCK_TABS.map((t) => {
        const on = t.id === tab
        const n = counts[t.id]
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el
            }}
            type="button"
            role="tab"
            id={`stock-tab-${t.id}`}
            aria-selected={on}
            aria-controls={`stock-panel-${t.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onTab(t.id)}
            className="flex-none whitespace-nowrap px-4 py-3 text-base font-medium"
            style={{ minHeight: 44, borderBottom: `3px solid ${on ? accent : 'transparent'}`, color: on ? 'inherit' : muted.color, fontWeight: on ? 700 : 500 }}
          >
            {t.label}
            {n ? <span className="ml-2 text-sm" style={muted}>{n}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/** Tabs or the whole page stacked. The pick is saved; choosing the mode's own default clears it. */
export function LayoutSwitch({ layout, onLayout }: { layout: StockLayout; onLayout: (l: StockLayout) => void }) {
  const on = { background: accent, color: 'var(--color-surface, #fff)' }
  const base = 'px-3 py-2 text-sm font-medium'
  return (
    <div className="flex items-center justify-end gap-2 text-sm" style={muted}>
      <span id="stock-layout-label">Layout</span>
      <div role="group" aria-labelledby="stock-layout-label" className="flex overflow-hidden rounded-lg" style={{ border: `1px solid ${border}` }}>
        <button type="button" aria-pressed={layout === 'tabs'} title="One section group at a time" className={base} style={layout === 'tabs' ? on : undefined} onClick={() => onLayout('tabs')}>Tabs</button>
        <button type="button" aria-pressed={layout === 'scroll'} title="The whole page, stacked" className={base} style={layout === 'scroll' ? on : undefined} onClick={() => onLayout('scroll')}>Scroll</button>
      </div>
    </div>
  )
}

/** One tab's content. In the scroll layout every panel is shown; in tabs only the chosen one. */
export function StockPanel({ id, show, scroll, children }: { id: StockTab; show: boolean; scroll: boolean; children: React.ReactNode }) {
  if (!show) return null
  return (
    <div role={scroll ? undefined : 'tabpanel'} id={scroll ? undefined : `stock-panel-${id}`} aria-labelledby={scroll ? undefined : `stock-tab-${id}`} className="space-y-10">
      {children}
    </div>
  )
}
