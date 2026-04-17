"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Tooltip,
} from "@mui/material";
import {
  ChevronDown,
  ChevronRight,
  CopyMinus,
  FilePlusCorner,
  Files,
  FolderPlus,
} from "lucide-react";

const Editor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
});

type NodeType = "file" | "folder";

type ExplorerNode = {
  id: string;
  name: string;
  type: NodeType;
  parentId: string | null;
  language?: string;
  content?: string;
};

const STORAGE_KEY = "web-ide-explorer-state-v1";

type PersistedState = {
  nodes: ExplorerNode[];
  activeFileId: string;
  openFileIds: string[];
  expandedFolderIds: string[];
};

type PendingCreate = {
  type: NodeType;
  parentId: string | null;
  depth: number;
};

type ExplorerContextMenu = {
  x: number;
  y: number;
  nodeId: string;
};

function handleEditorDidMount(monaco: typeof import("monaco-editor")) {
  monaco.languages.registerCompletionItemProvider("javascript", {
    provideCompletionItems: (model, position) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      return {
        suggestions: [
          {
            label: "log",
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: "console.log($1)",
            insertTextRules:
              monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
        ],
      };
    },
  });
}

function inferLanguage(fileName: string): string {
  const extension = fileName.split(".").pop()?.toLowerCase();
  switch (extension) {
    case "ts":
      return "typescript";
    case "tsx":
      return "typescript";
    case "js":
      return "javascript";
    case "jsx":
      return "javascript";
    case "json":
      return "json";
    case "html":
      return "html";
    case "css":
      return "css";
    case "md":
      return "markdown";
    default:
      return "plaintext";
  }
}

