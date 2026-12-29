import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, FileText, Printer } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { studioApi } from "../lib/studioApi";
import type { ConnectionState } from "../types/api";
import type {
  OrganisationSummary,
  SimulationAuditEvent,
  SimulationComparison,
  StudioAnalysis,
} from "../types/studio";
import { StatusBadge } from "./StatusBadge";

export function SecurityReportsView({ connectionState }: { connectionState: ConnectionState }) {
  const connected = connectionState === "connected";
  const [orgs, setOrgs] = useState<OrganisationSummary[]>([]);
  const [orgId, setOrgId] = useState("org_nexora");
  const [analysis, setAnalysis] = useState<StudioAnalysis | null>(null);
  const [comparisons, setComparisons] = useState<SimulationComparison[]>([]);
  const [auditEvents, setAuditEvents] = useState<SimulationAuditEvent[]>([]);
  const [expandedCmpId, setExpandedCmpId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const chartData = useMemo(() => {
    const valid = comparisons.filter((c) => c.validity === "VALID").length;
    const blocked = comparisons.filter((c) => c.protected_outcome !== "ALLOW").length;
    return [
      { label: "Comparisons", count: comparisons.length, fill: "#2F81F7" },
      { label: "Valid", count: valid, fill: "#3FB950" },
      { label: "Protected Blocked", count: blocked, fill: "#58A6FF" },
      { label: "Audit Events", count: auditEvents.length, fill: "#D29922" },
    ];
  }, [comparisons, auditEvents]);

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    setLoadError(null);
    void (async () => {
      try {
        const list = await studioApi.listOrgs();
        if (cancelled) return;
        setOrgs(list);
        const chosen = list.some((o) => o.organisation_id === orgId)
          ? orgId
          : list[0]?.organisation_id ?? "";
        if (!chosen) return;
        if (chosen !== orgId) setOrgId(chosen);
        const detail = await studioApi.getOrg(chosen);
        const [cmpList, audList] = await Promise.all([
          studioApi.listComparisons(chosen),
          studioApi.listSimAudit({ organisation_id: chosen }),
        ]);
        if (cancelled) return;
        setComparisons(cmpList);
        setAuditEvents(audList);
        if (detail.active_version_id) {
          const nextAnalysis = await studioApi.analyzeVersion(chosen, detail.active_version_id);
          if (!cancelled) setAnalysis(nextAnalysis);
        } else {
          setAnalysis(null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load report data.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, orgId]);

  const exportJson = () => {
    const payload = {
      generated_at: new Date().toISOString(),
      synthetic_only: true,
      organisation_id: orgId,
      analysis,
      comparisons,
      simulation_audit_events: auditEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aegisgraph_report_${orgId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportMarkdown = () => {
    const lines = [
      `# AegisGraph Security Report — ${orgId}`,
      "",
      `- Generated: ${new Date().toISOString()}`,
      `- Graph Hash: ${analysis?.canonical_graph_hash ?? "N/A"}`,
      `- Nodes: ${analysis?.node_count ?? 0} | Edges: ${analysis?.edge_count ?? 0}`,
      `- Critical Secrets: ${analysis?.critical_resource_count ?? 0} (${analysis?.reachable_critical_count ?? 0} reachable)`,
      `- Recommended Cut Edges: ${analysis?.min_cut_edges.length ?? 0}`,
      `- Locked Paths: ${analysis?.unfixable_paths.length ?? 0}`,
      `- Reproducible Comparisons: ${comparisons.length}`,
      `- Simulation Audit Events: ${auditEvents.length}`,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aegisgraph_report_${orgId}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!connected) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-[#8B949E]">
        Reports require a live connection to the backend.
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[#E6EDF3] sm:text-[28px]">
            Reports
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            Export synthetic organisation analysis, suggested connection removals, before-and-after comparisons, and audit records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Report organisation"
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            className="rounded-md border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            {orgs.map((o) => (
              <option key={o.organisation_id} value={o.organisation_id}>
                {o.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={exportMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export MD
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1F6FEB] px-3.5 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-[#388BFD]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-md border border-[#F85149]/50 bg-[#DA3633]/15 px-4 py-3 text-[13px] text-[#FFA198]"
        >
          {loadError}
        </div>
      )}

      {analysis && (
        <section className="grid grid-cols-2 gap-4 rounded-md border border-[#30363D] bg-[#161B22] p-5 md:grid-cols-4">
          <div>
            <div className="text-[11px] text-[#8B949E]">Canonical hash</div>
            <div className="mt-1 font-mono text-[13px] text-[#58A6FF]">
              {analysis.canonical_graph_hash.slice(0, 12)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#8B949E]">Graph size</div>
            <div className="mt-1 font-mono text-[13px] text-[#E6EDF3]">
              {analysis.node_count} nodes · {analysis.edge_count} edges
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#8B949E]">Critical reachable</div>
            <div className="mt-1 font-mono text-[13px] text-[#FFA198]">
              {analysis.reachable_critical_count} / {analysis.critical_resource_count}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#8B949E]">Comparisons / Audit</div>
            <div className="mt-1 font-mono text-[13px] text-[#7EE787]">
              {comparisons.length} / {auditEvents.length}
            </div>
          </div>
        </section>
      )}

      {/* Report Summary Chart */}
      <section className="rounded-md border border-[#30363D] bg-[#161B22] p-5">
        <h2 className="mb-3 text-[14px] font-semibold text-[#E6EDF3]">
          Report outcome summary
        </h2>
        <div className="h-[180px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
              <XAxis
                dataKey="label"
                tick={{ fill: "#8B949E", fontSize: 11 }}
                axisLine={{ stroke: "#30363D" }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: "#8B949E", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "rgba(255,255,255,0.04)" }}
                contentStyle={{
                  backgroundColor: "#161B22",
                  borderColor: "#30363D",
                  borderRadius: "6px",
                  color: "#E6EDF3",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                {chartData.map((entry) => (
                  <Cell key={entry.label} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Expandable Comparison Report Rows */}
      <section className="rounded-md border border-[#30363D] bg-[#161B22] p-5">
        <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
          Simulation comparisons ({comparisons.length})
        </h2>
        {comparisons.length === 0 ? (
          <p className="mt-2 text-[12px] text-[#8B949E]">
            No comparisons executed yet for this organisation. Run a comparison in 2. Simulate.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {comparisons.map((c) => {
              const isOpen = expandedCmpId === c.comparison_id;
              return (
                <div
                  key={c.comparison_id}
                  className="rounded-md border border-[#30363D] bg-[#0D1117] transition-colors hover:border-[#484F58]"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedCmpId(isOpen ? null : c.comparison_id)}
                    className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
                  >
                    <div className="flex items-center gap-2.5 font-mono text-[12px]">
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 text-[#58A6FF]" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-[#8B949E]" aria-hidden="true" />
                      )}
                      <span className="font-medium text-[#E6EDF3]">{c.comparison_id}</span>
                      <StatusBadge tone={c.validity === "VALID" ? "emerald" : "rose"}>
                        {c.validity}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <span className="text-[#E3B341]">{c.baseline_outcome}</span>
                      <span className="text-[#6E7681]">→</span>
                      <span className="text-[#7EE787]">
                        {c.protected_outcome} ({c.protected_policy_rule})
                      </span>
                    </div>
                  </button>
                  <div className="aegis-expand" data-open={isOpen}>
                    <div>
                      <div className="grid grid-cols-1 gap-3 border-t border-[#30363D] px-4 py-3 font-mono text-[11px] sm:grid-cols-3">
                        <div className="break-all">
                          <span className="text-[#8B949E]">Graph Hash: </span>
                          <span className="text-[#E6EDF3]">{c.graph_hash}</span>
                        </div>
                        <div>
                          <span className="text-[#8B949E]">Baseline: </span>
                          <span className="text-[#E3B341]">{c.baseline_outcome}</span>
                        </div>
                        <div>
                          <span className="text-[#8B949E]">Protected Rule: </span>
                          <span className="text-[#7EE787]">{c.protected_policy_rule}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
