import { z } from 'zod'

export const oddsMarketSchema = z.object({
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
  // Polymarket ids: the market, and the token of the side shown (for price history and the order book).
  id: z.string().nullish(),
  token: z.string().nullish(),
})
