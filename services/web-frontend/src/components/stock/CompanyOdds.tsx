import { useEffect, useState } from 'react'
import { fetchStockOdds } from '../../services/nightly'
import { browseUrl, fmtOddsPct, fmtPoints, moneyLabels } from '../odds/oddsModel'
import { useUsLinks } from '../odds/useUsLinks'
import { VenueBadge } from '../odds/VenueBadge'
import { card, muted } from '../today/format'

type Market = Awaited<ReturnType<typeof fetchStockOdds>>[number]
const NO_MARKETS: Market[] = []

/** Crowd bets that name this company. Renders nothing when there are none, which is the usual case. */
export function CompanyOdds({ ticker }: { ticker: string }) {
  const [found, setFound] = useState<{ ticker: string; markets: Market[] } | null>(null)
  useEffect(() => {
    let live = true
    fetchStockOdds(ticker).then((markets) => live && setFound({ ticker, markets })).catch(() => live && setFound({ ticker, markets: [] }))
    return () => { live = false }
  }, [ticker])
  const shown = found?.ticker === ticker ? found.markets : NO_MARKETS
  const us = useUsLinks(shown)
  if (found?.ticker !== ticker || found.markets.length === 0) return null
  return (
    <section className="rounded-lg" style={card} aria-label="Polymarket and Kalshi odds about this company">
      <h3 className="font-semibold">What bettors think</h3>
      <p className="text-xs" style={muted}>Bets on Polymarket and Kalshi about this company. Bets, not forecasts; check the money behind each.</p>
      <ul className="pt-2">
        {found.markets.map((m) => (
          <li key={m.url + m.question} className="py-2 text-sm" style={{ borderTop: '1px solid var(--color-border, #e2e8f0)' }}>
            <span className="mr-2 align-middle"><VenueBadge m={m} /></span>
            <a href={browseUrl(m, us)} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">{m.question}</a>
            <span className="ml-2 font-semibold tabular-nums">{fmtOddsPct(m.probability)}</span>
            <span className="ml-2 text-xs" style={muted}>{m.change1w != null ? `week ${fmtPoints(m.change1w)} · ` : ''}traded {moneyLabels(m).traded}{m.thin ? ' · thin' : ''}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
