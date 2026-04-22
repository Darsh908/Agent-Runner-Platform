import { dbQuery } from "./db";

export type AgentRunJobStatus = "queued" | "running" | "succeeded" | "failed";

export type AgentRunJob = {
  id: number;
  agentId: number;
  status: AgentRunJobStatus;
  urls: string[];
  allowNetwork: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  output: unknown | null;
  error: string | null;
};

type AgentRunJobRow = {
  id: number;
  agent_id: number;
  status: AgentRunJobStatus;
  urls: unknown;
  allow_network: boolean;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  output: unknown | null;
  error: string | null;
};

export async function ensureJobsTable(): Promise<void> {
  await dbQuery(`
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
  `);
}

function toJob(row: AgentRunJobRow): AgentRunJob {
  const urls = Array.isArray(row.urls) ? (row.urls as unknown[]) : [];
  return {
    id: row.id,
    agentId: row.agent_id,
    status: row.status,
    urls: urls.filter((u): u is string => typeof u === "string"),
    allowNetwork: row.allow_network,
    createdAt: row.created_at.toISOString(),
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    finishedAt: row.finished_at ? row.finished_at.toISOString() : null,
    output: row.output ?? null,
    error: row.error ?? null,
  };
}

export async function enqueueAgentRunJob(input: {
  agentId: number;
  urls: string[];
  allowNetwork?: boolean;
}): Promise<AgentRunJob> {
  await ensureJobsTable();
  const allowNetwork = input.allowNetwork ?? true;
  const { rows } = await dbQuery<AgentRunJobRow>(
    `
      INSERT INTO public.agent_run_jobs (agent_id, status, urls, allow_network)
      VALUES ($1, 'queued', $2::jsonb, $3)
      RETURNING *
    `,
    [input.agentId, JSON.stringify(input.urls), allowNetwork]
  );
  const job = rows[0];
  if (!job) throw new Error("Failed to enqueue job.");
  return toJob(job);
}

export async function getJob(id: number): Promise<AgentRunJob | null> {
  await ensureJobsTable();
  const { rows } = await dbQuery<AgentRunJobRow>(
    "SELECT * FROM public.agent_run_jobs WHERE id = $1",
    [id]
  );
  return rows[0] ? toJob(rows[0]) : null;
}

export async function listLatestJobsByAgent(): Promise<AgentRunJob[]> {
  await ensureJobsTable();
  const { rows } = await dbQuery<AgentRunJobRow>(
    `
      SELECT DISTINCT ON (agent_id) *
      FROM public.agent_run_jobs
      ORDER BY agent_id, id DESC
    `
  );
  return rows.map(toJob);
}
