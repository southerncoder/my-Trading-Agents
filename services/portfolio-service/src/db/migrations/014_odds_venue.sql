-- Odds now come from two venues: Polymarket and Kalshi (public market data, no key). Rows saved before this are
-- Polymarket's. Kalshi ids and tokens carry a 'kalshi:' prefix, so odds_prices and odds_outcomes need no venue of their own.
ALTER TABLE odds_markets ADD COLUMN venue text NOT NULL DEFAULT 'polymarket';
ALTER TABLE odds_markets ADD CONSTRAINT odds_markets_venue CHECK (venue IN ('polymarket', 'kalshi'));
