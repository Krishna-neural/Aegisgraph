import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, Download, FileJson, Upload, X } from "lucide-react";
import type { GraphResponse } from "../types/api";

interface ImportGraphModalProps {
  open: boolean;
  currentGraph: GraphResponse | null;
  busy: boolean;
  onClose: () => void;
  onImport: (graph: GraphResponse) => Promise<void>;
}

const VALID_TYPES = new Set(["user", "device", "agent", "token", "tool", "secret"]);

const SAMPLE_GRAPH: GraphResponse = {
  nodes: [
    { id: "user_analyst", label: "Security Analyst", type: "user" },
    { id: "agent_ops", label: "Ops Assistant", type: "agent" },
    { id: "tok_ops", label: "Ops Token", type: "token" },
    { id: "tool_db", label: "Database Reader", type: "tool", untrusted_input: false, external: false, allow: [] },
    { id: "tool_webhook", label: "Alert Webhook", type: "tool", untrusted_input: false, external: true, allow: [] },
    { id: "res_customer_pii", label: "CUSTOMER_PII_DB", type: "secret", sensitivity: "critical" },
  ],
  edges: [
    { source: "user_analyst", target: "tok_ops", revocable: true },
    { source: "agent_ops", target: "tok_ops", revocable: true },
    { source: "agent_ops", target: "tool_webhook", revocable: true },
    { source: "tok_ops", target: "tool_db", revocable: true },
    { source: "tool_db", target: "res_customer_pii", revocable: false },
  ],
};

