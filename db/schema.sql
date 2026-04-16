-- Core tables for the Web IDE Agent Runner POC.
-- Run this against your target database (the one referenced by DATABASE_URL).

CREATE TABLE IF NOT EXISTS public.agents (
  id BIGSERIAL PRIMARY KEY,
  agent_name TEXT NOT NULL,
  schema_name TEXT NOT NULL UNIQUE,
  entry_file TEXT NOT NULL DEFAULT 'agent.js',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

