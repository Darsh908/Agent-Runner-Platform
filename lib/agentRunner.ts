import path from "node:path";
import { spawn } from "node:child_process";

export type AgentRunResult = {
  results: Array<{ url: string; data: unknown }>;
};

export async function runAgentFile(options: {
  agentFile: string;
  urls: string[];
  timeoutMs?: number;
}): Promise<AgentRunResult> {
  const runnerPath = path.join(process.cwd(), "scripts", "agent-runner.cjs");
  const cwd = path.dirname(options.agentFile);
  const timeoutMs = options.timeoutMs ?? 30_000;

  return await new Promise<AgentRunResult>((resolve, reject) => {
    const child = spawn(process.execPath, [runnerPath, options.agentFile], {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "production",
      },
    });

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];

    child.stdout.on("data", (d) => stdout.push(Buffer.from(d)));
    child.stderr.on("data", (d) => stderr.push(Buffer.from(d)));

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Agent run timed out after ${timeoutMs}ms.`));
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
        reject(new Error(err || `Agent process exited with code ${code}.`));
        return;
      }

      try {
        const parsed = JSON.parse(out) as AgentRunResult;
        resolve(parsed);
      } catch {
        reject(new Error(err || "Failed to parse agent output as JSON."));
      }
    });

    child.stdin.write(JSON.stringify({ urls: options.urls }));
    child.stdin.end();
  });
}

