import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  Pencil,
  Scissors,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { GraphNode, GraphResponse } from "../types/api";
import {
  generateRemediationMarkdown,
  type BlastAnalysis,
  type FixViewMode,
} from "../lib/blastmapEngine";
import { findPathsToTarget, type SelectedEdgeInfo } from "./BlastGraph";
import { ConfirmDialog } from "./ConfirmDialog";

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
  onClearSelection: () => void;
  onAssumeCompromised: (nodeId: string | null) => void;
  onApplyRevocation: (edges: [string, string][]) => Promise<void>;
  onEditNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onToggleEdgeRevocable: (source: string, target: string) => void;
  onDeleteEdge: (source: string, target: string) => void;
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
  onSelectNode,
  onClearSelection,
  onAssumeCompromised,
  onApplyRevocation,
  onEditNode,
  onDeleteNode,
  onToggleEdgeRevocable,
  onDeleteEdge,
}: RevokePanelProps) {
  const [pendingEdges, setPendingEdges] = useState<[string, string][] | null>(null);
  const [pendingDeleteNodeId, setPendingDeleteNodeId] = useState<string | null>(null);
  const [pendingDeleteEdge, setPendingDeleteEdge] = useState<[string, string] | null>(null);

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  const relations = useMemo(() => {
    if (!selectedNode) {
      return { incoming: [], outgoing: [], pathsToSecret: [], reachableSecrets: [] };
    }
    const adj = new Map<string, string[]>();
    for (const edge of graph.edges) {
      const list = adj.get(edge.source) ?? [];
      list.push(edge.target);
      adj.set(edge.source, list);
    }
    const visited = new Set<string>([selectedNode.id]);
    const queue: string[] = [selectedNode.id];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of adj.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    visited.delete(selectedNode.id);
    const reachableSecrets = [...visited]
      .filter((id) => nodeById.get(id)?.type === "secret")
      .sort();

    return {
      incoming: graph.edges
        .filter((e) => e.target === selectedNode.id)
        .sort((a, b) => a.source.localeCompare(b.source)),
      outgoing: graph.edges
        .filter((e) => e.source === selectedNode.id)
        .sort((a, b) => a.target.localeCompare(b.target)),
      pathsToSecret:
        selectedNode.type === "secret"
          ? findPathsToTarget(graph, selectedNode.id)
          : [],
      reachableSecrets,
    };
  }, [graph, nodeById, selectedNode]);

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

  const critBefore = analysis.criticalAssets.length;
  const cutsCount = analysis.revocations.length;
  const critAfter = analysis.stillReachableAssets.length;
  const hasSelection = Boolean(selectedNode || selectedEdge);

  const verdictHeadline =
    critBefore === 0
      ? "All critical secrets are isolated"
      : viewMode === "after"
        ? critAfter === 0
          ? "Proposed fix isolates all critical secrets"
          : `${critAfter} critical secret${critAfter === 1 ? "" : "s"} remain exposed`
        : `${critBefore} critical secret${critBefore === 1 ? "" : "s"} can be reached`;

  return (
    <aside className="flex h-full w-[320px] shrink-0 flex-col border-l border-white/[0.06] bg-[#0C0C0F] xl:w-[348px]">
      {!hasSelection ? (
        /* STATE 1: Calm Exposure Summary */
        <>
          <div className="flex-1 overflow-y-auto">
            {/* Verdict */}
            <section className="border-b border-white/[0.06] px-5 py-5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717A]">
                <span className="font-medium uppercase tracking-[0.06em]">
                  {analysis.scope === "node" && analysis.compromisedNodeId
                    ? "Simulated compromise"
                    : "Exposure summary"}
                </span>
                <span>{isLocalOverride ? "Sandbox" : "Live"}</span>
              </div>

              <h2 className="mt-2.5 text-[18px] font-semibold leading-6 tracking-[-0.3px] text-[#FAFAFA]">
                {verdictHeadline}
              </h2>

              {analysis.scope === "node" && analysis.compromisedNodeId && (
                <p className="mt-1 font-mono text-[12px] text-[#E2B96F]">
                  from {analysis.compromisedNodeId}
                </p>
              )}

              {isLocalOverride && (
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-[#F59E0B]/[0.08] px-3 py-2 text-[11px] leading-4 text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/25">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Local sandbox only — Runtime Guard is not affected.
                </p>
              )}

              {/* 3 calm inline stats — no boxes */}
              <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-4">
                <div>
                  <dt className="text-[11px] text-[#71717A]">Critical</dt>
                  <dd
                    className={`mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none ${
                      critBefore > 0 ? "text-[#FCA5A5]" : "text-[#86EFAC]"
                    }`}
                  >
                    {critBefore}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#71717A]">Min cuts</dt>
                  <dd className="mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none text-[#FAFAFA]">
                    {cutsCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[#71717A]">After fix</dt>
                  <dd
                    className={`mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none ${
                      critAfter === 0 ? "text-[#86EFAC]" : "text-[#FCA5A5]"
                    }`}
                  >
                    {critAfter}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Recommended Fix */}
            <section className="border-b border-white/[0.06] px-5 py-5">
              <div className="flex items-center justify-between">
                <h3 className="text-[12px] font-medium text-[#D4D4D8]">
                  Recommended fix
                </h3>
                {cutsCount > 0 && (
                  <span className="font-mono text-[11px] text-[#71717A]">
                    {cutsCount} edge{cutsCount === 1 ? "" : "s"}
                  </span>
                )}
              </div>

              {analysis.message && (
                <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-[#F59E0B]/[0.08] px-3 py-2 text-[11px] leading-4 text-[#FCD34D]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{analysis.message}</span>
                </p>
              )}

              {analysis.revocations.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-[#71717A]">
                  {critAfter > 0
                    ? "No revocable permissions can break the remaining path."
                    : "No permissions need to be revoked."}
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  <ul className="divide-y divide-white/[0.05]">
                    {analysis.revocations.map(([src, tgt]) => (
                      <li
                        key={`${src}->${tgt}`}
                        className="flex items-center gap-2 py-2 font-mono text-[12px] text-[#E4E4E7]"
                      >
                        <Scissors className="h-3 w-3 shrink-0 text-[#EF4444]" />
                        <span className="truncate">{src}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-[#52525E]" />
                        <span className="truncate">{tgt}</span>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(analysis.revocations)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E2B96F] px-3.5 py-2 text-[13px] font-medium text-[#140F05] transition-opacity hover:opacity-90 disabled:opacity-45"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Revoke {cutsCount} permission{cutsCount === 1 ? "" : "s"}
                  </button>
                </div>
              )}
            </section>

            {/* Exposed Critical Secrets */}
            <section className="px-5 py-5">
              <h3 className="text-[12px] font-medium text-[#D4D4D8]">
                Critical secrets
              </h3>
              {analysis.criticalAssets.length === 0 ? (
                <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#86EFAC]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  None reachable from current scope.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-white/[0.05]">
                  {analysis.criticalAssets.map((assetId) => {
                    const asset = nodeById.get(assetId);
                    const contained =
                      viewMode === "after" &&
                      !analysis.stillReachableAssets.includes(assetId);
                    return (
                      <li key={assetId}>
                        <button
                          type="button"
                          onClick={() => onSelectNode(assetId)}
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left transition-colors hover:text-[#FAFAFA]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-[#E4E4E7]">
                              {asset?.label ?? assetId}
                            </div>
                            <div className="truncate font-mono text-[11px] text-[#71717A]">
                              {assetId}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-[11px] font-medium ${
                              contained ? "text-[#86EFAC]" : "text-[#FCA5A5]"
                            }`}
                          >
                            {contained ? "Contained" : "Exposed"}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {analysis.nonCriticalReachable.length > 0 && (
                <p className="mt-3 text-[11px] text-[#71717A]">
                  Non-critical also reachable:{" "}
                  <span className="font-mono text-[#9E9EA9]">
                    {analysis.nonCriticalReachable.join(", ")}
                  </span>
                </p>
              )}

              {analysis.baselineRevokedEdges.length > 0 && (
                <div className="mt-4 border-t border-white/[0.06] pt-4">
                  <div className="text-[11px] text-[#71717A]">
                    Revoked ({analysis.baselineRevokedEdges.length})
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-[#71717A] line-through">
                    {analysis.baselineRevokedEdges.map(([u, v]) => (
                      <li key={`${u}->${v}`}>
                        {u} → {v}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          <footer className="flex items-center justify-between border-t border-white/[0.06] px-5 py-3">
            <span className="text-[11px] text-[#52525E]">Click any node or edge</span>
            <button
              type="button"
              onClick={handleDownloadChecklist}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#9E9EA9] transition-colors hover:text-[#FAFAFA]"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
          </footer>
        </>
      ) : (
        /* STATE 2: Clean Focused Inspector */
        <div className="flex h-full flex-col">
          <div className="border-b border-white/[0.06] px-5 py-3.5">
            <button
              type="button"
              onClick={onClearSelection}
              className="inline-flex items-center gap-1.5 text-[12px] text-[#9E9EA9] transition-colors hover:text-[#FAFAFA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Exposure summary
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-5">
            {selectedEdge ? (
              <div className="space-y-5">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                    Permission edge
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[13px] font-medium text-[#FAFAFA]">
                    <span>{selectedEdge.source}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#52525E]" />
                    <span>{selectedEdge.target}</span>
                  </div>
                </div>

                <dl className="divide-y divide-white/[0.05] border-y border-white/[0.06] text-[12px]">
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[#71717A]">Status</dt>
                    <dd className={selectedEdge.revoked ? "text-[#9E9EA9]" : "text-[#FAFAFA]"}>
                      {selectedEdge.revoked ? "Revoked" : "Active"}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[#71717A]">Revocable</dt>
                    <dd className={selectedEdge.revocable ? "text-[#F5DFB0]" : "text-[#9E9EA9]"}>
                      {selectedEdge.revocable ? "Yes" : "Locked"}
                    </dd>
                  </div>
                  {selectedEdge.recommendedCut && (
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[#71717A]">Minimum cut</dt>
                      <dd className="text-[#FCA5A5]">Recommended</dd>
                    </div>
                  )}
                </dl>

                {!selectedEdge.revoked && (
                  <div className="space-y-2">
                    {selectedEdge.revocable && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setPendingEdges([[selectedEdge.source, selectedEdge.target]])
                        }
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EF4444]/15 px-3 py-2 text-[12px] font-medium text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/40 transition-colors hover:bg-[#EF4444]/25 disabled:opacity-45"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        Revoke edge
                      </button>
                    )}

                    {isLocalOverride ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onToggleEdgeRevocable(selectedEdge.source, selectedEdge.target)
                          }
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[12px] text-[#E4E4E7] hover:bg-white/[0.07]"
                        >
                          <Lock className="h-3.5 w-3.5 text-[#E2B96F]" />
                          Set {selectedEdge.revocable ? "Locked" : "Revocable"}
                        </button>
                        <button
                          type="button"
                          aria-label="Delete selected edge"
                          onClick={() =>
                            setPendingDeleteEdge([selectedEdge.source, selectedEdge.target])
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9E9EA9] hover:border-[#EF4444]/50 hover:text-[#FCA5A5]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] leading-4 text-[#71717A]">
                        In live mode, only revocable cuts can be applied to the backend.
                        Use the menu to open sandbox editing.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              selectedNode && (
                <div className="space-y-5">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                      {selectedNode.type}
                    </div>
                    <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
                      {selectedNode.label}
                    </h2>
                    <div className="mt-0.5 font-mono text-[12px] text-[#E2B96F]">
                      {selectedNode.id}
                    </div>
                  </div>

                  {/* Action row */}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onAssumeCompromised(
                          compromisedNodeId === selectedNode.id ? null : selectedNode.id,
                        )
                      }
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-medium transition-colors disabled:opacity-45 ${
                        compromisedNodeId === selectedNode.id
                          ? "bg-[#22C55E]/15 text-[#86EFAC] ring-1 ring-inset ring-[#22C55E]/35"
                          : "bg-[#EF4444]/15 text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35 hover:bg-[#EF4444]/25"
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {compromisedNodeId === selectedNode.id
                        ? "Clear compromise"
                        : "Assume compromised"}
                    </button>
                    {isLocalOverride && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEditNode(selectedNode.id)}
                          aria-label={`Edit ${selectedNode.id}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9E9EA9] hover:text-[#FAFAFA]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteNodeId(selectedNode.id)}
                          aria-label={`Delete ${selectedNode.id}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9E9EA9] hover:border-[#EF4444]/50 hover:text-[#FCA5A5]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Clean Key-Value Properties */}
                  <dl className="divide-y divide-white/[0.05] border-y border-white/[0.06] text-[12px]">
                    {selectedNode.sensitivity && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#71717A]">Sensitivity</dt>
                        <dd
                          className={`capitalize ${
                            selectedNode.sensitivity === "critical"
                              ? "text-[#FCA5A5]"
                              : "text-[#E4E4E7]"
                          }`}
                        >
                          {selectedNode.sensitivity}
                        </dd>
                      </div>
                    )}
                    {selectedNode.untrusted_input && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#71717A]">Untrusted input</dt>
                        <dd className="text-[#FCD34D]">Yes</dd>
                      </div>
                    )}
                    {selectedNode.external && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#71717A]">External tool</dt>
                        <dd className="text-[#F5DFB0]">Yes</dd>
                      </div>
                    )}
                    {selectedNode.type === "tool" && (
                      <div className="flex justify-between gap-4 py-2">
                        <dt className="shrink-0 text-[#71717A]">Allowlist</dt>
                        <dd className="truncate font-mono text-[#E4E4E7]">
                          {selectedNode.allow && selectedNode.allow.length > 0
                            ? selectedNode.allow.join(", ")
                            : "None"}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {/* Incoming */}
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                      Incoming ({relations.incoming.length})
                    </div>
                    {relations.incoming.length === 0 ? (
                      <p className="text-[12px] text-[#52525E]">None</p>
                    ) : (
                      <ul className="divide-y divide-white/[0.04]">
                        {relations.incoming.map((edge) => (
                          <li key={`in:${edge.source}->${edge.target}`}>
                            <button
                              type="button"
                              onClick={() => onSelectNode(edge.source)}
                              className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11px] text-[#D4D4D8] hover:text-[#FAFAFA]"
                            >
                              <span className="truncate">{edge.source}</span>
                              <span
                                className={
                                  edge.revocable ? "text-[#E2B96F]" : "text-[#52525E]"
                                }
                              >
                                {edge.revocable ? "revocable" : "locked"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Outgoing */}
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                      Outgoing ({relations.outgoing.length})
                    </div>
                    {relations.outgoing.length === 0 ? (
                      <p className="text-[12px] text-[#52525E]">None</p>
                    ) : (
                      <ul className="divide-y divide-white/[0.04]">
                        {relations.outgoing.map((edge) => (
                          <li key={`out:${edge.source}->${edge.target}`}>
                            <button
                              type="button"
                              onClick={() => onSelectNode(edge.target)}
                              className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11px] text-[#D4D4D8] hover:text-[#FAFAFA]"
                            >
                              <span className="truncate">{edge.target}</span>
                              <span
                                className={
                                  edge.revocable ? "text-[#E2B96F]" : "text-[#52525E]"
                                }
                              >
                                {edge.revocable ? "revocable" : "locked"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {selectedNode.type !== "secret" &&
                    relations.reachableSecrets.length > 0 && (
                      <div>
                        <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                          Reachable secrets ({relations.reachableSecrets.length})
                        </div>
                        <ul className="divide-y divide-white/[0.04]">
                          {relations.reachableSecrets.map((secretId) => {
                            const secret = nodeById.get(secretId);
                            const isCrit = secret?.sensitivity === "critical";
                            return (
                              <li key={secretId}>
                                <button
                                  type="button"
                                  onClick={() => onSelectNode(secretId)}
                                  className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11px] hover:text-[#FAFAFA]"
                                >
                                  <span
                                    className={isCrit ? "text-[#FCA5A5]" : "text-[#D4D4D8]"}
                                  >
                                    {secretId}
                                  </span>
                                  <span className="text-[#71717A]">
                                    {secret?.sensitivity ?? "secret"}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                  {relations.pathsToSecret.length > 0 && (
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                        Paths to secret ({relations.pathsToSecret.length})
                      </div>
                      <ul className="space-y-1.5 font-mono text-[11px] text-[#FCA5A5]/90">
                        {relations.pathsToSecret.slice(0, 6).map((p, idx) => (
                          <li key={idx} className="truncate text-[#D4D4D8]">
                            {p.join(" → ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={pendingEdges !== null}
        title="Revoke permission?"
        description={
          isLocalOverride
            ? "Removes the selected edge(s) from your local sandbox graph only (backend untouched)."
            : "Removes the selected revocable edge(s) from the active AegisGraph permission graph."
        }
        confirmLabel="Confirm revoke"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setPendingEdges(null)}
        onConfirm={() => void handleConfirmRevoke()}
      >
        {pendingEdges && (
          <ul className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#09090B] p-3 font-mono text-[12px] text-[#FCA5A5]">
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

      <ConfirmDialog
        open={pendingDeleteNodeId !== null}
        title="Delete sandbox node?"
        description="Removes this node and connected edges from your local sandbox only (backend untouched)."
        confirmLabel="Delete node"
        confirmTone="rose"
        onCancel={() => setPendingDeleteNodeId(null)}
        onConfirm={() => {
          if (pendingDeleteNodeId) onDeleteNode(pendingDeleteNodeId);
          setPendingDeleteNodeId(null);
        }}
      >
        {pendingDeleteNodeId && (
          <div className="rounded-lg border border-white/[0.08] bg-[#09090B] p-3 font-mono text-[12px] text-[#FCA5A5]">
            {pendingDeleteNodeId}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingDeleteEdge !== null}
        title="Delete sandbox edge?"
        description="Removes this edge from your local sandbox only (backend untouched)."
        confirmLabel="Delete edge"
        confirmTone="rose"
        onCancel={() => setPendingDeleteEdge(null)}
        onConfirm={() => {
          if (pendingDeleteEdge) onDeleteEdge(pendingDeleteEdge[0], pendingDeleteEdge[1]);
          setPendingDeleteEdge(null);
        }}
      >
        {pendingDeleteEdge && (
          <div className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#09090B] p-3 font-mono text-[12px] text-[#FCA5A5]">
            <span>{pendingDeleteEdge[0]}</span>
            <ArrowRight className="h-3 w-3 text-[#EF4444]" />
            <span>{pendingDeleteEdge[1]}</span>
          </div>
        )}
      </ConfirmDialog>
    </aside>
  );
}
