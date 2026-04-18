import { getJob } from "@/lib/jobs";

export const runtime = "nodejs";

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

function parseId(value: string): number | null {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) return null;
  return id;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id: idParam } = await ctx.params;
  const id = parseId(idParam);
  if (!id) return jsonError("Invalid job id.", 400);

  const job = await getJob(id);
  if (!job) return jsonError("Job not found.", 404);
  return Response.json({ job });
}

