import { createContext, useEffect, useMemo, useState } from 'react'
import { fetchUsLinks } from '../../services/nightly'
import { usLinkRequests, type OddsMarketLike } from './oddsModel'

const NONE: Record<string, string> = {}

/**
 * polymarket.us pages for the bets shown, keyed by each bet's polymarket.com address. Empty until the lookup answers
 * (and for good if it fails), so a link opens the direct bet page meanwhile and then switches to the US page.
 */
export function useUsLinks(markets: OddsMarketLike[]): Record<string, string> {
  const bets = useMemo(() => usLinkRequests(markets), [markets])
  const key = bets.map((b) => `${b.url}|${b.title}|${b.ends ?? ''}`).join('\n')
  const [found, setFound] = useState<{ key: string; links: Record<string, string> }>({ key: '', links: NONE })
  useEffect(() => {
    if (!key) return
    let live = true
    fetchUsLinks(bets)
      .then((links) => live && setFound({ key, links }))
      .catch(() => undefined)
    return () => {
      live = false
    }
    // `bets` is rebuilt whenever `key` changes, so the key alone says when to ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return found.key === key ? found.links : NONE
}

/** The links the page found, for every bet link under it to read (a bet not in it opens its direct polymarket.com page). */
export const UsLinks = createContext<Record<string, string>>(NONE)
