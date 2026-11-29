-- At most one random "Surprise me" analysis may be queued or running at a time. The route checks first, but two
-- clicks at the same moment both pass that check; the index makes the database the tie-breaker.
UPDATE analysis_requests SET status = 'failed', finished_at = now(), error = 'duplicate random draw'
WHERE reason = 'random_draw' AND status IN ('queued', 'running')
  AND id NOT IN (SELECT min(id) FROM analysis_requests WHERE reason = 'random_draw' AND status IN ('queued', 'running'));

CREATE UNIQUE INDEX IF NOT EXISTS analysis_requests_one_random_live ON analysis_requests (reason)
  WHERE reason = 'random_draw' AND status IN ('queued', 'running');
