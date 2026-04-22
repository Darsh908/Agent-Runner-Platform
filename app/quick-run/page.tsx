"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Loader2, Play, RefreshCw } from "lucide-react";

type Agent = {
  id: number;
  agentName: string;
  schemaName: string;
  entryFile: string;
  defaultUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

type Job = {
  id: number;
  agentId: number;
  status: "queued" | "running" | "succeeded" | "failed";
  urls: string[];
  allowNetwork: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  output: unknown | null;
  error: string | null;
};

type Row = {
  agent: Agent;
  latestJob: Job | null;
};

async function readJson(res: Response) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

function statusBadge(status: Job["status"] | "idle") {
  switch (status) {
    case "queued":
      return "bg-slate-900/50 text-slate-200 ring-1 ring-slate-700";
    case "running":
      return "bg-indigo-950/40 text-indigo-100 ring-1 ring-indigo-800/60";
    case "succeeded":
      return "bg-emerald-950/40 text-emerald-100 ring-1 ring-emerald-800/60";
    case "failed":
      return "bg-red-950/40 text-red-100 ring-1 ring-red-800/60";
    default:
      return "bg-slate-900/40 text-slate-300 ring-1 ring-slate-800";
  }
}

export default function QuickRunPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [allowNetwork, setAllowNetwork] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [copiedJobId, setCopiedJobId] = useState<number | null>(null);

  const pollTimer = useRef<number | null>(null);

  const anyRunning = useMemo(() => {
    return rows.some(
      (r) => r.latestJob?.status === "queued" || r.latestJob?.status === "running"
    );
  }, [rows]);

  async function refresh() {
    setError(null);
    const res = await fetch("/api/agents/runs", { cache: "no-store" });
    const json = await readJson(res);
    if (!res.ok) {
      setError(json?.error ?? "Failed to load agents.");
      return;
    }
    setRows(json?.rows ?? []);
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!anyRunning) {
      if (pollTimer.current) {
        window.clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
      return;
    }
    if (pollTimer.current) return;
    pollTimer.current = window.setInterval(() => refresh(), 1500);
    return () => {
      if (pollTimer.current) window.clearInterval(pollTimer.current);
      pollTimer.current = null;
    };
  }, [anyRunning]);

  function toggleSelected(agentId: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(agentId)) next.delete(agentId);
      else next.add(agentId);
      return next;
    });
  }

  async function runAgent(agentId: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${agentId}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ allowNetwork }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json?.error ?? "Failed to enqueue run.");
        return;
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function runSelected() {
    if (selected.size === 0) return;
    setBusy(true);
    setError(null);
    try {
      const ids = Array.from(selected.values());
      const missingDefaults = rows
        .filter((r) => ids.includes(r.agent.id))
        .filter((r) => !r.agent.defaultUrl || !r.agent.defaultUrl.trim())
        .map((r) => r.agent.agentName);
      if (missingDefaults.length > 0) {
        setError(
          `Some selected agents have no Default URL set: ${missingDefaults.join(", ")}`
        );
        return;
      }

      await Promise.all(
        ids.map((id) =>
          fetch(`/api/agents/${id}/run`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ allowNetwork }),
          })
        )
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full w-full bg-[#0b1020] text-slate-100">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-lg font-semibold">Quick Run</div>
            <div className="text-xs text-slate-400">
              Enqueue runs without editing code. Shows latest job per agent.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/agents"
              className="rounded-md border border-slate-700 bg-slate-900/40 px-3 py-1.5 text-xs hover:bg-slate-900/70"
            >
              Manage agents
            </Link>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/40 px-3 py-1.5 text-xs hover:bg-slate-900/70 disabled:opacity-60"
              onClick={() => refresh()}
              disabled={busy}
            >
              <RefreshCw size={14} />
              Refresh
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-500 disabled:opacity-60"
              onClick={runSelected}
              disabled={busy || selected.size === 0}
              title="Run selected agents"
            >
              {busy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Play size={14} />
              )}
              Run selected ({selected.size})
            </button>
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-[#070b16] p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-400">
              Uses each agent’s <span className="text-slate-200">Default URL</span>{" "}
              (set when creating the agent).
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-emerald-500"
                  checked={allowNetwork}
                  onChange={(e) => setAllowNetwork(e.target.checked)}
                />
                Allow outbound network
              </label>
            </div>
          </div>
        </div>

        {error ? (
          <div className="rounded-md border border-red-900/50 bg-red-950/40 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((row) => {
            const job = row.latestJob;
            const status: Job["status"] | "idle" = job?.status ?? "idle";
            const isSelected = selected.has(row.agent.id);
            const hasDefault = Boolean(row.agent.defaultUrl?.trim());

            return (
              <div
                key={row.agent.id}
                className="rounded-md border border-slate-800 bg-[#070b16] p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleSelected(row.agent.id)}
                        className={[
                          "flex h-5 w-5 items-center justify-center rounded border text-xs",
                          isSelected
                            ? "border-emerald-700 bg-emerald-950/40"
                            : "border-slate-700 bg-slate-950/40",
                        ].join(" ")}
                        title="Select"
                      >
                        {isSelected ? <Check size={14} /> : null}
                      </button>
                      <div className="truncate text-sm font-semibold">
                        {row.agent.agentName}
                      </div>
                      <div
                        className={[
                          "shrink-0 rounded px-2 py-0.5 text-[11px]",
                          statusBadge(status),
                        ].join(" ")}
                      >
                        {status}
                        {job ? ` #${job.id}` : ""}
                      </div>
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-400">
                      schema{" "}
                      <code className="text-slate-200">{row.agent.schemaName}</code>
                    </div>
                    <div className="mt-1 truncate text-xs text-slate-400">
                      default{" "}
                      <code className="text-slate-200">
                        {row.agent.defaultUrl ? row.agent.defaultUrl : "(not set)"}
                      </code>
                    </div>
                    {job?.error ? (
                      <div className="mt-2 rounded border border-red-900/50 bg-red-950/30 px-2 py-1 text-[11px] text-red-100">
                        {job.error}
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-500 disabled:opacity-60"
                    onClick={() => runAgent(row.agent.id)}
                    disabled={busy || !hasDefault}
                    title={hasDefault ? "Enqueue run" : "Set Default URL first"}
                  >
                    {busy ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Play size={14} />
                    )}
                    Run
                  </button>
                </div>

                {job?.output ? (
                  <details className="mt-3 rounded border border-slate-800 bg-slate-950/30 p-2">
                    <summary className="cursor-pointer select-none text-xs text-slate-300">
                      <span>Result (latest job output)</span>
                    </summary>
                    <div className="mt-2 flex items-center justify-end">
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-950/40 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-900/60 disabled:opacity-60"
                        onClick={async (e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const text = JSON.stringify(job.output, null, 2);
                          try {
                            await navigator.clipboard.writeText(text);
                          } catch {
                            const el = document.createElement("textarea");
                            el.value = text;
                            el.style.position = "fixed";
                            el.style.left = "-9999px";
                            document.body.appendChild(el);
                            el.select();
                            document.execCommand("copy");
                            document.body.removeChild(el);
                          }
                          setCopiedJobId(job.id);
                          window.setTimeout(() => setCopiedJobId(null), 1200);
                        }}
                        disabled={!job.output}
                        title="Copy JSON"
                      >
                        <Copy size={14} />
                        {copiedJobId === job.id ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <pre className="mt-2 max-h-[220px] overflow-auto whitespace-pre-wrap break-words text-xs text-slate-200">
                      {JSON.stringify(job.output, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
