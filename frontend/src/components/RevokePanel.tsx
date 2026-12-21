import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  RotateCcw,
  Scissors,
  ShieldAlert,
} from "lucide-react";
import type {
  GraphNode,
  GraphResponse,
  OverviewResponse,
  SimulateResponse,
} from "../types/api";
import { findPathsToTarget, type SelectedEdgeInfo } from "./BlastGraph";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface RevokePanelProps {
  graph: GraphResponse | null;
  overview: OverviewResponse | null;
  selectedNode: GraphNode | null;
  selectedEdge: SelectedEdgeInfo | null;
  compromisedNodeId: string | null;
  simulation: SimulateResponse | null;
  busy: boolean;
  onSelectNode: (nodeId: string) => void;
  onSimulate: (nodeId: string) => void;
  onApplyRevocation: (edges: [string, string][]) => Promise<void>;
  onReset: () => void;
}

function findReachableSecrets(graph: GraphResponse, startId: string): GraphNode[] {
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  const visited = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of outgoing.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  visited.delete(startId);
  return graph.nodes
    .filter((node) => visited.has(node.id) && node.type === "secret")
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function RevokePanel({
  graph,
  overview,
  selectedNode,
  selectedEdge,
  compromisedNodeId,
  simulation,
  busy,
  onSelectNode,
  onSimulate,
  onApplyRevocation,
  onReset,
}: RevokePanelProps) {
  const [pendingEdges, setPendingEdges] = useState<[string, string][] | null>(null);

  const relations = useMemo(() => {
    if (!graph || !selectedNode) {
      return {
        incoming: [],
        outgoing: [],
        revocableOutgoing: [],
        reachableSecrets: [],
        pathsToSecret: [],
      };
    }
    const incoming = graph.edges.filter((e) => e.target === selectedNode.id);
    const outgoing = graph.edges.filter((e) => e.source === selectedNode.id);
    return {
      incoming,
      outgoing,
      revocableOutgoing: outgoing.filter((e) => e.revocable),
      reachableSecrets: findReachableSecrets(graph, selectedNode.id),
      pathsToSecret:
        selectedNode.type === "secret" ? findPathsToTarget(graph, selectedNode.id) : [],
    };
  }, [graph, selectedNode]);

  const hasSimulation = simulation !== null && compromisedNodeId !== null;
  const orgCuts = overview?.revocations ?? [];

  async function handleConfirmRevoke() {
    if (!pendingEdges || pendingEdges.length === 0) return;
    await onApplyRevocation(pendingEdges);
    setPendingEdges(null);
  }

  return (
    <aside className="flex h-full w-[380px] shrink-0 flex-col border-l border-[#25252B] bg-[#101013]">
      <header className="border-b border-[#25252B] px-5 py-4">
        <div className="text-[12px] font-medium text-[#9E9EA9]">
          {selectedEdge ? "Edge inspector" : selectedNode ? selectedNode.type : "Inspector"}
        </div>
        {selectedEdge ? (
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[13px] font-medium text-[#E2B96F]">
            <span className="truncate">{selectedEdge.source}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#52525E]" />
            <span className="truncate">{selectedEdge.target}</span>
          </div>
        ) : selectedNode ? (
          <div className="mt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate font-mono text-[14px] font-medium text-[#E2B96F]">
                {selectedNode.id}
              </h2>
              <StatusBadge tone={selectedNode.sensitivity === "critical" ? "rose" : "slate"}>
                {selectedNode.type}
              </StatusBadge>
            </div>
            <div className="mt-0.5 text-[12px] text-[#9E9EA9]">{selectedNode.label}</div>
          </div>
        ) : (
          <p className="mt-1 text-[13px] text-[#9E9EA9]">
            Click any node or edge to inspect attributes, relationships, and revocable permissions.
          </p>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {/* Edge Detail Panel */}
        {selectedEdge && (
          <section className="space-y-3 rounded-xl border border-[#25252B] bg-[#16161A] p-4">
            <dl className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-3">
                <dt className="text-[#9E9EA9]">source</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.source)}
                    className="font-mono text-[#E2B96F] hover:underline"
                  >
                    {selectedEdge.source}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#9E9EA9]">target</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.target)}
                    className="font-mono text-[#E2B96F] hover:underline"
                  >
                    {selectedEdge.target}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#9E9EA9]">status</dt>
                <dd>
                  {selectedEdge.revoked ? (
                    <StatusBadge tone="slate">Revoked</StatusBadge>
                  ) : selectedEdge.revocable ? (
                    <StatusBadge tone="gold">Revocable</StatusBadge>
                  ) : (
                    <StatusBadge tone="slate">
                      <Lock className="h-3 w-3" />
                      Locked
                    </StatusBadge>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#9E9EA9]">recommended_cut</dt>
                <dd className="font-mono text-[#F4F4F5]">
                  {selectedEdge.recommendedCut ? "yes" : "no"}
                </dd>
              </div>
            </dl>
            {selectedEdge.revoked ? (
              <button
                type="button"
                disabled={busy}
                onClick={onReset}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#25252B] bg-[#101013] px-3 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors hover:bg-[#1E1E24]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#9E9EA9]" />
                Reset graph to restore
              </button>
            ) : selectedEdge.revocable ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingEdges([[selectedEdge.source, selectedEdge.target]])}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#EF4444] bg-[#2C1116] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5" />
                Revoke access
              </button>
            ) : (
              <p className="text-[12px] text-[#9E9EA9]">
                This edge has <span className="font-mono text-[#F4F4F5]">revocable: false</span> and cannot be revoked.
              </p>
            )}
          </section>
        )}

        {/* Selected Node Details */}
        {!selectedEdge && selectedNode && (
          <>
            <section className="rounded-xl border border-[#25252B] bg-[#16161A] p-4">
              <div className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                Security labels &amp; attributes
              </div>
              <dl className="space-y-1.5 text-[12px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#9E9EA9]">id</dt>
                  <dd className="font-mono text-[#F4F4F5]">{selectedNode.id}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#9E9EA9]">type</dt>
                  <dd className="font-mono text-[#F4F4F5]">{selectedNode.type}</dd>
                </div>
                {selectedNode.sensitivity !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#9E9EA9]">sensitivity</dt>
                    <dd
                      className={`font-mono ${
                        selectedNode.sensitivity === "critical"
                          ? "text-[#FCA5A5]"
                          : "text-[#F4F4F5]"
                      }`}
                    >
                      {selectedNode.sensitivity}
                    </dd>
                  </div>
                )}
                {selectedNode.untrusted_input !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#9E9EA9]">untrusted_input</dt>
                    <dd
                      className={`font-mono ${
                        selectedNode.untrusted_input ? "text-[#FCD34D]" : "text-[#9E9EA9]"
                      }`}
                    >
                      {String(selectedNode.untrusted_input)}
                    </dd>
                  </div>
                )}
                {selectedNode.external !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#9E9EA9]">external</dt>
                    <dd
                      className={`font-mono ${
                        selectedNode.external ? "text-[#E2B96F]" : "text-[#9E9EA9]"
                      }`}
                    >
                      {String(selectedNode.external)}
                    </dd>
                  </div>
                )}
                {selectedNode.allow !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#9E9EA9]">allow</dt>
                    <dd className="font-mono text-[#F4F4F5]">
                      {selectedNode.allow.length > 0
                        ? selectedNode.allow.join(", ")
                        : "[] (none)"}
                    </dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSimulate(selectedNode.id)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-3 py-2 text-[13px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
              >
                <ShieldAlert className="h-4 w-4" />
                Assume compromised
              </button>
            </section>

            <section className="space-y-3.5 rounded-xl border border-[#25252B] bg-[#16161A] p-4">
              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                  Incoming ({relations.incoming.length})
                </div>
                {relations.incoming.length === 0 ? (
                  <p className="text-[12px] text-[#52525E]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.incoming.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.source)}
                        className="flex w-full items-center justify-between rounded-md border border-[#25252B] bg-[#101013] px-2.5 py-1.5 font-mono text-[11px] text-[#F4F4F5] transition-colors hover:border-[#E2B96F]/60"
                      >
                        <span className="truncate">{edge.source} →</span>
                        <span className={edge.revocable ? "text-[#E2B96F]" : "text-[#9E9EA9]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                  Outgoing ({relations.outgoing.length})
                </div>
                {relations.outgoing.length === 0 ? (
                  <p className="text-[12px] text-[#52525E]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.outgoing.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.target)}
                        className="flex w-full items-center justify-between rounded-md border border-[#25252B] bg-[#101013] px-2.5 py-1.5 font-mono text-[11px] text-[#F4F4F5] transition-colors hover:border-[#E2B96F]/60"
                      >
                        <span className="truncate">→ {edge.target}</span>
                        <span className={edge.revocable ? "text-[#E2B96F]" : "text-[#9E9EA9]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                  Revocable permissions ({relations.revocableOutgoing.length})
                </div>
                {relations.revocableOutgoing.length === 0 ? (
                  <p className="text-[12px] text-[#52525E]">No revocable outgoing edges.</p>
                ) : (
                  <div className="space-y-1">
                    {relations.revocableOutgoing.map((edge) => (
                      <div
                        key={`r-${edge.source}->${edge.target}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-[#E2B96F]/45 bg-[#261F12] px-2.5 py-1.5 font-mono text-[11px] text-[#F5DFB0]"
                      >
                        <span className="truncate">
                          {edge.source} → {edge.target}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingEdges([[edge.source, edge.target]])}
                          className="shrink-0 font-sans text-[11px] font-medium text-[#E2B96F] hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {selectedNode.type !== "secret" ? (
              <section className="rounded-xl border border-[#25252B] bg-[#16161A] p-4">
                <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                  Reachable resources ({relations.reachableSecrets.length})
                </div>
                {relations.reachableSecrets.length === 0 ? (
                  <p className="text-[12px] text-[#52525E]">No secret resources reachable.</p>
                ) : (
                  <div className="space-y-1.5">
                    {relations.reachableSecrets.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onClick={() => onSelectNode(res.id)}
                        className="flex w-full items-center justify-between rounded-md border border-[#25252B] bg-[#101013] px-2.5 py-1.5 transition-colors hover:border-[#EF4444]/60"
                      >
                        <span className="font-mono text-[12px] text-[#F4F4F5]">{res.id}</span>
                        <StatusBadge tone={res.sensitivity === "critical" ? "rose" : "slate"}>
                          {res.sensitivity ?? "secret"}
                        </StatusBadge>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-xl border border-[#EF4444]/50 bg-[#2C1116]/60 p-4">
                <div className="mb-2 text-[12px] font-medium text-[#FCA5A5]">
                  Paths reaching {selectedNode.id} ({relations.pathsToSecret.length})
                </div>
                {relations.pathsToSecret.length === 0 ? (
                  <p className="text-[12px] text-[#86EFAC]">
                    No active identity or device can reach {selectedNode.id}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {relations.pathsToSecret.map((path, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-1 rounded-md border border-[#25252B] bg-[#101013] px-2.5 py-1.5 font-mono text-[11px] text-[#F4F4F5]"
                      >
                        {path.map((hop, hi) => (
                          <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1">
                            <span className={hop === selectedNode.id ? "text-[#FCA5A5]" : ""}>
                              {hop}
                            </span>
                            {hi < path.length - 1 && (
                              <ArrowRight className="h-2.5 w-2.5 text-[#52525E]" />
                            )}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {/* Active Simulation or Org-Wide Combined Cut */}
        {hasSimulation && simulation ? (
          <section className="space-y-3 rounded-xl border border-[#25252B] bg-[#16161A] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-medium text-[#F4F4F5]">
                Simulation · <span className="font-mono text-[#E2B96F]">{compromisedNodeId}</span>
              </span>
              <StatusBadge tone={simulation.critical.length > 0 ? "rose" : "emerald"}>
                {simulation.critical.length} critical
              </StatusBadge>
            </div>
            {simulation.message && (
              <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/50 bg-[#2B1F0B] p-2.5 text-[12px] text-[#FCD34D]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                {simulation.message}
              </div>
            )}
            {simulation.revocations.length === 0 ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[#86EFAC]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                No revocable cut needed.
              </p>
            ) : (
              <>
                {simulation.revocations.map(([u, v]) => (
                  <div
                    key={`${u}->${v}`}
                    className="rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
                  >
                    {u} → {v}
                  </div>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingEdges(simulation.revocations)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#EF4444] bg-[#2C1116] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] hover:opacity-90 disabled:opacity-50"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Apply revocation
                </button>
              </>
            )}
          </section>
        ) : (
          overview && (
            <section className="space-y-3 rounded-xl border border-[#25252B] bg-[#16161A] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#F4F4F5]">
                  Org-wide combined cut
                </span>
                <StatusBadge tone={overview.critical_count > 0 ? "rose" : "emerald"}>
                  {overview.critical_count} critical
                </StatusBadge>
              </div>
              {orgCuts.length === 0 ? (
                <p className="text-[12px] text-[#86EFAC]">
                  {overview.message ?? "All critical secrets disconnected."}
                </p>
              ) : (
                <>
                  {orgCuts.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
                    >
                      {u} → {v}
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(orgCuts)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#EF4444] bg-[#2C1116] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] hover:opacity-90 disabled:opacity-50"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Apply combined cut
                  </button>
                </>
              )}
            </section>
          )
        )}

        {overview && overview.revoked_edges.length > 0 && (
          <section className="rounded-xl border border-[#25252B] bg-[#16161A] p-4">
            <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
              Revoked edges ({overview.revoked_edges.length})
            </div>
            <div className="space-y-1">
              {overview.revoked_edges.map(([u, v]) => (
                <div
                  key={`rv-${u}->${v}`}
                  className="rounded-md border border-[#25252B] bg-[#101013] px-2.5 py-1.5 font-mono text-[11px] text-[#9E9EA9] line-through"
                >
                  {u} → {v}
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-[#25252B] bg-[#101013] px-3 py-2 text-[13px] font-medium text-[#F4F4F5] hover:bg-[#1E1E24]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#9E9EA9]" />
              Reset graph
            </button>
          </section>
        )}
      </div>

      {/* Footer matching Stitch drawer */}
      {selectedNode && graph && (
        <footer className="flex items-center justify-between border-t border-[#25252B] bg-[#16161A] px-5 py-3 text-[12px]">
          <span className="text-[#9E9EA9]">Connected edges</span>
          <span className="font-mono text-[#F4F4F5]">
            {relations.incoming.length} in · {relations.outgoing.length} out
          </span>
        </footer>
      )}

      <ConfirmDialog
        open={pendingEdges !== null && pendingEdges.length > 0}
        title={`Revoke ${(pendingEdges?.length ?? 0) > 1 ? "these permissions" : "this permission"}?`}
        description="Removes the selected revocable edge(s) from the live graph shared by the simulator and runtime proxy, then refreshes graph and overview state."
        confirmLabel={`Revoke permission${(pendingEdges?.length ?? 0) > 1 ? "s" : ""}`}
        confirmTone="rose"
        busy={busy}
        onCancel={() => setPendingEdges(null)}
        onConfirm={() => void handleConfirmRevoke()}
      >
        <div className="space-y-1.5">
          {(pendingEdges ?? []).map(([u, v]) => (
            <div
              key={`${u}->${v}`}
              className="flex items-center gap-2 rounded-lg border border-[#EF4444]/60 bg-[#2C1116] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
            >
              <span>{u}</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#EF4444]" />
              <span>{v}</span>
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </aside>
  );
}
