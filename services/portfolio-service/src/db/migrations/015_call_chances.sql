-- Daily volume beside the stored prices, and the measured chance given to each call: how often past calls like it
-- beat SPY. Saved on the night it was given and never changed, so it can be graded against what happened.
ALTER TABLE bars ADD COLUMN volume bigint;

CREATE TABLE call_chances (
  run_date     date NOT NULL,
  ticker       text NOT NULL,
  chance       double precision NOT NULL CHECK (chance BETWEEN 0 AND 1), -- beats SPY over the next 5 sessions
  price_chance double precision NOT NULL CHECK (price_chance BETWEEN 0 AND 1), -- the same from price setups alone; graded, not used
  call_group   text NOT NULL CHECK (call_group IN ('buy_now', 'not_now', 'sell')),
  setup        jsonb NOT NULL,
  past_calls   integer NOT NULL,
  past_wins    integer NOT NULL,
  past_nights  integer NOT NULL,
  live         boolean NOT NULL, -- false: worked out afterwards for an old night, from what was known that night
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_date, ticker)
);
