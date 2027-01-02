-- Normalize per-problem user drafts out of user_state.drafts_json
CREATE TABLE IF NOT EXISTS user_drafts (
  user_sub TEXT NOT NULL,
  draft_key TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_sub, draft_key)
);

CREATE INDEX IF NOT EXISTS idx_user_drafts_user_problem
  ON user_drafts (user_sub, problem_id);
