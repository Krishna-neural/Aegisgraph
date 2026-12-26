import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Lock,
  RefreshCw,
  Scissors,
  ShieldOff,
} from "lucide-react";
import { useCountUp } from "../hooks/useCountUp";
import { formatDateTime, formatLatency, formatUtcTime } from "../lib/format";
import { getRuleMeta } from "../lib/rules";
import type {
  AuditEntry,
  ConnectionState,
  GraphResponse,
  NavTab,
  OverviewResponse,
} from "../types/api";
import { Skeleton } from "./Skeleton";
import { StatusBadge } from "./StatusBadge";

interface OverviewViewProps {
  connectionState: ConnectionState;
  error: string | null;
  lastRefresh: string | null;
  guardOn: boolean | null;
  graph: GraphResponse | null;
  overview: OverviewResponse | null;
  audit: AuditEntry[];
  busy: boolean;
  onRetry: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenAuditEntry: (entry: AuditEntry) => void;
}

const NODE_TYPE_COLORS: Record<string, string> = {
  agent: "#354BFF",
  tool: "#171717",
  secret: "#C92A2A",
  token: "#9A5800",
  user: "#146C43",
  device: "#9CA3AF",
};

const NODE_TYPE_LABELS: Record<string, string> = {
  agent: "Agents",
  tool: "Tools",
  secret: "Secrets",
  token: "Tokens",
  user: "Users",
  device: "Devices",
};

function computeAgentStats(graph: GraphResponse | null, criticalIds: string[]) {
  if (!graph) return [];
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  const criticalSet = new Set(criticalIds);
  return graph.nodes
    .filter((n) => n.type === "agent")
    .map((agent) => {
      const visited = new Set<string>([agent.id]);
      const queue = [agent.id];
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const next of outgoing.get(current) ?? []) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
      visited.delete(agent.id);
      return {
        id: agent.id,
        label: agent.label,
        directEdges: outgoing.get(agent.id)?.length ?? 0,
        reachableCritical: [...visited].filter((id) => criticalSet.has(id)),
      };
    });
}

