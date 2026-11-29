-- Random control portfolio, and "Surprise me" analyses of a randomly drawn stock.
ALTER TABLE portfolios DROP CONSTRAINT IF EXISTS portfolios_kind_check;
ALTER TABLE portfolios ADD CONSTRAINT portfolios_kind_check CHECK (kind IN ('owner', 'shadow', 'baseline', 'random'));

ALTER TABLE candidates DROP CONSTRAINT IF EXISTS candidates_source_check;
ALTER TABLE candidates ADD CONSTRAINT candidates_source_check CHECK (source IN ('watchlist', 'screen', 'news', 'on_demand', 'reanalysis', 'random_draw'));

ALTER TABLE analysis_requests DROP CONSTRAINT IF EXISTS analysis_requests_reason_check;
ALTER TABLE analysis_requests ADD CONSTRAINT analysis_requests_reason_check CHECK (reason IN ('on_demand', 'stop_hit', 'target_hit', 'big_move', 'stale', 'random_draw'));
