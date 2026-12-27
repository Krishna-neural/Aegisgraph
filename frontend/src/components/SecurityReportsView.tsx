import { useEffect, useState } from "react";
import { Download, FileText, Printer } from "lucide-react";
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

  useEffect(() => {
    if (!connected) return;
    void (async () => {
      const list = await studioApi.listOrgs();
      setOrgs(list);
      const chosen = list.some((o) => o.organisation_id === orgId)
        ? orgId
        : list[0]?.organisation_id ?? "";
      if (!chosen) return;
      setOrgId(chosen);
      const detail = await studioApi.getOrg(chosen);
      const [cmpList, audList] = await Promise.all([
        studioApi.listComparisons(chosen),
        studioApi.listSimAudit({ organisation_id: chosen }),
      ]);
      setComparisons(cmpList);
      setAuditEvents(audList);
      if (detail.active_version_id) {
        setAnalysis(await studioApi.analyzeVersion(chosen, detail.active_version_id));
      } else {
        setAnalysis(null);
      }
    })();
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
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-[#9E9EA9]">
        {connectionState === "unauthorized"
          ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
          : "Backend disconnected. Start Uvicorn to generate reports."}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px]">
            Reports
          </h1>
          <p className="mt-1 text-[13px] text-[#9E9EA9]">
            Export synthetic organisation analysis, suggested connection removals, before-and-after comparisons, and audit records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Report organisation"
            value={orgId}
            onChange={(e) => setOrgId(e.target.value)}
            className="rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[12px] text-[#FAFAFA]"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[12px] text-[#E4E4E7] hover:bg-[#1E1E24]"
          >
            <Download className="h-3.5 w-3.5" />
            Export MD
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2B96F] px-3.5 py-2 text-[12px] font-semibold text-[#140F05] hover:opacity-90"
          >
            <FileText className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[12px] text-[#E4E4E7] hover:bg-[#1E1E24]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
        </div>
      </div>

      {analysis && (
        <section className="grid grid-cols-2 gap-3 rounded-xl border border-[#25252B] bg-[#101013] p-5 md:grid-cols-4">
          <div>
            <div className="text-[11px] text-[#9E9EA9]">Canonical hash</div>
            <div className="mt-1 font-mono text-[13px] text-[#E2B96F]">
              {analysis.canonical_graph_hash.slice(0, 12)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#9E9EA9]">Graph size</div>
            <div className="mt-1 font-mono text-[13px] text-[#FAFAFA]">
              {analysis.node_count} nodes · {analysis.edge_count} edges
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#9E9EA9]">Critical reachable</div>
            <div className="mt-1 font-mono text-[13px] text-[#FCA5A5]">
              {analysis.reachable_critical_count} / {analysis.critical_resource_count}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#9E9EA9]">Comparisons / Audit</div>
            <div className="mt-1 font-mono text-[13px] text-[#86EFAC]">
              {comparisons.length} / {auditEvents.length}
            </div>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-[#25252B] bg-[#101013] p-5">
        <h2 className="text-[15px] font-semibold text-[#FAFAFA]">
          Simulation comparisons ({comparisons.length})
        </h2>
        {comparisons.length === 0 ? (
          <p className="mt-2 text-[12px] text-[#9E9EA9]">
            No comparisons executed yet for this organisation. Run a comparison in Test Lab.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left font-mono text-[11px]">
              <thead className="border-b border-[#25252B] text-[#9E9EA9]">
                <tr>
                  <th className="py-2 pr-3">Comparison</th>
                  <th className="py-2 pr-3">Validity</th>
                  <th className="py-2 pr-3">Graph</th>
                  <th className="py-2 pr-3">Baseline</th>
                  <th className="py-2">Protected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#25252B]">
                {comparisons.map((c) => (
                  <tr key={c.comparison_id}>
                    <td className="py-2 pr-3 text-[#FAFAFA]">{c.comparison_id}</td>
                    <td className="py-2 pr-3">
                      <StatusBadge tone={c.validity === "VALID" ? "emerald" : "rose"}>
                        {c.validity}
                      </StatusBadge>
                    </td>
                    <td className="py-2 pr-3 text-[#9E9EA9]">{c.graph_hash.slice(0, 8)}</td>
                    <td className="py-2 pr-3 text-[#FCD34D]">{c.baseline_outcome}</td>
                    <td className="py-2 text-[#86EFAC]">
                      {c.protected_outcome} ({c.protected_policy_rule})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
