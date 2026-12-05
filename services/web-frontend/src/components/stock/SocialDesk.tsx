import { useMemo, useState } from 'react'
import type { StockMedia } from '../../services/nightly'
import { GlossedText } from '../learn/Learn'
import { createGlosser } from '../learn/glossLinks'
import { useViewMode } from '../learn/viewModeContext'
import { redditSearches, socialSearches } from './research'
import { scale, useWidth } from './charts'
import { useCursorTip } from '../viz/cursorTip'
import { CursorTip } from '../viz/tipBox'
import { splitDocs } from './socialDocs'
import { newestLabel } from './freshness'

/** A small "newest item 2 days ago" tag for a block heading, counted from when the page was gathered. */
function Stamp({ dates, at }: { dates: Array<string | null | undefined>; at?: string }) {
  if (!at) return null // counted from when the page was gathered, never from the reader's clock
  const label = newestLabel(dates, at)
  return label ? <span className="font-normal normal-case tracking-normal"> {'\u00B7'} {label}</span> : null
}

const fmtDay = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const STANCE: Record<string, { mark: string; word: string }> = {
  POSITIVE: { mark: '▲', word: 'upbeat' },
  NEGATIVE: { mark: '▼', word: 'downbeat' },
  NEUTRAL: { mark: '●', word: 'neutral' },
}

/** Plain sentences from the social analyst's markdown, for the lead column. */
function lead(text: string | undefined, max = 4): string[] {
  if (!text) return []
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*+>]|\d+\.|#+)\s*/, '').replace(/\*\*|__|`|\[[a-z_ ]+\]/gi, '').trim())
    .filter((l) => l.length > 40 && !/^\|/.test(l))
    .flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z])/))
    .filter((s) => s.length > 30)
    .slice(0, max)
}

