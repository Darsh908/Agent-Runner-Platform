/* eslint-disable no-console */

const path = require("node:path");
const fs = require("node:fs/promises");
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
      default_url TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await pool.query(`ALTER TABLE public.agents ADD COLUMN IF NOT EXISTS default_url TEXT NULL;`);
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

async function markFailed(pool, jobId, errorMessage, output) {
  await pool.query(
    `
      UPDATE public.agent_run_jobs
      SET status = 'failed', finished_at = now(), error = $2, output = $3::jsonb
      WHERE id = $1
    `,
    [jobId, String(errorMessage ?? "Unknown error"), JSON.stringify(output ?? null)]
  );
}

function yamlSingleQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function indentBlock(text, spaces) {
  const normalized = String(text).replaceAll("\r\n", "\n");
  const pad = " ".repeat(spaces);
  return normalized
    .split("\n")
    .map((line) => `${pad}${line}`)
    .join("\n");
}

function kubectl(args, options = {}) {
  const namespace = options.namespace;
  const fullArgs = namespace ? ["-n", namespace, ...args] : args;

  return new Promise((resolve, reject) => {
    const child = spawn("kubectl", fullArgs, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (d) => stdout.push(Buffer.from(d)));
    child.stderr.on("data", (d) => stderr.push(Buffer.from(d)));

    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      resolve({
        code,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });

    if (options.stdin) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();
  });
}

async function kubectlApplyYaml(yaml, namespace) {
  const res = await kubectl(["apply", "-f", "-"], { namespace, stdin: yaml });
  if (res.code !== 0) throw new Error(res.stderr || "kubectl apply failed.");
}

async function kubectlDelete(kind, name, namespace) {
  const res = await kubectl(["delete", kind, name, "--ignore-not-found=true"], {
    namespace,
  });
  if (res.code !== 0) {
    console.warn(res.stderr || `kubectl delete ${kind}/${name} failed.`);
  }
}

async function kubectlGetJobJson(jobName, namespace) {
  const res = await kubectl(["get", "job", jobName, "-o", "json"], {
    namespace,
  });
  if (res.code !== 0) throw new Error(res.stderr || "kubectl get job failed.");
  return JSON.parse(res.stdout);
}

function jobTerminalStatus(jobJson) {
  const failedCount = jobJson?.status?.failed;
  if (typeof failedCount === "number" && failedCount > 0) return "failed";

  const conditions = jobJson?.status?.conditions;
  if (!Array.isArray(conditions)) return null;
  const complete = conditions.find((c) => c?.type === "Complete" && c?.status === "True");
  if (complete) return "succeeded";
  const failed = conditions.find(
    (c) =>
      (c?.type === "Failed" || c?.type === "FailureTarget") && c?.status === "True"
  );
  if (failed) return "failed";
  return null;
}

async function waitForJob(jobName, namespace, timeoutMs) {
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const jobJson = await kubectlGetJobJson(jobName, namespace);
    const status = jobTerminalStatus(jobJson);
    if (status) return status;
    if (Date.now() - start > timeoutMs) return "timeout";
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 750));
  }
}

async function kubectlLogsForJob(jobName, namespace) {
  const res = await kubectl(["logs", `job/${jobName}`], { namespace });
  if (res.code !== 0) throw new Error(res.stderr || "kubectl logs failed.");
  return res.stdout.trim();
}

function parseJsonFromLogs(logText) {
  const trimmed = String(logText || "").trim();
  if (!trimmed) throw new Error("No logs returned from job.");
  try {
    return JSON.parse(trimmed);
  } catch {
    const first = trimmed.indexOf("{");
    const last = trimmed.lastIndexOf("}");
    if (first >= 0 && last > first) {
      const slice = trimmed.slice(first, last + 1);
      return JSON.parse(slice);
    }
    throw new Error("Job logs were not valid JSON.");
  }
}

async function kubectlGetPodsJsonByJob(jobName, namespace) {
  const res = await kubectl(
    ["get", "pods", "-l", `job-name=${jobName}`, "-o", "json"],
    { namespace }
  );
  if (res.code !== 0) throw new Error(res.stderr || "kubectl get pods failed.");
  return JSON.parse(res.stdout);
}

function summarizePod(pod) {
  const phase = pod?.status?.phase ?? "unknown";
  const name = pod?.metadata?.name ?? "unknown";
  const containerStatuses = Array.isArray(pod?.status?.containerStatuses)
    ? pod.status.containerStatuses
    : [];

  const containers = containerStatuses.map((cs) => {
    const state = cs?.state ?? {};
    const waiting = state.waiting;
    const running = state.running;
    const terminated = state.terminated;

    if (waiting) {
      return {
        name: cs?.name ?? "container",
        state: "waiting",
        reason: waiting.reason ?? null,
        message: waiting.message ?? null,
      };
    }
    if (terminated) {
      return {
        name: cs?.name ?? "container",
        state: "terminated",
        reason: terminated.reason ?? null,
        exitCode: terminated.exitCode ?? null,
        signal: terminated.signal ?? null,
        message: terminated.message ?? null,
      };
    }
    if (running) {
      return {
        name: cs?.name ?? "container",
        state: "running",
        startedAt: running.startedAt ?? null,
      };
    }
    return { name: cs?.name ?? "container", state: "unknown" };
  });

  return { name, phase, containers };
}

