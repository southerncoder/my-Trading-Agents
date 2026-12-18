import { useContext } from 'react'
import { muted } from '../today/format'
import { browseUrl, fmtOddsPct, type OddsMarketLike } from './oddsModel'
import { UsLinks } from './useUsLinks'
import { fmtGap, pairVerdict, type VenuePair } from './venuePairs'
import { VenueBadge } from './VenueBadge'

const line = '1px solid var(--color-border, #e2e8f0)'

/** One bet that is on both venues: each outcome's chance on Polymarket and on Kalshi, and the gap between them. */
export function VenueComparison({ pair }: { pair: VenuePair }) {
  const us = useContext(UsLinks)
  const verdict = pairVerdict(pair)
  const chance = (m: OddsMarketLike, p: number) => (
    <a href={browseUrl(m, us)} target="_blank" rel="noopener noreferrer" title={m.question} className="font-semibold underline underline-offset-2">{fmtOddsPct(p)}</a>
  )
  return (
    <div className="rounded-lg p-4" style={{ border: line }}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">Both venues: {pair.title}</h3>
        {verdict.disagree
          ? <b className="rounded px-2 py-0.5 text-xs" style={{ border: '1px solid currentColor' }}>{verdict.text}</b>
          : <span className="text-xs" style={muted}>{verdict.text}</span>}
      </div>
      <table className="mt-2 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-xs" style={muted}>
            <th scope="col" className="py-1.5 text-left font-normal">Outcome</th>
            <th scope="col" className="py-1.5 text-right font-normal"><VenueBadge m={{ venue: 'polymarket' }} /></th>
            <th scope="col" className="py-1.5 text-right font-normal"><VenueBadge m={{ venue: 'kalshi' }} /></th>
            <th scope="col" className="py-1.5 pl-3 text-right font-normal">Gap</th>
          </tr>
        </thead>
        <tbody>
          {pair.rows.map((r) => (
            <tr key={r.label} style={{ borderTop: line }}>
              <th scope="row" className="py-1.5 text-left font-normal">{r.label}{r.thin && <span className="text-xs" style={muted}> (thin)</span>}</th>
              <td className="text-right">{chance(r.polymarket, r.chance.polymarket)}</td>
              <td className="text-right">{chance(r.kalshi, r.chance.kalshi)}</td>
              <td className="whitespace-nowrap pl-3 text-right" style={muted}>{fmtGap(r.gap)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pair.rulesNote && <p className="pt-2 text-xs leading-5" style={muted}>{pair.rulesNote}</p>}
    </div>
  )
}
