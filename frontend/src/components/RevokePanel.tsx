import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  Pencil,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { GraphNode, GraphResponse } from "../types/api";
import {
  formatAfterFixSummary,
  formatWhyThisScore,
  generateRemediationMarkdown,
  type BlastAnalysis,
  type FixViewMode,
  type RiskTier,
} from "../lib/blastmapEngine";
import { findPathsToTarget, type SelectedEdgeInfo } from "./BlastGraph";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface RevokePanelProps {
  graph: GraphResponse;
  analysis: BlastAnalysis;
  viewMode: FixViewMode;
  selectedNode: GraphNode | null;
  selectedEdge: SelectedEdgeInfo | null;
  compromisedNodeId: string | null;
  isLocalOverride: boolean;
  busy: boolean;
  onChangeViewMode: (mode: FixViewMode) => void;
  onSelectNode: (nodeId: string) => void;
  onAssumeCompromised: (nodeId: string | null) => void;
  onApplyRevocation: (edges: [string, string][]) => Promise<void>;
  onEditNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onToggleEdgeRevocable: (source: string, target: string) => void;
  onDeleteEdge: (source: string, target: string) => void;
}

function tierTone(tier: RiskTier): "emerald" | "gold" | "amber" | "rose" {
  switch (tier) {
    case "Contained":
      return "emerald";
    case "Low":
      return "gold";
    case "Moderate":
      return "amber";
    case "High":
    case "Critical":
      return "rose";
  }
}

function scoreBarColor(score: number): string {
  if (score <= 0) return "bg-[#22C55E]";
  if (score <= 25) return "bg-[#E2B96F]";
  if (score <= 50) return "bg-[#F59E0B]";
  return "bg-[#EF4444]";
}

function scoreNumberColor(score: number): string {
  if (score <= 0) return "text-[#86EFAC]";
  if (score <= 25) return "text-[#F5DFB0]";
  if (score <= 50) return "text-[#FCD34D]";
  return "text-[#FCA5A5]";
}

