import { listAgents } from "@/lib/agents";
import { listLatestJobsByAgent } from "@/lib/jobs";

export const runtime = "nodejs";

export async function GET() {
  const [agents, latestJobs] = await Promise.all([
    listAgents(),
    listLatestJobsByAgent(),
  ]);

  const latestByAgentId = new Map(latestJobs.map((j) => [j.agentId, j]));
  const rows = agents.map((a) => ({
    agent: a,
    latestJob: latestByAgentId.get(a.id) ?? null,
  }));

  return Response.json({ rows });
}

