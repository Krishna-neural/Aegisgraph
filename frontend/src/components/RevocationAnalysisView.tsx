import { useEffect, useState } from "react";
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
  ConnectionState,
  GraphResponse,
  OverviewResponse,
  SimulateResponse,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface RevocationAnalysisViewProps {
  connectionState: ConnectionState;
  graph: GraphResponse | null;
  overview: OverviewResponse | null;
  simulation: SimulateResponse | null;
  simulatedNodeId: string | null;
  busy: boolean;
  onSimulate: (nodeId: string) => void;
  onApplyRevocation: (edges: [string, string][]) => Promise<void>;
  onReset: () => void;
}

export function RevocationAnalysisView({
  connectionState,
  graph,
  overview,
  simulation,
  simulatedNodeId,
  busy,
  onSimulate,
  onApplyRevocation,
  onReset,
}: RevocationAnalysisViewProps) {
  const connected = connectionState === "connected";
  const [selectedStart, setSelectedStart] = useState<string>("org");
  const [pendingEdges, setPendingEdges] = useState<[string, string][] | null>(null);

  useEffect(() => {
    if (selectedStart !== "org" && graph && !graph.nodes.some((n) => n.id === selectedStart)) {
      setSelectedStart("org");
    }
  }, [graph, selectedStart]);

  const activeData =
    selectedStart === "org"
      ? overview
      : simulatedNodeId === selectedStart
        ? simulation
        : null;

  const startingOptions = graph
    ? [...graph.nodes].sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id))
    : [];

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="aegis-heading-font text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9] sm:text-[28px]">
            Revocation Analysis
          </h1>
          <p className="mt-1 text-[13px] text-[#94A3B8]">
            Choose a starting node (or org-wide scope) to compute shortest paths and minimum-cut edge revocations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Choose starting node"
            value={selectedStart}
            disabled={!connected || !graph}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedStart(val);
              if (val !== "org") onSimulate(val);
            }}
            className="rounded-xl border border-[#334155]/80 bg-[#0B1120] px-3 py-2 text-[13px] text-[#F1F5F9] focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
          >
            <option value="org">Organization-wide (all agents, users, devices)</option>
            {startingOptions.map((n) => (
              <option key={n.id} value={n.id}>
                [{n.type}] {n.id} — {n.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#334155]/80 bg-[#0F172A] px-3.5 py-2 text-[13px] font-medium text-[#E2E8F0] transition-colors hover:bg-[#172033] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#94A3B8]" />
            Reset graph
          </button>
        </div>
      </div>

      {!connected ? (
        <div className="rounded-xl border border-[#EF4444]/55 bg-[#2C0F14]/85 p-5 text-[13px] text-[#FCA5A5]">
          Backend disconnected. Revocation analysis is not available.
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="aegis-panel rounded-2xl p-6">
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
                Reachable Critical Secrets
              </div>
              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#94A3B8]">Loading analysis…</p>
              ) : activeData.critical.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-[13px] text-[#6EE7B7]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  None reachable
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeData.critical.map((id) => (
                    <StatusBadge key={id} tone="rose">
                      <ShieldAlert className="h-3 w-3" />
                      {id}
                    </StatusBadge>
                  ))}
                </div>
              )}
            </div>

            <div className="aegis-panel rounded-2xl p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
                  Recommended Minimum Cut
                </div>
                {activeData && activeData.revocations.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(activeData.revocations)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#22D3EE] px-3.5 py-2 text-[13px] font-semibold text-[#050914] transition-colors hover:bg-[#67E8F9] disabled:opacity-50"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Apply cut ({activeData.revocations.length})
                  </button>
                )}
              </div>

              {activeData?.message && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#F59E0B]/45 bg-[#2D1A06] p-3 text-[12px] text-[#FCD34D]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                  {activeData.message}
                </div>
              )}

              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#94A3B8]">Loading cut…</p>
              ) : activeData.revocations.length === 0 ? (
                <p className="mt-3 text-[13px] text-[#6EE7B7]">No revocable cut required.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeData.revocations.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="inline-flex items-center gap-2 rounded-xl border border-[#EF4444]/45 bg-[#2C0F14]/75 px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
                    >
                      <Scissors className="h-3.5 w-3.5 text-[#EF4444]" />
                      {u} → {v}
                    </div>
                  ))}
                </div>
              )}

              {activeData && activeData.paths.length > 0 && (
                <div className="mt-5 space-y-2 border-t border-[#1E293B] pt-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Shortest Exposure Paths
                  </div>
                  {activeData.paths.map((path, i) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-[#F1F5F9]"
                    >
                      {path.map((hop, hi) => (
                        <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={
                              activeData.critical.includes(hop)
                                ? "font-semibold text-[#FCA5A5]"
                                : hi === 0
                                  ? "font-medium text-[#22D3EE]"
                                  : ""
                            }
                          >
                            {hop}
                          </span>
                          {hi < path.length - 1 && (
                            <ArrowRight className="h-3 w-3 text-[#475569]" />
                          )}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="aegis-panel overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#1E293B] px-6 py-4">
              <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                Active &amp; Revoked Edges
              </h2>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                {graph?.edges.length ?? 0} active · {overview?.revoked_edges.length ?? 0} revoked
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="border-b border-[#1E293B] bg-[#0B1120] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
                  <tr>
                    <th className="px-6 py-3">Source</th>
                    <th className="px-6 py-3">Target</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
                  {(graph?.edges ?? []).map((edge) => {
                    const isCut = (activeData?.revocations ?? []).some(
                      ([u, v]) => u === edge.source && v === edge.target,
                    );
                    return (
                      <tr
                        key={`${edge.source}->${edge.target}`}
                        className="transition-colors hover:bg-[#172033]/50"
                      >
                        <td className="px-6 py-3 font-mono text-[#F1F5F9]">{edge.source}</td>
                        <td className="px-6 py-3 font-mono text-[#A5F3FC]">{edge.target}</td>
                        <td className="px-6 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {edge.revocable ? (
                              <StatusBadge tone="cyan">Revocable</StatusBadge>
                            ) : (
                              <StatusBadge tone="slate">
                                <Lock className="h-3 w-3" />
                                Locked
                              </StatusBadge>
                            )}
                            {isCut && <StatusBadge tone="rose">Recommended cut</StatusBadge>}
                          </div>
                        </td>
                        <td className="px-6 py-3 text-right">
                          {edge.revocable ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setPendingEdges([[edge.source, edge.target]])}
                              className="text-[13px] font-semibold text-[#22D3EE] hover:text-[#67E8F9] hover:underline disabled:opacity-45"
                            >
                              Revoke
                            </button>
                          ) : (
                            <span className="text-[12px] text-[#475569]">Protected</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(overview?.revoked_edges ?? []).map(([source, target]) => (
                    <tr key={`revoked-${source}->${target}`} className="opacity-65">
                      <td className="px-6 py-3 font-mono text-[#64748B] line-through">{source}</td>
                      <td className="px-6 py-3 font-mono text-[#64748B] line-through">{target}</td>
                      <td className="px-6 py-3">
                        <StatusBadge tone="slate">Revoked</StatusBadge>
                      </td>
                      <td className="px-6 py-3 text-right text-[12px] text-[#64748B]">
                        Restore via Reset
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={pendingEdges !== null && pendingEdges.length > 0}
        title={`Revoke ${(pendingEdges?.length ?? 0) > 1 ? "these permissions" : "this permission"}?`}
        description="Calls POST /revocations/apply atomically, then refreshes the live graph and exposure analysis."
        confirmLabel="Confirm revoke"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setPendingEdges(null)}
        onConfirm={async () => {
          const edges = pendingEdges;
          setPendingEdges(null);
          if (edges) await onApplyRevocation(edges);
        }}
      >
        <div className="space-y-1.5">
          {(pendingEdges ?? []).map(([u, v]) => (
            <div
              key={`${u}->${v}`}
              className="rounded-lg border border-[#EF4444]/50 bg-[#2C0F14] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
            >
              {u} → {v}
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </div>
  );
}