async function collectJobDiagnostics(jobName, namespace) {
  const diag = { jobName, namespace };
  try {
    const jobJson = await kubectlGetJobJson(jobName, namespace);
    diag.job = {
      active: jobJson?.status?.active ?? null,
      succeeded: jobJson?.status?.succeeded ?? null,
      failed: jobJson?.status?.failed ?? null,
      conditions: jobJson?.status?.conditions ?? null,
    };
  } catch (e) {
    diag.jobError = e?.message ?? String(e);
  }

  try {
    const podsJson = await kubectlGetPodsJsonByJob(jobName, namespace);
    const items = Array.isArray(podsJson?.items) ? podsJson.items : [];
    diag.pods = items.slice(0, 3).map(summarizePod);

    const firstPodName = items[0]?.metadata?.name;
    if (firstPodName) {
      diag.firstPodName = firstPodName;

      const podEvents = await kubectl(
        ["get", "events", "--field-selector", `involvedObject.name=${firstPodName}`, "-o", "json"],
        { namespace }
      );
      if (podEvents.code === 0) {
        const parsed = JSON.parse(podEvents.stdout);
        const events = Array.isArray(parsed?.items) ? parsed.items : [];
        diag.podEvents = events
          .slice(-10)
          .map((e) => ({
            type: e?.type ?? null,
            reason: e?.reason ?? null,
            message: e?.message ?? null,
            lastTimestamp: e?.lastTimestamp ?? null,
          }));
      } else {
        diag.podEventsError = podEvents.stderr.trim();
      }

      const logs = await kubectl(["logs", `pod/${firstPodName}`, "--tail=200"], {
        namespace,
      });
      if (logs.code === 0) {
        diag.podLogsTail = logs.stdout.trim();
      } else {
        diag.podLogsError = logs.stderr.trim();
      }

      const describe = await kubectl(["describe", "pod", firstPodName], { namespace });
      if (describe.code === 0) {
        const text = describe.stdout;
        diag.podDescribeTail = text.slice(Math.max(0, text.length - 4000));
      } else {
        diag.podDescribeError = describe.stderr.trim();
      }
    }
  } catch (e) {
    diag.podsError = e?.message ?? String(e);
  }

  return diag;
}