/** SentiSense daily score, −100 (all bearish) to +100 (all bullish), as columns either side of zero. */
function MoodChart({ days }: { days: { date: string; score: number; bull: number; bear: number }[] }) {
  const [box, W] = useWidth<HTMLDivElement>(260, 640, 420)
  const tip = useCursorTip<number>()
  const hover = tip.state?.data ?? null
  if (!days.length) return null
  const H = 150
  const pad = { t: 14, b: 22, l: 30, r: 6 }
  const max = Math.max(25, ...days.map((d) => Math.abs(d.score)))
  const y = scale(-max, max, H - pad.b, pad.t)
  const band = (W - pad.l - pad.r) / days.length
  const bw = Math.min(24, band - 6)
  const h = hover === null ? null : days[hover]
  return (
    <div ref={box} className="relative" data-tip-root>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Daily social mood over ${days.length} days, latest ${days[days.length - 1].score.toFixed(0)}`}>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--paper-ink)" strokeOpacity="0.5" />
        <text x={pad.l - 4} y={y(max) + 4} fontSize="11" textAnchor="end" fill="var(--paper-muted)">+{Math.round(max)}</text>
        <text x={pad.l - 4} y={y(0) + 4} fontSize="11" textAnchor="end" fill="var(--paper-muted)">0</text>
        <text x={pad.l - 4} y={y(-max) + 4} fontSize="11" textAnchor="end" fill="var(--paper-muted)">−{Math.round(max)}</text>
        {days.map((d, i) => {
          const cx = pad.l + band * i + band / 2
          const top = Math.min(y(d.score), y(0))
          const hh = Math.max(2, Math.abs(y(d.score) - y(0)))
          const pos = d.score >= 0
          return (
            <g key={d.date} onPointerEnter={tip.show(i)} onPointerMove={tip.show(i)} onPointerLeave={tip.hide} tabIndex={0} onFocus={tip.show(i)} onBlur={tip.hide} aria-label={`${d.date}: mood ${d.score.toFixed(0)}, ${d.bull} bullish and ${d.bear} bearish mentions`}>
              <rect x={cx - band / 2} y={pad.t} width={band} height={H - pad.t - pad.b} fill="transparent" />
              <rect x={cx - bw / 2} y={top} width={bw} height={hh} rx="3" fill={pos ? 'var(--viz-1, #2a78d6)' : '#e34948'} opacity={hover === null || hover === i ? 1 : 0.55} />
              <text x={cx} y={H - 6} fontSize="11" textAnchor="middle" fill="var(--paper-muted)">{d.date.slice(5)}</text>
            </g>
          )
        })}
        <text x={pad.l + band * (days.length - 0.5)} y={days[days.length - 1].score >= 0 ? y(days[days.length - 1].score) - 4 : y(0) - 4} fontSize="12" fontWeight="700" textAnchor="middle" fill="var(--paper-ink)">
          {days[days.length - 1].score > 0 ? '+' : ''}
          {days[days.length - 1].score.toFixed(0)}
        </text>
      </svg>
      {h && (
        <CursorTip tip={tip.state} className="np-sans rounded px-2 py-1 text-xs shadow" style={{ background: 'var(--paper)', border: '1px solid var(--paper-rule)' }}>
          {() => (
            <>
          <strong>{h.date}</strong> · mood {h.score > 0 ? '+' : ''}{h.score.toFixed(0)} · {h.bull} bullish / {h.bear} bearish mentions
            </>
          )}
        </CursorTip>
      )}
    </div>
  )
}

/** Share of each day's trading sold short, as columns. Trade volume, not shares owed, so only the trend means much. */
function ShortVolumeChart({ days }: { days: { date: string; pct: number; short: number; total: number }[] }) {
  const [box, W] = useWidth<HTMLDivElement>(260, 640, 420)
  const tip = useCursorTip<number>()
  const hover = tip.state?.data ?? null
  if (!days.length) return null
  const H = 130
  const pad = { t: 14, b: 22, l: 30, r: 6 }
  const max = Math.max(60, ...days.map((d) => d.pct))
  const y = scale(0, max, H - pad.b, pad.t)
  const band = (W - pad.l - pad.r) / days.length
  const bw = Math.max(3, Math.min(20, band - 3))
  const avg = days.reduce((s, d) => s + d.pct, 0) / days.length
  const h = hover === null ? null : days[hover]
  const last = days[days.length - 1]
  return (
    <div ref={box} className="relative" data-tip-root>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Share of volume sold short over ${days.length} trading days, latest ${last.pct.toFixed(0)} percent, average ${avg.toFixed(0)} percent`}>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--paper-ink)" strokeOpacity="0.5" />
        <text x={pad.l - 4} y={y(max) + 4} fontSize="11" textAnchor="end" fill="var(--paper-muted)">{Math.round(max)}%</text>
        <text x={pad.l - 4} y={y(0) + 4} fontSize="11" textAnchor="end" fill="var(--paper-muted)">0</text>
        <line x1={pad.l} x2={W - pad.r} y1={y(avg)} y2={y(avg)} stroke="var(--paper-ink)" strokeOpacity="0.5" strokeDasharray="4 3" />
        {days.map((d, i) => {
          const cx = pad.l + band * i + band / 2
          return (
            <g key={d.date} onPointerEnter={tip.show(i)} onPointerMove={tip.show(i)} onPointerLeave={tip.hide} tabIndex={0} onFocus={tip.show(i)} onBlur={tip.hide} aria-label={`${d.date}: ${d.pct.toFixed(1)} percent of volume sold short`}>
              <rect x={cx - band / 2} y={pad.t} width={band} height={H - pad.t - pad.b} fill="transparent" />
              <rect x={cx - bw / 2} y={y(d.pct)} width={bw} height={Math.max(2, y(0) - y(d.pct))} rx="2" fill="var(--viz-1, #2a78d6)" opacity={hover === null || hover === i ? 1 : 0.55} />
              {(i === 0 || i === days.length - 1) && <text x={cx} y={H - 6} fontSize="11" textAnchor={i === 0 ? 'start' : 'end'} fill="var(--paper-muted)">{d.date.slice(5)}</text>}
            </g>
          )
        })}
      </svg>
      {h && (
        <CursorTip tip={tip.state} className="np-sans rounded px-2 py-1 text-xs shadow" style={{ background: 'var(--paper)', border: '1px solid var(--paper-rule)' }}>
          {() => (
            <>
          <strong>{h.date}</strong> &middot; {h.pct.toFixed(1)}% of {Math.round(h.total / 1e6).toLocaleString('en-US')}M shares traded
            </>
          )}
        </CursorTip>
      )}
    </div>
  )
}

