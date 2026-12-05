-- Extra Polymarket fields the Odds page uses: the event a market belongs to, whether its outcomes are mutually exclusive
-- (so they can be stacked), and a few more trading figures. All nullable so nights saved before this still read.
ALTER TABLE odds_markets
  ADD COLUMN event_title text,
  ADD COLUMN event_volume double precision,
  ADD COLUMN open_interest double precision,
  ADD COLUMN contested double precision,
  ADD COLUMN exclusive boolean NOT NULL DEFAULT false,
  ADD COLUMN label text,
  ADD COLUMN change_1m double precision,
  ADD COLUMN spread double precision,
  ADD COLUMN source text;
