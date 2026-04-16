"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

type Agent = {
  id: number;
  agentName: string;
  schemaName: string;
  entryFile: string;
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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createAgentName, setCreateAgentName] = useState("");
  const [createSchemaName, setCreateSchemaName] = useState("");
  const [createCode, setCreateCode] = useState(DEFAULT_CODE);

  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editAgentName, setEditAgentName] = useState("");
  const [editCode, setEditCode] = useState("");

  const [runOpen, setRunOpen] = useState(false);
  const [runId, setRunId] = useState<number | null>(null);
  const [runUrl, setRunUrl] = useState("https://example.com");
  const [runOutput, setRunOutput] = useState<string>("");

  const agentsById = useMemo(() => {
    return new Map(agents.map((a) => [a.id, a]));
  }, [agents]);

  async function refresh() {
    setError(null);
    const res = await fetch("/api/agents", { cache: "no-store" });
    const json = await readJson(res);
    if (!res.ok) {
      setError(json?.error ?? "Failed to load agents.");
      return;
    }
    setAgents(json?.agents ?? []);
  }

  useEffect(() => {
    refresh();
  }, []);

  async function onCreate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentName: createAgentName,
          schemaName: createSchemaName,
          code: createCode,
        }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json?.error ?? "Create failed.");
        return;
      }
      setCreateOpen(false);
      setCreateAgentName("");
      setCreateSchemaName("");
      setCreateCode(DEFAULT_CODE);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openEdit(agentId: number) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${agentId}`, { cache: "no-store" });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json?.error ?? "Failed to load agent.");
        return;
      }
      setEditId(agentId);
      setEditAgentName(json?.agent?.agentName ?? "");
      setEditCode(json?.code ?? "");
      setEditOpen(true);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveEdit() {
    if (!editId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${editId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agentName: editAgentName, code: editCode }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json?.error ?? "Update failed.");
        return;
      }
      setEditOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function openRun(agentId: number) {
    setError(null);
    setRunId(agentId);
    setRunOutput("");
    setRunOpen(true);
  }

  async function onRun() {
    if (!runId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/agents/${runId}/run`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: runUrl }),
      });
      const json = await readJson(res);
      if (!res.ok) {
        setError(json?.error ?? "Run failed.");
        return;
      }
      setRunOutput(JSON.stringify(json, null, 2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={{ p: 3 }}>
      {/* <Stack direction="row" alignItems="center" justifyContent="space-between"> */}
      <Stack direction="row">
        <Stack useFlexGap={true}>
          <Typography variant="h5">Agents</Typography>
          <Typography variant="body2" sx={{ opacity: 0.8 }}>
            Create an agent (schema + code), then run it to insert rows into{" "}
            <code>{`<schema>.data`}</code>.
          </Typography>
        </Stack>
        {/* <Stack direction="row" gap={1}> */}
        <Stack direction="row">
          <Button component={Link} href="/" variant="outlined">
            Back to IDE
          </Button>
          <Button
            variant="contained"
            onClick={() => setCreateOpen(true)}
            disabled={busy}
          >
            New Agent
          </Button>
        </Stack>
      </Stack>

      {error ? (
        <Box
          sx={{ mt: 2, p: 2, border: "1px solid", borderColor: "error.main" }}
        >
          <Typography color="error">{error}</Typography>
        </Box>
      ) : null}

      <Box
        sx={{
          mt: 2,
          border: "1px solid #e5e7eb",
          borderRadius: 1,
          overflow: "hidden",
        }}
      >
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>ID</TableCell>
              <TableCell>Agent Name</TableCell>
              <TableCell>Schema</TableCell>
              <TableCell>Updated</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {agents.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5}>
                  <Typography variant="body2" sx={{ opacity: 0.7 }}>
                    No agents yet.
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              agents.map((agent) => (
                <TableRow key={agent.id}>
                  <TableCell>{agent.id}</TableCell>
                  <TableCell>{agent.agentName}</TableCell>
                  <TableCell>
                    <code>{agent.schemaName}</code>
                  </TableCell>
                  <TableCell>
                    {new Date(agent.updatedAt).toLocaleString()}
                  </TableCell>
                  <TableCell align="right">
                    {/* <Stack direction="row" justifyContent="flex-end" gap={1}> */}
                    <Stack direction="row">
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => openEdit(agent.id)}
                        disabled={busy}
                      >
                        Edit
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => openRun(agent.id)}
                        disabled={busy}
                      >
                        Run
                      </Button>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Box>

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>New Agent</DialogTitle>
        <DialogContent>
          {/* <Stack gap={2} sx={{ mt: 1 }}> */}
          <Stack sx={{ mt: 1 }}>
            <TextField
              label="Agent Name"
              value={createAgentName}
              onChange={(e) => setCreateAgentName(e.target.value)}
              fullWidth
              autoFocus
            />
            <TextField
              label="Schema Name"
              helperText="Letters/numbers/underscore; start with letter/underscore."
              value={createSchemaName}
              onChange={(e) => setCreateSchemaName(e.target.value)}
              fullWidth
            />
            <Box
              sx={{
                height: 320,
                border: "1px solid #374151",
                borderRadius: 1,
                overflow: "hidden",
              }}
            >
              <Editor
                height="320px"
                language="javascript"
                theme="vs-dark"
                value={createCode}
                onChange={(v) => setCreateCode(v ?? "")}
                options={{ fontSize: 13, minimap: { enabled: false } }}
              />
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button variant="contained" onClick={onCreate} disabled={busy}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Edit Agent {editId ? `#${editId}` : ""}</DialogTitle>
        <DialogContent>
          {/* <Stack gap={2} sx={{ mt: 1 }}> */}
          <Stack sx={{ mt: 1 }}>
            <TextField
              label="Agent Name"
              value={editAgentName}
              onChange={(e) => setEditAgentName(e.target.value)}
              fullWidth
              autoFocus
            />
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              Schema:{" "}
              <code>{editId ? agentsById.get(editId)?.schemaName : ""}</code>
            </Typography>
            <Box
              sx={{
                height: 320,
                border: "1px solid #374151",
                borderRadius: 1,
                overflow: "hidden",
              }}
            >
              <Editor
                height="320px"
                language="javascript"
                theme="vs-dark"
                value={editCode}
                onChange={(v) => setEditCode(v ?? "")}
                options={{ fontSize: 13, minimap: { enabled: false } }}
              />
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditOpen(false)} color="inherit">
            Cancel
          </Button>
          <Button variant="contained" onClick={onSaveEdit} disabled={busy}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={runOpen}
        onClose={() => setRunOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Run Agent {runId ? `#${runId}` : ""}</DialogTitle>
        <DialogContent>
          {/* <Stack gap={2} sx={{ mt: 1 }}> */}
          <Stack sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ opacity: 0.8 }}>
              Agent:{" "}
              <strong>{runId ? agentsById.get(runId)?.agentName : ""}</strong> (
              <code>{runId ? agentsById.get(runId)?.schemaName : ""}</code>)
            </Typography>
            <TextField
              label="URL"
              value={runUrl}
              onChange={(e) => setRunUrl(e.target.value)}
              fullWidth
            />
            <Box
              sx={{
                border: "1px solid #e5e7eb",
                borderRadius: 1,
                p: 1.5,
                background: "#0b1020",
                color: "#e5e7eb",
                fontFamily:
                  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                fontSize: 12,
                minHeight: 140,
                whiteSpace: "pre-wrap",
                overflowX: "auto",
              }}
            >
              {runOutput || "Run output will appear here."}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRunOpen(false)} color="inherit">
            Close
          </Button>
          <Button variant="contained" onClick={onRun} disabled={busy}>
            Run
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
