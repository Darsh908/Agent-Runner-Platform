import { ensureAgentSchema, getAgent, insertAgentData } from "@/lib/agents";
import { getAgentEntryPath } from "@/lib/agentFs";
import { runAgentFile } from "@/lib/agentRunner";

export const runtime = "nodejs";

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

function parseId(value: string): number | null {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) return null;
  return id;
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id: idParam } = await ctx.params;
  const id = parseId(idParam);
  if (!id) return jsonError("Invalid agent id.", 400);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("Invalid JSON body.");
  }

  const urlSingle = body && typeof body === "object" ? (body as any).url : undefined;
  const urlsRaw = body && typeof body === "object" ? (body as any).urls : undefined;
  const urls: string[] =
    typeof urlSingle === "string"
      ? [urlSingle]
      : Array.isArray(urlsRaw)
        ? urlsRaw
        : [];

  if (urls.length === 0 || urls.some((u) => typeof u !== "string" || !u.trim())) {
    return jsonError("Expected { url } or { urls: string[] }.", 400);
  }

  const agent = await getAgent(id);
  if (!agent) return jsonError("Agent not found.", 404);

  await ensureAgentSchema(agent.schemaName);

  const agentFile = getAgentEntryPath(agent.id, agent.entryFile);
  try {
    const { results } = await runAgentFile({ agentFile, urls });
    const inserted = await insertAgentData(agent.schemaName, results);
    return Response.json({ inserted, results }, { status: 200 });
  } catch (error: any) {
    return jsonError(error?.message ?? "Agent run failed.", 500);
  }
}