async function runK8sAgent({
  namespace,
  image,
  configMapName,
  jobName,
  agentCode,
  runnerCode,
  urls,
  timeoutMs,
}) {
  const urlsJson = JSON.stringify(urls);

  const yaml = `apiVersion: v1
kind: ConfigMap
metadata:
  name: ${configMapName}
  labels:
    app: web-ide-agent
data:
  agent.js: |-
${indentBlock(agentCode, 4)}
  agent-runner.cjs: |-
${indentBlock(runnerCode, 4)}
---
apiVersion: batch/v1
kind: Job
metadata:
  name: ${jobName}
  labels:
    app: web-ide-agent
spec:
  backoffLimit: 0
  ttlSecondsAfterFinished: 300
  template:
    metadata:
      labels:
        app: web-ide-agent
    spec:
      restartPolicy: Never
      terminationGracePeriodSeconds: 5
      containers:
        - name: agent
          image: ${image}
          imagePullPolicy: IfNotPresent
          workingDir: /workspace
          command: ["node","/workspace/agent-runner.cjs","/workspace/agent.js"]
          env:
            - name: NODE_ENV
              value: "production"
            - name: NODE_OPTIONS
              value: "--dns-result-order=ipv4first"
            - name: AGENT_URLS
              value: ${yamlSingleQuote(urlsJson)}
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "1"
              memory: "256Mi"
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            runAsNonRoot: true
            runAsUser: 1000
            runAsGroup: 1000
            seccompProfile:
              type: RuntimeDefault
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: code
              mountPath: /workspace
              readOnly: true
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: code
          configMap:
            name: ${configMapName}
        - name: tmp
          emptyDir: {}
`;

  await kubectlApplyYaml(yaml, namespace);

  const terminal = await waitForJob(jobName, namespace, timeoutMs);
  if (terminal === "timeout") {
    const diag = await collectJobDiagnostics(jobName, namespace);
    throw new Error(
      `Kubernetes job timed out after ${timeoutMs}ms. Diagnostics: ${JSON.stringify(diag)}`
    );
  }

  let logs = "";
  try {
    logs = await kubectlLogsForJob(jobName, namespace);
  } catch (e) {
    const diag = await collectJobDiagnostics(jobName, namespace);
    throw new Error(
      `Failed to read job logs. ${e?.message ?? String(e)}. Diagnostics: ${JSON.stringify(diag)}`
    );
  }
  if (terminal === "failed") {
    throw new Error(logs || "Kubernetes job failed (no logs).");
  }

  return parseJsonFromLogs(logs);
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

function findResultErrors(results) {
  if (!Array.isArray(results)) return [];
  const errors = [];

  for (const r of results) {
    const url = r && typeof r === "object" && typeof r.url === "string" ? r.url : null;
    const data = r && typeof r === "object" ? r.data : null;

    // agent-runner wraps thrown errors as { data: { error: {...} } }
    const embeddedError =
      data &&
      typeof data === "object" &&
      "error" in data &&
      data.error &&
      typeof data.error === "object"
        ? data.error
        : null;

    const message =
      embeddedError && typeof embeddedError.message === "string"
        ? embeddedError.message
        : embeddedError
          ? JSON.stringify(embeddedError)
          : null;

    if (embeddedError) {
      errors.push({ url, message });
    }
  }

  return errors;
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

    if (!allowNetwork) {
      console.warn(
        `Job ${jobId}: allow_network=false requested, but network isolation is not enforced in Kubernetes mode.`
      );
    }

    const agentCode = await fs.readFile(agentFilePath, "utf8");
    const runnerCode = await fs.readFile(
      path.join(process.cwd(), "scripts", "agent-runner.cjs"),
      "utf8"
    );

    const k8sJobName = `agent-run-${jobId}`;
    const k8sConfigMapName = `agent-run-${jobId}-cm`;

    const output = await runK8sAgent({
      namespace: options.k8sNamespace,
      image: options.runnerImage,
      configMapName: k8sConfigMapName,
      jobName: k8sJobName,
      agentCode,
      runnerCode,
      urls,
      timeoutMs: options.timeoutMs,
    });

    const results = output?.results ?? [];
    const resultErrors = findResultErrors(results);

    if (resultErrors.length > 0) {
      const summary = resultErrors
        .slice(0, 3)
        .map((e) => `${e.url ?? "(unknown url)"}: ${e.message ?? "error"}`)
        .join(" | ");

      await markFailed(
        pool,
        jobId,
        `Agent reported ${resultErrors.length} error(s). ${summary}`,
        { inserted: 0, results }
      );
      console.log(`Job ${jobId} failed (agent errors=${resultErrors.length}).`);
    } else {
      const inserted = await insertResults(pool, agent.schema_name, results);
      await markSucceeded(pool, jobId, { inserted, results });
      console.log(`Job ${jobId} succeeded (inserted ${inserted}).`);
    }

    await kubectlDelete("job", k8sJobName, options.k8sNamespace);
    await kubectlDelete("configmap", k8sConfigMapName, options.k8sNamespace);
  } catch (err) {
    await markFailed(pool, jobId, err?.message ?? String(err), null);
    console.error(`Job ${jobId} failed:`, err?.message ?? err);

    try {
      const k8sJobName = `agent-run-${jobId}`;
      const k8sConfigMapName = `agent-run-${jobId}-cm`;
      await kubectlDelete("job", k8sJobName, options.k8sNamespace);
      await kubectlDelete("configmap", k8sConfigMapName, options.k8sNamespace);
    } catch {
      // ignore cleanup errors
    }
  }
}

async function main() {
  const runnerImage = process.env.AGENT_RUNNER_IMAGE || "node:20-bookworm-slim";
  const k8sNamespace = process.env.K8S_NAMESPACE || "default";
  const pollMs = Number(process.env.AGENT_WORKER_POLL_MS || "1000");
  const timeoutMs = Number(process.env.AGENT_RUN_TIMEOUT_MS || "30000");
  const concurrency = Math.max(
    1,
    Number(process.env.AGENT_WORKER_CONCURRENCY || "2")
  );

  const pool = getPool();
  await ensureTables(pool);

  console.log(
    `Agent worker started (k8s). namespace=${k8sNamespace} image=${runnerImage} pollMs=${pollMs} timeoutMs=${timeoutMs} concurrency=${concurrency}`
  );

  const running = new Set();

  // eslint-disable-next-line no-constant-condition
  while (true) {
    while (running.size < concurrency) {
      // eslint-disable-next-line no-await-in-loop
      const job = await claimNextJob(pool);
      if (!job) break;

      const p = processJob(pool, job, { runnerImage, k8sNamespace, timeoutMs })
        .catch(() => {})
        .finally(() => running.delete(p));
      running.add(p);
    }

    if (running.size === 0) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, pollMs));
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    await Promise.race(running);
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
