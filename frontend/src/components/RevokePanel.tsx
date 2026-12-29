import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Scissors,
  ShieldAlert,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  CutImpactResponse,
  GraphNode,
  GraphResponse,
  NodeReachResponse,
  ReachNode,
  ReversePathsResponse,
  SimulateResponse,
} from "../types/api";
import type {
  BackendGraphAnalysis,
  FixViewMode,
  SelectedEdgeInfo,
} from "./BlastGraph";
import { ConfirmDialog } from "./ConfirmDialog";
import { CutImpactList } from "./CutImpactList";

function groupByDepth(nodes: ReachNode[]): [number, ReachNode[]][] {
  const map = new Map<number, ReachNode[]>();
  for (const n of nodes) {
    const bucket = map.get(n.depth);
    if (bucket) bucket.push(n);
    else map.set(n.depth, [n]);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

interface RevokePanelProps {
  graph: GraphResponse;
  analysis: BackendGraphAnalysis;
  nodeReach: NodeReachResponse | null;
  nodeReachLoading: boolean;
  nodeReachError: string | null;
  reversePaths: ReversePathsResponse | null;
  reversePathsLoading: boolean;
  reversePathsError: string | null;
  agentDownstream: SimulateResponse | null;
  viewMode: FixViewMode;
  selectedNode: GraphNode | null;
  selectedEdge: SelectedEdgeInfo | null;
  compromisedNodeId: string | null;
  busy: boolean;
  onSelectNode: (nodeId: string) => void;
  onClearSelection: () => void;
  onAssumeCompromised: (nodeId: string | null) => void;
  onApplyRevocation: (edges: [string, string][]) => Promise<void>;
  onClose?: () => void;
}

/**
 * Backend-driven exposure summary and node/edge inspector.
 * Performs no graph reachability, pathfinding, or min-cut calculation in the browser.
 */
export function RevokePanel({
  graph,
  analysis,
  nodeReach,
  nodeReachLoading,
  nodeReachError,
  reversePaths,
  reversePathsLoading,
  reversePathsError,
  agentDownstream,
  viewMode,
  selectedNode,
  selectedEdge,
  compromisedNodeId,
  busy,
  onSelectNode,
  onClearSelection,
  onAssumeCompromised,
  onApplyRevocation,
  onClose,
}: RevokePanelProps) {
  const [pendingEdges, setPendingEdges] = useState<[string, string][] | null>(null);
  const [cutImpact, setCutImpact] = useState<CutImpactResponse | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingEdges || pendingEdges.length === 0) {
      setCutImpact(null);
      setImpactError(null);
      setImpactLoading(false);
      return;
    }
    let cancelled = false;
    setImpactLoading(true);
    setImpactError(null);
    setCutImpact(null);
    api
      .previewRevocations(pendingEdges)
      .then((res) => {
        if (!cancelled) setCutImpact(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setImpactError(err instanceof Error ? err.message : "Failed to load cut impact.");
        }
      })
      .finally(() => {
        if (!cancelled) setImpactLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pendingEdges]);

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  // Direct incident edges only (no traversal or analysis in the browser).
  const directEdges = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    return {
      incoming: graph.edges
        .filter((e) => e.target === selectedNode.id)
        .sort((a, b) => a.source.localeCompare(b.source)),
      outgoing: graph.edges
        .filter((e) => e.source === selectedNode.id)
        .sort((a, b) => a.target.localeCompare(b.target)),
    };
  }, [graph.edges, selectedNode]);

  async function handleConfirmRevoke() {
    if (!pendingEdges || pendingEdges.length === 0) return;
    await onApplyRevocation(pendingEdges);
    setPendingEdges(null);
  }

  const critCount = analysis.critical.length;
  const cutsCount = analysis.revocations.length;
  const hasSelection = Boolean(selectedNode || selectedEdge);

  const verdictHeadline =
    critCount === 0
      ? "All critical secrets are isolated"
      : viewMode === "after"
        ? cutsCount > 0
          ? "Preview: suggested fix shown on map"
          : "No removable connection breaks this path"
        : `${critCount} critical secret${critCount === 1 ? "" : "s"} can be reached`;

  return (
    <aside className="flex max-h-[46vh] w-full shrink-0 flex-col border-t border-white/[0.06] bg-[#010409] lg:h-full lg:max-h-none lg:w-[320px] lg:border-l lg:border-t-0 xl:w-[348px]">
      {!hasSelection ? (
        <div className="flex-1 overflow-y-auto">
          <section className="border-b border-white/[0.06] px-5 py-5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E7681]">
              <span className="font-medium uppercase tracking-[0.06em]">
                {analysis.scope === "node" && analysis.compromisedNodeId
                  ? "Simulated compromise"
                  : "Exposure summary"}
              </span>
              <div className="flex items-center gap-2">
                <span>Live map</span>
                {onClose && (
                  <button
                    type="button"
                    aria-label="Close details panel"
                    onClick={onClose}
                    className="rounded p-0.5 text-[#8B949E] hover:bg-white/[0.08] hover:text-[#E6EDF3]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <h2 className="mt-2.5 text-[18px] font-semibold leading-6 tracking-[-0.3px] text-[#E6EDF3]">
              {verdictHeadline}
            </h2>

            {analysis.scope === "node" && analysis.compromisedNodeId && (
              <p className="mt-1 font-mono text-[12px] text-[#58A6FF]">
                from {analysis.compromisedNodeId}
              </p>
            )}

            <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-4">
              <div>
                <dt className="text-[11px] text-[#6E7681]">Critical</dt>
                <dd
                  className={`mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none ${
                    critCount > 0 ? "text-[#FFA198]" : "text-[#7EE787]"
                  }`}
                >
                  {critCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#6E7681]">Min cuts</dt>
                <dd className="mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none text-[#E6EDF3]">
                  {cutsCount}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-[#6E7681]">Revoked</dt>
                <dd className="mt-1 font-mono text-[22px] font-semibold tabular-nums leading-none text-[#8B949E]">
                  {analysis.revokedEdges.length}
                </dd>
              </div>
            </dl>
          </section>

          <section className="border-b border-white/[0.06] px-5 py-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-medium text-[#C9D1D9]">
                Recommended fix
              </h3>
              {cutsCount > 0 && (
                <span className="font-mono text-[11px] text-[#6E7681]">
                  {cutsCount} edge{cutsCount === 1 ? "" : "s"}
                </span>
              )}
            </div>

            {analysis.message && (
              <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-[#D29922]/[0.08] px-3 py-2 text-[11px] leading-4 text-[#E3B341]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{analysis.message}</span>
              </p>
            )}

            {analysis.alsoAffected.length > 0 && (
              <p className="mt-2.5 rounded-lg bg-[#D29922]/[0.08] px-3 py-2 text-[11px] leading-4 text-[#E3B341]">
                Also removes access for:{" "}
                {analysis.alsoAffected
                  .map((a) => `${a.node} (${a.loses.join(", ")})`)
                  .join("; ")}
                .
              </p>
            )}

            {analysis.revocations.length === 0 ? (
              <p className="mt-2.5 text-[12px] text-[#6E7681]">
                {critCount > 0
                  ? "No removable connections can break the remaining path."
                  : "No connections need to be removed."}
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <ul className="divide-y divide-white/[0.05]">
                  {analysis.revocations.map(([src, tgt]) => (
                    <li
                      key={`${src}->${tgt}`}
                      className="flex items-center gap-2 py-2 font-mono text-[12px] text-[#E6EDF3]"
                    >
                      <Scissors className="h-3 w-3 shrink-0 text-[#F85149]" />
                      <span className="truncate">{src}</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-[#484F58]" />
                      <span className="truncate">{tgt}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingEdges(analysis.revocations)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1F6FEB] px-3.5 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Revoke {cutsCount} permission{cutsCount === 1 ? "" : "s"}
                </button>
              </div>
            )}
          </section>

          <section className="px-5 py-5">
            <h3 className="text-[12px] font-medium text-[#C9D1D9]">
              Critical secrets
            </h3>
            {analysis.critical.length === 0 ? (
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#7EE787]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                None reachable from current scope.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-white/[0.05]">
                {analysis.critical.map((assetId) => {
                  const asset = nodeById.get(assetId);
                  return (
                    <li key={assetId}>
                      <button
                        type="button"
                        onClick={() => onSelectNode(assetId)}
                        className="flex w-full items-center justify-between gap-2 py-2.5 text-left transition-colors hover:text-[#E6EDF3]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-[#E6EDF3]">
                            {asset?.label ?? assetId}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[#6E7681]">
                            {assetId}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-medium text-[#FFA198]">
                          Exposed
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {analysis.paths.length > 0 && (
              <div className="mt-4 border-t border-white/[0.06] pt-4">
                <div className="text-[11px] text-[#6E7681]">
                  Attack paths ({analysis.paths.length})
                </div>
                <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-[#C9D1D9]">
                  {analysis.paths.map((p, idx) => (
                    <li key={idx} className="truncate">
                      {p.join(" → ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {analysis.revokedEdges.length > 0 && (
              <div className="mt-4 border-t border-white/[0.06] pt-4">
                <div className="text-[11px] text-[#6E7681]">
                  Revoked ({analysis.revokedEdges.length})
                </div>
                <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-[#6E7681] line-through">
                  {analysis.revokedEdges.map(([u, v]) => (
                    <li key={`${u}->${v}`}>
                      {u} → {v}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
            <button
              type="button"
              onClick={onClearSelection}
              className="inline-flex items-center gap-1.5 text-[12px] text-[#8B949E] transition-colors hover:text-[#E6EDF3]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Exposure summary
            </button>
            {onClose && (
              <button
                type="button"
                aria-label="Close details panel"
                onClick={onClose}
                className="rounded p-0.5 text-[#8B949E] hover:bg-white/[0.08] hover:text-[#E6EDF3]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-5">
            {selectedEdge ? (
              <div className="space-y-5">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
                    Permission edge
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[13px] font-medium text-[#E6EDF3]">
                    <span>{selectedEdge.source}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#484F58]" />
                    <span>{selectedEdge.target}</span>
                  </div>
                </div>

                <dl className="divide-y divide-white/[0.05] border-y border-white/[0.06] text-[12px]">
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[#6E7681]">Status</dt>
                    <dd className={selectedEdge.revoked ? "text-[#8B949E]" : "text-[#E6EDF3]"}>
                      {selectedEdge.revoked ? "Revoked" : "Active"}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[#6E7681]">Can remove</dt>
                    <dd className={selectedEdge.revocable ? "text-[#79C0FF]" : "text-[#8B949E]"}>
                      {selectedEdge.revocable ? "Yes" : "Locked"}
                    </dd>
                  </div>
                  {selectedEdge.required && (
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[#6E7681]">Required</dt>
                      <dd className="text-[#E3B341]">Yes (never auto-cut)</dd>
                    </div>
                  )}
                  {selectedEdge.recommendedCut && (
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[#6E7681]">Recommended cut</dt>
                      <dd className="text-[#FFA198]">Recommended</dd>
                    </div>
                  )}
                </dl>

                {!selectedEdge.revoked && selectedEdge.revocable && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setPendingEdges([[selectedEdge.source, selectedEdge.target]])
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#F85149]/15 px-3 py-2 text-[12px] font-medium text-[#FFA198] ring-1 ring-inset ring-[#F85149]/40 transition-colors hover:bg-[#F85149]/25 disabled:opacity-45"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Revoke edge
                  </button>
                )}
              </div>
            ) : (
              selectedNode && (
                <div className="space-y-5">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
                      {selectedNode.type}
                    </div>
                    <h2 className="mt-1 text-[18px] font-semibold tracking-[-0.2px] text-[#E6EDF3]">
                      {selectedNode.label}
                    </h2>
                    <div className="mt-0.5 font-mono text-[12px] text-[#58A6FF]">
                      {selectedNode.id}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onAssumeCompromised(
                        compromisedNodeId === selectedNode.id ? null : selectedNode.id,
                      )
                    }
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-medium transition-colors disabled:opacity-45 ${
                      compromisedNodeId === selectedNode.id
                        ? "bg-[#3FB950]/15 text-[#7EE787] ring-1 ring-inset ring-[#3FB950]/35"
                        : "bg-[#F85149]/15 text-[#FFA198] ring-1 ring-inset ring-[#F85149]/35 hover:bg-[#F85149]/25"
                    }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {compromisedNodeId === selectedNode.id
                      ? "Clear compromise"
                      : "Assume compromised"}
                  </button>

                  <dl className="divide-y divide-white/[0.05] border-y border-white/[0.06] text-[12px]">
                    {selectedNode.sensitivity && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#6E7681]">Sensitivity</dt>
                        <dd
                          className={`capitalize ${
                            selectedNode.sensitivity === "critical"
                              ? "text-[#FFA198]"
                              : "text-[#E6EDF3]"
                          }`}
                        >
                          {selectedNode.sensitivity}
                        </dd>
                      </div>
                    )}
                    {selectedNode.untrusted_input && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#6E7681]">Untrusted input</dt>
                        <dd className="text-[#E3B341]">Yes</dd>
                      </div>
                    )}
                    {selectedNode.external && (
                      <div className="flex justify-between py-2">
                        <dt className="text-[#6E7681]">External tool</dt>
                        <dd className="text-[#79C0FF]">Yes</dd>
                      </div>
                    )}
                    {selectedNode.type === "tool" && (
                      <div className="flex justify-between gap-4 py-2">
                        <dt className="shrink-0 text-[#6E7681]">Allowlist</dt>
                        <dd className="truncate font-mono text-[#E6EDF3]">
                          {selectedNode.allow && selectedNode.allow.length > 0
                            ? selectedNode.allow.join(", ")
                            : "None"}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div className="space-y-3 rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
                    <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#E6EDF3]">
                      Full route (reachability)
                    </div>

                    {nodeReachLoading ? (
                      <p className="text-[12px] text-[#8B949E]">Loading route…</p>
                    ) : nodeReachError ? (
                      <p className="text-[12px] text-[#FFA198]">{nodeReachError}</p>
                    ) : nodeReach && nodeReach.node_id === selectedNode.id ? (
                      nodeReach.counts.downstream_nodes === 0 &&
                      nodeReach.counts.upstream_nodes === 0 ? (
                        <p className="text-[12px] text-[#8B949E]">
                          Isolated node — no incoming or outgoing routes.
                        </p>
                      ) : (
                        <div className="space-y-3 text-[11px]">
                          <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                            <div className="rounded border border-[#38BDF8]/30 bg-[#0D1822]/70 px-2 py-1.5 text-[#7DD3FC]">
                              <div>Downstream</div>
                              <div className="mt-0.5 text-[#E6EDF3]">
                                {nodeReach.counts.downstream_nodes} nodes ·{" "}
                                {nodeReach.counts.downstream_edges} edges
                              </div>
                            </div>
                            <div className="rounded border border-[#D29922]/30 bg-[#2B2109]/70 px-2 py-1.5 text-[#E3B341]">
                              <div>Upstream</div>
                              <div className="mt-0.5 text-[#E6EDF3]">
                                {nodeReach.counts.upstream_nodes} nodes ·{" "}
                                {nodeReach.counts.upstream_edges} edges
                              </div>
                            </div>
                          </div>

                          {nodeReach.both.length > 0 && (
                            <div>
                              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#D8B4FE]">
                                Both / cycle ({nodeReach.both.length})
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {nodeReach.both.map((id) => (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => onSelectNode(id)}
                                    className="rounded border border-[#A855F7]/40 bg-[#A855F7]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#E9D5FF] hover:bg-[#A855F7]/25"
                                  >
                                    {id}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {nodeReach.critical_downstream.length > 0 && (
                            <div>
                              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#FFA198]">
                                Critical downstream ({nodeReach.critical_downstream.length})
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {nodeReach.critical_downstream.map((id) => (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => onSelectNode(id)}
                                    className="rounded border border-[#F85149]/40 bg-[#F85149]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#FFA198] hover:bg-[#F85149]/25"
                                  >
                                    {id}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#7DD3FC]">
                              Can reach — downstream ({nodeReach.counts.downstream_nodes})
                            </div>
                            {nodeReach.downstream.nodes.length === 0 ? (
                              <p className="text-[#484F58]">None</p>
                            ) : (
                              <div className="space-y-1.5">
                                {groupByDepth(nodeReach.downstream.nodes).map(
                                  ([depth, list]) => (
                                    <div key={`down-${depth}`}>
                                      <div className="font-mono text-[10px] text-[#6E7681]">
                                        Depth {depth}
                                        {depth === 1 ? " · direct" : ""}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap gap-1">
                                        {list.map((n) => (
                                          <button
                                            key={n.id}
                                            type="button"
                                            onClick={() => onSelectNode(n.id)}
                                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] hover:brightness-125 ${
                                              nodeReach.both.includes(n.id)
                                                ? "border-[#A855F7]/40 bg-[#A855F7]/15 text-[#E9D5FF]"
                                                : "border-[#38BDF8]/30 bg-[#38BDF8]/10 text-[#BAE6FD]"
                                            }`}
                                          >
                                            {n.id}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}
                          </div>

                          <div>
                            <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#E3B341]">
                              Reached by — upstream ({nodeReach.counts.upstream_nodes})
                            </div>
                            {nodeReach.upstream.nodes.length === 0 ? (
                              <p className="text-[#484F58]">None</p>
                            ) : (
                              <div className="space-y-1.5">
                                {groupByDepth(nodeReach.upstream.nodes).map(
                                  ([depth, list]) => (
                                    <div key={`up-${depth}`}>
                                      <div className="font-mono text-[10px] text-[#6E7681]">
                                        Depth {depth}
                                        {depth === 1 ? " · direct" : ""}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap gap-1">
                                        {list.map((n) => (
                                          <button
                                            key={n.id}
                                            type="button"
                                            onClick={() => onSelectNode(n.id)}
                                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] hover:brightness-125 ${
                                              nodeReach.both.includes(n.id)
                                                ? "border-[#A855F7]/40 bg-[#A855F7]/15 text-[#E9D5FF]"
                                                : "border-[#D29922]/30 bg-[#D29922]/10 text-[#FDE68A]"
                                            }`}
                                          >
                                            {n.id}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    ) : null}
                  </div>

                  {selectedNode.type === "secret" &&
                    selectedNode.sensitivity === "critical" && (
                      <div className="space-y-3 rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#E6EDF3]">
                            Upstream access (reverse paths)
                          </span>
                          {reversePaths && (
                            <span className="font-mono text-[10px] text-[#8B949E]">
                              {reversePaths.paths.length}/{reversePaths.total_origins} (limit {reversePaths.limit})
                              {reversePaths.truncated ? " · truncated" : ""}
                            </span>
                          )}
                        </div>

                        {reversePathsLoading ? (
                          <p className="text-[12px] text-[#8B949E]">
                            Loading upstream paths…
                          </p>
                        ) : reversePathsError ? (
                          <p className="text-[12px] text-[#FFA198]">
                            {reversePathsError}
                          </p>
                        ) : reversePaths ? (
                          <div className="space-y-3 text-[11px]">
                            <div>
                              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#6E7681]">
                                Direct neighbours ({reversePaths.direct_predecessors.length})
                              </div>
                              {reversePaths.direct_predecessors.length === 0 ? (
                                <p className="text-[#484F58]">None</p>
                              ) : (
                                <ul className="space-y-1 font-mono text-[#C9D1D9]">
                                  {reversePaths.direct_predecessors.map((id) => {
                                    const directOrigin = reversePaths.paths.some(
                                      (p) => p.direct && p.origin === id,
                                    );
                                    return (
                                      <li key={id}>
                                        <button
                                          type="button"
                                          onClick={() => onSelectNode(id)}
                                          className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-white/[0.05] hover:text-[#E6EDF3]"
                                        >
                                          <span className="truncate">{id}</span>
                                          <span
                                            className={
                                              directOrigin
                                                ? "text-[#FFA198]"
                                                : "text-[#6E7681]"
                                            }
                                          >
                                            {directOrigin ? "direct origin" : "intermediate"}
                                          </span>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>

                            <div>
                              <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[#6E7681]">
                                Multi-hop origin paths (
                                {reversePaths.paths.filter((p) => !p.direct).length})
                              </div>
                              {reversePaths.paths.filter((p) => !p.direct).length === 0 ? (
                                <p className="text-[#484F58]">
                                  {reversePaths.total_origins === 0
                                    ? "No origins can reach this secret."
                                    : "No multi-hop origin paths."}
                                </p>
                              ) : (
                                <ul className="space-y-1.5">
                                  {reversePaths.paths
                                    .filter((p) => !p.direct)
                                    .map((entry, idx) => (
                                      <li
                                        key={`${entry.origin}-${idx}`}
                                        className="rounded border border-white/[0.06] bg-[#0D1117]/70 px-2 py-1.5"
                                      >
                                        <button
                                          type="button"
                                          onClick={() => onSelectNode(entry.origin)}
                                          className="flex w-full items-center justify-between font-mono text-[10px] text-[#58A6FF] hover:underline"
                                        >
                                          <span>{entry.origin}</span>
                                          <span className="text-[#6E7681]">
                                            {entry.origin_type} · {entry.hops} hops
                                          </span>
                                        </button>
                                        <div className="mt-1 break-words font-mono text-[10px] text-[#C9D1D9]">
                                          {entry.path.join(" → ")}
                                        </div>
                                      </li>
                                    ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}

                  {selectedNode.type === "agent" && agentDownstream && (
                    <div className="space-y-2 rounded-lg border border-white/[0.08] bg-white/[0.02] p-3">
                      <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#E6EDF3]">
                        Downstream critical secrets ({agentDownstream.critical.length})
                      </div>
                      {agentDownstream.critical.length === 0 ? (
                        <p className="text-[12px] text-[#7EE787]">
                          None reachable from this agent.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 font-mono text-[10px]">
                          {agentDownstream.paths.map((p, idx) => (
                            <li
                              key={idx}
                              className="rounded border border-white/[0.06] bg-[#0D1117]/70 px-2 py-1.5 text-[#FFA198]"
                            >
                              {p.join(" → ")}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
                      Incoming ({directEdges.incoming.length})
                    </div>
                    {directEdges.incoming.length === 0 ? (
                      <p className="text-[12px] text-[#484F58]">None</p>
                    ) : (
                      <ul className="divide-y divide-white/[0.04]">
                        {directEdges.incoming.map((edge) => (
                          <li key={`in:${edge.source}->${edge.target}`}>
                            <button
                              type="button"
                              onClick={() => onSelectNode(edge.source)}
                              className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11px] text-[#C9D1D9] hover:text-[#E6EDF3]"
                            >
                              <span className="truncate">{edge.source}</span>
                              <span
                                className={
                                  edge.revocable ? "text-[#58A6FF]" : "text-[#484F58]"
                                }
                              >
                                {edge.revocable ? "can remove" : "locked"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
                      Outgoing ({directEdges.outgoing.length})
                    </div>
                    {directEdges.outgoing.length === 0 ? (
                      <p className="text-[12px] text-[#484F58]">None</p>
                    ) : (
                      <ul className="divide-y divide-white/[0.04]">
                        {directEdges.outgoing.map((edge) => (
                          <li key={`out:${edge.source}->${edge.target}`}>
                            <button
                              type="button"
                              onClick={() => onSelectNode(edge.target)}
                              className="flex w-full items-center justify-between py-1.5 text-left font-mono text-[11px] text-[#C9D1D9] hover:text-[#E6EDF3]"
                            >
                              <span className="truncate">{edge.target}</span>
                              <span
                                className={
                                  edge.revocable ? "text-[#58A6FF]" : "text-[#484F58]"
                                }
                              >
                                {edge.revocable ? "can remove" : "locked"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingEdges !== null}
        title={
          (cutImpact?.required_edges.length ?? 0) > 0
            ? "Revoke required permission?"
            : "Revoke permission?"
        }
        description="Review every node that loses access to a tool or secret before removing these edge(s) from the active graph."
        confirmLabel={
          (cutImpact?.required_edges.length ?? 0) > 0
            ? "Revoke required edge"
            : "Confirm revoke"
        }
        confirmTone={(cutImpact?.required_edges.length ?? 0) > 0 ? "amber" : "rose"}
        busy={busy || impactLoading || Boolean(impactError)}
        onCancel={() => setPendingEdges(null)}
        onConfirm={() => void handleConfirmRevoke()}
      >
        {pendingEdges && (
          <div className="space-y-3">
            <ul className="space-y-1.5 rounded-lg border border-white/[0.08] bg-[#0D1117] p-3 font-mono text-[12px] text-[#FFA198]">
              {pendingEdges.map(([src, tgt]) => (
                <li key={`${src}->${tgt}`} className="flex items-center gap-1.5">
                  <span>{src}</span>
                  <ArrowRight className="h-3 w-3 text-[#F85149]" />
                  <span>{tgt}</span>
                </li>
              ))}
            </ul>
            <CutImpactList
              impact={cutImpact}
              loading={impactLoading}
              error={impactError}
            />
          </div>
        )}
      </ConfirmDialog>
    </aside>
  );
}
