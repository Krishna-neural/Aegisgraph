import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lock,
  RotateCcw,
  Scissors,
  ShieldAlert,
  X,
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
  onClose?: () => void;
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
  onClose,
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
    <aside className="flex max-h-[42vh] w-full shrink-0 flex-col border-t border-[#171717] bg-[#FFFFFF] lg:h-full lg:max-h-none lg:w-[376px] lg:border-l lg:border-t-0">
      <header className="border-b border-[#171717] bg-[#F7F7F2] px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="neo-kicker">
            {selectedEdge ? "Dossier / Edge" : selectedNode ? `Dossier / ${selectedNode.type}` : "Dossier / Inspector"}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector panel"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-[#171717]/25 bg-[#FFFFFF] text-[#52524E] transition-colors hover:border-[#171717] hover:text-[#171717]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {selectedEdge ? (
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[13px] font-semibold text-[#354BFF]">
            <span className="truncate">{selectedEdge.source}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#171717]" />
            <span className="truncate">{selectedEdge.target}</span>
          </div>
        ) : selectedNode ? (
          <div className="mt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="neo-display truncate text-[20px] font-bold text-[#171717]">
                {selectedNode.label}
              </h2>
              <StatusBadge tone={selectedNode.sensitivity === "critical" ? "rose" : "blue"}>
                {selectedNode.type}
              </StatusBadge>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#354BFF]">{selectedNode.id}</div>
          </div>
        ) : (
          <p className="mt-1 text-[13px] leading-5 text-[#52524E]">
            Click any node to simulate compromise, or select an edge to inspect and revoke access.
          </p>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {selectedEdge && (
          <section className="space-y-3 border border-[#171717]/20 bg-[#F7F7F2] p-4">
            <dl className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-3">
                <dt className="font-mono text-[#787872]">source</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.source)}
                    className="font-mono font-medium text-[#354BFF] hover:underline"
                  >
                    {selectedEdge.source}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-mono text-[#787872]">target</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.target)}
                    className="font-mono font-medium text-[#354BFF] hover:underline"
                  >
                    {selectedEdge.target}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-mono text-[#787872]">status</dt>
                <dd>
                  {selectedEdge.revoked ? (
                    <StatusBadge tone="slate">Revoked</StatusBadge>
                  ) : selectedEdge.revocable ? (
                    <StatusBadge tone="blue">Revocable</StatusBadge>
                  ) : (
                    <StatusBadge tone="slate">
                      <Lock className="h-3 w-3" />
                      Locked
                    </StatusBadge>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="font-mono text-[#787872]">recommended_cut</dt>
                <dd className="font-mono font-semibold text-[#171717]">
                  {selectedEdge.recommendedCut ? "YES" : "NO"}
                </dd>
              </div>
            </dl>
            {selectedEdge.revoked ? (
              <button
                type="button"
                disabled={busy}
                onClick={onReset}
                className="flex w-full items-center justify-center gap-2 rounded-sm border border-[#171717] bg-[#FFFFFF] px-3 py-2 font-mono text-[12px] font-medium text-[#171717] hover:bg-[#171717] hover:text-[#F7F7F2]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset graph to restore
              </button>
            ) : selectedEdge.revocable ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingEdges([[selectedEdge.source, selectedEdge.target]])}
                className="flex w-full items-center justify-center gap-2 rounded-sm bg-[#C92A2A] px-3 py-2.5 text-[13px] font-semibold text-[#FFFFFF] hover:bg-[#A61E1E] disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5" />
                Revoke access
              </button>
            ) : (
              <p className="text-[12px] text-[#52524E]">
                Marked <span className="font-mono text-[#171717]">revocable: false</span> — cannot be revoked.
              </p>
            )}
          </section>
        )}

        {!selectedEdge && selectedNode && (
          <>
            <section className="border border-[#171717]/20 bg-[#F7F7F2] p-4">
              <div className="neo-kicker mb-2.5">Attributes</div>
              <dl className="space-y-1.5 text-[12px]">
                <div className="flex justify-between gap-3">
                  <dt className="font-mono text-[#787872]">id</dt>
                  <dd className="font-mono text-[#171717]">{selectedNode.id}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="font-mono text-[#787872]">type</dt>
                  <dd className="font-mono text-[#171717]">{selectedNode.type}</dd>
                </div>
                {selectedNode.sensitivity !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="font-mono text-[#787872]">sensitivity</dt>
                    <dd className={`font-mono font-semibold ${selectedNode.sensitivity === "critical" ? "text-[#C92A2A]" : "text-[#171717]"}`}>
                      {selectedNode.sensitivity}
                    </dd>
                  </div>
                )}
                {selectedNode.untrusted_input !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="font-mono text-[#787872]">untrusted_input</dt>
                    <dd className={`font-mono font-semibold ${selectedNode.untrusted_input ? "text-[#9A5800]" : "text-[#787872]"}`}>
                      {String(selectedNode.untrusted_input)}
                    </dd>
                  </div>
                )}
                {selectedNode.external !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="font-mono text-[#787872]">external</dt>
                    <dd className={`font-mono font-semibold ${selectedNode.external ? "text-[#354BFF]" : "text-[#787872]"}`}>
                      {String(selectedNode.external)}
                    </dd>
                  </div>
                )}
                {selectedNode.allow !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="font-mono text-[#787872]">allow</dt>
                    <dd className="font-mono text-[#171717]">
                      {selectedNode.allow.length > 0 ? selectedNode.allow.join(", ") : "[]"}
                    </dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSimulate(selectedNode.id)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-sm bg-[#354BFF] px-3 py-2.5 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0] disabled:opacity-50"
              >
                <ShieldAlert className="h-4 w-4" />
                Assume compromised
              </button>
            </section>

            <section className="space-y-3.5 border-t border-[#171717]/15 pt-4">
              <div>
                <div className="neo-kicker mb-1.5">Incoming ({relations.incoming.length})</div>
                {relations.incoming.length === 0 ? (
                  <p className="text-[12px] text-[#787872]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.incoming.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.source)}
                        className="flex w-full items-center justify-between border border-[#171717]/15 bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[11px] text-[#171717] transition-colors hover:border-[#354BFF]"
                      >
                        <span className="truncate">{edge.source} →</span>
                        <span className={edge.revocable ? "text-[#354BFF]" : "text-[#787872]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="neo-kicker mb-1.5">Outgoing ({relations.outgoing.length})</div>
                {relations.outgoing.length === 0 ? (
                  <p className="text-[12px] text-[#787872]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.outgoing.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.target)}
                        className="flex w-full items-center justify-between border border-[#171717]/15 bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[11px] text-[#171717] transition-colors hover:border-[#354BFF]"
                      >
                        <span className="truncate">→ {edge.target}</span>
                        <span className={edge.revocable ? "text-[#354BFF]" : "text-[#787872]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {relations.revocableOutgoing.length > 0 && (
                <div>
                  <div className="neo-kicker mb-1.5">Revocable links ({relations.revocableOutgoing.length})</div>
                  <div className="space-y-1">
                    {relations.revocableOutgoing.map((edge) => (
                      <div
                        key={`r-${edge.source}->${edge.target}`}
                        className="flex items-center justify-between gap-2 border border-[#354BFF]/35 bg-[#EAEDFF] px-2.5 py-1.5 font-mono text-[11px] text-[#171717]"
                      >
                        <span className="truncate">{edge.source} → {edge.target}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingEdges([[edge.source, edge.target]])}
                          className="shrink-0 font-semibold text-[#354BFF] hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {selectedNode.type !== "secret" ? (
              <section className="border-t border-[#171717]/15 pt-4">
                <div className="neo-kicker mb-2">Reachable secrets ({relations.reachableSecrets.length})</div>
                {relations.reachableSecrets.length === 0 ? (
                  <p className="text-[12px] text-[#146C43]">No secrets reachable.</p>
                ) : (
                  <div className="space-y-1.5">
                    {relations.reachableSecrets.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onClick={() => onSelectNode(res.id)}
                        className="flex w-full items-center justify-between border border-[#171717]/15 bg-[#FFFFFF] px-2.5 py-1.5 transition-colors hover:border-[#C92A2A]"
                      >
                        <span className="font-mono text-[12px] text-[#171717]">{res.id}</span>
                        <StatusBadge tone={res.sensitivity === "critical" ? "rose" : "slate"}>
                          {res.sensitivity ?? "secret"}
                        </StatusBadge>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="border border-[#C92A2A]/40 bg-[#FDECEC] p-4">
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#C92A2A]">
                  Paths reaching {selectedNode.id} ({relations.pathsToSecret.length})
                </div>
                {relations.pathsToSecret.length === 0 ? (
                  <p className="mt-2 text-[12px] text-[#146C43]">
                    No active identity or device can reach {selectedNode.id}.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {relations.pathsToSecret.map((path, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-1 border border-[#C92A2A]/25 bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-[11px] text-[#171717]"
                      >
                        {path.map((hop, hi) => (
                          <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1">
                            <span className={hop === selectedNode.id ? "font-semibold text-[#C92A2A]" : ""}>
                              {hop}
                            </span>
                            {hi < path.length - 1 && (
                              <ArrowRight className="h-2.5 w-2.5 text-[#787872]" />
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

        {hasSimulation && simulation ? (
          <section className="space-y-3 border border-[#171717] bg-[#F7F7F2] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-mono text-[11px] font-semibold uppercase tracking-wider text-[#171717]">
                Sim · <span className="text-[#354BFF]">{compromisedNodeId}</span>
              </span>
              <StatusBadge tone={simulation.critical.length > 0 ? "rose" : "lime"}>
                {simulation.critical.length} critical
              </StatusBadge>
            </div>
            {simulation.message && (
              <div className="flex items-start gap-2 border border-[#9A5800]/35 bg-[#FEF3C7] p-2.5 text-[12px] text-[#9A5800]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {simulation.message}
              </div>
            )}
            {simulation.revocations.length === 0 ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[#146C43]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                No revocable cut needed.
              </p>
            ) : (
              <>
                {simulation.revocations.map(([u, v]) => (
                  <div
                    key={`${u}->${v}`}
                    className="border border-[#C92A2A]/40 bg-[#FDECEC] px-3 py-2 font-mono text-[12px] font-medium text-[#C92A2A]"
                  >
                    {u} → {v}
                  </div>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingEdges(simulation.revocations)}
                  className="flex w-full items-center justify-center gap-2 rounded-sm bg-[#C92A2A] px-3 py-2.5 text-[13px] font-semibold text-[#FFFFFF] hover:bg-[#A61E1E] disabled:opacity-50"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Apply revocation
                </button>
              </>
            )}
          </section>
        ) : (
          overview && (
            <section className="space-y-3 border border-[#171717] bg-[#F7F7F2] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="neo-kicker text-[#171717]">Org-wide minimum cut</span>
                <StatusBadge tone={overview.critical_count > 0 ? "rose" : "lime"}>
                  {overview.critical_count} critical
                </StatusBadge>
              </div>
              {orgCuts.length === 0 ? (
                <p className="text-[12px] text-[#146C43]">
                  {overview.message ?? "All critical secrets disconnected."}
                </p>
              ) : (
                <>
                  {orgCuts.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="border border-[#C92A2A]/40 bg-[#FDECEC] px-3 py-2 font-mono text-[12px] font-medium text-[#C92A2A]"
                    >
                      {u} → {v}
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(orgCuts)}
                    className="flex w-full items-center justify-center gap-2 rounded-sm bg-[#C92A2A] px-3 py-2.5 text-[13px] font-semibold text-[#FFFFFF] hover:bg-[#A61E1E] disabled:opacity-50"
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
          <section className="border-t border-[#171717]/15 pt-4">
            <div className="neo-kicker mb-2">Revoked edges ({overview.revoked_edges.length})</div>
            <div className="space-y-1">
              {overview.revoked_edges.map(([u, v]) => (
                <div
                  key={`rv-${u}->${v}`}
                  className="border border-[#171717]/15 bg-[#EFEFE7] px-2.5 py-1.5 font-mono text-[11px] text-[#787872] line-through"
                >
                  {u} → {v}
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-sm border border-[#171717] bg-[#FFFFFF] px-3 py-2 font-mono text-[12px] font-medium text-[#171717] hover:bg-[#171717] hover:text-[#F7F7F2]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset graph
            </button>
          </section>
        )}
      </div>

      {selectedNode && graph && (
        <footer className="flex items-center justify-between border-t border-[#171717] bg-[#F7F7F2] px-5 py-3 font-mono text-[11px]">
          <span className="text-[#52524E]">Connected edges</span>
          <span className="font-semibold text-[#171717]">
            {relations.incoming.length} in · {relations.outgoing.length} out
          </span>
        </footer>
      )}

      <ConfirmDialog
        open={pendingEdges !== null && pendingEdges.length > 0}
        title={`Revoke ${(pendingEdges?.length ?? 0) > 1 ? "these permissions" : "this permission"}?`}
        description="Removes the selected revocable edge(s) from the live graph shared by the simulator and runtime proxy, then refreshes state."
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
              className="flex items-center gap-2 border border-[#C92A2A]/40 bg-[#FDECEC] px-3 py-2 font-mono text-[12px] text-[#C92A2A]"
            >
              <span>{u}</span>
              <ArrowRight className="h-3.5 w-3.5" />
              <span>{v}</span>
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </aside>
  );
}
