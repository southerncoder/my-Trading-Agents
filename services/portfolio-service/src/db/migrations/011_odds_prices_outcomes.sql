-- More from the Polymarket public API: each market's id and token (to look it up again), a daily price per token
-- (so trend lines start with a month of history), and how settled markets turned out (to grade the crowd).
ALTER TABLE odds_markets
  ADD COLUMN market_id text,
  ADD COLUMN token text;
CREATE INDEX odds_markets_market ON odds_markets (market_id) WHERE market_id IS NOT NULL;

CREATE TABLE odds_prices (
  token text NOT NULL,
  day date NOT NULL,
  probability double precision NOT NULL,
  PRIMARY KEY (token, day)
);

CREATE TABLE odds_outcomes (
  market_id text PRIMARY KEY,
  won boolean NOT NULL, -- did the side the crowd led with win
  recorded_at timestamptz NOT NULL DEFAULT now()
);