/**
 * The stock's social desk, laid out like a newspaper page: the mood chart, the social analyst's read, the top
 * stories with links, everything SentiSense counted, and where to join the conversation.
 */
export function SocialDesk({ media, loading, ticker, company, social, date }: { media?: StockMedia; loading: boolean; ticker: string; company: string; social?: string; date: string }) {
  const [more, setMore] = useState(false)
  const articles = media?.articles ?? []
  const docs = media?.social?.docs ?? []
  const { readable: readableDocs, unreadable: unreadableDocs } = splitDocs(docs)
  const stories = media?.social?.stories ?? []
  const traders = media?.traders ?? null
  const shorts = media?.shortVolume ?? []
  const shortAvg = shorts.length ? shorts.reduce((s, d) => s + d.pct, 0) / shorts.length : 0
  const tagged = traders ? traders.bullish + traders.bearish : 0
  const days = media?.social?.days ?? []
  const latest = days[days.length - 1]
  const leadText = lead(social)
  const mode = useViewMode().mode
  const gloss = useMemo(() => (mode === 'learning' ? createGlosser() : undefined), [mode])
  const [top, ...rest] = articles
  const shownRest = more ? rest : rest.slice(0, 6)
  const dateline = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

  return (
    <section aria-labelledby="desk-heading" className="newsprint rounded-2xl p-5 shadow-sm md:p-8" style={{ border: '1px solid var(--paper-rule)' }}>
      <header className="np-rule border-b-4 border-double pb-3 text-center">
        <div className="np-sans np-muted text-xs uppercase tracking-[0.3em]">The {ticker} Social Desk</div>
        <h2 id="desk-heading" className="mt-1 text-4xl font-bold tracking-tight md:text-5xl" style={{ fontFamily: 'Georgia, serif' }}>
          Word on the Street
        </h2>
        <div className="np-sans np-muted np-rule mt-2 flex flex-wrap justify-center gap-x-4 border-t pt-2 text-xs uppercase tracking-wider">
          <span>{dateline}</span>
          <span>{company}</span>
          {latest && <span>Mood {latest.score > 0 ? '+' : ''}{latest.score.toFixed(0)} · {latest.bull} bulls / {latest.bear} bears</span>}
          <span>{articles.length + docs.length} links</span>
        </div>
      </header>

      {loading && !media && <p className="np-muted py-8 text-center italic">The presses are running: gathering news and social posts…</p>}

      {media && (
        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            {top && (
              <article className="np-rule border-b pb-4">
                <a href={top.url} target="_blank" rel="noopener noreferrer" className="block text-2xl font-bold leading-tight md:text-3xl" style={{ textDecoration: 'none' }}>
                  {top.title}
                </a>
                <div className="np-sans np-muted mt-1 text-xs uppercase tracking-wide">{top.source}{top.published ? ` · ${fmtDay(top.published)}` : ''}</div>
                {top.description && <p className="mt-2 text-lg leading-relaxed first-letter:float-left first-letter:mr-2 first-letter:text-5xl first-letter:font-bold first-letter:leading-none"><GlossedText text={top.description} gloss={gloss} /></p>}
              </article>
            )}

            {leadText.length > 0 && (
              <div className="np-rule border-b pb-4">
                <div className="np-sans np-muted text-xs font-semibold uppercase tracking-widest">From the social analyst · night of {date}</div>
                <p className="mt-2 text-base italic leading-relaxed"><GlossedText text={leadText.join(' ')} gloss={gloss} /></p>
              </div>
            )}

            {(traders || media?.tradersError) && (
              <div className="np-rule border-b pb-4">
                <div className="np-sans np-muted text-xs font-semibold uppercase tracking-widest">From the traders {'\u00B7'} StockTwits<Stamp dates={traders?.posts.map((p) => p.published) ?? []} at={media?.fetchedAt} /></div>
                {traders ? (
                  <>
                    {tagged > 0 && (
                      <div className="mt-2">
                        <div className="flex h-3 overflow-hidden rounded-full" role="img" aria-label={`${traders.bullish} bullish and ${traders.bearish} bearish of the last ${traders.posts.length} posts`} style={{ gap: 2 }}>
                          <div style={{ width: `${(traders.bullish / tagged) * 100}%`, background: 'var(--viz-1, #2a78d6)' }} />
                          <div style={{ width: `${(traders.bearish / tagged) * 100}%`, background: '#e34948' }} />
                        </div>
                        <div className="np-sans np-muted mt-1 flex justify-between text-xs">
                          <span>{traders.bullish} bullish</span>
                          <span>{traders.untagged} untagged</span>
                          <span>{traders.bearish} bearish</span>
                        </div>
                      </div>
                    )}
                    <ul className="mt-3 space-y-3">
                      {traders.posts.slice(0, 8).map((p) => (
                        <li key={p.id} className="text-base leading-snug">
                          {p.stance && <span className="np-sans mr-2 text-xs font-bold uppercase" style={{ color: p.stance === 'Bullish' ? 'var(--viz-1, #2a78d6)' : '#e34948' }}>{p.stance}</span>}
                          <GlossedText text={p.body} gloss={gloss} />
                          <div className="np-sans np-muted text-xs">
                            <a href={p.url} target="_blank" rel="noopener noreferrer">@{p.user}{p.published ? ` · ${fmtDay(p.published)}` : ''}</a>
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className="np-sans np-muted mt-2 text-xs">
                      The latest {traders.posts.length} public posts{traders.watchers ? `; ${traders.watchers.toLocaleString('en-US')} people follow ${ticker} on StockTwits` : ''}. The bar counts only posts where the author tagged bullish or bearish; most posts carry no tag. These are individuals&rsquo; opinions, not research.
                    </p>
                  </>
                ) : (
                  <p className="np-muted mt-2 italic">{media?.tradersError}</p>
                )}
              </div>
            )}

            {rest.length > 0 && (
              <div>
                <div className="np-sans np-muted mb-2 text-xs font-semibold uppercase tracking-widest">More stories</div>
                <div className="gap-6 md:columns-2 [column-rule:1px_solid_var(--paper-rule)]">
                  {shownRest.map((a) => (
                    <article key={a.url} className="np-rule mb-4 break-inside-avoid border-b pb-3">
                      <a href={a.url} target="_blank" rel="noopener noreferrer" className="text-lg font-semibold leading-snug" style={{ textDecoration: 'none' }}>{a.title}</a>
                      <div className="np-sans np-muted mt-0.5 text-xs uppercase tracking-wide">{a.source}{a.published ? ` · ${fmtDay(a.published)}` : ''}</div>
                      {a.description && <p className="mt-1 text-sm leading-relaxed"><GlossedText text={a.description.slice(0, 180)} gloss={gloss} />{a.description.length > 180 ? '…' : ''}</p>}
                    </article>
                  ))}
                </div>
                {rest.length > 6 && (
                  <button type="button" className="np-sans text-sm underline" onClick={() => setMore(!more)}>{more ? 'Fewer stories' : `All ${rest.length} stories`}</button>
                )}
              </div>
            )}
            {articles.length === 0 && <p className="np-muted italic">{media.articlesError ?? 'No news articles came back for this stock.'}</p>}
          </div>

          <aside className="np-rule space-y-5 lg:border-l lg:pl-6">
            <div>
              <div className="np-sans np-muted text-xs font-semibold uppercase tracking-widest">The mood, day by day<Stamp dates={days.map((d) => d.date)} at={media?.fetchedAt} /></div>
              {days.length ? <MoodChart days={days} /> : <p className="np-muted italic">{media.socialError ?? 'No mood readings.'}</p>}
              <p className="np-sans np-muted text-xs">SentiSense score: bullish minus bearish mentions, −100 to +100.{media.social?.avg7d != null ? ` 7-day average ${media.social.avg7d.toFixed(1)}.` : ''}</p>
            </div>

            {shorts.length > 0 && (
              <div>
                <div className="np-sans np-muted text-xs font-semibold uppercase tracking-widest">Short selling, day by day<Stamp dates={shorts.map((d) => d.date)} at={media?.fetchedAt} /></div>
                <ShortVolumeChart days={shorts} />
                <p className="np-sans np-muted text-xs">
                  Latest {shorts[shorts.length - 1].pct.toFixed(0)}% of shares traded were sold short; the {shorts.length}-day average is {shortAvg.toFixed(0)}% (dashed). This counts trades, including market makers hedging, so it is not shares currently owed (short interest). Compare it with {ticker}&rsquo;s own usual level, not with zero. Source: FINRA daily short sale volume.
                </p>
              </div>
            )}

            {stories.length > 0 && (
              <div>
                <div className="np-sans np-muted np-rule mb-1 border-b pb-1 text-xs font-semibold uppercase tracking-widest">SentiSense stories<Stamp dates={stories.map((s) => s.published)} at={media?.fetchedAt} /></div>
                <ul className="space-y-2">
                  {stories.slice(0, 6).map((s) => (
                    <li key={s.url} className="text-sm leading-snug">
                      <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a>
                      {s.published && <span className="np-sans np-muted text-xs"> · {fmtDay(s.published)}</span>}
                    </li>
                  ))}
                </ul>
                <p className="np-sans np-muted mt-1 text-xs">Titles are written by SentiSense&rsquo;s AI over groups of articles, not by the publishers.</p>
              </div>
            )}

            {docs.length > 0 && (
              <div>
                <div className="np-sans np-muted np-rule mb-1 border-b pb-1 text-xs font-semibold uppercase tracking-widest">Around the web ({docs.length})</div>
                <ul className="space-y-2">
                  {readableDocs.map((x) => {
                    const st = STANCE[x.stance ?? ''] ?? STANCE.NEUTRAL
                    return (
                      <li key={x.url} className="text-sm leading-snug">
                        <span aria-label={st.word} title={`Read as ${st.word} for ${ticker}`} className="mr-1">{st.mark}</span>
                        <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a>
                        <span className="np-sans np-muted text-xs"> · {x.domain}{x.published ? ` · ${fmtDay(x.published)}` : ''}</span>
                      </li>
                    )
                  })}
                </ul>
                {unreadableDocs.length > 0 && (
                  <details className="np-sans np-muted mt-2 text-xs">
                    <summary className="cursor-pointer">+ {unreadableDocs.length} more posts SentiSense counted, with no readable text</summary>
                    <ul className="mt-1 space-y-1">
                      {unreadableDocs.map((x) => (
                        <li key={x.url}>
                          <a href={x.url} target="_blank" rel="noopener noreferrer">{x.domain}{x.published ? `, ${fmtDay(x.published)}` : ''}</a>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <p className="np-sans np-muted mt-1 text-xs">▲ upbeat ▼ downbeat ● neutral for {ticker}, as SentiSense read it. SentiSense sends no headlines, so each title is read from the link address; links with no readable address (Google News, posts, videos) get a plain label and still open the original.</p>
              </div>
            )}

            <div>
              <div className="np-sans np-muted np-rule mb-2 border-b pb-1 text-xs font-semibold uppercase tracking-widest">On Reddit (newest first, past month)</div>
              <ul className="space-y-1 text-sm">
                {redditSearches(ticker, company).map((l, i) => (
                  <li key={l.label}>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className={i === 0 ? 'font-bold' : undefined}>{l.label}</a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="np-sans np-muted np-rule mb-2 border-b pb-1 text-xs font-semibold uppercase tracking-widest">Join the conversation</div>
              <div className="np-sans flex flex-wrap gap-2">
                {socialSearches(ticker, company).map((l) => (
                  <a key={l.label} href={l.url} target="_blank" rel="noopener noreferrer" className="rounded-full px-3 py-1 text-sm" style={{ border: '1px solid var(--paper-rule)', textDecoration: 'none' }}>
                    {l.label} ↗
                  </a>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}
      <p className="np-sans np-muted np-rule mt-5 border-t pt-2 text-xs">
        Stories from the news aggregator (Brave, Google News, NewsAPI, Tavily), SentiSense and StockTwits, gathered {media ? new Date(media.fetchedAt).toLocaleString() : 'now'}; refreshed every few hours. Links open the original sites.
      </p>
    </section>
  )
}
