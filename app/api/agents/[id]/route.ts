import { getAgent, setAgentDefaultUrl, updateAgent } from "@/lib/agents";
import { readAgentCode, writeAgentCode } from "@/lib/agentFs";

export const runtime = "nodejs";

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

function parseId(value: string): number | null {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) return null;
  return id;
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id: idParam } = await ctx.params;
  const id = parseId(idParam);
  if (!id) return jsonError("Invalid agent id.", 400);

  const agent = await getAgent(id);
  if (!agent) return jsonError("Agent not found.", 404);

  try {
    const code = await readAgentCode({ agentId: agent.id, entryFile: agent.entryFile });
    return Response.json({ agent, code });
  } catch {
    return Response.json({ agent, code: "" });
  }
}

export async function PUT(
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

  if (!body || typeof body !== "object") {
    return jsonError("Expected JSON body.");
  }

  const agentNameRaw = (body as any).agentName;
  const codeRaw = (body as any).code;
  const defaultUrlRaw = (body as any).defaultUrl;
  if (
    (agentNameRaw !== undefined && typeof agentNameRaw !== "string") ||
    (codeRaw !== undefined && typeof codeRaw !== "string") ||
    (defaultUrlRaw !== undefined &&
      defaultUrlRaw !== null &&
      typeof defaultUrlRaw !== "string")
  ) {
    return jsonError("Expected optional { agentName?, code?, defaultUrl? }.");
  }

  const current = await getAgent(id);
  if (!current) return jsonError("Agent not found.", 404);

  try {
    let updated = current;

    if (agentNameRaw !== undefined) {
      updated = await updateAgent({ id, agentName: agentNameRaw.trim() });
    }

    if (defaultUrlRaw !== undefined) {
      updated = await setAgentDefaultUrl({
        id,
        defaultUrl:
          typeof defaultUrlRaw === "string" ? defaultUrlRaw.trim() || null : null,
      });
    }

    if (codeRaw !== undefined) {
      await writeAgentCode({
        agentId: updated.id,
        entryFile: updated.entryFile,
        code: codeRaw,
      });
    }

    return Response.json({ agent: updated });
  } catch (error: any) {
    return jsonError(error?.message ?? "Failed to update agent.", 500);
  }
}
