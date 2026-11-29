-- The full text of every pipeline stage (analysts, debate, trader, risk voices, PM) for a call, keyed by stage.
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS full_analysis jsonb;
