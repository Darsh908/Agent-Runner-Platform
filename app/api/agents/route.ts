import { createAgent, listAgents, ensureAgentSchema } from "@/lib/agents";
import { writeAgentCode } from "@/lib/agentFs";

export const runtime = "nodejs";

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export async function GET() {
  const agents = await listAgents();
  return Response.json({ agents });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON body.");
  }

  if (
    !body ||
    typeof body !== "object" ||
    typeof (body as any).agentName !== "string" ||
    typeof (body as any).schemaName !== "string" ||
    typeof (body as any).code !== "string" ||
    ((body as any).defaultUrl !== undefined &&
      (body as any).defaultUrl !== null &&
      typeof (body as any).defaultUrl !== "string")
  ) {
    return jsonError("Expected { agentName, schemaName, code, defaultUrl? }.");
  }

  const agentName = (body as any).agentName.trim();
  const schemaName = (body as any).schemaName.trim();
  const code = (body as any).code;
  const defaultUrlRaw = (body as any).defaultUrl;
  const defaultUrl = typeof defaultUrlRaw === "string" ? defaultUrlRaw.trim() : null;

  if (!agentName) return jsonError("Agent Name is required.");
  if (!schemaName) return jsonError("Schema Name is required.");
  if (!code.trim()) return jsonError("Code is required.");

  try {
    const agent = await createAgent({ agentName, schemaName, defaultUrl });
    await ensureAgentSchema(agent.schemaName);
    await writeAgentCode({
      agentId: agent.id,
      entryFile: agent.entryFile,
      code,
    });

    return Response.json({ agent }, { status: 201 });
  } catch (error: any) {
    if (error?.code === "23505") {
      return jsonError("Schema name already exists.", 409);
    }
    return jsonError(error?.message ?? "Failed to create agent.", 500);
  }
}
