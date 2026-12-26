import { useMemo, useState } from "react";
import {
  CheckCircle2,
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
import type { AuditEntry, ConnectionState, NavTab } from "../types/api";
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
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [query, setQuery] = useState("");

  const facets = useMemo(
    () => ({
      agents: [...new Set(entries.map((e) => e.agent))].sort(),
      tools: [...new Set(entries.map((e) => e.tool))].sort(),
      rules: [...new Set(entries.map((e) => e.rule))].sort(),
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
        entry.masked_payload.toLowerCase().includes(q)
      );
    });
  }, [entries, decision, guardFilter, agentFilter, toolFilter, ruleFilter, timeFilter, query]);

  function clearFilters() {
    setDecision("all");
    setGuardFilter("all");
    setAgentFilter("all");
    setToolFilter("all");
    setRuleFilter("all");
    setTimeFilter("all");
    setQuery("");
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-hidden p-4 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="aegis-heading-font text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9] sm:text-[28px]">
              Audit Logs
            </h1>
            <p className="mt-1 text-[13px] text-[#94A3B8]">
              Live SQLite event stream from <span className="font-mono text-[#E2E8F0]">GET /audit</span>.
              Select any row to inspect masked payloads and rule explanations.
            </p>
          </div>
          <span className="rounded-full border border-[#334155]/70 bg-[#0F172A] px-3 py-1 font-mono text-[11px] text-[#94A3B8]">
            {filtered.length} / {entries.length} events
          </span>
        </div>

        {/* Filter Bar */}
        <div className="aegis-panel flex flex-wrap items-center gap-2 rounded-2xl p-3">
          <label className="relative flex min-w-[200px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search id, tool, rule, session, payload…"
              className="w-full rounded-xl border border-[#1E293B] bg-[#0B1120] py-2 pl-9 pr-3 text-[12px] text-[#F1F5F9] placeholder-[#64748B] focus:border-[#22D3EE] focus:outline-none"
            />
          </label>

          {[
            {
              label: "Filter by decision",
              value: decision,
              onChange: (v: string) => setDecision(v as DecisionFilter),
              options: [
                ["all", "Decision: All"],
                ["allowed", "Allowed"],
                ["blocked", "Blocked"],
              ],
            },
            {
              label: "Filter by agent",
              value: agentFilter,
              onChange: setAgentFilter,
              options: [["all", "Agent: All"], ...facets.agents.map((a) => [a, a])],
            },
            {
              label: "Filter by tool",
              value: toolFilter,
              onChange: setToolFilter,
              options: [["all", "Tool: All"], ...facets.tools.map((t) => [t, t])],
            },
            {
              label: "Filter by rule",
              value: ruleFilter,
              onChange: setRuleFilter,
              options: [["all", "Rule: All"], ...facets.rules.map((r) => [r, r])],
            },
            {
              label: "Filter by Guard state",
              value: guardFilter,
              onChange: (v: string) => setGuardFilter(v as GuardFilter),
              options: [
                ["all", "Guard: All"],
                ["on", "Guard ON"],
                ["off", "Guard OFF"],
              ],
            },
            {
              label: "Filter by time window",
              value: timeFilter,
              onChange: (v: string) => setTimeFilter(v as TimeFilter),
              options: [
                ["all", "Time: All"],
                ["5m", "Last 5 min"],
                ["1h", "Last 1 hour"],
                ["today", "Today (UTC)"],
              ],
            },
          ].map((ctrl) => (
            <select
              key={ctrl.label}
              aria-label={ctrl.label}
              value={ctrl.value}
              onChange={(e) => ctrl.onChange(e.target.value)}
              className="rounded-xl border border-[#1E293B] bg-[#0B1120] px-3 py-2 text-[12px] font-medium text-[#E2E8F0] focus:border-[#22D3EE] focus:outline-none"
            >
              {ctrl.options.map(([val, text]) => (
                <option key={val} value={val}>
                  {text}
                </option>
              ))}
            </select>
          ))}

          <button
            type="button"
            onClick={clearFilters}
            className="rounded-xl bg-[#22D3EE] px-3 py-2 text-[12px] font-semibold text-[#050914] transition-colors hover:bg-[#67E8F9]"
          >
            Clear
          </button>
        </div>

        {/* Data Table */}
        <section className="aegis-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
          {connectionState !== "connected" ? (
            <div className="flex flex-1 items-center justify-center p-10 text-[13px] text-[#94A3B8]">
              {connectionState === "connecting"
                ? "Loading audit logs…"
                : "Backend disconnected. Audit logs are not available."}
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#1E293B] bg-[#0F172A] text-[#64748B]">
                <ScrollText className="h-5 w-5" />
              </div>
              <div>
                <div className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                  No audit entries yet
                </div>
                <p className="mt-1 max-w-sm text-[13px] text-[#94A3B8]">
                  Run a demo in Attack Simulator to generate proxied tool calls.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("simulator")}
                className="inline-flex items-center gap-2 rounded-xl bg-[#22D3EE] px-4 py-2 text-[13px] font-semibold text-[#050914] hover:bg-[#67E8F9]"
              >
                <FlaskConical className="h-4 w-4" />
                Open Attack Simulator
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center">
              <p className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                No matching audit events
              </p>
              <p className="text-[13px] text-[#94A3B8]">Clear or adjust the filters above.</p>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-[#1E293B] bg-[#0B1120] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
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
                    <th scope="col" className="px-3.5 py-3 text-right">Latency</th>
                    <th scope="col" className="px-3.5 py-3">Masked Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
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
                        className={`cursor-pointer transition-colors duration-150 ${
                          selected ? "bg-[#083344]/45" : "hover:bg-[#172033]/55"
                        }`}
                      >
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#64748B] tabular-nums">
                          {entry.id}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#94A3B8] tabular-nums">
                          {formatUtcTime(entry.time)}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#F1F5F9]">
                          {entry.agent}
                        </td>
                        <td
                          className="max-w-[110px] truncate px-3.5 py-3 font-mono text-[#64748B]"
                          title={entry.session_id}
                        >
                          {entry.session_id}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#A5F3FC]">
                          {entry.tool}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 font-mono text-[#94A3B8]">
                          {entry.resource ?? "—"}
                        </td>
                        <td className="max-w-[150px] truncate px-3.5 py-3 font-mono text-[#94A3B8]">
                          {entry.destination ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <span
                            className={`rounded-md border border-[#334155]/70 bg-[#0F172A] px-2 py-0.5 font-mono text-[11px] font-medium ${
                              entry.allowed ? "text-[#94A3B8]" : "text-[#FCA5A5]"
                            }`}
                          >
                            {entry.rule}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <StatusBadge tone={entry.allowed ? "emerald" : "rose"}>
                            {entry.allowed ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <ShieldOff className="h-3 w-3" />
                            )}
                            {entry.allowed ? "Allowed" : "Blocked"}
                          </StatusBadge>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3">
                          <StatusBadge tone={entry.guard_on ? "emerald" : "amber"}>
                            {entry.guard_on ? (
                              <ShieldCheck className="h-3 w-3" />
                            ) : (
                              <ShieldAlert className="h-3 w-3" />
                            )}
                            {entry.guard_on ? "ON" : "OFF"}
                          </StatusBadge>
                        </td>
                        <td className="whitespace-nowrap px-3.5 py-3 text-right font-mono text-[#94A3B8] tabular-nums">
                          {formatLatency(entry.latency_ms)}
                        </td>
                        <td className="max-w-[180px] truncate px-3.5 py-3 font-mono text-[#64748B]">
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
      </div>

      {/* Event Detail Drawer */}
      {selectedEntry && (
        <aside
          aria-labelledby="audit-drawer-title"
          className="animate-drawer-in flex max-h-[45vh] w-full shrink-0 flex-col border-t border-[#1E293B] bg-[#080E1B]/95 backdrop-blur-xl lg:h-full lg:max-h-none lg:w-[380px] lg:border-l lg:border-t-0"
        >
          <header className="flex items-start justify-between gap-3 border-b border-[#1E293B] px-5 py-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
                Event details
              </p>
              <h2
                id="audit-drawer-title"
                className="mt-0.5 font-mono text-[15px] font-semibold text-[#22D3EE]"
              >
                evt_{selectedEntry.id}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={selectedEntry.allowed ? "emerald" : "rose"}>
                  {selectedEntry.allowed ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <ShieldOff className="h-3 w-3" />
                  )}
                  {selectedEntry.allowed ? "Allowed" : "Blocked"}
                </StatusBadge>
                <StatusBadge tone={selectedEntry.guard_on ? "emerald" : "amber"}>
                  {selectedEntry.guard_on ? (
                    <ShieldCheck className="h-3 w-3" />
                  ) : (
                    <ShieldAlert className="h-3 w-3" />
                  )}
                  Guard {selectedEntry.guard_on ? "ON" : "OFF"}
                </StatusBadge>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectEntry(null)}
              aria-label="Close detail drawer"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Policy Explanation
              </span>
              <div className="mt-1.5 rounded-xl border border-[#1E293B] bg-[#0F172A]/85 p-3.5">
                <div className={`font-mono text-[12px] font-semibold ${selectedEntry.allowed ? "text-[#6EE7B7]" : "text-[#FCA5A5]"}`}>
                  {selectedEntry.rule}
                </div>
                <p className="mt-1 text-[12px] leading-5 text-[#E2E8F0]">
                  {getRuleMeta(selectedEntry.rule).description}
                </p>
              </div>
            </div>

            <dl className="divide-y divide-[#1E293B] rounded-xl border border-[#1E293B] bg-[#0F172A]/75 text-[12px]">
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
                ["latency_ms", formatLatency(selectedEntry.latency_ms)],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5 px-3.5 py-2.5">
                  <dt className="font-mono text-[10px] uppercase tracking-wider text-[#64748B]">{label}</dt>
                  <dd className="break-all font-mono text-[12px] text-[#F1F5F9]">{value}</dd>
                </div>
              ))}
            </dl>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                masked_payload
              </div>
              <pre className="whitespace-pre-wrap break-words rounded-xl border border-[#1E293B] bg-[#050914] p-3.5 font-mono text-[11px] text-[#E2E8F0]">
                {selectedEntry.masked_payload || '"" (empty)'}
              </pre>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
