import path from "node:path";
import fs from "node:fs/promises";

export const AGENTS_ROOT = path.join(process.cwd(), "agents");

export function getAgentDir(agentId: number): string {
  return path.join(AGENTS_ROOT, String(agentId));
}

export function getAgentEntryPath(agentId: number, entryFile: string): string {
  return path.join(getAgentDir(agentId), entryFile);
}

export async function writeAgentCode(options: {
  agentId: number;
  entryFile: string;
  code: string;
}): Promise<void> {
  await fs.mkdir(getAgentDir(options.agentId), { recursive: true });
  await fs.writeFile(getAgentEntryPath(options.agentId, options.entryFile), options.code, "utf8");
}

export async function readAgentCode(options: {
  agentId: number;
  entryFile: string;
}): Promise<string> {
  return await fs.readFile(
    getAgentEntryPath(options.agentId, options.entryFile),
    "utf8"
  );
}

