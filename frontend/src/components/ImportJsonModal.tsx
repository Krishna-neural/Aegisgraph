import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileJson,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import type { GraphResponse } from "../types/api";
import {
  parseAndAdaptGraphJson,
  toBackendGraphPayload,
} from "../lib/blastmapAdapter";
import { SAMPLE_ORG_GRAPH } from "../lib/sampleOrgGraph";

interface ImportJsonModalProps {
  open: boolean;
  backendConnected: boolean;
  busy?: boolean;
  onClose: () => void;
  onImport: (graph: GraphResponse, sourceLabel: string) => Promise<void>;
}

export function ImportJsonModal({
  open,
  backendConnected,
  busy = false,
  onClose,
  onImport,
}: ImportJsonModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const result = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseAndAdaptGraphJson(rawText);
  }, [rawText]);

  const criticalCount = useMemo(
    () =>
      result?.graph
        ? result.graph.nodes.filter(
            (n) => n.type === "secret" && n.sensitivity === "critical",
          ).length
        : 0,
    [result],
  );

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileReadError(null);
    setSubmitError(null);
    if (file.size > 5 * 1024 * 1024) {
      setFileReadError("File exceeds 5 MB limit.");
      return;
    }
    try {
      const text = await file.text();
      setRawText(text);
      setFileName(file.name);
    } catch {
      setFileReadError(`Could not read '${file.name}'.`);
    }
  };

  const handleLoadSample = () => {
    setFileReadError(null);
    setSubmitError(null);
    setFileName("sample_org.json");
    setRawText(JSON.stringify(toBackendGraphPayload(SAMPLE_ORG_GRAPH), null, 2));
  };

  const handleClear = () => {
    setRawText("");
    setFileName(null);
    setFileReadError(null);
    setSubmitError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleApplyImport = async () => {
    const check = parseAndAdaptGraphJson(rawText);
    if (!check.ok || !check.graph) return;
    setSubmitError(null);
    try {
      await onImport(check.graph, fileName || "uploaded.json");
      handleClear();
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to load uploaded JSON graph.",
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
                Upload JSON
              </h2>
              <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
                Auto-converts graphs, React Flow exports, IAM/entity lists, edge lists,
                and scenario files (<span className="font-mono text-[#D4D4D8]">attacks.json</span>,{" "}
                <span className="font-mono text-[#D4D4D8]">benign.json</span>).
                {backendConnected
                  ? " Updates Overview, Graph, Revocations, and Guard live."
                  : " Backend offline — opens in local sandbox."}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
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
                  {fileName ? `Loaded: ${fileName}` : "Drop any .json file here"}
                </div>
                <div className="text-[#71717A]">
                  Nodes/edges, aliases, entities/IAM, edge arrays, or scenario steps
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
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F]/[0.14] px-3 py-1.5 text-[12px] font-medium text-[#F5DFB0] ring-1 ring-inset ring-[#E2B96F]/40 transition-colors hover:bg-[#E2B96F]/[0.22]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Choose file
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.07]"
              >
                Sample org
              </button>
            </div>
          </div>

          {/* Raw JSON textarea */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="blastmap-json-input"
                className="text-[12px] font-medium text-[#9E9EA9]"
              >
                JSON input (editable)
              </label>
              {rawText && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-[11px] font-medium text-[#71717A] hover:text-[#FAFAFA]"
                >
                  Clear
                </button>
              )}
            </div>
            <textarea
              id="blastmap-json-input"
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setSubmitError(null);
                if (!e.target.value.trim()) setFileName(null);
              }}
              spellCheck={false}
              placeholder='Paste any graph JSON, edge list, IAM export, or scenario JSON…'
              className="h-44 w-full rounded-lg border border-white/[0.08] bg-[#09090B] p-3 font-mono text-[12px] leading-5 text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F]/70 focus:outline-none"
            />
          </div>

          {/* Read or backend submit errors */}
          {(fileReadError || submitError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-[#EF4444]/[0.1] px-3.5 py-2.5 text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{submitError ?? fileReadError}</span>
            </div>
          )}

          {/* Validation errors */}
          {result && !result.ok && (
            <div
              role="alert"
              className="space-y-1.5 rounded-lg bg-[#EF4444]/[0.1] px-4 py-3 text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35"
            >
              <div className="flex items-center gap-2 font-semibold text-[#FAFAFA]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
                <span>
                  Could not convert ({result.errors.length} error
                  {result.errors.length === 1 ? "" : "s"})
                </span>
              </div>
              <ul className="ml-6 list-disc space-y-1 font-mono text-[11px]">
                {result.errors.slice(0, 12).map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
                {result.errors.length > 12 && (
                  <li className="text-[#9E9EA9]">
                    …and {result.errors.length - 12} more error(s)
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* Conversion summary */}
          {result && result.ok && result.graph && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#22C55E]/[0.08] px-4 py-3 text-[12px] text-[#86EFAC] ring-1 ring-inset ring-[#22C55E]/30">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                <span>
                  <strong className="font-semibold text-[#FAFAFA]">
                    {result.detectedLabel}
                  </strong>
                  {" · "}
                  <span className="font-mono text-[#FAFAFA]">{result.graph.nodes.length}</span> nodes,{" "}
                  <span className="font-mono text-[#FAFAFA]">{result.graph.edges.length}</span> edges,{" "}
                  <span className="font-mono text-[#FAFAFA]">{criticalCount}</span> critical
                </span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#86EFAC]">
                {backendConnected ? "Live backend ready" : "Sandbox ready"}
              </span>
            </div>
          )}

          {/* Auto-conversion / inference notices */}
          {result && result.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg bg-[#F59E0B]/[0.08] px-4 py-3 text-[12px] text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/25">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                <span>Auto-conversion details</span>
              </div>
              <ul className="ml-5 list-disc space-y-0.5 text-[11px] text-[#FCD34D]/90">
                {result.warnings.map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Converted Canonical Preview */}
          {result && result.ok && result.graph && result.sourceFormat !== "aegisgraph" && (
            <details className="rounded-lg border border-white/[0.06] bg-[#09090B]">
              <summary className="cursor-pointer px-3.5 py-2 text-[11px] font-medium text-[#9E9EA9] hover:text-[#FAFAFA]">
                Preview converted AegisGraph JSON
              </summary>
              <pre className="max-h-40 overflow-auto border-t border-white/[0.06] p-3 font-mono text-[11px] text-[#D4D4D8]">
                {JSON.stringify(result.graph, null, 2)}
              </pre>
            </details>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-6 py-3.5">
          <span className="text-[11px] text-[#71717A]">
            {backendConnected
              ? "Replaces in-memory backend graph & clears old sessions/audit (sample_org.json on disk stays untouched)."
              : "Backend offline — loads into browser sandbox only."}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-1.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!result || !result.ok || busy}
              onClick={() => void handleApplyImport()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F] px-4 py-1.5 text-[12px] font-semibold text-[#140F05] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {backendConnected ? "Load into AegisGraph" : "Open in local sandbox"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
