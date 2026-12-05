-- What each stock page knew on a given night (news, social, short volume, regulators), kept as fetched so an old
-- night can be reopened without today's data in it. One row per night per ticker, replaced if saved again.
CREATE TABLE input_snapshots (
  night date NOT NULL,
  ticker text NOT NULL,
  saved_at timestamptz NOT NULL,
  media jsonb,
  extras jsonb,
  PRIMARY KEY (night, ticker),
  CHECK (media IS NOT NULL OR extras IS NOT NULL)
);