-- Optimize default unfiltered GET /api/submissions ordering by created_at DESC
CREATE INDEX IF NOT EXISTS idx_submissions_created_at
  ON submissions (created_at DESC);
