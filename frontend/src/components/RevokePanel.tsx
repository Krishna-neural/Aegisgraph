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
    <aside className="flex max-h-[42vh] w-full shrink-0 flex-col border-t border-[#1E293B] bg-[#080E1B]/95 backdrop-blur-xl lg:h-full lg:max-h-none lg:w-[376px] lg:border-l lg:border-t-0">
      <header className="border-b border-[#1E293B] px-5 py-4">
        <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
          {selectedEdge ? "Edge inspector" : selectedNode ? `${selectedNode.type} node` : "Blast-radius inspector"}
        </div>
        {selectedEdge ? (
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[13px] font-semibold text-[#22D3EE]">
            <span className="truncate">{selectedEdge.source}</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#475569]" />
            <span className="truncate">{selectedEdge.target}</span>
          </div>
        ) : selectedNode ? (
          <div className="mt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate font-mono text-[14px] font-semibold text-[#22D3EE]">
                {selectedNode.id}
              </h2>
              <StatusBadge tone={selectedNode.sensitivity === "critical" ? "rose" : "violet"}>
                {selectedNode.type}
              </StatusBadge>
            </div>
            <div className="mt-0.5 text-[12px] text-[#94A3B8]">{selectedNode.label}</div>
          </div>
        ) : (
          <p className="mt-1 text-[12px] leading-5 text-[#94A3B8]">
            Select any node to simulate compromise or click an edge to inspect &amp; revoke permissions.
          </p>
        )}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {selectedEdge && (
          <section className="space-y-3 rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
            <dl className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-3">
                <dt className="text-[#94A3B8]">source</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.source)}
                    className="font-mono text-[#22D3EE] hover:underline"
                  >
                    {selectedEdge.source}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#94A3B8]">target</dt>
                <dd>
                  <button
                    type="button"
                    onClick={() => onSelectNode(selectedEdge.target)}
                    className="font-mono text-[#22D3EE] hover:underline"
                  >
                    {selectedEdge.target}
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#94A3B8]">status</dt>
                <dd>
                  {selectedEdge.revoked ? (
                    <StatusBadge tone="slate">Revoked</StatusBadge>
                  ) : selectedEdge.revocable ? (
                    <StatusBadge tone="cyan">Revocable</StatusBadge>
                  ) : (
                    <StatusBadge tone="slate">
                      <Lock className="h-3 w-3" />
                      Locked
                    </StatusBadge>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#94A3B8]">recommended_cut</dt>
                <dd className="font-mono text-[#F1F5F9]">
                  {selectedEdge.recommendedCut ? "yes" : "no"}
                </dd>
              </div>
            </dl>
            {selectedEdge.revoked ? (
              <button
                type="button"
                disabled={busy}
                onClick={onReset}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:bg-[#172033]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#94A3B8]" />
                Reset graph to restore
              </button>
            ) : selectedEdge.revocable ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingEdges([[selectedEdge.source, selectedEdge.target]])}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#2C0F14] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#3B1219] disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5" />
                Revoke access
              </button>
            ) : (
              <p className="text-[12px] text-[#94A3B8]">
                This edge has <span className="font-mono text-[#F1F5F9]">revocable: false</span> and cannot be revoked.
              </p>
            )}
          </section>
        )}

        {!selectedEdge && selectedNode && (
          <>
            <section className="rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Security attributes
              </div>
              <dl className="space-y-1.5 text-[12px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#94A3B8]">id</dt>
                  <dd className="font-mono text-[#F1F5F9]">{selectedNode.id}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#94A3B8]">type</dt>
                  <dd className="font-mono text-[#F1F5F9]">{selectedNode.type}</dd>
                </div>
                {selectedNode.sensitivity !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#94A3B8]">sensitivity</dt>
                    <dd className={`font-mono ${selectedNode.sensitivity === "critical" ? "text-[#FCA5A5]" : "text-[#F1F5F9]"}`}>
                      {selectedNode.sensitivity}
                    </dd>
                  </div>
                )}
                {selectedNode.untrusted_input !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#94A3B8]">untrusted_input</dt>
                    <dd className={`font-mono ${selectedNode.untrusted_input ? "text-[#FCD34D]" : "text-[#64748B]"}`}>
                      {String(selectedNode.untrusted_input)}
                    </dd>
                  </div>
                )}
                {selectedNode.external !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#94A3B8]">external</dt>
                    <dd className={`font-mono ${selectedNode.external ? "text-[#22D3EE]" : "text-[#64748B]"}`}>
                      {String(selectedNode.external)}
                    </dd>
                  </div>
                )}
                {selectedNode.allow !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#94A3B8]">allow</dt>
                    <dd className="font-mono text-[#F1F5F9]">
                      {selectedNode.allow.length > 0 ? selectedNode.allow.join(", ") : "[] (none)"}
                    </dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSimulate(selectedNode.id)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-3 py-2 text-[13px] font-semibold text-[#050914] transition-colors hover:bg-[#67E8F9] disabled:opacity-50"
              >
                <ShieldAlert className="h-4 w-4" />
                Assume compromised
              </button>
            </section>

            <section className="space-y-3.5 rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Incoming ({relations.incoming.length})
                </div>
                {relations.incoming.length === 0 ? (
                  <p className="text-[12px] text-[#475569]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.incoming.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.source)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#1E293B] bg-[#0B1120] px-2.5 py-1.5 font-mono text-[11px] text-[#F1F5F9] transition-colors hover:border-[#22D3EE]/50"
                      >
                        <span className="truncate">{edge.source} →</span>
                        <span className={edge.revocable ? "text-[#22D3EE]" : "text-[#64748B]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Outgoing ({relations.outgoing.length})
                </div>
                {relations.outgoing.length === 0 ? (
                  <p className="text-[12px] text-[#475569]">None</p>
                ) : (
                  <div className="space-y-1">
                    {relations.outgoing.map((edge) => (
                      <button
                        key={`${edge.source}->${edge.target}`}
                        type="button"
                        onClick={() => onSelectNode(edge.target)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#1E293B] bg-[#0B1120] px-2.5 py-1.5 font-mono text-[11px] text-[#F1F5F9] transition-colors hover:border-[#22D3EE]/50"
                      >
                        <span className="truncate">→ {edge.target}</span>
                        <span className={edge.revocable ? "text-[#22D3EE]" : "text-[#64748B]"}>
                          {edge.revocable ? "revocable" : "locked"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Revocable links ({relations.revocableOutgoing.length})
                </div>
                {relations.revocableOutgoing.length === 0 ? (
                  <p className="text-[12px] text-[#475569]">No revocable outgoing edges.</p>
                ) : (
                  <div className="space-y-1">
                    {relations.revocableOutgoing.map((edge) => (
                      <div
                        key={`r-${edge.source}->${edge.target}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#22D3EE]/35 bg-[#083344]/40 px-2.5 py-1.5 font-mono text-[11px] text-[#A5F3FC]"
                      >
                        <span className="truncate">
                          {edge.source} → {edge.target}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingEdges([[edge.source, edge.target]])}
                          className="shrink-0 font-sans text-[11px] font-semibold text-[#22D3EE] hover:underline"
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
              <section className="rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Reachable secrets ({relations.reachableSecrets.length})
                </div>
                {relations.reachableSecrets.length === 0 ? (
                  <p className="text-[12px] text-[#6EE7B7]">No secret resources reachable.</p>
                ) : (
                  <div className="space-y-1.5">
                    {relations.reachableSecrets.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onClick={() => onSelectNode(res.id)}
                        className="flex w-full items-center justify-between rounded-lg border border-[#1E293B] bg-[#0B1120] px-2.5 py-1.5 transition-colors hover:border-[#EF4444]/55"
                      >
                        <span className="font-mono text-[12px] text-[#F1F5F9]">{res.id}</span>
                        <StatusBadge tone={res.sensitivity === "critical" ? "rose" : "slate"}>
                          {res.sensitivity ?? "secret"}
                        </StatusBadge>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-xl border border-[#EF4444]/40 bg-[#2C0F14]/50 p-4">
                <div className="mb-2 text-[12px] font-semibold text-[#FCA5A5]">
                  Paths reaching {selectedNode.id} ({relations.pathsToSecret.length})
                </div>
                {relations.pathsToSecret.length === 0 ? (
                  <p className="text-[12px] text-[#6EE7B7]">
                    No active identity or device can reach {selectedNode.id}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {relations.pathsToSecret.map((path, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1E293B] bg-[#0B1120] px-2.5 py-1.5 font-mono text-[11px] text-[#F1F5F9]"
                      >
                        {path.map((hop, hi) => (
                          <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1">
                            <span className={hop === selectedNode.id ? "text-[#FCA5A5]" : ""}>
                              {hop}
                            </span>
                            {hi < path.length - 1 && (
                              <ArrowRight className="h-2.5 w-2.5 text-[#475569]" />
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
          <section className="space-y-3 rounded-xl border border-[#8B5CF6]/40 bg-[#17132B]/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[12px] font-semibold text-[#F1F5F9]">
                Simulated · <span className="font-mono text-[#22D3EE]">{compromisedNodeId}</span>
              </span>
              <StatusBadge tone={simulation.critical.length > 0 ? "rose" : "emerald"}>
                {simulation.critical.length} critical
              </StatusBadge>
            </div>
            {simulation.message && (
              <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#2D1A06] p-2.5 text-[12px] text-[#FCD34D]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                {simulation.message}
              </div>
            )}
            {simulation.revocations.length === 0 ? (
              <p className="flex items-center gap-1.5 text-[12px] text-[#6EE7B7]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                No revocable cut needed.
              </p>
            ) : (
              <>
                {simulation.revocations.map(([u, v]) => (
                  <div
                    key={`${u}->${v}`}
                    className="rounded-lg border border-[#EF4444]/45 bg-[#2C0F14] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
                  >
                    {u} → {v}
                  </div>
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPendingEdges(simulation.revocations)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#2C0F14] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] hover:bg-[#3B1219] disabled:opacity-50"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Apply revocation
                </button>
              </>
            )}
          </section>
        ) : (
          overview && (
            <section className="space-y-3 rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#F1F5F9]">
                  Org-wide minimum cut
                </span>
                <StatusBadge tone={overview.critical_count > 0 ? "rose" : "emerald"}>
                  {overview.critical_count} critical
                </StatusBadge>
              </div>
              {orgCuts.length === 0 ? (
                <p className="text-[12px] text-[#6EE7B7]">
                  {overview.message ?? "All critical secrets disconnected."}
                </p>
              ) : (
                <>
                  {orgCuts.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="rounded-lg border border-[#EF4444]/45 bg-[#2C0F14] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
                    >
                      {u} → {v}
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(orgCuts)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#EF4444]/60 bg-[#2C0F14] px-3 py-2 text-[13px] font-medium text-[#FCA5A5] hover:bg-[#3B1219] disabled:opacity-50"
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
          <section className="rounded-xl border border-[#1E293B] bg-[#0F172A]/80 p-4">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Revoked edges ({overview.revoked_edges.length})
            </div>
            <div className="space-y-1">
              {overview.revoked_edges.map(([u, v]) => (
                <div
                  key={`rv-${u}->${v}`}
                  className="rounded-lg border border-[#1E293B] bg-[#0B1120] px-2.5 py-1.5 font-mono text-[11px] text-[#64748B] line-through"
                >
                  {u} → {v}
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-[13px] font-medium text-[#F1F5F9] hover:bg-[#172033]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#94A3B8]" />
              Reset graph
            </button>
          </section>
        )}
      </div>

      {selectedNode && graph && (
        <footer className="flex items-center justify-between border-t border-[#1E293B] bg-[#0B1120] px-5 py-3 text-[12px]">
          <span className="text-[#94A3B8]">Connected edges</span>
          <span className="font-mono text-[#F1F5F9]">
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
              className="flex items-center gap-2 rounded-lg border border-[#EF4444]/50 bg-[#2C0F14] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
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
