import { getAgent } from "@/lib/agents";
import { enqueueAgentRunJob } from "@/lib/jobs";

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

  let body: unknown = {};
  try {
    if (req.headers.get("content-type")?.includes("application/json")) {
      body = await req.json();
    }
  } catch {
    return jsonError("Invalid JSON body.");
  }

  const urlSingle = body && typeof body === "object" ? (body as any).url : undefined;
  const urlsRaw = body && typeof body === "object" ? (body as any).urls : undefined;

  const agent = await getAgent(id);
  if (!agent) return jsonError("Agent not found.", 404);

  try {
    const allowNetwork =
      body && typeof body === "object" && typeof (body as any).allowNetwork === "boolean"
        ? (body as any).allowNetwork
        : true;

    const urls: string[] =
      typeof urlSingle === "string"
        ? [urlSingle]
        : Array.isArray(urlsRaw)
          ? urlsRaw
          : agent.defaultUrl
            ? [agent.defaultUrl]
            : [];

    if (urls.length === 0 || urls.some((u) => typeof u !== "string" || !u.trim())) {
      return jsonError(
        "Missing URL. Provide { url } / { urls } or set the agent Default URL.",
        400
      );
    }

    const job = await enqueueAgentRunJob({
      agentId: agent.id,
      urls: urls.map((u) => u.trim()),
      allowNetwork,
    });
    return Response.json({ job }, { status: 202 });
  } catch (error: any) {
    return jsonError(error?.message ?? "Agent run failed.", 500);
  }
}
