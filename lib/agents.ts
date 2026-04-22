import { dbQuery } from "./db";
import { assertSafeIdentifier, quoteIdent } from "./sql";

export type Agent = {
  id: number;
  agentName: string;
  schemaName: string;
  entryFile: string;
  defaultUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

type AgentRow = {
  id: number;
  agent_name: string;
  schema_name: string;
  entry_file: string;
  default_url: string | null;
  created_at: Date;
  updated_at: Date;
};

export async function ensureCoreTables(): Promise<void> {
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS public.agents (
      id BIGSERIAL PRIMARY KEY,
      agent_name TEXT NOT NULL,
      schema_name TEXT NOT NULL UNIQUE,
      entry_file TEXT NOT NULL DEFAULT 'agent.js',
      default_url TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await dbQuery(`ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS default_url TEXT NULL;`);
}

function toAgent(row: AgentRow): Agent {
  return {
    id: row.id,
    agentName: row.agent_name,
    schemaName: row.schema_name,
    entryFile: row.entry_file,
    defaultUrl: row.default_url,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listAgents(): Promise<Agent[]> {
  await ensureCoreTables();
  const { rows } = await dbQuery<AgentRow>(
    "SELECT * FROM public.agents ORDER BY id DESC"
  );
  return rows.map(toAgent);
}

export async function getAgent(id: number): Promise<Agent | null> {
  await ensureCoreTables();
  const { rows } = await dbQuery<AgentRow>(
    "SELECT * FROM public.agents WHERE id = $1",
    [id]
  );
  return rows[0] ? toAgent(rows[0]) : null;
}

export async function createAgent(input: {
  agentName: string;
  schemaName: string;
  entryFile?: string;
  defaultUrl?: string | null;
}): Promise<Agent> {
  await ensureCoreTables();
  assertSafeIdentifier("schema name", input.schemaName);

  const entryFile = input.entryFile ?? "agent.js";
  const { rows } = await dbQuery<AgentRow>(
    `
      INSERT INTO public.agents (agent_name, schema_name, entry_file, default_url)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `,
    [input.agentName, input.schemaName, entryFile, input.defaultUrl ?? null]
  );
  const agent = rows[0];
  if (!agent) throw new Error("Failed to create agent.");
  return toAgent(agent);
}

export async function updateAgent(input: {
  id: number;
  agentName: string;
}): Promise<Agent> {
  await ensureCoreTables();
  const { rows } = await dbQuery<AgentRow>(
    `
      UPDATE public.agents
      SET agent_name = $2, updated_at = now()
      WHERE id = $1
      RETURNING *
    `,
    [input.id, input.agentName]
  );
  const agent = rows[0];
  if (!agent) throw new Error("Agent not found.");
  return toAgent(agent);
}

export async function setAgentDefaultUrl(input: {
  id: number;
  defaultUrl: string | null;
}): Promise<Agent> {
  await ensureCoreTables();
  const { rows } = await dbQuery<AgentRow>(
    `
      UPDATE public.agents
      SET default_url = $2, updated_at = now()
      WHERE id = $1
      RETURNING *
    `,
    [input.id, input.defaultUrl]
  );
  const agent = rows[0];
  if (!agent) throw new Error("Agent not found.");
  return toAgent(agent);
}

export async function ensureAgentSchema(schemaName: string): Promise<void> {
  assertSafeIdentifier("schema name", schemaName);
  await dbQuery(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(schemaName)};`);
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS ${quoteIdent(schemaName)}.${quoteIdent("data")} (
      id BIGSERIAL PRIMARY KEY,
      url TEXT NOT NULL,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

export async function insertAgentData(
  schemaName: string,
  entries: Array<{ url: string; data: unknown }>
): Promise<number> {
  assertSafeIdentifier("schema name", schemaName);
  if (entries.length === 0) return 0;

  const params: unknown[] = [];
  const valuesSql = entries
    .map((entry, index) => {
      const urlParam = index * 2 + 1;
      const dataParam = index * 2 + 2;
      params.push(entry.url, JSON.stringify(entry.data));
      return `($${urlParam}, $${dataParam}::jsonb)`;
    })
    .join(", ");

  await dbQuery(
    `INSERT INTO ${quoteIdent(schemaName)}.${quoteIdent("data")} (url, data) VALUES ${valuesSql}`,
    params
  );

  return entries.length;
}

