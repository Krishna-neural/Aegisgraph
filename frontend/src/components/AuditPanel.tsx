import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  FlaskConical,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  X,
} from "lucide-react";
import { formatDateTime, formatLatency, formatUtcTime } from "../lib/format";
import { getRuleMeta } from "../lib/rules";
import { studioApi } from "../lib/studioApi";
import type { AuditEntry, ConnectionState, NavTab } from "../types/api";
import type { SimulationAuditEvent } from "../types/studio";
import { StatusBadge } from "./StatusBadge";

type DecisionFilter = "all" | "allowed" | "blocked";
type GuardFilter = "all" | "on" | "off";
type TimeFilter = "all" | "5m" | "1h" | "today";

interface AuditPanelProps {
  connectionState: ConnectionState;
  entries: AuditEntry[];
  selectedEntry: AuditEntry | null;
  onSelectEntry: (entry: AuditEntry | null) => void;
  onNavigate: (tab: NavTab) => void;
}

export function AuditPanel({
  connectionState,
  entries,
  selectedEntry,
  onSelectEntry,
  onNavigate,
}: AuditPanelProps) {
  const [decision, setDecision] = useState<DecisionFilter>("all");
  const [guardFilter, setGuardFilter] = useState<GuardFilter>("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [toolFilter, setToolFilter] = useState("all");
  const [ruleFilter, setRuleFilter] = useState("all");
  const [graphFilter, setGraphFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [payloadOpen, setPayloadOpen] = useState<boolean>(true);
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"runtime" | "simulation">("runtime");
  const [simEvents, setSimEvents] = useState<SimulationAuditEvent[]>([]);

  useEffect(() => {
    if (viewMode !== "simulation" || connectionState !== "connected") return;
    void studioApi.listSimAudit().then(setSimEvents).catch(() => setSimEvents([]));
  }, [viewMode, connectionState]);

  const graphKey = (entry: AuditEntry) =>
    entry.graph_hash
      ? `${entry.graph_label}::${entry.graph_hash}`
      : entry.graph_label || "legacy/unknown";

  const graphDisplay = (entry: AuditEntry) =>
    entry.graph_hash
      ? `${entry.graph_label} (${entry.graph_hash.slice(0, 8)})`
      : entry.graph_label || "legacy/unknown";

  const facets = useMemo(
    () => ({
      agents: [...new Set(entries.map((e) => e.agent))].sort(),
      tools: [...new Set(entries.map((e) => e.tool))].sort(),
      rules: [...new Set(entries.map((e) => e.rule))].sort(),
      graphs: [
        ...new Map(
          entries.map((e) => [graphKey(e), graphDisplay(e)]),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1])),
      sources: [...new Set(entries.map((e) => e.event_source || "legacy/unknown"))].sort(),
    }),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = Date.now();
    const todayPrefix = new Date().toISOString().slice(0, 10);

    return entries.filter((entry) => {
      if (decision === "allowed" && !entry.allowed) return false;
      if (decision === "blocked" && entry.allowed) return false;
      if (guardFilter === "on" && !entry.guard_on) return false;
      if (guardFilter === "off" && entry.guard_on) return false;
      if (agentFilter !== "all" && entry.agent !== agentFilter) return false;
      if (toolFilter !== "all" && entry.tool !== toolFilter) return false;
      if (ruleFilter !== "all" && entry.rule !== ruleFilter) return false;
      if (graphFilter !== "all" && graphKey(entry) !== graphFilter) return false;
      if (
        sourceFilter !== "all" &&
        (entry.event_source || "legacy/unknown") !== sourceFilter
      ) {
        return false;
      }

      if (timeFilter !== "all") {
        const ts = Date.parse(entry.time);
        if (timeFilter === "5m" && (Number.isNaN(ts) || now - ts > 5 * 60_000)) {
          return false;
        }
        if (timeFilter === "1h" && (Number.isNaN(ts) || now - ts > 60 * 60_000)) {
          return false;
        }
        if (timeFilter === "today" && !entry.time.startsWith(todayPrefix)) {
          return false;
        }
      }

      if (!q) return true;
      return (
        String(entry.id).includes(q) ||
        entry.tool.toLowerCase().includes(q) ||
        entry.rule.toLowerCase().includes(q) ||
        entry.agent.toLowerCase().includes(q) ||
        entry.session_id.toLowerCase().includes(q) ||
        (entry.resource ?? "").toLowerCase().includes(q) ||
        (entry.destination ?? "").toLowerCase().includes(q) ||
        (entry.graph_label ?? "").toLowerCase().includes(q) ||
        (entry.graph_hash ?? "").toLowerCase().includes(q) ||
        (entry.event_source ?? "").toLowerCase().includes(q) ||
        entry.masked_payload.toLowerCase().includes(q)
      );
    });
  }, [
    entries,
    decision,
    guardFilter,
    agentFilter,
    toolFilter,
    ruleFilter,
    graphFilter,
    sourceFilter,
    timeFilter,
    query,
  ]);

  function exportAuditJson() {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aegisgraph_audit.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportAuditCsv() {
    const header = ["id", "time", "agent", "tool", "rule", "allowed", "guard_on", "latency_ms"];
    const rows = filtered.map((e) =>
      [e.id, e.time, e.agent, e.tool, e.rule, e.allowed, e.guard_on, e.latency_ms]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "aegisgraph_audit.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function clearFilters() {
    setDecision("all");
    setGuardFilter("all");
    setAgentFilter("all");
    setToolFilter("all");
    setRuleFilter("all");
    setGraphFilter("all");
    setSourceFilter("all");
    setTimeFilter("all");
    setQuery("");
  }

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-hidden p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-[38px]">
              Audit &amp; evidence
            </h1>
            <p className="mt-1 text-[13px] text-[#8B949E]">
              Every SQLite field from <span className="font-mono text-[#E6EDF3]">GET /audit</span> and reproducible simulation evidence from <span className="font-mono text-[#E6EDF3]">GET /studio/audit</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "runtime" && (
              <>
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={exportAuditCsv}
                  className="inline-flex items-center gap-1 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] disabled:opacity-45"
                >
                  <Download className="h-3 w-3 text-[#58A6FF]" aria-hidden="true" />
                  CSV
                </button>
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={exportAuditJson}
                  className="inline-flex items-center gap-1 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] disabled:opacity-45"
                >
                  <Download className="h-3 w-3 text-[#58A6FF]" aria-hidden="true" />
                  JSON
                </button>
              </>
            )}
            <div className="flex rounded-md border border-[#30363D] bg-[#161B22] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewMode("runtime")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  viewMode === "runtime" ? "bg-[#1F6FEB] text-white" : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Runtime audit ({entries.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("simulation")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  viewMode === "simulation" ? "bg-[#1F6FEB] text-white" : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Simulation evidence
              </button>
            </div>
            {viewMode === "runtime" && (
              <span className="font-mono text-[12px] text-[#8B949E]">
                Showing {filtered.length} of {entries.length}
              </span>
            )}
          </div>
        </div>

        {viewMode === "simulation" ? (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-[#30363D] bg-[#161B22]">
            <div className="min-h-0 flex-1 overflow-auto">
              {simEvents.length === 0 ? (
                <div className="flex h-full items-center justify-center p-10 text-[13px] text-[#8B949E]">
                  No simulation or fix evidence recorded yet. Run Baseline, Protected, or Compare in 2. Simulate.
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 border-b border-[#30363D] bg-[#21262D] text-[#8B949E]">
                    <tr>
                      <th className="px-3.5 py-3">Run ID</th>
                      <th className="px-3.5 py-3">Mode</th>
                      <th className="px-3.5 py-3">Org / Version</th>
                      <th className="px-3.5 py-3">Hash</th>
                      <th className="px-3.5 py-3">Scenario</th>
                      <th className="px-3.5 py-3">Agent / Resource</th>
                      <th className="px-3.5 py-3">Rule</th>
                      <th className="px-3.5 py-3">Status</th>
                      <th className="px-3.5 py-3">Mock Hash Δ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#30363D] font-mono">
                    {simEvents.map((ev) => (
                      <tr key={ev.id} className="hover:bg-[#21262D]">
                        <td className="px-3.5 py-2.5 text-[#E6EDF3]">{ev.run_id}</td>
                        <td className="px-3.5 py-2.5">
                          <StatusBadge
                            tone={
                              ev.mode === "BASELINE"
                                ? "amber"
                                : ev.mode === "PROTECTED"
                                  ? "emerald"
                                  : "gold"
                            }
                          >
                            {ev.mode}
                          </StatusBadge>
                        </td>
                        <td className="px-3.5 py-2.5 text-[#C9D1D9]">
                          {ev.organisation_id} · {ev.graph_version_id}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#8B949E]">
                          {ev.graph_hash.slice(0, 8)}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#8B949E]">
                          {ev.scenario_id} v{ev.scenario_version}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#C9D1D9]">
                          {ev.agent} / {ev.resource ?? "—"}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#58A6FF]">{ev.policy_rule}</td>
                        <td className="px-3.5 py-2.5 text-[#E6EDF3]">{ev.execution_status}</td>
                        <td className="px-3.5 py-2.5 text-[#8B949E]">
                          {ev.initial_mock_state_hash && ev.final_mock_state_hash
                            ? ev.initial_mock_state_hash === ev.final_mock_state_hash
                              ? "Unchanged"
                              : "Changed"
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        ) : (
        <>

        {/* Multi-Facet Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#30363D] bg-[#161B22] p-3">
          <label className="relative flex min-w-[200px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#8B949E]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search id, tool, rule, session, payload…"
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] py-2 pl-9 pr-3 text-[12px] text-[#E6EDF3] placeholder-[#8B949E]/65 focus:border-[#2F81F7] focus:outline-none"
            />
          </label>

          <select
            aria-label="Filter by decision"
            value={decision}
            onChange={(e) => setDecision(e.target.value as DecisionFilter)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Decision: All</option>
            <option value="allowed">Allowed</option>
            <option value="blocked">Blocked</option>
          </select>

          <select
            aria-label="Filter by agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Agent: All</option>
            {facets.agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by tool"
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Tool: All</option>
            {facets.tools.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by rule"
            value={ruleFilter}
            onChange={(e) => setRuleFilter(e.target.value)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Rule: All</option>
            {facets.rules.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Guard state"
            value={guardFilter}
            onChange={(e) => setGuardFilter(e.target.value as GuardFilter)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Guard: All</option>
            <option value="on">Guard ON</option>
            <option value="off">Guard OFF</option>
          </select>

          <select
            aria-label="Filter by graph"
            value={graphFilter}
            onChange={(e) => setGraphFilter(e.target.value)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Graph: All</option>
            {facets.graphs.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by event source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Source: All</option>
            {facets.sources.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by time window"
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as TimeFilter)}
            className="rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
          >
            <option value="all">Time: All</option>
            <option value="5m">Last 5 min</option>
            <option value="1h">Last 1 hour</option>
            <option value="today">Today (UTC)</option>
          </select>

          <button
            type="button"
            onClick={clearFilters}
            className="rounded-lg bg-[#1F6FEB] px-3 py-2 text-[12px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
          >
            Clear filters
          </button>
        </div>

        {/* Calm Hairline Audit Table */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-[#30363D] bg-[#161B22]">
          {connectionState !== "connected" ? (
            <div className="flex flex-1 items-center justify-center p-10 text-[13px] text-[#8B949E]">
                  {connectionState === "connecting"
                ? "Loading audit logs…"
                : "Audit logs require a live connection to the backend."}
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-md border border-[#30363D] bg-[#21262D] text-[#8B949E]">
                <ScrollText className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[16px] font-semibold text-[#E6EDF3]">
                  No audit entries yet
                </div>
                <p className="mt-1 max-w-sm text-[13px] text-[#8B949E]">
                  Run a scripted scenario in 2. Simulate to generate proxied tool calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("simulator")}
                className="inline-flex items-center gap-2 rounded-md bg-[#1F6FEB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#388BFD]"
              >
                <FlaskConical className="h-4 w-4" />
                Open 2. Simulate
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center">
              <p className="text-[16px] font-semibold text-[#E6EDF3]">
                No matching audit events
              </p>
              <p className="text-[13px] text-[#8B949E]">
                Clear or adjust the filters above.
              </p>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-[#30363D] bg-[#21262D] text-[12px] font-medium text-[#8B949E]">
                  <tr>
                    <th scope="col" className="px-3.5 py-3">ID</th>
                    <th scope="col" className="px-3.5 py-3">Time</th>
                    <th scope="col" className="px-3.5 py-3">Agent</th>
                    <th scope="col" className="px-3.5 py-3">Session</th>
                    <th scope="col" className="px-3.5 py-3">Tool</th>
                    <th scope="col" className="px-3.5 py-3">Resource</th>
                    <th scope="col" className="px-3.5 py-3">Destination</th>
                    <th scope="col" className="px-3.5 py-3">Rule</th>
                    <th scope="col" className="px-3.5 py-3">Decision</th>
                    <th scope="col" className="px-3.5 py-3">Guard</th>
                    <th scope="col" className="px-3.5 py-3">Graph</th>
                    <th scope="col" className="px-3.5 py-3">Source</th>
                    <th scope="col" className="px-3.5 py-3 text-right">Latency</th>
                    <th scope="col" className="px-3.5 py-3">Masked Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#30363D]">
                  {filtered.map((entry) => {
                    const selected = selectedEntry?.id === entry.id;
                    return (
                      <tr
                        key={entry.id}
                        tabIndex={0}
                        onClick={() => onSelectEntry(entry)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectEntry(entry);
                          }
                        }}
                        className={`cursor-pointer transition-colors duration-150 focus-visible:bg-[#21262D] focus-visible:outline-none ${
                          selected ? "bg-[#21262D]" : "hover:bg-[#21262D]"
                        }`}
                      >
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#8B949E] tabular-nums">
                          {entry.id}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#8B949E] tabular-nums">
                          {formatUtcTime(entry.time)}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#E6EDF3]">
                          {entry.agent}
                        </td>
                        <td
                          className="max-w-[110px] truncate px-3.5 py-3 font-mono text-[#8B949E]"
                          title={entry.session_id}
                        >
                          {entry.session_id}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#E6EDF3]">
                          {entry.tool}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#8B949E]">
                          {entry.resource ?? "—"}
                        </td>
                        <td className="max-w-[150px] truncate px-3.5 py-3 font-mono text-[#8B949E]">
                          {entry.destination ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <span
                            className={`rounded border border-[#30363D] bg-[#21262D] px-2 py-0.5 font-mono text-[11px] font-medium ${
                              entry.allowed ? "text-[#8B949E]" : "text-[#58A6FF]"
                            }`}
                          >
                            {entry.rule}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <StatusBadge tone={entry.allowed ? "emerald" : "rose"}>
                            {entry.allowed ? (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldOff className="h-3.5 w-3.5" />
                            )}
                            {entry.allowed ? "Allowed" : "Blocked"}
                          </StatusBadge>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <StatusBadge tone={entry.guard_on ? "emerald" : "amber"}>
                            {entry.guard_on ? (
                              <ShieldCheck className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldAlert className="h-3.5 w-3.5" />
                            )}
                            {entry.guard_on ? "ON" : "OFF"}
                          </StatusBadge>
                        </td>
                        <td
                          className="max-w-[190px] truncate px-3.5 py-3 font-mono text-[11px] text-[#C9D1D9]"
                          title={
                            entry.graph_hash
                              ? `${entry.graph_label} (${entry.graph_hash})`
                              : entry.graph_label
                          }
                        >
                          {graphDisplay(entry)}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <span
                            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${
                              entry.event_source === "drill"
                                ? "border-[#2F81F7]/40 bg-[#1F6FEB]/12 text-[#58A6FF]"
                                : "border-[#30363D] bg-[#21262D] text-[#8B949E]"
                            }`}
                          >
                            {entry.event_source || "legacy/unknown"}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-[#8B949E] tabular-nums">
                          {formatLatency(entry.latency_ms)}
                        </td>
                        <td className="max-w-[180px] truncate px-3.5 py-3 font-mono text-[#8B949E]">
                          {entry.masked_payload || "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        </>
        )}
      </div>

      {/* Right Event Detail Drawer (Stitch audit/code.html) */}
      {selectedEntry && (
        <aside
          aria-labelledby="audit-drawer-title"
          className="flex h-full w-[380px] shrink-0 flex-col border-l border-[#30363D] bg-[#161B22]"
        >
          <header className="flex items-start justify-between gap-3 border-b border-[#30363D] px-5 py-4">
            <div>
              <p className="text-[12px] font-medium text-[#8B949E]">Event details</p>
              <h2
                id="audit-drawer-title"
                className="mt-0.5 font-mono text-[14px] font-medium text-[#58A6FF]"
              >
                evt_{selectedEntry.id}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={selectedEntry.allowed ? "emerald" : "rose"}>
                  {selectedEntry.allowed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldOff className="h-3.5 w-3.5" />
                  )}
                  {selectedEntry.allowed ? "Allowed" : "Blocked"}
                </StatusBadge>
                <StatusBadge tone={selectedEntry.guard_on ? "emerald" : "amber"}>
                  {selectedEntry.guard_on ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  Guard {selectedEntry.guard_on ? "ON" : "OFF"}
                </StatusBadge>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectEntry(null)}
              aria-label="Close detail drawer"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#30363D] bg-[#21262D] text-[#8B949E] transition-colors hover:bg-[#21262D] hover:text-[#E6EDF3]"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            <div>
              <span className="text-[12px] font-medium text-[#8B949E]">Plain explanation</span>
              <div className="mt-1.5 rounded-lg border border-[#30363D] bg-[#21262D] p-3.5">
                <div className="font-mono text-[12px] font-medium text-[#58A6FF]">
                  {selectedEntry.rule}
                </div>
                <p className="mt-1 text-[13px] leading-5 text-[#E6EDF3]">
                  {getRuleMeta(selectedEntry.rule).description}
                </p>
                <p className="mt-2 text-[11px] text-[#8B949E]">
                  Graph <span className="font-mono">path</span>: Not available on{" "}
                  <span className="font-mono">GET /audit</span>.
                </p>
              </div>
            </div>

            <dl className="divide-y divide-[#30363D] rounded-lg border border-[#30363D] bg-[#21262D] text-[12px]">
              {[
                ["id", String(selectedEntry.id)],
                ["time", formatDateTime(selectedEntry.time)],
                ["agent", selectedEntry.agent],
                ["session_id", selectedEntry.session_id],
                ["tool", selectedEntry.tool],
                ["resource", selectedEntry.resource ?? "null"],
                ["destination", selectedEntry.destination ?? "null"],
                ["allowed", String(selectedEntry.allowed)],
                ["guard_on", String(selectedEntry.guard_on)],
                ["graph_label", selectedEntry.graph_label || "legacy/unknown"],
                ["graph_hash", selectedEntry.graph_hash ?? "null"],
                ["event_source", selectedEntry.event_source || "legacy/unknown"],
                ["latency_ms", formatLatency(selectedEntry.latency_ms)],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5 px-3.5 py-2.5">
                  <dt className="font-mono text-[11px] text-[#8B949E]">{label}</dt>
                  <dd className="break-all font-mono text-[12px] text-[#E6EDF3]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <div>
              <button
                type="button"
                aria-expanded={payloadOpen}
                onClick={() => setPayloadOpen((prev) => !prev)}
                className="mb-1.5 flex w-full items-center justify-between text-[12px] font-medium text-[#8B949E] hover:text-[#E6EDF3]"
              >
                <span>masked_payload</span>
                <span className="font-mono text-[10px] text-[#58A6FF]">
                  {payloadOpen ? "Hide" : "Show"}
                </span>
              </button>
              <div className="aegis-expand" data-open={payloadOpen}>
                <div>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-[#30363D] bg-[#0D1117] p-3.5 font-mono text-[12px] text-[#E6EDF3]">
                    {selectedEntry.masked_payload || '"" (empty)'}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
