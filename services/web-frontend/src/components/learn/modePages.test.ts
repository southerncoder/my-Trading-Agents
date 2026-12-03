import { describe, expect, it } from 'vitest'
import { MODE_PAGES, modeAffectsPath } from './modePages'

describe('modeAffectsPath: where the Learning / Detailed switch is shown', () => {
  it.each(['/', '/dashboard', '/stocks', '/stock/KO', '/picks', '/picks/12', '/portfolios', '/portfolios/3', '/results', '/scorecard', '/platform', '/backtesting'])('shown on %s', (p) => {
    expect(modeAffectsPath(p)).toBe(true)
  })

  it.each(['/analysis', '/analysis/KO', '/history', '/reviews', '/reviews/2026-W47', '/glossary', '/nope'])('hidden on %s', (p) => {
    expect(modeAffectsPath(p)).toBe(false)
  })

  it('a stock page and the Stocks list both show it, and a trailing slash does not matter', () => {
    expect(modeAffectsPath('/stock/KO')).toBe(true)
    expect(modeAffectsPath('/stocks/')).toBe(true)
    expect(modeAffectsPath('/')).toBe(true)
  })
})

/**
 * The table above must match the code: a page shows the switch exactly when something it renders reacts to the mode.
 * This reads the sources and follows imports, so adding a ChartGuide to a page (or removing the last one) fails here
 * until MODE_PAGES is updated.
 */
describe('MODE_PAGES matches what the pages actually render', () => {
  const sources = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const files = Object.keys(sources).filter((f) => !/\.test\.tsx?$/.test(f))
  const IMPORT = /(?:import|export)[^'"]*?from\s+['"](\.[^'"]*)['"]/g

  const resolve = (from: string, spec: string): string | null => {
    const parts = from.split('/').slice(0, -1)
    for (const seg of spec.split('/')) {
      if (seg === '..') parts.pop()
      else if (seg !== '.') parts.push(seg)
    }
    const base = parts.join('/')
    return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((c) => c in sources) ?? null
  }
  const graph = new Map(files.map((f) => [f, [...sources[f].matchAll(IMPORT)].map((m) => resolve(f, m[1])).filter((x): x is string => !!x)]))
  const REACTS = /<ChartGuide|<IntroNote|useViewMode\(\)|foldOpen\(/
  const definitions = /\/learn\/(Learn|IntroNote|viewMode|ViewModeToggle|viewModeContext)\.tsx?$/
  const reactors = new Set(files.filter((f) => REACTS.test(sources[f]) && !definitions.test(f)))
  const reaches = (start: string) => {
    const seen = new Set<string>()
    const stack = [start]
    while (stack.length) {
      const n = stack.pop() as string
      if (seen.has(n)) continue
      seen.add(n)
      stack.push(...(graph.get(n) ?? []))
    }
    return seen
  }

  const pages = files.filter((f) => f.startsWith('/src/pages/')).map((f) => f.slice('/src/pages/'.length).replace(/\.tsx?$/, ''))

  it('finds the pages and the components that react to the mode', () => {
    expect(pages.length).toBeGreaterThan(10)
    expect(reactors.size).toBeGreaterThan(3)
  })

  it.each(pages)('%s', (page) => {
    const reacts = [...reaches(`/src/pages/${page}.tsx`)].some((f) => reactors.has(f))
    expect(page in MODE_PAGES, reacts ? `${page} renders something that reacts to the mode but is missing from MODE_PAGES` : `${page} is in MODE_PAGES but nothing it renders reacts to the mode`).toBe(reacts)
  })
})
