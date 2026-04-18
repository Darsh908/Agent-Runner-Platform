/* eslint-disable no-console */

const path = require("node:path");
const { spawn } = require("node:child_process");
const { Pool } = require("pg");

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

function assertSafeIdentifier(kind, value) {
  if (!IDENTIFIER_RE.test(value)) {
    throw new Error(
      `Invalid ${kind}. Use letters/numbers/underscore and start with a letter/underscore.`
    );
  }
}

function quoteIdent(identifier) {
  return `"${String(identifier).replaceAll('"', '""')}"`;
}

function getPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing DATABASE_URL env var.");
  return new Pool({ connectionString });
}

async function ensureTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.agents (
      id BIGSERIAL PRIMARY KEY,
      agent_name TEXT NOT NULL,
      schema_name TEXT NOT NULL UNIQUE,
      entry_file TEXT NOT NULL DEFAULT 'agent.js',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`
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

async function ensureAgentSchema(pool, schemaName) {
  assertSafeIdentifier("schema name", schemaName);
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(schemaName)};`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${quoteIdent(schemaName)}.${quoteIdent("data")} (
      id BIGSERIAL PRIMARY KEY,
      url TEXT NOT NULL,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function claimNextJob(pool) {
  const { rows } = await pool.query(
    `
      WITH next_job AS (
        SELECT id
        FROM public.agent_run_jobs
        WHERE status = 'queued'
        ORDER BY id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE public.agent_run_jobs j
      SET status = 'running', started_at = now()
      FROM next_job
      WHERE j.id = next_job.id
      RETURNING j.*
    `
  );
  return rows[0] ?? null;
}

async function markSucceeded(pool, jobId, output) {
  await pool.query(
    `
      UPDATE public.agent_run_jobs
      SET status = 'succeeded', finished_at = now(), output = $2::jsonb, error = NULL
      WHERE id = $1
    `,
    [jobId, JSON.stringify(output)]
  );
}

async function markFailed(pool, jobId, errorMessage) {
  await pool.query(
    `
      UPDATE public.agent_run_jobs
      SET status = 'failed', finished_at = now(), error = $2
      WHERE id = $1
    `,
    [jobId, String(errorMessage ?? "Unknown error")]
  );
}

function runDockerAgent({
  image,
  agentFilePath,
  urls,
  allowNetwork,
  timeoutMs,
}) {
  const agentDir = path.dirname(agentFilePath);

  // Debug log to check the type and value of urls
  console.log(
    "runDockerAgent: typeof urls =",
    typeof urls,
    "urls =",
    urls,
    "isArray =",
    Array.isArray(urls)
  );

  return new Promise((resolve, reject) => {
    const args = [
      "run",
      "-i", // <-- Add this line to keep stdin open for the container
      "--rm",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt",
      "no-new-privileges",
      "--pids-limit",
      "128",
      "--cpus",
      "1",
      "--memory",
      "256m",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,size=64m",
      "-v",
      `${agentDir}:/workspace:ro`,
    ];

    if (!allowNetwork) {
      args.push("--network", "none");
    }

    args.push(
      image,
      "node",
      "/runner/agent-runner.cjs",
      `/workspace/${path.basename(agentFilePath)}`
    );

    const child = spawn("docker", args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (d) => stdout.push(Buffer.from(d)));
    child.stderr.on("data", (d) => stderr.push(Buffer.from(d)));

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Docker run timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString("utf8").trim();
      const err = Buffer.concat(stderr).toString("utf8").trim();

      if (code !== 0) {
        reject(new Error(err || `docker exited with code ${code}`));
        return;
      }

      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error(err || "Failed to parse docker output as JSON."));
      }
    });

    child.stdin.write(JSON.stringify({ urls }));
    child.stdin.end();
  });
}

async function insertResults(pool, schemaName, results) {
  assertSafeIdentifier("schema name", schemaName);
  if (!Array.isArray(results) || results.length === 0) return 0;

  const values = [];
  const params = [];
  for (let i = 0; i < results.length; i += 1) {
    const r = results[i] ?? {};
    const url = typeof r.url === "string" ? r.url : "";
    params.push(url, JSON.stringify(r.data));
    const p1 = i * 2 + 1;
    const p2 = i * 2 + 2;
    values.push(`($${p1}, $${p2}::jsonb)`);
  }

  await pool.query(
    `INSERT INTO ${quoteIdent(schemaName)}.${quoteIdent(
      "data"
    )} (url, data) VALUES ${values.join(", ")}`,
    params
  );
  return results.length;
}

async function processJob(pool, job, options) {
  const jobId = job.id;
  try {
    const agentId = Number(job.agent_id);
    const urls = Array.isArray(job.urls)
      ? job.urls.filter((u) => typeof u === "string")
      : [];
    const allowNetwork = Boolean(job.allow_network);

    const { rows } = await pool.query(
      "SELECT id, schema_name, entry_file FROM public.agents WHERE id = $1",
      [agentId]
    );
    const agent = rows[0];
    if (!agent) {
      throw new Error(`Agent ${agentId} not found.`);
    }

    await ensureAgentSchema(pool, agent.schema_name);

    const agentFilePath = path.join(
      process.cwd(),
      "agents",
      String(agentId),
      agent.entry_file
    );

    const output = await runDockerAgent({
      image: options.runnerImage,
      agentFilePath,
      urls,
      allowNetwork,
      timeoutMs: options.timeoutMs,
    });

    const results = output?.results ?? [];
    const inserted = await insertResults(pool, agent.schema_name, results);

    await markSucceeded(pool, jobId, { inserted, results });
    console.log(`Job ${jobId} succeeded (inserted ${inserted}).`);
  } catch (err) {
    await markFailed(pool, jobId, err?.message ?? String(err));
    console.error(`Job ${jobId} failed:`, err?.message ?? err);
  }
}

async function main() {
  const runnerImage =
    process.env.AGENT_RUNNER_IMAGE || "web-ide-agent-runner:latest";
  const pollMs = Number(process.env.AGENT_WORKER_POLL_MS || "1000");
  const timeoutMs = Number(process.env.AGENT_RUN_TIMEOUT_MS || "30000");

  const pool = getPool();
  await ensureTables(pool);

  console.log(
    `Agent worker started. image=${runnerImage} pollMs=${pollMs} timeoutMs=${timeoutMs}`
  );

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const job = await claimNextJob(pool);
    if (!job) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, pollMs));
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    await processJob(pool, job, { runnerImage, timeoutMs });
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