export function RevokePanel({
  graph,
  analysis,
  viewMode,
  selectedNode,
  selectedEdge,
  compromisedNodeId,
  isLocalOverride,
  busy,
  onChangeViewMode,
  onSelectNode,
  onAssumeCompromised,
  onApplyRevocation,
  onEditNode,
  onDeleteNode,
  onToggleEdgeRevocable,
  onDeleteEdge,
}: RevokePanelProps) {
  const [pendingEdges, setPendingEdges] = useState<[string, string][] | null>(null);

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  const activeScore =
    viewMode === "after" ? analysis.scoreAfter : analysis.scoreBefore;
  const activeTier =
    viewMode === "after" ? analysis.tierAfter : analysis.tierBefore;
  const whySummary = formatWhyThisScore(analysis, viewMode);
  const afterFixSummary = formatAfterFixSummary(
    analysis.stillReachableAssets.length,
    analysis.containedAssets.length,
  );
  const scoreDelta = analysis.scoreBefore - analysis.scoreAfter;

  const relations = useMemo(() => {
    if (!selectedNode) {
      return { incoming: [], outgoing: [], pathsToSecret: [] };
    }
    return {
      incoming: graph.edges.filter((e) => e.target === selectedNode.id),
      outgoing: graph.edges.filter((e) => e.source === selectedNode.id),
      pathsToSecret:
        selectedNode.type === "secret"
          ? findPathsToTarget(graph, selectedNode.id)
          : [],
    };
  }, [graph, selectedNode]);

  async function handleConfirmRevoke() {
    if (!pendingEdges || pendingEdges.length === 0) return;
    await onApplyRevocation(pendingEdges);
    setPendingEdges(null);
  }

  function handleDownloadChecklist() {
    const markdown = generateRemediationMarkdown(analysis, graph);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug = (analysis.compromisedNodeId ?? "org").replace(/[^a-z0-9_-]/gi, "_");
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `blastmap-remediation-${slug}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }

  return (
    <aside className="flex h-full w-[400px] shrink-0 flex-col border-l border-[#25252B] bg-[#101013]">
      {/* Header */}
      <header className="border-b border-[#25252B] px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
              BlastMap Analysis
            </div>
            <div className="mt-0.5 text-[13px] font-semibold text-[#F4F4F5]">
              {analysis.scope === "node" && analysis.compromisedNodeId ? (
                <span className="font-mono text-[#E2B96F]">
                  {analysis.compromisedNodeId}
                </span>
              ) : (
                "Organization-wide scope"
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadChecklist}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 py-1.5 text-[11px] font-medium text-[#F4F4F5] transition-colors hover:border-[#E2B96F]/70 hover:bg-[#1E1E24]"
          >
            <Download className="h-3.5 w-3.5 text-[#E2B96F]" aria-hidden="true" />
            Export .md
          </button>
        </div>
      </header>

      {/* Scrollable sidebar body */}
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {/* Blast-Radius Score Card */}
        <section className="rounded-xl border border-[#25252B] bg-[#16161A] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#9E9EA9]">
              Blast-Radius Score
            </span>
            <StatusBadge tone={tierTone(activeTier)}>{activeTier}</StatusBadge>
          </div>

          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-mono text-[40px] font-semibold leading-none tabular-nums ${scoreNumberColor(activeScore)}`}
            >
              {activeScore}
            </span>
            <span className="font-mono text-[13px] text-[#9E9EA9]">/ 100</span>
            {viewMode === "after" && scoreDelta > 0 && (
              <span className="ml-auto rounded-full border border-[#22C55E]/60 bg-[#0D281D] px-2 py-0.5 font-mono text-[11px] font-medium text-[#86EFAC]">
                {analysis.scoreBefore} → {analysis.scoreAfter} (-{scoreDelta})
              </span>
            )}
          </div>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#09090B]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${scoreBarColor(activeScore)}`}
              style={{ width: `${activeScore}%` }}
            />
          </div>

          {/* 1-line Why this score? summary */}
          <div className="mt-3 border-t border-[#25252B] pt-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E9EA9]">
              Why this score?
            </div>
            <p className="mt-1 text-[12px] leading-snug text-[#F4F4F5]">
              {whySummary}
            </p>
          </div>

          {/* Before / After fix toggle */}
          <div
            role="group"
            aria-label="Preview before or after minimum fix"
            className="mt-3.5 grid grid-cols-2 gap-1 rounded-lg border border-[#25252B] bg-[#09090B] p-1"
          >
            <button
              type="button"
              aria-pressed={viewMode === "before"}
              onClick={() => onChangeViewMode("before")}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors ${
                viewMode === "before"
                  ? "bg-[#2C1116] text-[#FCA5A5] ring-1 ring-[#EF4444]/60"
                  : "text-[#9E9EA9] hover:text-[#F4F4F5]"
              }`}
            >
              Before fix
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "after"}
              onClick={() => onChangeViewMode("after")}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors ${
                viewMode === "after"
                  ? "bg-[#0D281D] text-[#86EFAC] ring-1 ring-[#22C55E]/60"
                  : "text-[#9E9EA9] hover:text-[#F4F4F5]"
              }`}
            >
              After fix
            </button>
          </div>
        </section>

        {/* Aligned After-Fix Outcome Banner */}
        {viewMode === "after" && (
          <div
            className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[12px] ${
              analysis.stillReachableAssets.length === 0
                ? "border-[#22C55E]/70 bg-[#0D281D] text-[#86EFAC]"
                : "border-[#F59E0B]/70 bg-[#2B1F0B] text-[#FCD34D]"
            }`}
          >
            {analysis.stillReachableAssets.length === 0 ? (
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            )}
            <span className="font-medium leading-5">{afterFixSummary}</span>
          </div>
        )}

        {/* Minimum Fix Revocations */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-[#F4F4F5]">
              <Scissors className="h-3.5 w-3.5 text-[#E2B96F]" aria-hidden="true" />
              Minimum Fix revocations
            </h3>
            <span className="rounded-full border border-[#25252B] bg-[#16161A] px-2 py-0.5 font-mono text-[11px] text-[#F5DFB0]">
              {analysis.revocations.length}
            </span>
          </div>

          {analysis.message && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/60 bg-[#2B1F0B]/70 px-3 py-2 text-[11px] text-[#FCD34D]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
              <span>{analysis.message}</span>
            </div>
          )}

          {analysis.revocations.length === 0 ? (
            <div className="rounded-lg border border-[#25252B] bg-[#16161A]/60 px-3 py-2.5 text-[12px] text-[#9E9EA9]">
              {analysis.stillReachableAssets.length > 0
                ? "No revocable edges can break the remaining paths."
                : "No revocations needed — exposure is already contained."}
            </div>
          ) : (
            <>
              <ul className="space-y-1.5">
                {analysis.revocations.map(([src, tgt]) => (
                  <li
                    key={`${src}->${tgt}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#EF4444]/40 bg-[#2C1116]/45 px-3 py-2 font-mono text-[11px] text-[#FCA5A5]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">{src}</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-[#EF4444]/70" />
                      <span className="truncate">{tgt}</span>
                    </span>
                    <span className="shrink-0 rounded border border-[#EF4444]/50 bg-[#09090B]/50 px-1.5 py-0.5 text-[9px] uppercase text-[#FCA5A5]">
                      cut
                    </span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingEdges(analysis.revocations)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E2B96F] px-3.5 py-2 text-[12px] font-semibold text-[#140F05] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                Apply Minimum Fix ({analysis.revocations.length} edge
                {analysis.revocations.length === 1 ? "" : "s"})
              </button>
            </>
          )}
        </section>

        {/* Cut off by the fix list */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-[#F4F4F5]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" aria-hidden="true" />
              Cut off by the fix
            </h3>
            <span className="rounded-full border border-[#22C55E]/50 bg-[#0D281D] px-2 py-0.5 font-mono text-[11px] text-[#86EFAC]">
              {analysis.containedAssets.length}
            </span>
          </div>

          {analysis.containedAssets.length === 0 ? (
            <div className="rounded-lg border border-[#25252B] bg-[#16161A]/60 px-3 py-2.5 text-[12px] text-[#9E9EA9]">
              No assets newly cut off by a pending fix.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {analysis.containedAssets.map((assetId) => {
                const asset = nodeById.get(assetId);
                return (
                  <li
                    key={assetId}
                    onClick={() => onSelectNode(assetId)}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#22C55E]/35 bg-[#0D281D]/45 px-3 py-2 transition-colors hover:border-[#22C55E]/70"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium text-[#FAFAFA]">
                        {asset?.label ?? assetId}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#86EFAC]">
                        {assetId}
                      </div>
                    </div>
                    <span className="shrink-0 rounded border border-[#22C55E]/50 bg-[#09090B]/50 px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#86EFAC]">
                      {asset?.sensitivity ?? "secret"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Still reachable list (only when non-revocable paths remain) */}
          {analysis.stillReachableAssets.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#FCA5A5]">
                <span className="flex items-center gap-1">
                  <ShieldAlert className="h-3.5 w-3.5 text-[#EF4444]" />
                  Still reachable (locked path)
                </span>
                <span className="font-mono">{analysis.stillReachableAssets.length}</span>
              </div>
              <ul className="space-y-1">
                {analysis.stillReachableAssets.map((assetId) => {
                  const asset = nodeById.get(assetId);
                  return (
                    <li
                      key={assetId}
                      onClick={() => onSelectNode(assetId)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[#EF4444]/50 bg-[#2C1116]/60 px-3 py-1.5"
                    >
                      <span className="truncate font-mono text-[11px] text-[#FCA5A5]">
                        {asset?.label ?? assetId} ({assetId})
                      </span>
                      <Lock className="h-3 w-3 shrink-0 text-[#EF4444]" />
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {/* Previously revoked edges (relative to baseline) */}
        {analysis.baselineRevokedEdges.length > 0 && (
          <section className="space-y-1.5 border-t border-[#25252B] pt-4">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#9E9EA9]">
              <span>Previously revoked from baseline</span>
              <span className="font-mono">{analysis.baselineRevokedEdges.length}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {analysis.baselineRevokedEdges.map(([src, tgt]) => (
                <span
                  key={`${src}->${tgt}`}
                  className="rounded border border-[#25252B] bg-[#16161A] px-2 py-0.5 font-mono text-[10px] text-[#9E9EA9] line-through"
                >
                  {src} → {tgt}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Selected Node / Edge Inspector */}
        {(selectedNode || selectedEdge) && (
          <section className="space-y-3 border-t border-[#25252B] pt-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9E9EA9]">
              {selectedEdge ? "Selected Edge" : `Selected ${selectedNode!.type}`}
            </div>

            {selectedEdge ? (
              <div className="space-y-2.5 rounded-lg border border-[#25252B] bg-[#16161A] p-3">
                <div className="flex items-center gap-1.5 font-mono text-[12px] font-medium text-[#E2B96F]">
                  <span className="truncate">{selectedEdge.source}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#52525E]" />
                  <span className="truncate">{selectedEdge.target}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone={selectedEdge.revocable ? "gold" : "slate"}>
                    {selectedEdge.revocable ? "Revocable" : "Locked"}
                  </StatusBadge>
                  {selectedEdge.recommendedCut && (
                    <StatusBadge tone="rose">Recommended cut</StatusBadge>
                  )}
                  {selectedEdge.revoked && (
                    <StatusBadge tone="slate">Revoked</StatusBadge>
                  )}
                </div>

                {!selectedEdge.revoked && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onToggleEdgeRevocable(
                          selectedEdge.source,
                          selectedEdge.target,
                        )
                      }
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#25252B] bg-[#101013] px-2.5 py-1.5 text-[11px] font-medium text-[#F4F4F5] hover:border-[#E2B96F]"
                    >
                      <Lock className="h-3 w-3 text-[#E2B96F]" />
                      Set {selectedEdge.revocable ? "Locked" : "Revocable"}
                    </button>
                    {selectedEdge.revocable && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setPendingEdges([
                            [selectedEdge.source, selectedEdge.target],
                          ])
                        }
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#EF4444]/70 bg-[#2C1116] px-2.5 py-1.5 text-[11px] font-medium text-[#FCA5A5] hover:bg-[#3A161D]"
                      >
                        <Scissors className="h-3 w-3" />
                        Revoke edge
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Delete selected edge"
                      onClick={() =>
                        onDeleteEdge(selectedEdge.source, selectedEdge.target)
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#EF4444] hover:bg-[#2C1116] hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ) : (
              selectedNode && (
                <div className="space-y-3 rounded-lg border border-[#25252B] bg-[#16161A] p-3">
                  <div>
                    <div className="text-[13px] font-semibold text-[#F4F4F5]">
                      {selectedNode.label}
                    </div>
                    <div className="font-mono text-[11px] text-[#E2B96F]">
                      {selectedNode.id}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onAssumeCompromised(
                          compromisedNodeId === selectedNode.id
                            ? null
                            : selectedNode.id,
                        )
                      }
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                        compromisedNodeId === selectedNode.id
                          ? "border border-[#22C55E] bg-[#0D281D] text-[#86EFAC]"
                          : "border border-[#EF4444]/70 bg-[#2C1116] text-[#FCA5A5] hover:bg-[#3A161D]"
                      }`}
                    >
                      <ShieldAlert className="h-3 w-3" />
                      {compromisedNodeId === selectedNode.id
                        ? "Clear compromised"
                        : "Assume Compromised"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditNode(selectedNode.id)}
                      aria-label={`Edit ${selectedNode.id}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#E2B96F] hover:text-[#F5DFB0]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNode(selectedNode.id)}
                      aria-label={`Delete ${selectedNode.id}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#101013] text-[#9E9EA9] hover:border-[#EF4444] hover:bg-[#2C1116] hover:text-[#FCA5A5]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] text-[#9E9EA9]">
                    <div className="rounded border border-[#25252B] bg-[#09090B]/60 px-2.5 py-1.5">
                      Incoming:{" "}
                      <span className="font-mono text-[#F4F4F5]">
                        {relations.incoming.length}
                      </span>
                    </div>
                    <div className="rounded border border-[#25252B] bg-[#09090B]/60 px-2.5 py-1.5">
                      Outgoing:{" "}
                      <span className="font-mono text-[#F4F4F5]">
                        {relations.outgoing.length}
                      </span>
                    </div>
                  </div>

                  {relations.pathsToSecret.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                        Paths to this secret ({relations.pathsToSecret.length})
                      </div>
                      <ul className="max-h-28 space-y-1 overflow-y-auto font-mono text-[10px] text-[#FCA5A5]">
                        {relations.pathsToSecret.slice(0, 6).map((p, idx) => (
                          <li
                            key={idx}
                            className="truncate rounded border border-[#25252B] bg-[#09090B]/60 px-2 py-1"
                          >
                            {p.join(" → ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )
            )}
          </section>
        )}
      </div>

      {/* Confirm Revocation Dialog */}
      <ConfirmDialog
        open={pendingEdges !== null}
        title="Apply revocation?"
        description={
          isLocalOverride
            ? "Removes the selected revocable edge(s) from your local BlastMap graph."
            : "Removes the selected revocable edge(s) from the active AegisGraph permission graph."
        }
        confirmLabel="Confirm Revoke"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setPendingEdges(null)}
        onConfirm={() => void handleConfirmRevoke()}
      >
        {pendingEdges && (
          <ul className="space-y-1.5 rounded-lg border border-[#25252B] bg-[#09090B] p-3 font-mono text-[12px] text-[#FCA5A5]">
            {pendingEdges.map(([src, tgt]) => (
              <li key={`${src}->${tgt}`} className="flex items-center gap-1.5">
                <span>{src}</span>
                <ArrowRight className="h-3 w-3 text-[#EF4444]" />
                <span>{tgt}</span>
              </li>
            ))}
          </ul>
        )}
      </ConfirmDialog>
    </aside>
  );
}
