-- The Professor's slide specs (JSON the web app draws), beside the review.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS educational_infographics jsonb;
