"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Check,
  CircleAlert,
  Copy,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
} from "lucide-react";

const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

type Agent = {
  id: number;
  agentName: string;
  schemaName: string;
  entryFile: string;
  defaultUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

const DEFAULT_CODE = `module.exports = async ({ url }) => {
  const res = await fetch(url);
  const text = await res.text();
  return { status: res.status, length: text.length };
};
`;

async function readJson(res: Response) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [mode, setMode] = useState<"create" | "edit">("create");
  const [busy, setBusy] = useState(false);

  const [notice, setNotice] = useState<
    | { kind: "error" | "success"; message: string }
    | null
  >(null);

  const [agentName, setAgentName] = useState("");
  const [schemaName, setSchemaName] = useState("");
  const [defaultUrl, setDefaultUrl] = useState("");
  const [code, setCode] = useState(DEFAULT_CODE);

  const [runUrl, setRunUrl] = useState("https://example.com");
  const [runOutput, setRunOutput] = useState<string>("");
  const [allowNetwork, setAllowNetwork] = useState(true);
  const [activeJobId, setActiveJobId] = useState<number | null>(null);
  const [jobStatus, setJobStatus] = useState<
    "idle" | "queued" | "running" | "succeeded" | "failed"
  >("idle");
  const [copiedOutput, setCopiedOutput] = useState(false);

  const agentsById = useMemo(() => {
    return new Map(agents.map((a) => [a.id, a]));
  }, [agents]);

  const selectedAgent = selectedAgentId ? agentsById.get(selectedAgentId) : null;

  async function refresh(selectId?: number) {
    const res = await fetch("/api/agents", { cache: "no-store" });
    const json = await readJson(res);
    if (!res.ok) {
      setNotice({
        kind: "error",
        message: json?.error ?? "Failed to load agents.",
      });
      return;
    }
    const nextAgents: Agent[] = json?.agents ?? [];
    setAgents(nextAgents);
    if (selectId) {
      setSelectedAgentId(selectId);
      return;
    }
    if (nextAgents.length > 0 && selectedAgentId == null && mode === "edit") {
      setSelectedAgentId(nextAgents[0]!.id);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadAgent(agentId: number) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/agents/${agentId}`, { cache: "no-store" });
      const json = await readJson(res);
      if (!res.ok) {
        setNotice({
          kind: "error",
          message: json?.error ?? "Failed to load agent.",
        });
        return;
      }
      setSelectedAgentId(agentId);
      setMode("edit");
      setAgentName(json?.agent?.agentName ?? "");
      setSchemaName(json?.agent?.schemaName ?? "");
      setDefaultUrl(json?.agent?.defaultUrl ?? "");
      setCode(json?.code ?? "");
      setRunOutput("");
      setActiveJobId(null);
      setJobStatus("idle");
    } finally {
      setBusy(false);
    }
  }

  function startCreate() {
    setMode("create");
    setSelectedAgentId(null);
    setAgentName("");
    setSchemaName("");
    setDefaultUrl("");
    setCode(DEFAULT_CODE);
    setRunOutput("");
    setActiveJobId(null);
    setJobStatus("idle");
    setNotice(null);
  }

  async function onSave() {
    setBusy(true);
    setNotice(null);
    try {
      if (mode === "create") {
        const res = await fetch("/api/agents", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            agentName,
            schemaName,
            defaultUrl: defaultUrl.trim() || null,
            code,
          }),
        });
        const json = await readJson(res);
        if (!res.ok) {
          setNotice({ kind: "error", message: json?.error ?? "Create failed." });
          return;
        }
        const newId = json?.agent?.id as number | undefined;
        setNotice({ kind: "success", message: "Agent created." });
        await refresh(newId);
        if (newId) {
          await loadAgent(newId);
        } else {
          await refresh();
        }
        setActiveJobId(null);
        setJobStatus("idle");
        return;
      }

      if (!selectedAgentId) {
        setNotice({ kind: "error", message: "Select an agent to edit." });
        return;
      }

      const res = await fetch(`/api/agents/${selectedAgentId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentName, defaultUrl: defaultUrl.trim() || null, code }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setNotice({ kind: "error", message: json?.error ?? "Update failed." });
        return;
      }
      setNotice({ kind: "success", message: "Saved." });
      await refresh(selectedAgentId);
      setActiveJobId(null);
      setJobStatus("idle");
    } finally {
      setBusy(false);
    }
  }

  async function onRun() {
    if (!selectedAgentId) {
      setNotice({ kind: "error", message: "Select an agent to run." });
      return;
    }
    setBusy(true);
    setNotice(null);
    setJobStatus("queued");
    setActiveJobId(null);
    try {
      const res = await fetch(`/api/agents/${selectedAgentId}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: runUrl, allowNetwork }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setNotice({ kind: "error", message: json?.error ?? "Run failed." });
        setJobStatus("failed");
        return;
      }
      const jobId = json?.job?.id as number | undefined;
      if (!jobId) {
        setNotice({ kind: "error", message: "Run enqueued, but missing job id." });
        setJobStatus("failed");
        return;
      }
      setActiveJobId(jobId);
      setRunOutput(JSON.stringify({ queued: true, jobId }, null, 2));
      setNotice({ kind: "success", message: `Job queued (#${jobId}).` });
      setCopiedOutput(false);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${activeJobId}`, { cache: "no-store" });
        const json = await readJson(res);
        if (!res.ok) return;
        const status = json?.job?.status as
          | "queued"
          | "running"
          | "succeeded"
          | "failed"
          | undefined;
        if (!status) return;
        if (cancelled) return;
        setJobStatus(status);
        if (status === "succeeded" || status === "failed") {
          setRunOutput(JSON.stringify(json?.job, null, 2));
          setCopiedOutput(false);
          clearInterval(interval);
        }
      } catch {
        // ignore poll errors
      }
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeJobId]);

  return (
    <div className="flex h-full w-full bg-[#0b1020] text-slate-100">
      <aside className="flex w-[340px] flex-col border-r border-slate-800 bg-[#070b16]">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">Agents</div>
            <div className="truncate text-xs text-slate-400">
              Each agent = DB schema + <code>agent.js</code>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/40 px-2.5 py-1.5 text-xs hover:bg-slate-900/70 disabled:opacity-60"
              onClick={() => refresh(selectedAgentId ?? undefined)}
              disabled={busy}
              title="Refresh"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-500 disabled:opacity-60"
              onClick={startCreate}
              disabled={busy}
            >
              <Plus size={14} />
              New
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {agents.length === 0 ? (
            <div className="px-3 py-3 text-sm text-slate-400">
              No agents yet. Click <span className="font-semibold">New</span>.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {agents.map((agent) => {
                const active = selectedAgentId === agent.id;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    className={[
                      "flex w-full items-start justify-between gap-2 rounded-md px-3 py-2 text-left",
                      active
                        ? "bg-slate-800/60 ring-1 ring-slate-600"
                        : "hover:bg-slate-900/40",
                    ].join(" ")}
                    onClick={() => loadAgent(agent.id)}
                    disabled={busy}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {agent.agentName}
                      </div>
                      <div className="truncate text-xs text-slate-400">
                        <span className="text-slate-500">schema:</span>{" "}
                        <code className="text-slate-300">{agent.schemaName}</code>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        updated {new Date(agent.updatedAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="mt-0.5 shrink-0 rounded bg-slate-900/40 px-2 py-0.5 text-[11px] text-slate-300">
                      #{agent.id}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t border-slate-800 px-4 py-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white"
          >
            Back to IDE
          </Link>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="text-sm font-semibold">
                {mode === "create" ? "Create Agent" : "Edit Agent"}
              </div>
              {mode === "edit" && selectedAgent ? (
                <div className="rounded bg-slate-900/40 px-2 py-0.5 text-xs text-slate-300">
                  #{selectedAgent.id}
                </div>
              ) : null}
            </div>
            <div className="truncate text-xs text-slate-400">
              Saves code to <code>agents/&lt;id&gt;/agent.js</code> and writes
              results into <code>&lt;schema&gt;.data</code>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/40 px-3 py-1.5 text-xs hover:bg-slate-900/70 disabled:opacity-60"
              onClick={onSave}
              disabled={busy}
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              Save
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-500 disabled:opacity-60"
              onClick={onRun}
              disabled={busy || mode !== "edit" || !selectedAgentId}
              title={mode !== "edit" ? "Save + select an agent first" : "Run"}
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Play size={14} />
              )}
              Run
            </button>
          </div>
        </div>

        {notice ? (
          <div
            className={[
              "mx-4 mt-3 flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
              notice.kind === "error"
                ? "border-red-900/50 bg-red-950/40 text-red-100"
                : "border-emerald-900/50 bg-emerald-950/40 text-emerald-100",
            ].join(" ")}
          >
            {notice.kind === "error" ? (
              <CircleAlert size={16} className="mt-0.5 shrink-0" />
            ) : (
              <Check size={16} className="mt-0.5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">{notice.message}</div>
            <button
              type="button"
              className="text-xs opacity-80 hover:opacity-100"
              onClick={() => setNotice(null)}
            >
              Dismiss
            </button>
          </div>
        ) : null}

        <div className="flex flex-col gap-3 px-4 py-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-300">
                Agent Name
              </span>
              <input
                className="h-10 rounded-md border border-slate-700 bg-slate-950/40 px-3 text-sm outline-none focus:border-indigo-500"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="My crawler"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-300">
                Schema Name
              </span>
              <input
                className={[
                  "h-10 rounded-md border bg-slate-950/40 px-3 text-sm outline-none",
                  mode === "edit"
                    ? "cursor-not-allowed border-slate-800 text-slate-400"
                    : "border-slate-700 focus:border-indigo-500",
                ].join(" ")}
                value={schemaName}
                onChange={(e) => setSchemaName(e.target.value)}
                placeholder="agent_schema_1"
                disabled={mode === "edit"}
              />
              <span className="text-[11px] text-slate-500">
                Allowed: letters/numbers/underscore; start with letter/underscore.
              </span>
            </label>

            <label className="flex flex-col gap-1 md:col-span-2">
              <span className="text-xs font-semibold text-slate-300">
                Default URL (used by Quick Run)
              </span>
              <input
                className="h-10 rounded-md border border-slate-700 bg-slate-950/40 px-3 text-sm outline-none focus:border-indigo-500"
                value={defaultUrl}
                onChange={(e) => setDefaultUrl(e.target.value)}
                placeholder="https://example.com/sitemap.xml"
              />
              <span className="text-[11px] text-slate-500">
                Quick Run enqueues runs with no input, so this URL is required there.
              </span>
            </label>
          </div>

          <div className="rounded-md border border-slate-800 bg-[#0a0f1f]">
            <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
              <div className="text-xs font-semibold text-slate-300">
                Code ({mode === "create" ? "new file" : "agent.js"})
              </div>
              <div className="text-[11px] text-slate-500">
                Export:{" "}
                <code>module.exports = async ({`{ url }`}) =&gt; ...</code>
              </div>
            </div>
            <div className="h-[420px] overflow-hidden">
              <Editor
                height="420px"
                language="javascript"
                theme="vs-dark"
                value={code}
                onChange={(v) => setCode(v ?? "")}
                options={{
                  fontSize: 13,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                }}
              />
            </div>
          </div>

          <div className="rounded-md border border-slate-800 bg-[#0a0f1f]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
              <div className="text-xs font-semibold text-slate-300">Run</div>
              <div className="text-[11px] text-slate-500">
                Inserts into{" "}
                <code>
                  {selectedAgent
                    ? `${selectedAgent.schemaName}.data`
                    : "<schema>.data"}
                </code>
              </div>
            </div>
            <div className="flex flex-col gap-2 p-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-emerald-500"
                  checked={allowNetwork}
                  onChange={(e) => setAllowNetwork(e.target.checked)}
                />
                Allow outbound network (agent can <code>fetch</code> websites)
              </label>
              <div className="flex flex-col gap-2 md:flex-row">
                <input
                  className="h-10 flex-1 rounded-md border border-slate-700 bg-slate-950/40 px-3 text-sm outline-none focus:border-emerald-500"
                  value={runUrl}
                  onChange={(e) => setRunUrl(e.target.value)}
                  placeholder="https://example.com"
                />
                <button
                  type="button"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-semibold hover:bg-emerald-500 disabled:opacity-60"
                  onClick={onRun}
                  disabled={busy || mode !== "edit" || !selectedAgentId}
                >
                  {busy ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Play size={16} />
                  )}
                  Run agent
                </button>
              </div>

              <div className="rounded-md border border-slate-800 bg-[#070b16] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-300">Output</div>
                  <div className="text-[11px] text-slate-500">
                    {jobStatus === "idle"
                      ? "idle"
                      : activeJobId
                        ? `${jobStatus} (#${activeJobId})`
                        : jobStatus}
                  </div>
                </div>
                <div className="mb-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-950/40 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-900/60 disabled:opacity-60"
                    onClick={async () => {
                      if (!runOutput) return;
                      try {
                        await navigator.clipboard.writeText(runOutput);
                      } catch {
                        const el = document.createElement("textarea");
                        el.value = runOutput;
                        el.style.position = "fixed";
                        el.style.left = "-9999px";
                        document.body.appendChild(el);
                        el.select();
                        document.execCommand("copy");
                        document.body.removeChild(el);
                      }
                      setCopiedOutput(true);
                      window.setTimeout(() => setCopiedOutput(false), 1200);
                    }}
                    disabled={!runOutput}
                    title="Copy JSON"
                  >
                    <Copy size={14} />
                    {copiedOutput ? "Copied" : "Copy"}
                  </button>
                </div>
                <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-words text-xs text-slate-200">
                  {runOutput || "Run output will appear here."}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

