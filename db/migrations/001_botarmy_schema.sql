-- Bot Army Schema: audit_logs, cost_tracking, bot_memories, approval_queue, spending_limits
-- Requires PostgreSQL 14+ with pgvector extension

CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Audit Logs: every agent action
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_action TEXT NOT NULL,
  model TEXT,
  provider TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  cost_usd NUMERIC(12, 8),
  session_key TEXT,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_agent_id ON audit_logs (agent_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON audit_logs (event_type, event_action);

-- 2. Cost Tracking: aggregated spend per agent per model per period
CREATE TABLE IF NOT EXISTS cost_tracking (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id TEXT NOT NULL,
  model TEXT NOT NULL,
  provider TEXT,
  period TEXT NOT NULL, -- YYYY-MM-DD
  cost_usd NUMERIC(12, 8) NOT NULL DEFAULT 0,
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  cache_read_tokens BIGINT DEFAULT 0,
  cache_write_tokens BIGINT DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agent_id, model, period)
);

CREATE INDEX IF NOT EXISTS idx_cost_tracking_agent_period ON cost_tracking (agent_id, period);

-- 3. Bot Memories: structured knowledge with pgvector embeddings
CREATE TABLE IF NOT EXISTS bot_memories (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id TEXT NOT NULL,
  session_key TEXT,
  content TEXT NOT NULL,
  metadata JSONB,
  embedding vector(1536), -- OpenAI-compatible embedding dimension
  source TEXT DEFAULT 'agent', -- 'agent', 'user', 'system', 'cron'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_memories_agent_id ON bot_memories (agent_id);
CREATE INDEX IF NOT EXISTS idx_bot_memories_embedding ON bot_memories
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- 4. Approval Queue: human-in-the-loop pending actions
CREATE TABLE IF NOT EXISTS approval_queue (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id TEXT NOT NULL,
  action_type TEXT NOT NULL, -- 'email_send', 'git_push', 'deploy', etc.
  description TEXT NOT NULL,
  payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected', 'expired'
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT, -- user who approved/rejected
  session_key TEXT,
  telegram_message_id BIGINT, -- for inline button tracking
  expires_at TIMESTAMPTZ DEFAULT (now() + INTERVAL '1 hour')
);

CREATE INDEX IF NOT EXISTS idx_approval_queue_status ON approval_queue (status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_approval_queue_agent_id ON approval_queue (agent_id);

-- 5. Spending Limits: per-agent daily/weekly/monthly caps
CREATE TABLE IF NOT EXISTS spending_limits (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id TEXT NOT NULL UNIQUE,
  daily_limit_usd NUMERIC(10, 2) NOT NULL DEFAULT 5.00,
  weekly_limit_usd NUMERIC(10, 2) NOT NULL DEFAULT 20.00,
  monthly_limit_usd NUMERIC(10, 2) NOT NULL DEFAULT 50.00,
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80, -- alert at 80% of limit
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Insert default spending limits for each bot
INSERT INTO spending_limits (agent_id, daily_limit_usd, weekly_limit_usd, monthly_limit_usd)
VALUES
  ('youtube-research', 0.10, 0.50, 1.00),
  ('email-manager', 1.00, 5.00, 15.00),
  ('content-creator', 5.00, 20.00, 50.00),
  ('competitor-analyst', 0.10, 0.50, 1.00)
ON CONFLICT (agent_id) DO NOTHING;

-- Helper function: vector similarity search for bot memories
CREATE OR REPLACE FUNCTION match_bot_memories(
  query_embedding vector(1536),
  match_threshold FLOAT DEFAULT 0.7,
  match_count INT DEFAULT 10,
  filter_agent_id TEXT DEFAULT NULL
)
RETURNS TABLE (
  id BIGINT,
  agent_id TEXT,
  content TEXT,
  metadata JSONB,
  similarity FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    bm.id,
    bm.agent_id,
    bm.content,
    bm.metadata,
    1 - (bm.embedding <=> query_embedding) AS similarity
  FROM bot_memories bm
  WHERE
    (filter_agent_id IS NULL OR bm.agent_id = filter_agent_id)
    AND 1 - (bm.embedding <=> query_embedding) > match_threshold
  ORDER BY bm.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;
