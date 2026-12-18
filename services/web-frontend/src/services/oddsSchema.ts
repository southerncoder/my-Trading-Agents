import { z } from 'zod'

export const oddsMarketSchema = z.object({
  // The exchange: absent on nights saved before Kalshi was added, which were all Polymarket.
  venue: z.enum(['polymarket', 'kalshi']).nullish(),
  question: z.string(),
  leading: z.string(),
  probability: z.number(),
  change1d: z.number().nullable(),
  change1w: z.number().nullable(),
  volume: z.number(),
  volume24h: z.number().nullable(),
  liquidity: z.number(),
  ends: z.string().nullable(),
  url: z.string(),
  thin: z.boolean(),
  // Event grouping and extra figures; absent on nights saved before they were captured.
  eventTitle: z.string().nullish(),
  eventVolume: z.number().nullish(),
  openInterest: z.number().nullish(),
  contested: z.number().nullish(),
  exclusive: z.boolean().nullish(),
  label: z.string().nullish(),
  change1m: z.number().nullish(),
  spread: z.number().nullish(),
  source: z.string().nullish(),
  // The market's id and the token of the side shown (for price history and the order book): digits on Polymarket, kalshi:… on Kalshi.
  id: z.string().nullish(),
  token: z.string().nullish(),
})

export const oddsSchema = z.object({
  fetchedAt: z.string(),
  snapshotAt: z.string().nullish(),
  // warnings: one venue failed for the topic and only the other's bets are shown (live odds only; not saved with a night).
  topics: z.array(z.object({ id: z.string(), title: z.string(), blurb: z.string(), markets: z.array(oddsMarketSchema), error: z.string().nullish(), warnings: z.array(z.string()).nullish() })),
})
export type Odds = z.infer<typeof oddsSchema>
