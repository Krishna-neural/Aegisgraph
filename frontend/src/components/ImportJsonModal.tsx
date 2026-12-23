import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileJson,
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
  onClose: () => void;
  onImport: (graph: GraphResponse, sourceLabel: string) => void;
}

export function ImportJsonModal({
  open,
  onClose,
  onImport,
}: ImportJsonModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileReadError, setFileReadError] = useState<string | null>(null);

  const result = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseAndAdaptGraphJson(rawText);
  }, [rawText]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileReadError(null);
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
    setFileName("sample_org.json");
    setRawText(JSON.stringify(toBackendGraphPayload(SAMPLE_ORG_GRAPH), null, 2));
  };

  const handleApplyImport = () => {
    const check = parseAndAdaptGraphJson(rawText);
    if (!check.ok || !check.graph) return;
    onImport(check.graph, fileName || "imported JSON");
    onClose();
  };

  const handleClear = () => {
    setRawText("");
    setFileName(null);
    setFileReadError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-json-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/80 p-4 backdrop-blur-sm sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#52525E] bg-[#101013] shadow-2xl">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#25252B] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2B96F]/70 bg-[#261F12] text-[#E2B96F]">
              <FileJson className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="import-json-title"
                className="text-[18px] font-semibold tracking-[-0.2px] text-[#F4F4F5]"
              >
                Import JSON Map
              </h2>
              <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
                Validates and normalizes AegisGraph or BlastMap JSON exports into an
                isolated local sandbox (does not modify the live backend or Runtime Guard).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#9E9EA9] transition-colors hover:bg-[#1E1E24] hover:text-[#F4F4F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* File picker + Load Sample JSON actions */}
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
            className={`flex flex-col items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-4 transition-colors sm:flex-row ${
              isDragging
                ? "border-[#E2B96F] bg-[#261F12]/40"
                : "border-[#52525E] bg-[#16161A]/60"
            }`}
          >
            <div className="flex items-center gap-3">
              <Upload className="h-4 w-4 shrink-0 text-[#E2B96F]" aria-hidden="true" />
              <div className="text-[12px]">
                <div className="font-medium text-[#F4F4F5]">
                  {fileName ? `Loaded: ${fileName}` : "Drop a .json map file here"}
                </div>
                <div className="text-[#9E9EA9]">
                  Supports <code className="font-mono text-[#F5DFB0]">nodes</code> /{" "}
                  <code className="font-mono text-[#F5DFB0]">edges</code> and common aliases
                  (<code className="font-mono">links</code>, <code className="font-mono">from/to</code>,{" "}
                  <code className="font-mono">asset</code>, <code className="font-mono">bot</code>)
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2B96F] bg-[#261F12] px-3 py-1.5 text-[12px] font-medium text-[#F5DFB0] transition-opacity hover:opacity-90"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Choose .json file
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#1E1E24] px-3 py-1.5 text-[12px] font-medium text-[#F4F4F5] transition-colors hover:bg-[#25252B]"
              >
                Load Sample JSON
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
                JSON payload (editable preview)
              </label>
              {rawText && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-[11px] font-medium text-[#9E9EA9] hover:text-[#F4F4F5]"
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
                if (!e.target.value.trim()) setFileName(null);
              }}
              spellCheck={false}
              placeholder='{"nodes": [{"id": "agent_1", "label": "Support Bot", "type": "agent"}], "edges": []}'
              className="h-52 w-full rounded-lg border border-[#25252B] bg-[#09090B] p-3 font-mono text-[12px] leading-5 text-[#F4F4F5] placeholder-[#52525E] focus:border-[#E2B96F] focus:outline-none"
            />
          </div>

          {/* Read errors */}
          {fileReadError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#EF4444] bg-[#2C1116] px-3.5 py-2.5 text-[12px] text-[#FCA5A5]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>{fileReadError}</span>
            </div>
          )}

          {/* Validation errors */}
          {result && !result.ok && (
            <div
              role="alert"
              className="space-y-1.5 rounded-lg border border-[#EF4444] bg-[#2C1116] px-4 py-3 text-[12px] text-[#FCA5A5]"
            >
              <div className="flex items-center gap-2 font-semibold text-[#FAFAFA]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#EF4444]" />
                <span>
                  Validation failed ({result.errors.length} error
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

          {/* Normalization notices */}
          {result && result.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg border border-[#F59E0B]/70 bg-[#2B1F0B]/70 px-4 py-3 text-[12px] text-[#FCD34D]">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
                <span>Unified mapper normalized fields</span>
              </div>
              <ul className="ml-6 list-disc space-y-0.5 text-[11px]">
                {result.warnings.map((warn, idx) => (
                  <li key={idx}>{warn}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Valid summary */}
          {result && result.ok && result.graph && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#22C55E]/70 bg-[#0D281D]/80 px-4 py-3 text-[12px] text-[#86EFAC]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                <span>
                  Valid map:{" "}
                  <strong className="font-semibold text-[#FAFAFA]">
                    {result.graph.nodes.length}
                  </strong>{" "}
                  nodes,{" "}
                  <strong className="font-semibold text-[#FAFAFA]">
                    {result.graph.edges.length}
                  </strong>{" "}
                  edges
                  {result.sourceFormat === "adapted" && " (adapted to canonical schema)"}
                </span>
              </div>
              <span className="rounded-full border border-[#22C55E]/60 bg-[#09090B]/50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#86EFAC]">
                Backend schema ready
              </span>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[#25252B] px-6 py-4">
          <span className="text-[11px] text-[#9E9EA9]">
            Imported maps open in local sandbox mode without overwriting your live backend graph.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors hover:bg-[#1E1E24]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!result || !result.ok}
              onClick={handleApplyImport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F] px-4 py-2 text-[13px] font-medium text-[#140F05] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Import Map
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
