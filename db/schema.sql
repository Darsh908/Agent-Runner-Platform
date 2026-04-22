-- Core tables for the Web IDE Agent Runner POC.
-- Run this against your target database (the one referenced by DATABASE_URL).

CREATE TABLE IF NOT EXISTS public.agents (
  id BIGSERIAL PRIMARY KEY,
  agent_name TEXT NOT NULL,
  schema_name TEXT NOT NULL UNIQUE,
  entry_file TEXT NOT NULL DEFAULT 'agent.js',
  default_url TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agent_run_jobs (
  id BIGSERIAL PRIMARY KEY,
  agent_id BIGINT NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
  urls JSONB NOT NULL,
  allow_network BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ NULL,
  finished_at TIMESTAMPTZ NULL,
  output JSONB NULL,
  error TEXT NULL
);

CREATE INDEX IF NOT EXISTS agent_run_jobs_agent_id_idx ON public.agent_run_jobs (agent_id);
CREATE INDEX IF NOT EXISTS agent_run_jobs_status_id_idx ON public.agent_run_jobs (status, id);
