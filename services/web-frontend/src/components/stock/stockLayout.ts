import type { KeyValueStore } from '../learn/introSeen'
import type { ViewMode } from '../learn/viewMode'

/** The stock page's seven tabs, in reading order. Each groups the sections the long page used to stack. */
export const STOCK_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'notices', label: 'Notices' },
  { id: 'street', label: 'Street' },
  { id: 'company', label: 'Company' },
  { id: 'financials', label: 'Financials' },
  { id: 'nights', label: 'Nights' },
] as const

export type StockTab = (typeof STOCK_TABS)[number]['id']

/** The tab a link asks for (?tab=street); anything unknown opens Overview. */
export function tabFromParam(p: string | null): StockTab {
  return STOCK_TABS.find((t) => t.id === p)?.id ?? 'overview'
}

/** Arrow keys, Home and End move between tabs and wrap around; any other key returns null. */
export function nextTab(current: StockTab, key: string): StockTab | null {
  const i = STOCK_TABS.findIndex((t) => t.id === current)
  const n = STOCK_TABS.length
  if (key === 'ArrowRight') return STOCK_TABS[(i + 1) % n].id
  if (key === 'ArrowLeft') return STOCK_TABS[(i - 1 + n) % n].id
  if (key === 'Home') return STOCK_TABS[0].id
  if (key === 'End') return STOCK_TABS[n - 1].id
  return null
}

/** Tabs show one section group at a time; scroll is the whole page stacked, as before. */
export type StockLayout = 'tabs' | 'scroll'

const KEY = 'stock-layout'

/** Learning opens on tabs, Detailed on the full scroll. */
export function defaultLayout(mode: ViewMode): StockLayout {
  return mode === 'detailed' ? 'scroll' : 'tabs'
}

/** The reader's own pick, or null when they have not made one (or storage is blocked). */
export function readLayout(store: KeyValueStore | null): StockLayout | null {
  try {
    const v = store?.getItem(KEY)
    return v === 'tabs' || v === 'scroll' ? v : null
  } catch {
    return null
  }
}

/** Saves the pick; null clears it so the mode default applies again. */
export function writeLayout(store: KeyValueStore | null, layout: StockLayout | null): void {
  try {
    if (layout === null) store?.removeItem(KEY)
    else store?.setItem(KEY, layout)
  } catch {
    /* storage blocked: the choice lasts until the page is reloaded */
  }
}

export function resolveLayout(mode: ViewMode, saved: StockLayout | null): StockLayout {
  return saved ?? defaultLayout(mode)
}
