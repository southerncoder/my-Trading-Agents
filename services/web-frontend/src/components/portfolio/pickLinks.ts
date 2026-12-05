import type { InsightLink } from '../insight/links'
import { groupId, type StageGroup } from './analysisStages'

/** What the words in a pick's rationale and review link to: the plan's levels, each report group, each single report. */
export function pickLinkTargets(groups: StageGroup[]): InsightLink[] {
  const out: InsightLink[] = [
    { match: 'trigger', href: '#plan' },
    { match: 'walk away', href: '#plan' },
    { match: 'walk-away', href: '#plan' },
    { match: 'risk/reward', href: '#plan' },
  ]
  const seen = new Set(out.map((l) => l.match.toLowerCase()))
  const add = (match: string, href: string) => {
    if (!match || seen.has(match.toLowerCase())) return
    seen.add(match.toLowerCase())
    out.push({ match, href })
  }
  for (const g of groups) add(g.title, `#${groupId(g.title)}`)
  for (const g of groups) for (const s of g.stages) add(s.title, `#stage-${s.key}`)
  return out
}