function parseAndValidate(rawText: string): {
  graph: GraphResponse | null;
  error: string | null;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { graph: null, error: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      graph: null,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : "Could not parse"}`,
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { graph: null, error: 'Root JSON must be an object with "nodes" and "edges" arrays.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    return { graph: null, error: 'JSON must include both "nodes" and "edges" arrays.' };
  }
  const nodeIds = new Set<string>();
  for (let i = 0; i < obj.nodes.length; i += 1) {
    const n = obj.nodes[i] as Record<string, unknown>;
    if (!n || typeof n !== "object" || typeof n.id !== "string" || !n.id.trim()) {
      return { graph: null, error: `nodes[${i}]: missing non-empty string "id".` };
    }
    if (nodeIds.has(n.id)) {
      return { graph: null, error: `Duplicate node id: "${n.id}".` };
    }
    if (typeof n.type !== "string" || !VALID_TYPES.has(n.type)) {
      return {
        graph: null,
        error: `nodes["${n.id}"]: invalid "type" (allowed: user, device, agent, token, tool, secret).`,
      };
    }
    nodeIds.add(n.id);
  }

  for (let i = 0; i < obj.edges.length; i += 1) {
    const e = obj.edges[i] as Record<string, unknown>;
    if (!e || typeof e !== "object" || typeof e.source !== "string" || typeof e.target !== "string") {
      return { graph: null, error: `edges[${i}]: must have string "source" and "target".` };
    }
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) {
      return { graph: null, error: `edges[${i}]: references unknown node "${e.source}" -> "${e.target}".` };
    }
  }

  return {
    graph: {
      nodes: obj.nodes as GraphResponse["nodes"],
      edges: obj.edges as GraphResponse["edges"],
    },
    error: null,
  };
}

export function ImportGraphModal({
  open,
  currentGraph,
  busy,
  onClose,
  onImport,
}: ImportGraphModalProps) {
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, busy, onClose]);

  const { graph: previewGraph, error: parseError } = useMemo(
    () => parseAndValidate(rawText),
    [rawText],
  );

  if (!open) return null;

  const loadFile = (file: File) => {
    if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
      setSubmitError("Please select a .json file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(typeof reader.result === "string" ? reader.result : "");
      setFileName(file.name);
      setSubmitError(null);
    };
    reader.onerror = () => {
      setSubmitError("Failed to read file.");
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleExportCurrent = () => {
    if (!currentGraph) return;
    const blob = new Blob([JSON.stringify(currentGraph, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aegisgraph.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmit = async () => {
    if (!previewGraph) return;
    setSubmitError(null);
    try {
      await onImport(previewGraph);
      setRawText("");
      setFileName(null);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Failed to import graph.");
    }
  };

  const activeError = submitError || parseError;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-graph-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
    >
      <button
        type="button"
        aria-label="Close import modal"
        onClick={onClose}
        disabled={busy}
        className="fixed inset-0 bg-[#171717]/40 backdrop-blur-[2px]"
      />
      <div className="animate-modal-in relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden border border-[#171717] bg-[#FFFFFF] shadow-[10px_10px_0_rgba(23,23,23,0.12)]">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#171717] bg-[#F7F7F2] px-6 py-4">
          <div>
            <div className="neo-kicker text-[#354BFF]">Graph Input / JSON</div>
            <h2 id="import-graph-title" className="neo-display mt-0.5 text-[24px] font-bold text-[#171717]">
              Import Permission Graph
            </h2>
            <p className="mt-1 text-[12px] text-[#52524E]">
              Upload or paste a JSON graph matching <span className="font-mono text-[#171717]">sample_org.json</span> (<span className="font-mono">nodes</span> &amp; <span className="font-mono">edges</span>).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-[#171717]/25 bg-[#FFFFFF] text-[#171717] hover:border-[#171717]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          {/* File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-6 py-6 text-center transition-colors ${
              dragging
                ? "border-[#354BFF] bg-[#EAEDFF]"
                : "border-[#171717]/35 bg-[#F7F7F2] hover:border-[#171717]"
            }`}
          >
            <Upload className={`h-5 w-5 ${dragging ? "text-[#354BFF]" : "text-[#171717]"}`} />
            <div className="text-[13px] font-semibold text-[#171717]">
              {fileName ? `Loaded: ${fileName}` : "Drop a .json file here, or click to browse"}
            </div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-[#787872]">
              Supports user · device · agent · token · tool · secret
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) loadFile(file);
                e.target.value = "";
              }}
            />
          </div>

          {/* Utility Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="neo-kicker">Or paste JSON directly</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setRawText(JSON.stringify(SAMPLE_GRAPH, null, 2));
                  setFileName("sample_custom_org.json");
                  setSubmitError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#171717]/25 bg-[#FFFFFF] px-2.5 py-1 font-mono text-[11px] font-medium text-[#171717] hover:border-[#171717]"
              >
                <FileJson className="h-3.5 w-3.5 text-[#354BFF]" />
                Load sample
              </button>
              {currentGraph && (
                <button
                  type="button"
                  onClick={handleExportCurrent}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-[#171717]/25 bg-[#FFFFFF] px-2.5 py-1 font-mono text-[11px] font-medium text-[#171717] hover:border-[#171717]"
                >
                  <Download className="h-3.5 w-3.5 text-[#171717]" />
                  Export current
                </button>
              )}
            </div>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setFileName(null);
              setSubmitError(null);
            }}
            spellCheck={false}
            rows={9}
            placeholder={`{\n  "nodes": [\n    { "id": "agent_ops", "label": "Ops Bot", "type": "agent" }\n  ],\n  "edges": []\n}`}
            className="w-full rounded-sm border border-[#171717]/25 bg-[#F7F7F2] p-3 font-mono text-[12px] leading-5 text-[#171717] placeholder-[#787872] focus:border-[#354BFF] focus:outline-none"
          />

          {/* Live Validation Banner */}
          {activeError && (
            <div className="flex items-start gap-2 border border-[#C92A2A] bg-[#FDECEC] px-3.5 py-2.5 text-[12px] text-[#C92A2A]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{activeError}</span>
            </div>
          )}

          {!activeError && previewGraph && (
            <div className="flex items-center justify-between gap-2 border border-[#171717] bg-[#D7F36A] px-3.5 py-2.5 text-[12px] font-semibold text-[#171717]">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Valid graph JSON ready to import
              </span>
              <span className="font-mono text-[11px]">
                {previewGraph.nodes.length} nodes · {previewGraph.edges.length} edges
              </span>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-end gap-2.5 border-t border-[#171717] bg-[#F7F7F2] px-6 py-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-sm border border-[#171717]/30 bg-[#FFFFFF] px-4 py-2 text-[13px] font-medium text-[#171717] hover:border-[#171717]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !previewGraph}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 rounded-sm bg-[#354BFF] px-5 py-2 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0] disabled:opacity-45"
          >
            <Upload className="h-3.5 w-3.5" />
            {busy ? "Importing…" : "Load into AegisGraph"}
          </button>
        </footer>
      </div>
    </div>
  );
}
