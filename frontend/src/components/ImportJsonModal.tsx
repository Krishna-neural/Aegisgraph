import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { API_BASE, api } from "../lib/api";
import type { GraphValidateResponse } from "../types/api";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");

interface ImportJsonModalProps {
  open: boolean;
  backendConnected: boolean;
  busy?: boolean;
  onClose: () => void;
  onActivate: (rawGraph: { nodes: unknown; edges: unknown }, sourceLabel: string) => Promise<void>;
  onRestoreSample: () => Promise<void>;
}

/**
 * Strict JSON upload modal following the final blueprint:
 * choose file / paste JSON -> parse syntax -> POST /graph/validate -> preview or exact error -> POST /graph/import after confirmation.
 * No auto-conversion, no guessed types or labels, no local browser graph engine.
 */
export function ImportJsonModal({
  open,
  backendConnected,
  busy = false,
  onClose,
  onActivate,
  onRestoreSample,
}: ImportJsonModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [syntaxError, setSyntaxError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<GraphValidateResponse | null>(null);
  const [parsedPayload, setParsedPayload] = useState<{
    nodes: unknown;
    edges: unknown;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (!open) return null;

  const resetValidation = () => {
    setSyntaxError(null);
    setValidation(null);
    setParsedPayload(null);
    setSubmitError(null);
  };

  const handleClear = () => {
    setRawText("");
    setFileName(null);
    setFileReadError(null);
    resetValidation();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const validateText = async (text: string) => {
    resetValidation();
    const trimmed = text.trim();
    if (!trimmed) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      setSyntaxError(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : "parse error"}`,
      );
      return;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setSyntaxError(
        "Graph JSON must be an object with 'nodes' and 'edges' lists.",
      );
      return;
    }

    if (!backendConnected) {
      setSubmitError(`Backend disconnected. Start python start.py (${API_HOST}) to validate.`);
      return;
    }

    const obj = parsed as Record<string, unknown>;
    setValidating(true);
    try {
      const res = await api.validateGraph({ nodes: obj.nodes, edges: obj.edges });
      setValidation(res);
      if (res.valid) {
        setParsedPayload({ nodes: obj.nodes, edges: obj.edges });
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Validation request failed.",
      );
    } finally {
      setValidating(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileReadError(null);
    resetValidation();
    if (file.size > 5 * 1024 * 1024) {
      setFileReadError("File exceeds 5 MB limit.");
      return;
    }
    try {
      const text = await file.text();
      setRawText(text);
      setFileName(file.name);
      await validateText(text);
    } catch {
      setFileReadError(`Could not read '${file.name}'.`);
    }
  };

  const handleConfirmImport = async () => {
    if (!validation || !validation.valid || !parsedPayload) return;
    setSubmitError(null);
    try {
      await onActivate(parsedPayload, fileName || "uploaded.json");
      handleClear();
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to import graph.",
      );
    }
  };

  const handleRestoreClick = async () => {
    setSubmitError(null);
    try {
      await onRestoreSample();
      handleClear();
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to restore sample_org.json.",
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-json-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1117]/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-md border border-white/[0.1] bg-[#161B22] shadow-2xl">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1F6FEB]/15 text-[#58A6FF] ring-1 ring-inset ring-[#2F81F7]/30">
              <FileJson className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="import-json-title"
                className="text-[17px] font-semibold tracking-[-0.2px] text-[#E6EDF3]"
              >
                Upload graph JSON
              </h2>
              <p className="mt-0.5 text-[12px] text-[#8B949E]">
                Strict schema only (<span className="font-mono text-[#C9D1D9]">nodes</span> and{" "}
                <span className="font-mono text-[#C9D1D9]">edges</span>). Every{" "}
                <span className="font-mono text-[#C9D1D9]">tool</span> node must declare{" "}
                <span className="font-mono text-[#C9D1D9]">untrusted_input</span>,{" "}
                <span className="font-mono text-[#C9D1D9]">external</span>, and{" "}
                <span className="font-mono text-[#C9D1D9]">private_data</span> as booleans (
                <span className="font-mono text-[#C9D1D9]">true</span> /{" "}
                <span className="font-mono text-[#C9D1D9]">false</span>). Checked with{" "}
                <span className="font-mono text-[#C9D1D9]">POST /graph/validate</span> before
                activating via <span className="font-mono text-[#C9D1D9]">POST /graph/import</span>.
                Never upload real credentials.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || validating}
            onClick={onClose}
            aria-label="Close upload modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6E7681] transition-colors hover:bg-white/[0.06] hover:text-[#E6EDF3] disabled:opacity-45"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFile(e.dataTransfer.files[0]);
            }}
            className={`flex flex-col items-center justify-between gap-3 rounded-md border border-dashed px-4 py-4 transition-colors sm:flex-row ${
              isDragging
                ? "border-[#2F81F7] bg-[#1F6FEB]/[0.06]"
                : "border-white/[0.12] bg-white/[0.02]"
            }`}
          >
            <div className="flex items-center gap-3">
              <Upload className="h-4 w-4 shrink-0 text-[#58A6FF]" aria-hidden="true" />
              <div className="text-[12px]">
                <div className="font-medium text-[#E6EDF3]">
                  {fileName ? `Selected: ${fileName}` : "Drop a graph .json file here"}
                </div>
                <div className="text-[#6E7681]">
                  Max 500 nodes / 5,000 edges · tool nodes require boolean untrusted_input, external, and private_data
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={validating || busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F6FEB]/[0.14] px-3 py-1.5 text-[12px] font-medium text-[#79C0FF] ring-1 ring-inset ring-[#2F81F7]/40 transition-colors hover:bg-[#1F6FEB]/[0.22] disabled:opacity-45"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Choose file
              </button>
              <button
                type="button"
                disabled={!backendConnected || busy || validating}
                onClick={() => void handleRestoreClick()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] font-medium text-[#C9D1D9] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                sample_org.json
              </button>
            </div>
          </div>

          {/* Raw JSON textarea */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="graph-json-input"
                className="text-[12px] font-medium text-[#8B949E]"
              >
                JSON content
              </label>
              <div className="flex items-center gap-3">
                {rawText && (
                  <>
                    <button
                      type="button"
                      disabled={validating || !backendConnected}
                      onClick={() => void validateText(rawText)}
                      className="text-[11px] font-medium text-[#58A6FF] hover:underline disabled:opacity-45"
                    >
                      Validate
                    </button>
                    <button
                      type="button"
                      onClick={handleClear}
                      className="text-[11px] font-medium text-[#6E7681] hover:text-[#E6EDF3]"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>
            <textarea
              id="graph-json-input"
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                resetValidation();
                if (!e.target.value.trim()) setFileName(null);
              }}
              spellCheck={false}
              placeholder='{"nodes": [{"id": "agent_support", "type": "agent"}, {"id": "tool_mail", "type": "tool", "untrusted_input": true, "external": false, "private_data": false}], "edges": [{"source": "agent_support", "target": "tool_mail"}]}'
              className="h-44 w-full rounded-lg border border-white/[0.08] bg-[#0D1117] p-3 font-mono text-[12px] leading-5 text-[#E6EDF3] placeholder-[#484F58] focus:border-[#2F81F7]/70 focus:outline-none"
            />
          </div>

          {validating && (
            <div className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-3.5 py-2.5 text-[12px] text-[#C9D1D9]">
              <Loader2 className="h-4 w-4 animate-spin text-[#58A6FF]" />
              Validating with POST /graph/validate…
            </div>
          )}

          {/* Read, syntax, or request errors */}
          {(fileReadError || syntaxError || submitError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-[#F85149]/[0.1] px-3.5 py-2.5 text-[12px] text-[#FFA198] ring-1 ring-inset ring-[#F85149]/35"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F85149]" />
              <span className="font-mono">{submitError ?? syntaxError ?? fileReadError}</span>
            </div>
          )}

          {/* Exact backend validation error */}
          {validation && !validation.valid && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-[#F85149]/[0.1] px-4 py-3 text-[12px] text-[#FFA198] ring-1 ring-inset ring-[#F85149]/35"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F85149]" />
              <div className="space-y-1">
                <div className="font-semibold text-[#E6EDF3]">Validation failed</div>
                <div className="break-words whitespace-pre-wrap font-mono">{validation.error}</div>
                <div className="text-[11px] text-[#FFA198]/80">
                  Every tool node must set untrusted_input, external, and private_data to true or false. The active graph and audit log were not changed.
                </div>
              </div>
            </div>
          )}

          {/* Preview after valid POST /graph/validate */}
          {validation && validation.valid && (
            <div className="space-y-2 rounded-lg bg-[#3FB950]/[0.08] px-4 py-3 text-[12px] text-[#7EE787] ring-1 ring-inset ring-[#3FB950]/30">
              <div className="flex items-center gap-2 font-semibold text-[#E6EDF3]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3FB950]" />
                Valid graph — ready to activate
              </div>
              <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#7EE787]/80">
                    Nodes
                  </dt>
                  <dd className="font-mono text-[15px] font-semibold text-[#E6EDF3]">
                    {validation.nodes}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#7EE787]/80">
                    Edges
                  </dt>
                  <dd className="font-mono text-[15px] font-semibold text-[#E6EDF3]">
                    {validation.edges}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-[10px] uppercase tracking-wider text-[#7EE787]/80">
                    Critical secrets
                  </dt>
                  <dd className="font-mono text-[12px] text-[#E6EDF3]">
                    {validation.critical_secrets.length > 0
                      ? validation.critical_secrets.join(", ")
                      : "None"}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-6 py-3.5">
          <span className="text-[11px] text-[#6E7681]">
            Activating clears sessions, inbox, and replies, keeps the audit log, and turns Guard ON.
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busy || validating}
              onClick={onClose}
              className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5 text-[12px] font-medium text-[#C9D1D9] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!validation || !validation.valid || !backendConnected || busy || validating}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F6FEB] px-4 py-1.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Activate graph
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
