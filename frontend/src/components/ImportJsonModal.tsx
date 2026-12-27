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
      setSubmitError(`Backend disconnected. Start Uvicorn on ${API_HOST} to validate.`);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#101013] shadow-2xl">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E2B96F]/[0.12] text-[#E2B96F] ring-1 ring-inset ring-[#E2B96F]/30">
              <FileJson className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="import-json-title"
                className="text-[17px] font-semibold tracking-[-0.2px] text-[#FAFAFA]"
              >
                Upload graph JSON
              </h2>
              <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
                Strict schema only (<span className="font-mono text-[#D4D4D8]">nodes</span> and{" "}
                <span className="font-mono text-[#D4D4D8]">edges</span>). Every{" "}
                <span className="font-mono text-[#D4D4D8]">tool</span> node must declare{" "}
                <span className="font-mono text-[#D4D4D8]">untrusted_input</span>,{" "}
                <span className="font-mono text-[#D4D4D8]">external</span>, and{" "}
                <span className="font-mono text-[#D4D4D8]">private_data</span> as booleans (
                <span className="font-mono text-[#D4D4D8]">true</span> /{" "}
                <span className="font-mono text-[#D4D4D8]">false</span>). Checked with{" "}
                <span className="font-mono text-[#D4D4D8]">POST /graph/validate</span> before
                activating via <span className="font-mono text-[#D4D4D8]">POST /graph/import</span>.
                Never upload real credentials.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || validating}
            onClick={onClose}
            aria-label="Close upload modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#71717A] transition-colors hover:bg-white/[0.06] hover:text-[#FAFAFA] disabled:opacity-45"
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
            className={`flex flex-col items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-4 transition-colors sm:flex-row ${
              isDragging
                ? "border-[#E2B96F] bg-[#E2B96F]/[0.06]"
                : "border-white/[0.12] bg-white/[0.02]"
            }`}
          >
            <div className="flex items-center gap-3">
              <Upload className="h-4 w-4 shrink-0 text-[#E2B96F]" aria-hidden="true" />
              <div className="text-[12px]">
                <div className="font-medium text-[#FAFAFA]">
                  {fileName ? `Selected: ${fileName}` : "Drop a graph .json file here"}
                </div>
                <div className="text-[#71717A]">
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F]/[0.14] px-3 py-1.5 text-[12px] font-medium text-[#F5DFB0] ring-1 ring-inset ring-[#E2B96F]/40 transition-colors hover:bg-[#E2B96F]/[0.22] disabled:opacity-45"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Choose file
              </button>
              <button
                type="button"
                disabled={!backendConnected || busy || validating}
                onClick={() => void handleRestoreClick()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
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
                className="text-[12px] font-medium text-[#9E9EA9]"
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
                      className="text-[11px] font-medium text-[#E2B96F] hover:underline disabled:opacity-45"
                    >
                      Validate
                    </button>
                    <button
                      type="button"
                      onClick={handleClear}
                      className="text-[11px] font-medium text-[#71717A] hover:text-[#FAFAFA]"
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
              className="h-44 w-full rounded-lg border border-white/[0.08] bg-[#09090B] p-3 font-mono text-[12px] leading-5 text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F]/70 focus:outline-none"
            />
          </div>

          {validating && (
            <div className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-3.5 py-2.5 text-[12px] text-[#D4D4D8]">
              <Loader2 className="h-4 w-4 animate-spin text-[#E2B96F]" />
              Validating with POST /graph/validate…
            </div>
          )}

          {/* Read, syntax, or request errors */}
          {(fileReadError || syntaxError || submitError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-[#EF4444]/[0.1] px-3.5 py-2.5 text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span className="font-mono">{submitError ?? syntaxError ?? fileReadError}</span>
            </div>
          )}

          {/* Exact backend validation error */}
          {validation && !validation.valid && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-[#EF4444]/[0.1] px-4 py-3 text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <div className="space-y-1">
                <div className="font-semibold text-[#FAFAFA]">Validation failed</div>
                <div className="break-words whitespace-pre-wrap font-mono">{validation.error}</div>
                <div className="text-[11px] text-[#FCA5A5]/80">
                  Every tool node must set untrusted_input, external, and private_data to true or false. The active graph and audit log were not changed.
                </div>
              </div>
            </div>
          )}

          {/* Preview after valid POST /graph/validate */}
          {validation && validation.valid && (
            <div className="space-y-2 rounded-lg bg-[#22C55E]/[0.08] px-4 py-3 text-[12px] text-[#86EFAC] ring-1 ring-inset ring-[#22C55E]/30">
              <div className="flex items-center gap-2 font-semibold text-[#FAFAFA]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                Valid graph — ready to activate
              </div>
              <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#86EFAC]/80">
                    Nodes
                  </dt>
                  <dd className="font-mono text-[15px] font-semibold text-[#FAFAFA]">
                    {validation.nodes}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#86EFAC]/80">
                    Edges
                  </dt>
                  <dd className="font-mono text-[15px] font-semibold text-[#FAFAFA]">
                    {validation.edges}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-[10px] uppercase tracking-wider text-[#86EFAC]/80">
                    Critical secrets
                  </dt>
                  <dd className="font-mono text-[12px] text-[#FAFAFA]">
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
          <span className="text-[11px] text-[#71717A]">
            Activating clears sessions, inbox, and replies, keeps the audit log, and turns Guard ON.
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busy || validating}
              onClick={onClose}
              className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!validation || !validation.valid || !backendConnected || busy || validating}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F] px-4 py-1.5 text-[12px] font-semibold text-[#140F05] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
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
