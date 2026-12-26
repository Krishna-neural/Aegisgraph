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
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-8 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <section className="flex flex-col justify-between gap-5 border-b border-[#171717] pb-8 lg:flex-row lg:items-end">
        <div>
          <span className="neo-kicker text-[#354BFF]">06 / Revocation Analysis</span>
          <h1 className="neo-display mt-3 text-[36px] font-bold leading-none text-[#171717] sm:text-[48px]">
            Minimum-Cut Solver.
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-6 text-[#52524E]">
            Select any starting node (or org-wide scope) to compute shortest paths and the smallest revocable cut to isolate critical secrets.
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
            className="rounded-sm border border-[#171717] bg-[#FFFFFF] px-3 py-2.5 font-mono text-[12px] text-[#171717] focus:border-[#354BFF] focus:outline-none disabled:opacity-50"
          >
            <option value="org">Organization-wide (all sources)</option>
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
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#171717]/30 bg-[#FFFFFF] px-4 py-2.5 text-[13px] font-medium text-[#171717] hover:border-[#171717] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </section>

      {!connected ? (
        <div className="border border-[#C92A2A] bg-[#FDECEC] p-5 text-[13px] text-[#C92A2A]">
          Backend disconnected. Revocation analysis is unavailable.
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="neo-card p-6">
              <div className="neo-kicker">Reachable Critical</div>
              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#787872]">Loading…</p>
              ) : activeData.critical.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#146C43]">
                  <CheckCircle2 className="h-4 w-4" />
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

            <div className="neo-card p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="neo-kicker">Recommended Minimum Cut</div>
                {activeData && activeData.revocations.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(activeData.revocations)}
                    className="inline-flex items-center gap-1.5 rounded-sm bg-[#C92A2A] px-4 py-2 text-[13px] font-semibold text-[#FFFFFF] hover:bg-[#A61E1E] disabled:opacity-50"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Apply cut ({activeData.revocations.length})
                  </button>
                )}
              </div>

              {activeData?.message && (
                <div className="mt-3 flex items-start gap-2 border border-[#9A5800]/35 bg-[#FEF3C7] p-3 text-[12px] text-[#9A5800]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {activeData.message}
                </div>
              )}

              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#787872]">Loading…</p>
              ) : activeData.revocations.length === 0 ? (
                <p className="mt-3 text-[13px] text-[#146C43]">No revocable cut required.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeData.revocations.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="inline-flex items-center gap-2 border border-[#C92A2A]/40 bg-[#FDECEC] px-3 py-2 font-mono text-[12px] font-semibold text-[#C92A2A]"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      {u} → {v}
                    </div>
                  ))}
                </div>
              )}

              {activeData && activeData.paths.length > 0 && (
                <div className="mt-5 space-y-2 border-t border-[#171717]/12 pt-4">
                  <div className="neo-kicker">Shortest Paths</div>
                  {activeData.paths.map((path, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-[#171717]">
                      {path.map((hop, hi) => (
                        <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={
                              activeData.critical.includes(hop)
                                ? "font-semibold text-[#C92A2A]"
                                : hi === 0
                                  ? "font-semibold text-[#354BFF]"
                                  : ""
                            }
                          >
                            {hop}
                          </span>
                          {hi < path.length - 1 && <ArrowRight className="h-3 w-3 text-[#787872]" />}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="neo-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#171717] px-6 py-4">
              <h2 className="neo-display text-[20px] font-bold text-[#171717]">
                Active &amp; Revoked Edges
              </h2>
              <span className="font-mono text-[11px] text-[#52524E]">
                {graph?.edges.length ?? 0} active · {overview?.revoked_edges.length ?? 0} revoked
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="border-b border-[#171717]/20 bg-[#F7F7F2] font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#52524E]">
                  <tr>
                    <th className="px-6 py-3">Source</th>
                    <th className="px-6 py-3">Target</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#171717]/12">
                  {(graph?.edges ?? []).map((edge) => {
                    const isCut = (activeData?.revocations ?? []).some(
                      ([u, v]) => u === edge.source && v === edge.target,
                    );
                    return (
                      <tr key={`${edge.source}->${edge.target}`} className="hover:bg-[#F7F7F2]">
                        <td className="px-6 py-3 font-mono font-medium text-[#171717]">{edge.source}</td>
                        <td className="px-6 py-3 font-mono font-medium text-[#354BFF]">{edge.target}</td>
                        <td className="px-6 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {edge.revocable ? (
                              <StatusBadge tone="blue">Revocable</StatusBadge>
                            ) : (
                              <StatusBadge tone="slate">
                                <Lock className="h-3 w-3" />
                                Locked
                              </StatusBadge>
                            )}
                            {isCut && <StatusBadge tone="rose">Cut</StatusBadge>}
                          </div>
                        </td>
                        <td className="px-6 py-3 text-right">
                          {edge.revocable ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setPendingEdges([[edge.source, edge.target]])}
                              className="font-mono text-[12px] font-semibold text-[#C92A2A] hover:underline disabled:opacity-45"
                            >
                              Revoke
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-[#787872]">Protected</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(overview?.revoked_edges ?? []).map(([source, target]) => (
                    <tr key={`revoked-${source}->${target}`} className="bg-[#F7F7F2]/60 opacity-65">
                      <td className="px-6 py-3 font-mono text-[#787872] line-through">{source}</td>
                      <td className="px-6 py-3 font-mono text-[#787872] line-through">{target}</td>
                      <td className="px-6 py-3">
                        <StatusBadge tone="slate">Revoked</StatusBadge>
                      </td>
                      <td className="px-6 py-3 text-right font-mono text-[11px] text-[#787872]">
                        Reset to restore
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
        description="Applies the selected permission cuts atomically, then refreshes the live graph and exposure analysis."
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
            <div key={`${u}->${v}`} className="border border-[#C92A2A]/40 bg-[#FDECEC] px-3 py-2 font-mono text-[12px] text-[#C92A2A]">
              {u} → {v}
            </div>
          ))}
        </div>
      </ConfirmDialog>
    </div>
  );
}
