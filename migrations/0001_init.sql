-- Cloudflare D1 schema for fifo (CODEBASE)
CREATE TABLE IF NOT EXISTS users (
  sub TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  picture TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_state (
  user_sub TEXT PRIMARY KEY,
  drafts_json TEXT NOT NULL DEFAULT '{}',
  languages_json TEXT NOT NULL DEFAULT '{}',
  custom_templates_json TEXT NOT NULL DEFAULT '{}',
  registered_contests_json TEXT NOT NULL DEFAULT '[]',
  active_contest_json TEXT,
  preferences_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  user_handle TEXT NOT NULL,
  language TEXT NOT NULL,
  verdict TEXT NOT NULL,
  time_ms INTEGER NOT NULL,
  memory_mb REAL NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  test_count INTEGER NOT NULL,
  failed_test INTEGER,
  compiler TEXT NOT NULL,
  mine INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_submissions_user_created
  ON submissions (user_sub, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_submissions_problem_created
  ON submissions (problem_id, created_at DESC);
