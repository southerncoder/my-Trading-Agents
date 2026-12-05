-- Polymarket crowd odds as they stood each night. One row per market per night, replaced if the night is saved again.
-- Source: Polymarket public API, kept for the owner's own reading (no republishing); only the fields the Odds page shows.
CREATE TABLE odds_nights (
  night date PRIMARY KEY,
  fetched_at timestamptz NOT NULL,
  topics jsonb NOT NULL -- ordered [{id,title,blurb,error?}], so topics with no markets keep their place
);

CREATE TABLE odds_markets (
  night date NOT NULL REFERENCES odds_nights (night) ON DELETE CASCADE,
  topic text NOT NULL,
  rank integer NOT NULL, -- position within the topic, busiest first
  question text NOT NULL,
  leading_side text NOT NULL,
  probability double precision NOT NULL,
  change_1d double precision,
  change_1w double precision,
  volume double precision NOT NULL,
  volume_24h double precision,
  liquidity double precision NOT NULL,
  ends date,
  url text NOT NULL,
  thin boolean NOT NULL,
  PRIMARY KEY (night, topic, url, question)
);

CREATE INDEX odds_markets_history ON odds_markets (url, question, night);