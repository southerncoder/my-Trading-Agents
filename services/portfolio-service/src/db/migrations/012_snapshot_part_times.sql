-- Each part of a night's saved copy keeps its own capture time, so a retry that refreshes one part
-- neither deletes the other nor relabels it with a newer time. Older rows read as saved_at.
ALTER TABLE input_snapshots ADD COLUMN media_saved_at timestamptz, ADD COLUMN extras_saved_at timestamptz;