function getFileExtension(fileName: string): string {
  const parts = fileName.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

function getFileIcon(fileName: string): React.ReactNode {
  const ext = getFileExtension(fileName);
  const lower = fileName.toLowerCase();
  const iconClass = "w-4 h-4 shrink-0";

  if (lower === "jsconfig.json")
    return (
      <img src="/icons/jsconfig.svg" alt="jsconfig" className={iconClass} />
    );
  if (lower === "tsconfig.json")
    return (
      <img src="/icons/tsconfig.svg" alt="tsconfig" className={iconClass} />
    );
  if (ext === "lock" || lower === "package-lock.json")
    return <img src="/icons/lock.svg" alt="lock" className={iconClass} />;

  switch (ext) {
    case "js":
    case "jsx":
      return <img src="/icons/js.svg" alt="js" className={iconClass} />;
    case "ts":
      return <img src="/icons/ts.svg" alt="ts" className={iconClass} />;
    case "tsx":
      return <img src="/icons/tsx.svg" alt="tsx" className={iconClass} />;
    case "json":
      return <img src="/icons/json.svg" alt="json" className={iconClass} />;
    case "html":
      return <img src="/icons/html.svg" alt="html" className={iconClass} />;
    case "css":
      return <img src="/icons/css.svg" alt="css" className={iconClass} />;
    case "scss":
      return <img src="/icons/scss.svg" alt="scss" className={iconClass} />;
    case "md":
      return <img src="/icons/md.svg" alt="md" className={iconClass} />;
    case "yml":
    case "yaml":
      return <img src="/icons/yaml.svg" alt="yaml" className={iconClass} />;
    case "xml":
      return <img src="/icons/xml.svg" alt="xml" className={iconClass} />;
    case "svg":
      return <img src="/icons/svg.svg" alt="svg" className={iconClass} />;
    case "png":
    case "jpg":
    case "jpeg":
    case "gif":
    case "webp":
      return <img src="/icons/image.svg" alt="image" className={iconClass} />;
    default:
      return <img src="/icons/file.svg" alt="file" className={iconClass} />;
  }
}

function defaultNodes(): ExplorerNode[] {
  return [
    { id: "root-src", name: "src", type: "folder", parentId: null },
    {
      id: "index-js",
      name: "index.js",
      type: "file",
      parentId: "root-src",
      language: "javascript",
      content: "console.log('Hello world');",
    },
    {
      id: "readme-md",
      name: "README.md",
      type: "file",
      parentId: null,
      language: "markdown",
      content: "# Web IDE\n\nStart building here.",
    },
  ];
}

export default function IDE() {
  const [nodes, setNodes] = useState<ExplorerNode[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>("");
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [openFileIds, setOpenFileIds] = useState<string[]>([]);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(
    new Set<string>()
  );
  const [isExplorerOpen, setIsExplorerOpen] = useState(true);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(
    null
  );
  const [pendingName, setPendingName] = useState("");
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [contextMenu, setContextMenu] = useState<ExplorerContextMenu | null>(
    null
  );
  const [deleteTargetNodeId, setDeleteTargetNodeId] = useState<string | null>(
    null
  );

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as PersistedState;
      setNodes(parsed.nodes);
      setActiveFileId(parsed.activeFileId);
      setSelectedNodeId(parsed.activeFileId);
      setOpenFileIds(parsed.openFileIds);
      setExpandedFolderIds(new Set(parsed.expandedFolderIds));
    } else {
      const initialNodes = defaultNodes();
      setNodes(initialNodes);
      setActiveFileId("index-js");
      setSelectedNodeId("index-js");
      setOpenFileIds(["index-js"]);
      setExpandedFolderIds(new Set(["root-src"]));
    }
  }, []);

  useEffect(() => {
    if (nodes.length) {
      const stateToPersist: PersistedState = {
        nodes,
        activeFileId,
        openFileIds,
        expandedFolderIds: Array.from(expandedFolderIds),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToPersist));
    }
  }, [nodes, activeFileId, openFileIds, expandedFolderIds]);

  const nodesById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes]
  );

  const activeFile = nodesById.get(activeFileId);

  const openFiles = openFileIds
    .map((id) => nodesById.get(id))
    .filter((node): node is ExplorerNode => node?.type === "file");

  const sortedChildren = (parentId: string | null) =>
    nodes
      .filter((node) => node.parentId === parentId)
      .sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === "folder" ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

  const updateContent = (value: string = "") => {
    setNodes((prev) =>
      prev.map((node) =>
        node.id === activeFileId && node.type === "file"
          ? { ...node, content: value }
          : node
      )
    );
  };

  const openFile = (fileId: string) => {
    setActiveFileId(fileId);
    setSelectedNodeId(fileId);
    setOpenFileIds((prev) =>
      prev.includes(fileId) ? prev : [...prev, fileId]
    );
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const getParentFolderForCreate = (): string | null => {
    const selected = nodesById.get(selectedNodeId);
    if (!selected) {
      return null;
    }
    return selected.type === "folder" ? selected.id : selected.parentId;
  };

  const getDepthForParent = (parentId: string | null): number => {
    let depth = 0;
    let current = parentId;
    while (current) {
      const parent = nodesById.get(current);
      if (!parent) {
        break;
      }
      depth += 1;
      current = parent.parentId;
    }
    return depth;
  };

  const createNode = (type: NodeType) => {
    const parentId = getParentFolderForCreate();
    const depth = getDepthForParent(parentId);

    if (parentId) {
      setExpandedFolderIds((prev) => new Set(prev).add(parentId));
    }

    setPendingName("");
    setPendingCreate({ type, parentId, depth });
  };

  const commitCreateNode = () => {
    if (!pendingCreate) {
      return;
    }

    const name = pendingName.trim();
    if (!name) {
      setPendingCreate(null);
      setPendingName("");
      return;
    }

    const id = crypto.randomUUID();
    const newNode: ExplorerNode =
      pendingCreate.type === "file"
        ? {
            id,
            name,
            type: pendingCreate.type,
            parentId: pendingCreate.parentId,
            language: inferLanguage(name),
            content: "",
          }
        : {
            id,
            name,
            type: pendingCreate.type,
            parentId: pendingCreate.parentId,
          };

    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(id);

    if (pendingCreate.type === "folder") {
      setExpandedFolderIds((prev) => new Set(prev).add(id));
    } else {
      openFile(id);
    }

    setPendingCreate(null);
    setPendingName("");
  };

  const startRenameNode = (nodeId: string) => {
    const selected = nodesById.get(nodeId);
    if (!selected) {
      return;
    }

    setEditingNodeId(selected.id);
    setEditingName(selected.name);
  };

  const commitRenameNode = () => {
    if (!editingNodeId) {
      return;
    }

    const nextName = editingName.trim();
    if (!nextName) {
      setEditingNodeId(null);
      setEditingName("");
      return;
    }

    setNodes((prev) =>
      prev.map((node) =>
        node.id === editingNodeId
          ? {
              ...node,
              name: nextName,
              ...(node.type === "file"
                ? { language: inferLanguage(nextName) }
                : {}),
            }
          : node
      )
    );
    setEditingNodeId(null);
    setEditingName("");
  };

  const performDeleteNode = (nodeId: string) => {
    const selected = nodesById.get(nodeId);
    if (!selected) {
      return;
    }

    const idsToDelete = new Set<string>();
    const stack = [selected.id];
    while (stack.length) {
      const current = stack.pop() as string;
      idsToDelete.add(current);
      for (const node of nodes) {
        if (node.parentId === current) {
          stack.push(node.id);
        }
      }
    }

    const remainingNodes = nodes.filter((node) => !idsToDelete.has(node.id));
    const remainingFiles = remainingNodes.filter(
      (node) => node.type === "file"
    );
    const nextActiveFileId = idsToDelete.has(activeFileId)
      ? remainingFiles[0]?.id ?? ""
      : activeFileId;

    setNodes(remainingNodes);
    setOpenFileIds((prev) => prev.filter((id) => !idsToDelete.has(id)));
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      idsToDelete.forEach((id) => next.delete(id));
      return next;
    });
    setSelectedNodeId(nextActiveFileId);
    setActiveFileId(nextActiveFileId);
  };

  const closeTab = (fileId: string) => {
    setOpenFileIds((prev) => {
      const next = prev.filter((id) => id !== fileId);
      if (activeFileId === fileId) {
        setActiveFileId(next[0] ?? "");
      }
      return next;
    });
  };

  const renderTree = (parentId: string | null, depth = 0) => {
    const children = sortedChildren(parentId).map((node) => {
      const isFolder = node.type === "folder";
      const isExpanded = isFolder && expandedFolderIds.has(node.id);
      const isSelected = selectedNodeId === node.id;

      return (
        <div key={node.id}>
          <div
            className={`flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 ${
              isSelected ? "bg-gray-700" : "hover:bg-gray-800"
            }`}
            style={{ paddingLeft: `${depth * 14 + 4}px` }}
            onClick={() => {
              setSelectedNodeId(node.id);
              if (isFolder) {
                toggleFolder(node.id);
              } else {
                openFile(node.id);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setSelectedNodeId(node.id);
              setContextMenu({
                x: e.clientX,
                y: e.clientY,
                nodeId: node.id,
              });
            }}
          >
            <span className="w-4 text-center text-xs">
              {isFolder &&
                (isExpanded ? (
                  <ChevronDown size="16" strokeWidth={1.5} />
                ) : (
                  <ChevronRight size="16" strokeWidth={1.5} />
                ))}
            </span>
            <span className="inline-flex h-4 w-4 items-center justify-center shrink-0">
              {isFolder ? (
                isExpanded ? (
                  <img
                    src="/icons/folder-javascript.svg"
                    alt="folder"
                    className="w-4 h-4"
                  />
                ) : (
                  <img
                    src="/icons/folder-javascript.svg"
                    alt="folder"
                    className="w-4 h-4"
                  />
                )
              ) : (
                getFileIcon(node.name)
              )}
            </span>
            {editingNodeId === node.id ? (
              <input
                autoFocus
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    commitRenameNode();
                  }
                  if (e.key === "Escape") {
                    setEditingNodeId(null);
                    setEditingName("");
                  }
                }}
                onBlur={commitRenameNode}
                className="w-full bg-transparent text-sm outline-none"
              />
            ) : (
              <span className="truncate">{node.name}</span>
            )}
          </div>

          {isFolder && isExpanded ? renderTree(node.id, depth + 1) : null}
        </div>
      );
    });

    if (pendingCreate && pendingCreate.parentId === parentId) {
      children.push(
        <div
          key="pending-create"
          className="flex items-center gap-1 rounded bg-gray-800 px-1 py-0.5"
          style={{ paddingLeft: `${pendingCreate.depth * 14 + 22}px` }}
        >
          <span
            className={
              pendingCreate.type === "folder"
                ? "inline-flex h-4 min-w-4 items-center justify-center"
                : "inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[9px] font-semibold leading-none text-white"
            }
          >
            {pendingCreate.type === "folder" ? (
              <img
                src="/icons/folder-javascript.svg"
                alt="folder"
                className="w-4 h-4"
              />
            ) : (
              // <img src="/icons/file.svg" alt="file" className="w-4 h-4" />
              <svg
                fill="none"
                viewBox="0 0 16 16"
                xmlns="http://www.w3.org/2000/svg"
                className="w-4 h-4"
              >
                <path
                  d="M14.5 13.5V5.41a1 1 0 0 0-.3-.7L9.8.29A1 1 0 0 0 9.08 0H1.5v13.5A2.5 2.5 0 0 0 4 16h8a2.5 2.5 0 0 0 2.5-2.5m-1.5 0v-7H8v-5H3v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1M9.5 5V2.12L12.38 5zM5.13 5h-.62v1.25h2.12V5zm-.62 3h7.12v1.25H4.5zm.62 3h-.62v1.25h7.12V11z"
                  clip-rule="evenodd"
                  fill="#fff"
                  fill-rule="evenodd"
                />
              </svg>
            )}
          </span>
          <input
            autoFocus
            value={pendingName}
            onChange={(e) => setPendingName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitCreateNode();
              }
              if (e.key === "Escape") {
                setPendingCreate(null);
                setPendingName("");
              }
            }}
            onBlur={() => {
              setPendingCreate(null);
              setPendingName("");
            }}
            className="w-full bg-transparent text-sm outline-none"
            placeholder={
              pendingCreate.type === "folder" ? "folder name" : "file name.ext"
            }
          />
        </div>
      );
    }

    return children;
  };

  return (
    <div className="flex h-screen w-full">
      {/* Sidebar */}
      <div className="flex flex-col items-center bg-[#23272e] w-12 py-2 border-r border-gray-800">
        <Tooltip
          title={isExplorerOpen ? "Hide Explorer" : "Show Explorer"}
          placement="right"
        >
          <button
            className="mb-2 p-2 rounded"
            onClick={() => setIsExplorerOpen((prev) => !prev)}
          >
            <Files
              size={28}
              strokeWidth={1.5}
              className={
                isExplorerOpen
                  ? "text-[#e5e7eb]"
                  : "text-[#9ca3af] hover:text-[#e5e7eb]"
              }
            />
          </button>
        </Tooltip>
        {/* Add more sidebar icons here if needed */}
      </div>
      {/* Explorer Panel */}
      {isExplorerOpen && (
        <div className="w-64 bg-gray-900 p-2 text-white border-r border-gray-800 flex flex-col">
          <div className="mb-2 flex items-center justify-between border-b border-gray-700 pb-2">
            <span className="text-sm font-semibold">Explorer</span>
            <div className="flex gap-2.5">
              <Tooltip title="New File">
                <FilePlusCorner
                  size="20"
                  strokeWidth={1.5}
                  onClick={() => createNode("file")}
                  className="color-[#e5e7eb]"
                />
              </Tooltip>
              <Tooltip title="New Folder">
                <FolderPlus
                  size="20"
                  strokeWidth={1.5}
                  onClick={() => createNode("folder")}
                  className="color-[#e5e7eb]"
                />
              </Tooltip>
              <Tooltip title="Collapse Folders In Explorer">
                <CopyMinus
                  size="20"
                  strokeWidth={1.5}
                  onClick={() => setExpandedFolderIds(new Set())}
                />
              </Tooltip>
            </div>
          </div>
          <div className="overflow-y-auto text-sm flex-1">
            {renderTree(null)}
          </div>
        </div>
      )}
      {/* Main Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <div className="flex min-h-9 items-center bg-gray-800 text-white">
          {openFiles.map((file) => (
            <div
              key={file.id}
              className={`flex items-center gap-2 border-r border-gray-700 px-3 py-1 ${
                file.id === activeFileId
                  ? "bg-gray-700"
                  : "hover:bg-gray-700/60"
              }`}
            >
              <button
                type="button"
                className="flex cursor-pointer items-center gap-1"
                onClick={() => openFile(file.id)}
              >
                {/* <span
                  className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[9px] font-semibold leading-none ${
                    getFileIconInfo(file.name).className
                  }`}
                >
                  {getFileIconInfo(file.name).text}
                </span> */}
                <span className="inline-flex h-4 w-4 items-center justify-center">
                  {getFileIcon(file.name)}
                </span>
                {file.name}
              </button>
              <IconButton
                size="small"
                onClick={() => closeTab(file.id)}
                sx={{ color: "#d1d5db", "&:hover": { color: "#fff" } }}
              >
                <span className="text-xs">x</span>
              </IconButton>
            </div>
          ))}
        </div>
        {activeFile?.type === "file" ? (
          <Editor
            height="100%"
            language={activeFile.language}
            value={activeFile.content}
            theme="vs-dark"
            onChange={(val) => updateContent(val || "")}
            onMount={(_, monaco) => handleEditorDidMount(monaco)}
            options={{ fontSize: 14, minimap: { enabled: false } }}
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-[#1e1e1e] text-gray-300">
            Select a file from explorer to start editing.
          </div>
        )}
      </div>

      <Menu
        open={Boolean(contextMenu)}
        onClose={() => setContextMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={
          contextMenu ? { top: contextMenu.y, left: contextMenu.x } : undefined
        }
        slotProps={{
          paper: {
            sx: {
              backgroundColor: "#252526",
              border: "1px solid #374151",
              color: "#f3f4f6",
              minWidth: 140,
            },
          },
        }}
      >
        <MenuItem
          onClick={() => {
            if (contextMenu) {
              startRenameNode(contextMenu.nodeId);
            }
            setContextMenu(null);
          }}
        >
          Rename
        </MenuItem>
        <MenuItem
          sx={{ color: "#fca5a5" }}
          onClick={() => {
            if (contextMenu) {
              setDeleteTargetNodeId(contextMenu.nodeId);
            }
            setContextMenu(null);
          }}
        >
          Delete
        </MenuItem>
      </Menu>

      <Dialog
        open={Boolean(deleteTargetNodeId)}
        onClose={() => setDeleteTargetNodeId(null)}
      >
        <DialogTitle>Delete item?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This will permanently delete{" "}
            <strong>
              {nodesById.get(deleteTargetNodeId ?? "")?.name ?? "this item"}
            </strong>
            . If it is a folder, all nested files and folders will also be
            deleted.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTargetNodeId(null)} color="inherit">
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              if (deleteTargetNodeId) {
                performDeleteNode(deleteTargetNodeId);
              }
              setDeleteTargetNodeId(null);
            }}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