function LiveAttackPathsPanel({
  connected,
  overview,
  onNavigate,
}: {
  connected: boolean;
  overview: OverviewResponse | null;
  onNavigate: (tab: NavTab) => void;
}) {
  const paths = overview?.paths ?? [];
  const criticalSet = new Set(overview?.critical ?? []);

  return (
    <div className="neo-card w-full p-5">
      <div className="flex items-center justify-between gap-2 border-b border-[#171717]/15 pb-3">
        <span className="neo-kicker text-[#171717]">Live Attack Paths</span>
        <span className="font-mono text-[13px] font-semibold text-[#52524E]">
          {connected ? `${paths.length} active` : "—"}
        </span>
      </div>

      {!connected ? (
        <p className="mt-4 text-[14px] leading-6 text-[#52524E]">
          Connect to the local backend to display live attack paths.
        </p>
      ) : paths.length === 0 ? (
        <div className="mt-4 flex items-center gap-2 border border-[#146C43]/30 bg-[#E6F4EC] p-3.5 text-[14px] font-medium text-[#146C43]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          No active paths reach critical secrets.
        </div>
      ) : (
        <div className="mt-3.5 space-y-2.5">
          {paths.slice(0, 4).map((path, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onNavigate("graph")}
              className="flex w-full flex-wrap items-center gap-1.5 border border-[#C92A2A]/30 bg-[#FDECEC]/65 px-3 py-2.5 text-left font-mono text-[13px] text-[#171717] transition-colors hover:border-[#C92A2A] hover:bg-[#FDECEC]"
            >
              {path.map((hop, hopIdx) => (
                <span key={`${hop}-${hopIdx}`} className="inline-flex items-center gap-1.5">
                  <span
                    className={
                      criticalSet.has(hop)
                        ? "font-bold text-[#C92A2A]"
                        : hopIdx === 0
                          ? "font-bold text-[#354BFF]"
                          : "font-medium text-[#171717]"
                    }
                  >
                    {hop}
                  </span>
                  {hopIdx < path.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#787872]" />
                  )}
                </span>
              ))}
            </button>
          ))}
          {paths.length > 4 && (
            <button
              type="button"
              onClick={() => onNavigate("graph")}
              className="inline-flex items-center gap-1 font-mono text-[13px] font-semibold text-[#354BFF] hover:underline"
            >
              View all {paths.length} paths in graph
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function OverviewView({
  connectionState,
  error,
  lastRefresh,
  guardOn,
  graph,
  overview,
  audit,
  busy,
  onRetry,
  onNavigate,
  onOpenAuditEntry,
}: OverviewViewProps) {
  const connected = connectionState === "connected";
  const connecting = connectionState === "connecting";

  const criticalCount = overview?.critical_count ?? 0;
  const cutCount = overview?.revocations.length ?? 0;
  const revokedCount = overview?.revoked_edges.length ?? 0;

  const nodeCounts = useMemo(() => {
    const counts = { agent: 0, tool: 0, secret: 0, token: 0, user: 0, device: 0 };
    if (!graph) return counts;
    for (const node of graph.nodes) {
      if (node.type in counts) counts[node.type] += 1;
    }
    return counts;
  }, [graph]);

  const blockedCount = useMemo(() => audit.filter((e) => !e.allowed).length, [audit]);
  const allowedCount = audit.length - blockedCount;
  const avgLatency = useMemo(() => {
    if (audit.length === 0) return null;
    return audit.reduce((acc, row) => acc + (row.latency_ms || 0), 0) / audit.length;
  }, [audit]);

  const animAgents = useCountUp(nodeCounts.agent, 420, connected);
  const animResources = useCountUp(nodeCounts.tool + nodeCounts.secret, 460, connected);
  const animCritical = useCountUp(criticalCount, 480, connected);
  const animBlocked = useCountUp(blockedCount, 500, connected);

  const recentActivity = audit.slice(0, 7);

  const ruleChartData = useMemo(() => {
    const counts = new Map<string, { rule: string; fullRule: string; count: number; allowed: boolean }>();
    for (const entry of audit) {
      const shortCode = entry.rule.split("_")[0];
      const existing = counts.get(entry.rule);
      if (existing) existing.count += 1;
      else {
        counts.set(entry.rule, {
          rule: shortCode === "ALLOW" ? "ALLOW" : shortCode,
          fullRule: entry.rule,
          count: 1,
          allowed: entry.allowed,
        });
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  }, [audit]);

  const topologyPieData = useMemo(() => {
    if (!graph) return [];
    return Object.entries(nodeCounts)
      .filter(([, count]) => count > 0)
      .map(([type, count]) => ({
        name: NODE_TYPE_LABELS[type] ?? type,
        value: count,
        color: NODE_TYPE_COLORS[type] ?? "#52524E",
      }));
  }, [graph, nodeCounts]);

  const agentStats = useMemo(
    () => computeAgentStats(graph, overview?.critical ?? []),
    [graph, overview?.critical],
  );

  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-10 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      {/* Asymmetric Editorial Masthead Hero */}
      <section className="grid grid-cols-1 items-end gap-8 border-b border-[#171717] pb-10 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="neo-kicker text-[#354BFF]">03 / Intelligence Brief</span>
            {connected ? (
              criticalCount > 0 ? (
                <StatusBadge tone="rose" dot pulse>
                  {criticalCount} critical exposure{criticalCount === 1 ? "" : "s"}
                </StatusBadge>
              ) : (
                <StatusBadge tone="lime" dot>
                  Surface isolated
                </StatusBadge>
              )
            ) : connecting ? (
              <StatusBadge tone="blue">Syncing</StatusBadge>
            ) : (
              <StatusBadge tone="rose" dot>Offline</StatusBadge>
            )}
            <span className="font-mono text-[13px] text-[#787872]">
              {lastRefresh ? formatDateTime(lastRefresh) : "No sync yet"}
            </span>
          </div>

          {connecting ? (
            <div className="mt-5 space-y-3">
              <Skeleton className="h-14 w-4/5" />
              <Skeleton className="h-14 w-3/5" />
              <Skeleton className="h-5 w-2/3" />
            </div>
          ) : !connected ? (
            <>
              <h1 className="neo-display mt-4 text-[38px] font-bold leading-[0.98] text-[#171717] sm:text-[52px]">
                Backend proxy offline.
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-6 text-[#52524E]">
                Start the local backend server to stream live permission paths, Guard decisions, and audit telemetry.
              </p>
              {error && <p className="mt-2 font-mono text-[13px] text-[#C92A2A]">{error}</p>}
              <button
                type="button"
                disabled={busy}
                onClick={onRetry}
                className="mt-6 inline-flex items-center gap-2 rounded-sm bg-[#171717] px-5 py-3 text-[13px] font-semibold text-[#F7F7F2] transition-colors hover:bg-[#354BFF] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                Reconnect Proxy
              </button>
            </>
          ) : (
            <>
              <h1 className="neo-display mt-4 text-[36px] font-bold leading-[0.98] text-[#171717] sm:text-[50px] lg:text-[58px]">
                {criticalCount > 0 ? (
                  <>
                    Blast paths reach{" "}
                    <span className="text-[#354BFF]">{criticalCount}</span> critical{" "}
                    <span className="underline decoration-[#D7F36A] decoration-[6px] underline-offset-4">
                      secret{criticalCount === 1 ? "" : "s"}
                    </span>
                    .
                  </>
                ) : (
                  <>
                    Zero active paths to{" "}
                    <span className="underline decoration-[#D7F36A] decoration-[6px] underline-offset-4">
                      critical secrets
                    </span>
                    .
                  </>
                )}
              </h1>
              <p className="mt-5 max-w-2xl text-[15px] leading-6 text-[#52524E]">
                AegisGraph models permission chains across{" "}
                <span className="font-mono text-[#171717]">{overview?.sources.length ?? 0}</span>{" "}
                starting identities and AI agents, then enforces runtime guardrails (
                <span className="font-mono text-[#171717]">R0–R5</span>).{" "}
                {cutCount > 0
                  ? `Sever ${cutCount} revocable edge${cutCount === 1 ? "" : "s"} to isolate critical targets.`
                  : "All critical assets are currently isolated."}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate("graph")}
                  className="inline-flex items-center gap-2 rounded-sm bg-[#354BFF] px-5 py-3 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0]"
                >
                  <GitBranch className="h-4 w-4" />
                  Open Graph Explorer
                  <ArrowUpRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("simulator")}
                  className="inline-flex items-center gap-2 rounded-sm border border-[#171717] bg-[#FFFFFF] px-5 py-3 text-[13px] font-semibold text-[#171717] transition-colors hover:bg-[#171717] hover:text-[#F7F7F2]"
                >
                  <FlaskConical className="h-4 w-4" />
                  Run Simulator
                </button>
                {criticalCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate("revocation")}
                    className="inline-flex items-center gap-1.5 px-3 py-2 font-mono text-[13px] font-semibold text-[#C92A2A] hover:underline"
                  >
                    <Scissors className="h-4 w-4" />
                    Review {cutCount} recommended cut{cutCount === 1 ? "" : "s"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col items-stretch justify-between lg:col-span-4">
          <LiveAttackPathsPanel
            connected={connected}
            overview={overview}
            onNavigate={onNavigate}
          />
        </div>
      </section>

      {/* Oversized Editorial KPI Strip — Hairline Ruled */}
      <section aria-label="Key security metrics" className="grid grid-cols-2 gap-0 border border-[#171717] bg-[#FFFFFF] lg:grid-cols-4">
        {[
          {
            idx: "A",
            label: "AI Agents",
            value: connecting ? null : connected ? animAgents : "—",
            note: connected ? `${nodeCounts.user} users · ${nodeCounts.device} device` : "Offline",
            accent: "text-[#354BFF]",
          },
          {
            idx: "B",
            label: "Resources",
            value: connecting ? null : connected ? animResources : "—",
            note: connected ? `${nodeCounts.tool} tools · ${nodeCounts.secret} secrets` : "Offline",
            accent: "text-[#171717]",
          },
          {
            idx: "C",
            label: "Critical Exposure",
            value: connecting ? null : connected ? animCritical : "—",
            note: !connected
              ? "Offline"
              : criticalCount > 0
                ? overview?.critical.join(", ")
                : "Isolated",
            accent: criticalCount > 0 ? "text-[#C92A2A]" : "text-[#146C43]",
          },
          {
            idx: "D",
            label: "Blocked Calls",
            value: connecting ? null : connected ? animBlocked : "—",
            note: connected ? `${allowedCount} allowed · ${audit.length} total` : "Offline",
            accent: "text-[#171717]",
          },
        ].map((kpi, i) => (
          <article
            key={kpi.label}
            style={{ animationDelay: `${i * 50}ms` }}
            className={`animate-card-enter flex flex-col justify-between gap-6 p-6 ${
              i % 2 === 1 ? "border-l border-[#171717]/15" : ""
            } ${i >= 2 ? "border-t border-[#171717]/15 lg:border-t-0" : ""} ${
              i >= 1 ? "lg:border-l lg:border-[#171717]/15" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="neo-kicker">{kpi.label}</span>
              <span className="font-mono text-[12.5px] text-[#787872]">{kpi.idx}</span>
            </div>
            {kpi.value === null ? (
              <Skeleton className="h-14 w-20" />
            ) : (
              <div>
                <div className={`neo-display text-[52px] font-bold leading-none tabular-nums sm:text-[62px] ${kpi.accent}`}>
                  {kpi.value}
                </div>
                <div className="mt-3 truncate font-mono text-[13px] text-[#52524E]">
                  {kpi.note}
                </div>
              </div>
            )}
          </article>
        ))}
      </section>

      {/* Live Metadata Rule */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-y border-[#171717]/20 py-3.5 font-mono text-[13px] text-[#52524E]">
        <span>
          GUARD:{" "}
          <strong className={guardOn ? "text-[#146C43]" : "text-[#9A5800]"}>
            {guardOn === null ? "N/A" : guardOn ? "ON (R0–R5)" : "OFF (R0–R1)"}
          </strong>
        </span>
        <span>
          AVG LATENCY:{" "}
          <strong className="text-[#171717]">
            {connected && avgLatency !== null ? formatLatency(avgLatency) : "—"}
          </strong>
        </span>
        <span>
          GRAPH EDGES:{" "}
          <strong className="text-[#171717]">{connected && graph ? graph.edges.length : "—"} active</strong>
          {connected && revokedCount > 0 ? ` · ${revokedCount} revoked` : ""}
        </span>
        <span>
          MODE: <strong className="text-[#171717]">Local Proxy</strong>
        </span>
      </section>

      {/* Asymmetric Intelligence Grid (7 / 5) */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-8 lg:col-span-7">
          {/* Policy Rule Distribution */}
          <div className="neo-card p-6">
            <div className="flex items-baseline justify-between border-b border-[#171717]/15 pb-3.5">
              <div>
                <div className="neo-kicker">Enforcement Distribution</div>
                <h2 className="neo-display mt-1 text-[22px] font-bold text-[#171717]">
                  Decisions by Policy Rule
                </h2>
              </div>
              <span className="font-mono text-[13px] text-[#52524E]">{audit.length} events</span>
            </div>

            {ruleChartData.length === 0 ? (
              <div className="py-12 text-center text-[14px] text-[#787872]">
                No audit telemetry yet. Run a scenario in the Simulator to populate this chart.
              </div>
            ) : (
              <div className="mt-5 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ruleChartData} margin={{ top: 8, right: 12, bottom: 8, left: -16 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="rgba(23,23,23,0.1)" vertical={false} />
                    <XAxis
                      dataKey="rule"
                      tick={{ fill: "#171717", fontSize: 13, fontFamily: "JetBrains Mono, monospace" }}
                      axisLine={{ stroke: "#171717" }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: "#52524E", fontSize: 13 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(53, 75, 255, 0.06)" }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullRule ?? String(_label)
                      }
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        border: "1px solid #171717",
                        borderRadius: "2px",
                        fontSize: "13px",
                        color: "#171717",
                      }}
                    />
                    <Bar dataKey="count" radius={[2, 2, 0, 0]} maxBarSize={54}>
                      {ruleChartData.map((row, idx) => (
                        <Cell key={idx} fill={row.allowed ? "#146C43" : "#C92A2A"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Agent Reachability Index */}
          <div className="neo-card p-6">
            <div className="flex items-baseline justify-between border-b border-[#171717]/15 pb-3.5">
              <div>
                <div className="neo-kicker">Identity Surface</div>
                <h2 className="neo-display mt-1 text-[22px] font-bold text-[#171717]">
                  AI Agent Exposure
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("graph")}
                className="inline-flex items-center gap-1 font-mono text-[13px] font-semibold text-[#354BFF] hover:underline"
              >
                Inspect Graph
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            {agentStats.length === 0 ? (
              <p className="mt-4 text-[14px] text-[#787872]">No agents loaded.</p>
            ) : (
              <div className="divide-y divide-[#171717]/12">
                {agentStats.map((agent) => {
                  const exposed = agent.reachableCritical.length > 0;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => onNavigate("graph")}
                      className="flex w-full flex-wrap items-center justify-between gap-3 py-4 text-left transition-colors hover:bg-[#F7F7F2]"
                    >
                      <div className="min-w-0">
                        <div className="neo-display text-[18px] font-semibold text-[#171717]">
                          {agent.label}
                        </div>
                        <div className="mt-0.5 font-mono text-[13px] text-[#52524E]">
                          {agent.id} · {agent.directEdges} direct links
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`font-mono text-[13px] font-medium ${exposed ? "text-[#C92A2A]" : "text-[#146C43]"}`}>
                          {exposed ? `${agent.reachableCritical.length} critical reachable` : "0 critical"}
                        </span>
                        <StatusBadge tone={exposed ? "rose" : "lime"}>
                          {exposed ? "Exposed" : "Contained"}
                        </StatusBadge>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column (5 cols) */}
        <div className="flex flex-col gap-8 lg:col-span-5">
          <div className="neo-card p-6">
            <div className="flex items-baseline justify-between border-b border-[#171717]/15 pb-3.5">
              <div>
                <div className="neo-kicker">Topology</div>
                <h2 className="neo-display mt-1 text-[22px] font-bold text-[#171717]">
                  Graph Composition
                </h2>
              </div>
              <span className="font-mono text-[13px] text-[#52524E]">
                {graph ? `${graph.nodes.length} nodes` : "—"}
              </span>
            </div>

            {topologyPieData.length === 0 ? (
              <p className="py-10 text-center text-[14px] text-[#787872]">No graph data.</p>
            ) : (
              <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
                <div className="h-44 w-44 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={topologyPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={74}
                        paddingAngle={2}
                        stroke="#F7F7F2"
                        strokeWidth={2}
                      >
                        {topologyPieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          border: "1px solid #171717",
                          borderRadius: "2px",
                          fontSize: "12px",
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-1">
                  {topologyPieData.map((item) => (
                    <div
                      key={item.name}
                      className="flex items-center justify-between border-b border-[#171717]/10 pb-1.5 font-mono text-[13px]"
                    >
                      <span className="inline-flex items-center gap-2 text-[#52524E]">
                        <span
                          className="h-2.5 w-2.5 shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-semibold text-[#171717] tabular-nums">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="neo-card p-6">
            <div className="flex items-baseline justify-between border-b border-[#171717]/15 pb-3.5">
              <div>
                <div className="neo-kicker">Minimum Cut</div>
                <h2 className="neo-display mt-1 text-[22px] font-bold text-[#171717]">
                  Recommended Cuts
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("revocation")}
                className="inline-flex items-center gap-1 font-mono text-[13px] font-semibold text-[#354BFF] hover:underline"
              >
                Analyze
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            {!connected ? (
              <p className="mt-4 text-[14px] text-[#787872]">Unavailable while offline.</p>
            ) : (overview?.revocations.length ?? 0) === 0 ? (
              <div className="mt-4 flex items-center gap-2 border border-[#146C43]/30 bg-[#E6F4EC] p-3 text-[14px] text-[#146C43]">
                <Lock className="h-4 w-4 shrink-0" />
                No revocable cuts needed right now.
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {overview!.revocations.map(([u, v]) => (
                  <div
                    key={`${u}->${v}`}
                    className="flex items-center justify-between gap-2 border border-[#C92A2A]/35 bg-[#FDECEC] px-3.5 py-2.5 font-mono text-[13px] text-[#C92A2A]"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 truncate">
                      <Scissors className="h-4 w-4 shrink-0" />
                      <span className="truncate font-semibold">
                        {u} → {v}
                      </span>
                    </span>
                    <StatusBadge tone="ink">Cut</StatusBadge>
                  </div>
                ))}
              </div>
            )}

            {overview?.message && (
              <p className="mt-3 flex items-center gap-1.5 text-[13.5px] text-[#9A5800]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {overview.message}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Editorial Ledger: Recent Events */}
      <section className="neo-card overflow-hidden">
        <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#171717] px-6 py-4">
          <div>
            <div className="neo-kicker">Audit Stream</div>
            <h2 className="neo-display mt-0.5 text-[20px] font-bold text-[#171717]">
              Recent Security Events
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("audit")}
            className="inline-flex items-center gap-1 font-mono text-[13px] font-semibold text-[#354BFF] hover:underline"
          >
            View full ledger
            <ArrowRight className="h-4 w-4" />
          </button>
        </header>

        {recentActivity.length === 0 ? (
          <div className="px-6 py-12 text-center text-[14px] text-[#787872]">
            {connected
              ? "No tool calls recorded yet. Run a scenario in the Simulator."
              : "Backend disconnected."}
          </div>
        ) : (
          <div className="divide-y divide-[#171717]/12">
            {recentActivity.map((entry) => {
              const meta = getRuleMeta(entry.rule);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenAuditEntry(entry)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-[#F7F7F2]"
                >
                  <div className="flex min-w-0 items-center gap-4">
                    <span className="hidden shrink-0 font-mono text-[13px] text-[#787872] tabular-nums sm:inline">
                      {formatUtcTime(entry.time)}
                    </span>
                    <span className="truncate font-mono text-[13.5px] font-semibold text-[#171717]">
                      {entry.agent} <span className="text-[#787872]">→</span>{" "}
                      <span className="text-[#354BFF]">{entry.tool}</span>
                    </span>
                    <span className="hidden truncate text-[13.5px] text-[#52524E] md:inline">
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="hidden font-mono text-[13px] text-[#787872] tabular-nums sm:inline">
                      {formatLatency(entry.latency_ms)}
                    </span>
                    <StatusBadge tone={entry.allowed ? "emerald" : "rose"}>
                      {entry.allowed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <ShieldOff className="h-3 w-3" />
                      )}
                      {entry.allowed ? "Allowed" : "Blocked"}
                    </StatusBadge>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
