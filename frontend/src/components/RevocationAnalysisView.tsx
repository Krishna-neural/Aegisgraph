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
import { api } from "../lib/api";
import type {
  ConnectionState,
  CutImpactResponse,
  GraphResponse,
  OverviewResponse,
  RemediationResponse,
  SimulateResponse,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { CutImpactList } from "./CutImpactList";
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
  const [cutImpact, setCutImpact] = useState<CutImpactResponse | null>(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);
  const [remediation, setRemediation] = useState<RemediationResponse | null>(null);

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

  useEffect(() => {
    if (!connected) {
      setRemediation(null);
      return;
    }
    let cancelled = false;
    api
      .getRemediation()
      .then((res) => {
        if (!cancelled) setRemediation(res);
      })
      .catch(() => {
        if (!cancelled) setRemediation(null);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, graph]);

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
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-[38px]">
            Exposure &amp; fixes
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            Choose a starting point (or the whole organisation) to see reachable critical
            secrets, shortest paths, and suggested connections to remove (combined per secret, not guaranteed fewest overall).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Choose starting point"
            value={selectedStart}
            disabled={!connected || !graph}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedStart(val);
              if (val !== "org") onSimulate(val);
            }}
            className="rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-2 text-[13px] text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[13px] font-medium text-[#E6EDF3] transition-colors hover:bg-[#30363D] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#8B949E]" />
            Reset graph
          </button>
        </div>
      </div>

      {!connected ? (
        <div className="rounded-xl border border-[#F59E0B]/50 bg-[#2B1F0B] p-5 text-[13px] text-[#FCD34D]">
          {connectionState === "unauthorized"
            ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
            : "Backend disconnected. Exposure & fixes is not available."}
        </div>
      ) : (
        <>
          {/* Analysis Summary */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-md border border-[#30363D] bg-[#161B22] p-6">
              <div className="text-[12px] font-medium tracking-[0.25px] text-[#8B949E]">
                Reachable critical secrets
              </div>
              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#8B949E]">Loading analysis…</p>
              ) : activeData.critical.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 text-[13px] text-[#86EFAC]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  None reachable
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeData.critical.map((id) => (
                    <StatusBadge key={id} tone="rose">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {id}
                    </StatusBadge>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-md border border-[#30363D] bg-[#161B22] p-6 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] font-medium tracking-[0.25px] text-[#8B949E]">
                  Suggested fix
                </div>
                {activeData && activeData.revocations.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingEdges(activeData.revocations)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F81F7] px-3.5 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Apply cut ({activeData.revocations.length})
                  </button>
                )}
              </div>

              {activeData?.message && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#F59E0B]/50 bg-[#2B1F0B] p-3 text-[13px] text-[#FCD34D]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                  {activeData.message}
                </div>
              )}

              {!activeData ? (
                <p className="mt-3 text-[13px] text-[#8B949E]">Loading cut…</p>
              ) : activeData.revocations.length === 0 ? (
                <p className="mt-3 text-[13px] text-[#86EFAC]">No connections need to be removed.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {activeData.revocations.map(([u, v]) => (
                    <div
                      key={`${u}->${v}`}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/60 bg-[#2C1116] px-3 py-2 font-mono text-[13px] text-[#FCA5A5]"
                    >
                      <Scissors className="h-3.5 w-3.5 text-[#EF4444]" />
                      {u} → {v}
                    </div>
                  ))}
                </div>
              )}

              {activeData && "also_affected" in activeData && activeData.also_affected && (
                <p className="mt-3 text-[13px] text-[#FCD34D]">
                  This cut also removes access for{" "}
                  {activeData.also_affected.map((a) => `${a.node} (${a.loses.join(", ")})`).join("; ")}.
                </p>
              )}

              {activeData && activeData.paths.length > 0 && (
                <div className="mt-5 space-y-2 border-t border-[#30363D] pt-4">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
                    Shortest paths
                  </div>
                  {activeData.paths.map((path, i) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-[#E6EDF3]"
                    >
                      {path.map((hop, hi) => (
                        <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={
                              activeData.critical.includes(hop)
                                ? "text-[#FCA5A5]"
                                : hi === 0
                                  ? "text-[#2F81F7]"
                                  : ""
                            }
                          >
                            {hop}
                          </span>
                          {hi < path.length - 1 && (
                            <ArrowRight className="h-3 w-3 text-[#52525E]" />
                          )}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* All Edges Table */}
          {remediation && (
            <section className="rounded-md border border-[#30363D] bg-[#161B22] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30363D] pb-4">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#E6EDF3]">
                    Engineering remediation findings
                  </h2>
                  <p className="mt-0.5 font-mono text-[12px] text-[#8B949E]">
                    {remediation.graph_label} ({remediation.graph_hash.slice(0, 8)}) ·{" "}
                    {remediation.agents_examined} agents ·{" "}
                    {remediation.critical_resources_examined} critical secrets ·{" "}
                    {remediation.revocable_paths_count} can remove ·{" "}
                    {remediation.unfixable_paths_count} locked
                  </p>
                </div>
                <StatusBadge
                  tone={remediation.unfixable_paths_count > 0 ? "amber" : "emerald"}
                >
                  {remediation.unfixable_paths_count > 0
                    ? `${remediation.unfixable_paths_count} locked path${remediation.unfixable_paths_count === 1 ? "" : "s"}`
                    : "All paths can be removed"}
                </StatusBadge>
              </div>

              {remediation.unfixable_paths.length > 0 && (
                <div className="mt-4 space-y-3">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#FCD34D]">
                    Locked paths (cannot be removed automatically)
                  </div>
                  {remediation.unfixable_paths.map((item, idx) => (
                    <div
                      key={`${item.agent}-${item.target}-${idx}`}
                      className="rounded-lg border border-[#F59E0B]/40 bg-[#2B1F0B]/70 p-4 text-[12px]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[#E6EDF3]">
                          {item.path.map((hop, hi) => (
                            <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1.5">
                              <span>{hop}</span>
                              {hi < item.path.length - 1 && (
                                <ArrowRight className="h-3 w-3 text-[#F59E0B]" />
                              )}
                            </span>
                          ))}
                        </div>
                        <StatusBadge tone="amber">{item.status}</StatusBadge>
                      </div>
                      <p className="mt-2 text-[#FCD34D]">{item.reason}</p>
                      <p className="mt-1 text-[#E4E4E7]">{item.recommendation}</p>
                    </div>
                  ))}
                </div>
              )}

              {remediation.applied_or_verified_cuts.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#86EFAC]">
                    Applied / verified revocations
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {remediation.applied_or_verified_cuts.map((c) => (
                      <StatusBadge
                        key={`${c.source}->${c.target}`}
                        tone={c.status === "VERIFIED" ? "emerald" : "gold"}
                      >
                        {c.status}: {c.source} → {c.target}
                      </StatusBadge>
                    ))}
                  </div>
                </div>
              )}

              {remediation.engineering_recommendations.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[#8B949E]">
                    Structural engineering recommendations ({remediation.engineering_recommendations.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                    {remediation.engineering_recommendations.map((rec, idx) => (
                      <div
                        key={`${rec.category}-${idx}`}
                        className="rounded-lg border border-[#30363D] bg-[#21262D] p-3.5 text-[12px]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-[#E6EDF3]">{rec.title}</span>
                          <StatusBadge tone="slate">{rec.status}</StatusBadge>
                        </div>
                        <p className="mt-1.5 text-[#8B949E]">{rec.evidence}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* All Edges Table */}
          <section className="overflow-hidden rounded-md border border-[#30363D] bg-[#161B22]">
            <div className="flex items-center justify-between border-b border-[#30363D] px-6 py-4">
              <h2 className="text-[16px] font-semibold text-[#E6EDF3]">
                Active &amp; revoked edges
              </h2>
              <span className="font-mono text-[12px] text-[#8B949E]">
                {graph?.edges.length ?? 0} active · {overview?.revoked_edges.length ?? 0} revoked
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead className="border-b border-[#30363D] bg-[#21262D] text-[12px] font-medium text-[#8B949E]">
                  <tr>
                    <th className="px-6 py-3">Source</th>
                    <th className="px-6 py-3">Target</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(255,255,255,0.08)]">
                  {(graph?.edges ?? []).map((edge) => {
                    const isCut = (activeData?.revocations ?? []).some(
                      ([u, v]) => u === edge.source && v === edge.target,
                    );
                    return (
                      <tr
                        key={`${edge.source}->${edge.target}`}
                        className="transition-colors hover:bg-[#21262D]"
                      >
                        <td className="px-6 py-3 font-mono text-[#E6EDF3]">{edge.source}</td>
                        <td className="px-6 py-3 font-mono text-[#E6EDF3]">{edge.target}</td>
                        <td className="px-6 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {edge.revocable ? (
                              <StatusBadge tone="gold">Can remove</StatusBadge>
                            ) : (
                              <StatusBadge tone="slate">
                                <Lock className="h-3 w-3" />
                                Locked
                              </StatusBadge>
                            )}
                            {edge.required && (
                              <StatusBadge tone="amber">Required</StatusBadge>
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
                              className="text-[13px] font-medium text-[#2F81F7] hover:underline disabled:opacity-45"
                            >
                              Revoke
                            </button>
                          ) : (
                            <span className="text-[12px] text-[#52525E]">Protected</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {(overview?.revoked_edges ?? []).map(([source, target]) => (
                    <tr key={`revoked-${source}->${target}`} className="opacity-65">
                      <td className="px-6 py-3 font-mono text-[#8B949E] line-through">{source}</td>
                      <td className="px-6 py-3 font-mono text-[#8B949E] line-through">{target}</td>
                      <td className="px-6 py-3">
                        <StatusBadge tone="slate">Revoked</StatusBadge>
                      </td>
                      <td className="px-6 py-3 text-right text-[12px] text-[#8B949E]">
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
        title={
          (cutImpact?.required_edges.length ?? 0) > 0
            ? "Revoke required permission?"
            : `Revoke ${(pendingEdges?.length ?? 0) > 1 ? "these permissions" : "this permission"}?`
        }
        description="Review every node that loses access to a tool or secret before applying this change."
        confirmLabel={
          (cutImpact?.required_edges.length ?? 0) > 0
            ? "Revoke required edge"
            : "Confirm revoke"
        }
        confirmTone={(cutImpact?.required_edges.length ?? 0) > 0 ? "amber" : "rose"}
        busy={busy || impactLoading || Boolean(impactError)}
        onCancel={() => setPendingEdges(null)}
        onConfirm={async () => {
          const edges = pendingEdges;
          setPendingEdges(null);
          if (edges) await onApplyRevocation(edges);
        }}
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            {(pendingEdges ?? []).map(([u, v]) => (
              <div
                key={`${u}->${v}`}
                className="rounded-lg border border-[#EF4444]/60 bg-[#2C1116] px-3 py-2 font-mono text-[12px] text-[#FCA5A5]"
              >
                {u} → {v}
              </div>
            ))}
          </div>
          <CutImpactList
            impact={cutImpact}
            loading={impactLoading}
            error={impactError}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
