import { groupId, groupStages, verdictChips, type Verdict } from './analysisStages'

const TONE: Record<Verdict, string> = { bullish: 'var(--tone-good, #0A8F80)', bearish: 'var(--tone-bad, #D4501A)', neutral: 'var(--color-text-secondary, #64748b)' }
const MARK: Record<Verdict, string> = { bullish: '\u25B2', bearish: '\u25BC', neutral: '\u25CF' }

/**
 * One chip per layer of the pipeline showing that layer's own verdict, so disagreement between layers is visible at a glance.
 * A "~" marks a verdict read from the layer's prose (a guess); chips without it came from the layer's own VERDICT line.
 */
export function VerdictStrip({ stored }: { stored: Record<string, unknown> | null | undefined }) {
  const chips = verdictChips(stored)
  if (!chips.length || chips.every((c) => !c.v)) return null
  const groups = groupStages(stored)
  const anchor = (key: string) => {
    const g = groups.find((x) => x.stages.some((s) => s.key === key))
    return g ? `#${groupId(g.title)}` : undefined
  }
  const counts = { bullish: 0, neutral: 0, bearish: 0 }
  for (const c of chips) if (c.v) counts[c.v.verdict] += 1
  const pm = chips.find((c) => c.key === 'pm')?.v
  const dissent = pm ? chips.filter((c) => c.key !== 'pm' && c.v && c.v.verdict !== pm.verdict).length : 0
  return (
    <section id="verdicts" aria-label="Verdict of each layer" className="space-y-2 rounded-2xl p-4" style={{ background: 'var(--color-surface, #fff)', border: '1px solid var(--color-border, #e2e8f0)' }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Where each layer landed</h2>
        <span className="text-sm" style={{ color: 'var(--color-text-secondary, #64748b)' }}>
          {counts.bullish} bullish &middot; {counts.neutral} neutral &middot; {counts.bearish} bearish
          {pm ? <> &middot; {dissent} of the other layers differ from the final call</> : null}
        </span>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Layer verdicts">
        {chips.map((c) => {
          const body = c.v ? (
            <>
              <span aria-hidden="true">{MARK[c.v.verdict]}</span> {c.v.verdict}
              {c.v.confidence !== null ? ` ${c.v.confidence}/10` : ''}
              {c.v.stated ? '' : ' ~'}
            </>
          ) : (
            <>no verdict</>
          )
          const style = { color: c.v ? TONE[c.v.verdict] : 'var(--color-text-muted, #94a3b8)', border: `1px solid ${c.v ? TONE[c.v.verdict] : 'var(--color-border, #e2e8f0)'}`, borderRadius: '9999px', padding: '0.15rem 0.6rem', fontSize: '0.8rem', display: 'inline-flex', gap: '0.35rem', alignItems: 'baseline' }
          const title = c.v ? (c.v.stated ? `${c.title}: stated its own verdict` : `${c.title}: verdict read from its text (a guess)`) : `${c.title}: no verdict could be read`
          const href = anchor(c.key)
          return (
            <li key={c.key}>
              {href ? (
                <a href={href} style={style} title={title}>
                  <strong style={{ color: 'var(--color-text-primary, inherit)', fontWeight: 600 }}>{c.title}</strong> {body}
                </a>
              ) : (
                <span style={style} title={title}>
                  <strong style={{ color: 'var(--color-text-primary, inherit)', fontWeight: 600 }}>{c.title}</strong> {body}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <p className="text-xs" style={{ color: 'var(--color-text-secondary, #64748b)' }}>
        Each layer states its own view of the stock for a multi-month buyer. A ~ means the verdict was read from the layer&apos;s text because it did not state one (older runs).
      </p>
    </section>
  )
}
