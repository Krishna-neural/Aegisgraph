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
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Clock,
  FlaskConical,
  GitBranch,
  Layers,
  Lock,
  RefreshCw,
  Scissors,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wifi,
  WifiOff,
  Zap,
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
  agent: "#22D3EE",
  tool: "#8B5CF6",
  secret: "#EF4444",
  token: "#F59E0B",
  user: "#10B981",
  device: "#64748B",
};

const NODE_TYPE_LABELS: Record<string, string> = {
  agent: "AI Agents",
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
  const agents = graph.nodes.filter((n) => n.type === "agent");
  return agents.map((agent) => {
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
    const reachableCritical = [...visited].filter((id) => criticalSet.has(id));
    const directEdges = outgoing.get(agent.id)?.length ?? 0;
    return {
      id: agent.id,
      label: agent.label,
      directEdges,
      reachableCount: visited.size,
      reachableCritical,
    };
  });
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

  const blockedCount = useMemo(
    () => audit.filter((entry) => !entry.allowed).length,
    [audit],
  );
  const allowedCount = audit.length - blockedCount;

  const avgLatency = useMemo(() => {
    if (audit.length === 0) return null;
    const total = audit.reduce((acc, row) => acc + (row.latency_ms || 0), 0);
    return total / audit.length;
  }, [audit]);

  const animAgents = useCountUp(nodeCounts.agent, 480, connected);
  const animResources = useCountUp(nodeCounts.tool + nodeCounts.secret, 520, connected);
  const animCritical = useCountUp(criticalCount, 520, connected);
  const animBlocked = useCountUp(blockedCount, 560, connected);

  const recentDenials = useMemo(
    () => audit.filter((entry) => !entry.allowed).slice(0, 4),
    [audit],
  );
  const recentActivity = audit.slice(0, 7);

  const ruleChartData = useMemo(() => {
    const counts = new Map<string, { rule: string; fullRule: string; count: number; allowed: boolean }>();
    for (const entry of audit) {
      const shortCode = entry.rule.split("_")[0];
      const existing = counts.get(entry.rule);
      if (existing) {
        existing.count += 1;
      } else {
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
        color: NODE_TYPE_COLORS[type] ?? "#64748B",
      }));
  }, [graph, nodeCounts]);

  const agentStats = useMemo(
    () => computeAgentStats(graph, overview?.critical ?? []),
    [graph, overview?.critical],
  );

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Command Center Hero Banner */}
      <section
        aria-labelledby="overview-hero-heading"
        className="aegis-panel relative overflow-hidden rounded-2xl p-6 sm:p-7"
      >
        {/* Subtle decorative gradient wash (no flashy neon spam) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-to-br from-[#22D3EE]/12 via-[#8B5CF6]/10 to-transparent blur-3xl"
        />

        {connecting ? (
          <div className="relative space-y-4">
            <div className="flex items-center gap-2">
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-5 w-44" />
            </div>
            <Skeleton className="h-9 w-3/4 max-w-2xl" />
            <Skeleton className="h-5 w-2/3 max-w-xl" />
            <div className="flex gap-2.5 pt-2">
              <Skeleton className="h-10 w-36 rounded-xl" />
              <Skeleton className="h-10 w-36 rounded-xl" />
            </div>
          </div>
        ) : !connected ? (
          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-3xl space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="rose" dot>
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Backend Offline
                </StatusBadge>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#94A3B8]">
                  <Clock className="h-3 w-3" />
                  {lastRefresh ? formatDateTime(lastRefresh) : "No sync yet"}
                </span>
              </div>
              <h1
                id="overview-hero-heading"
                className="aegis-heading-font text-[24px] font-bold leading-tight tracking-[-0.03em] text-[#F1F5F9] sm:text-[30px]"
              >
                AI Agent Security &amp; Blast-Radius Simulator
              </h1>
              <p className="text-[14px] leading-6 text-[#94A3B8]">
                AegisGraph maps permission chains between identities, AI agents, tools, and secrets—then enforces runtime guardrails. Start Uvicorn on{" "}
                <span className="font-mono text-[#E2E8F0]">127.0.0.1:8000</span> to load live telemetry.
              </p>
              {error && <p className="font-mono text-[12px] text-[#FCA5A5]">{error}</p>}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onRetry}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-5 py-2.5 text-[13px] font-semibold text-[#050914] shadow-[0_0_24px_-8px_rgba(34,211,238,0.8)] transition-all hover:bg-[#67E8F9] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              Reconnect Proxy
            </button>
          </div>
        ) : (
          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-3xl space-y-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="cyan">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  AI Agent Security Command Center
                </StatusBadge>
                {criticalCount > 0 ? (
                  <StatusBadge tone="rose" dot pulse>
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    {criticalCount} critical exposure{criticalCount === 1 ? "" : "s"}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="emerald" dot>
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    All critical secrets isolated
                  </StatusBadge>
                )}
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B]">
                  <Clock className="h-3 w-3" />
                  {lastRefresh ? formatDateTime(lastRefresh) : "Live"}
                </span>
              </div>

              <h1
                id="overview-hero-heading"
                className="aegis-heading-font text-[24px] font-bold leading-[1.2] tracking-[-0.03em] text-[#F1F5F9] sm:text-[31px]"
              >
                {criticalCount > 0 ? (
                  <>
                    <span className="font-mono text-[#22D3EE]">{overview?.sources.length ?? 0}</span>{" "}
                    identities &amp; agents can still reach{" "}
                    <span className="text-[#FCA5A5]">
                      {overview?.critical.join(" & ")}
                    </span>
                  </>
                ) : (
                  <>Zero active blast-radius paths to critical secrets</>
                )}
              </h1>

              <p className="text-[14px] leading-6 text-[#94A3B8]">
                Simulate agent compromises, visualize shortest attack paths across tools and tokens, and enforce real-time policy rules (
                <span className="font-mono text-[#CBD5E1]">R0–R5</span>).{" "}
                {guardOn
                  ? "Runtime Guard is currently active."
                  : "Runtime Guard is OFF (R0/R1 remain enforced)."}{" "}
                {cutCount > 0 && (
                  <>
                    Sever{" "}
                    <span className="font-mono font-medium text-[#F1F5F9]">{cutCount}</span>{" "}
                    edge{cutCount === 1 ? "" : "s"} to eliminate critical exposure.
                  </>
                )}
              </p>

              {overview && overview.paths.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {overview.paths.slice(0, 3).map((path, idx) => (
                    <div
                      key={idx}
                      className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[#EF4444]/25 bg-[#2C0F14]/45 px-2.5 py-1.5 font-mono text-[11px] text-[#CBD5E1] mr-2"
                    >
                      {path.map((hop, hopIdx) => (
                        <span key={`${hop}-${hopIdx}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={
                              overview.critical.includes(hop)
                                ? "font-semibold text-[#FCA5A5]"
                                : hopIdx === 0
                                  ? "font-medium text-[#22D3EE]"
                                  : "text-[#E2E8F0]"
                            }
                          >
                            {hop}
                          </span>
                          {hopIdx < path.length - 1 && (
                            <ArrowRight className="h-3 w-3 text-[#EF4444]/60" />
                          )}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {overview?.message && (
                <p className="flex items-center gap-1.5 text-[12px] text-[#FCD34D]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                  {overview.message}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate("simulator")}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 py-2.5 text-[13px] font-semibold text-[#050914] shadow-[0_0_24px_-8px_rgba(34,211,238,0.85)] transition-all hover:bg-[#67E8F9]"
              >
                <FlaskConical className="h-4 w-4" />
                Launch Simulator
              </button>
              <button
                type="button"
                onClick={() => onNavigate("graph")}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#334155]/80 bg-[#0F172A]/90 px-4 py-2.5 text-[13px] font-medium text-[#F1F5F9] transition-colors hover:border-[#8B5CF6]/60 hover:bg-[#172033]"
              >
                <GitBranch className="h-4 w-4 text-[#A78BFA]" />
                Blast Graph
              </button>
              {criticalCount > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate("revocation")}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#EF4444]/45 bg-[#2C0F14]/80 px-4 py-2.5 text-[13px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#3B1219]"
                >
                  <Scissors className="h-4 w-4" />
                  Review cuts ({cutCount})
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Primary KPI Strip (100% real backend numbers) */}
      <section aria-label="Key security metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "AI Agents Monitored",
            value: connecting ? null : connected ? animAgents : "—",
            sub: connected
              ? `${nodeCounts.user} users · ${nodeCounts.device} devices`
              : "Awaiting backend",
            icon: Bot,
            accent: "text-[#22D3EE]",
            iconBg: "border-[#22D3EE]/35 bg-[#083344]/70",
            delay: "0ms",
          },
          {
            label: "Connected Resources",
            value: connecting ? null : connected ? animResources : "—",
            sub: connected
              ? `${nodeCounts.tool} tools · ${nodeCounts.secret} secrets`
              : "Awaiting backend",
            icon: Layers,
            accent: "text-[#A78BFA]",
            iconBg: "border-[#8B5CF6]/35 bg-[#2E1065]/60",
            delay: "55ms",
          },
          {
            label: "Critical Exposures",
            value: connecting ? null : connected ? animCritical : "—",
            sub: !connected
              ? "Awaiting backend"
              : criticalCount > 0
                ? `${overview?.critical.join(", ")}`
                : "All secrets isolated",
            icon: ShieldAlert,
            accent: !connected ? "text-[#94A3B8]" : criticalCount > 0 ? "text-[#EF4444]" : "text-[#10B981]",
            iconBg:
              !connected
                ? "border-[#334155]/60 bg-[#0F172A]"
                : criticalCount > 0
                  ? "border-[#EF4444]/40 bg-[#2C0F14]/80"
                  : "border-[#10B981]/35 bg-[#06281E]/80",
            delay: "110ms",
          },
          {
            label: "Security Violations",
            value: connecting ? null : connected ? animBlocked : "—",
            sub: connected
              ? `${allowedCount} allowed · ${audit.length} total calls`
              : "Awaiting backend",
            icon: ShieldOff,
            accent: "text-[#10B981]",
            iconBg: "border-[#10B981]/35 bg-[#06281E]/80",
            delay: "165ms",
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <article
              key={kpi.label}
              style={{ animationDelay: kpi.delay }}
              className="animate-card-enter aegis-panel aegis-card-hover flex flex-col justify-between gap-4 rounded-2xl p-5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[12px] font-medium text-[#94A3B8]">{kpi.label}</span>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${kpi.iconBg}`}>
                  <Icon className={`h-4 w-4 ${kpi.accent}`} aria-hidden="true" />
                </span>
              </div>
              {kpi.value === null ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-20" />
                  <Skeleton className="h-4 w-36" />
                </div>
              ) : (
                <div>
                  <div className="aegis-heading-font text-[38px] font-bold leading-none tracking-[-0.03em] text-[#F1F5F9] tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="mt-2 truncate font-mono text-[11px] text-[#94A3B8]">
                    {kpi.sub}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* System Health Bar */}
      <section className="aegis-panel grid grid-cols-2 divide-y divide-[#1E293B] rounded-2xl sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="flex items-center justify-between gap-2 px-5 py-3.5">
          <span className="text-[12px] text-[#94A3B8]">System Health</span>
          {connected ? (
            <StatusBadge tone="emerald" dot>
              <Wifi className="h-3 w-3" />
              Healthy
            </StatusBadge>
          ) : connecting ? (
            <StatusBadge tone="cyan">Checking</StatusBadge>
          ) : (
            <StatusBadge tone="rose" dot>Offline</StatusBadge>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-5 py-3.5">
          <span className="text-[12px] text-[#94A3B8]">Runtime Guard</span>
          {!connected || guardOn === null ? (
            <StatusBadge tone="slate">
              <Shield className="h-3 w-3" />
              N/A
            </StatusBadge>
          ) : guardOn ? (
            <StatusBadge tone="emerald">
              <ShieldCheck className="h-3 w-3" />
              R0–R5 Active
            </StatusBadge>
          ) : (
            <StatusBadge tone="amber">
              <ShieldAlert className="h-3 w-3" />
              R0–R1 Only
            </StatusBadge>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-5 py-3.5">
          <span className="text-[12px] text-[#94A3B8]">Avg Proxy Latency</span>
          <span className="font-mono text-[12px] font-medium text-[#E2E8F0] tabular-nums">
            {connected && avgLatency !== null ? formatLatency(avgLatency) : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 px-5 py-3.5">
          <span className="text-[12px] text-[#94A3B8]">Revoked Edges</span>
          <span className="font-mono text-[12px] font-medium text-[#22D3EE] tabular-nums">
            {connected ? `${revokedCount} revoked` : "—"}
          </span>
        </div>
      </section>

      {/* Analytics Grid: Rule Decisions + Attack Surface Topology */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="aegis-panel flex flex-col rounded-2xl p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
            <div>
              <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                Decisions by Policy Rule
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B]">
                Live enforcement distribution from SQLite audit log
              </p>
            </div>
            <span className="rounded-full border border-[#334155]/70 bg-[#0F172A] px-2.5 py-0.5 font-mono text-[11px] text-[#94A3B8]">
              {audit.length} events
            </span>
          </div>
          {ruleChartData.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-center">
              <Activity className="h-6 w-6 text-[#334155]" />
              <p className="text-[13px] font-medium text-[#CBD5E1]">No audit telemetry yet</p>
              <p className="max-w-xs text-[12px] text-[#64748B]">
                Run an attack or normal scenario in the Simulator to generate real policy decisions.
              </p>
            </div>
          ) : (
            <div className="mt-5 h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ruleChartData} margin={{ top: 8, right: 12, bottom: 12, left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis
                    dataKey="rule"
                    tick={{ fill: "#94A3B8", fontSize: 11 }}
                    axisLine={{ stroke: "#1E293B" }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#94A3B8", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(34, 211, 238, 0.06)" }}
                    labelFormatter={(_label, payload) =>
                      payload?.[0]?.payload?.fullRule ?? String(_label)
                    }
                    contentStyle={{
                      backgroundColor: "#0B1120",
                      border: "1px solid #334155",
                      borderRadius: "10px",
                      fontSize: "12px",
                      color: "#F1F5F9",
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    {ruleChartData.map((row, idx) => (
                      <Cell key={idx} fill={row.allowed ? "#10B981" : "#EF4444"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="aegis-panel flex flex-col rounded-2xl p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
            <div>
              <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                Graph Composition
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B]">
                Live node types in the permission graph
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {graph ? `${graph.nodes.length} nodes` : "—"}
            </span>
          </div>

          {topologyPieData.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-[13px] text-[#64748B]">
              {connecting ? "Loading graph topology…" : "Graph data unavailable"}
            </div>
          ) : (
            <div className="mt-4 flex flex-1 flex-col items-center gap-4 sm:flex-row">
              <div className="h-48 w-48 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={topologyPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {topologyPieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0B1120",
                        border: "1px solid #334155",
                        borderRadius: "10px",
                        fontSize: "12px",
                        color: "#F1F5F9",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-1">
                {topologyPieData.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#0B1120]/70 px-3 py-1.5 text-[12px]"
                  >
                    <span className="inline-flex items-center gap-2 text-[#CBD5E1]">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.name}
                    </span>
                    <span className="font-mono font-semibold text-[#F1F5F9] tabular-nums">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Agent Overview + Recommended Cuts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="aegis-panel rounded-2xl p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
            <div>
              <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                AI Agent Activity &amp; Reachability
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B]">
                Live blast-radius exposure per agent from graph permissions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("graph")}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#22D3EE] hover:text-[#67E8F9]"
            >
              Inspect graph
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {agentStats.length === 0 ? (
            <p className="mt-4 text-[13px] text-[#64748B]">
              {connecting ? "Loading agents…" : "No AI agent nodes found."}
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {agentStats.map((agent) => {
                const exposed = agent.reachableCritical.length > 0;
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => onNavigate("graph")}
                    className={`group flex flex-col gap-3 rounded-xl border p-4 text-left transition-all duration-150 ${
                      exposed
                        ? "border-[#EF4444]/35 bg-[#2C0F14]/35 hover:border-[#EF4444]/65"
                        : "border-[#1E293B] bg-[#0B1120]/70 hover:border-[#22D3EE]/45"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Bot className="h-4 w-4 shrink-0 text-[#22D3EE]" />
                          <span className="whitespace-nowrap text-[13px] font-semibold text-[#F1F5F9]">
                            {agent.label}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-[#64748B]">
                          {agent.id}
                        </div>
                      </div>
                      <StatusBadge tone={exposed ? "rose" : "emerald"} className="shrink-0">
                        {exposed ? "Exposed" : "Contained"}
                      </StatusBadge>
                    </div>
                    <div className="flex items-center justify-between border-t border-[#1E293B]/80 pt-2.5 text-[11px] text-[#94A3B8]">
                      <span>{agent.directEdges} direct links</span>
                      <span className="font-mono">
                        {exposed ? (
                          <span className="text-[#FCA5A5]">
                            {agent.reachableCritical.length} critical
                          </span>
                        ) : (
                          <span className="text-[#6EE7B7]">0 critical</span>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="aegis-panel flex flex-col rounded-2xl p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
            <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
              Recommended Cuts
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("revocation")}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#22D3EE] hover:text-[#67E8F9]"
            >
              Analyze
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {!connected ? (
            <p className="mt-4 text-[13px] text-[#64748B]">Not available while disconnected.</p>
          ) : (overview?.revocations.length ?? 0) === 0 ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#10B981]/30 bg-[#06281E]/50 p-3.5 text-[13px] text-[#6EE7B7]">
              <Lock className="h-4 w-4 shrink-0" />
              No revocable cuts needed right now.
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {overview!.revocations.map(([u, v]) => (
                <div
                  key={`${u}->${v}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#EF4444]/35 bg-[#2C0F14]/55 px-3.5 py-2.5 font-mono text-[12px] text-[#FCA5A5]"
                >
                  <span className="inline-flex min-w-0 items-center gap-2 truncate">
                    <Scissors className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                    <span className="truncate">
                      {u} → {v}
                    </span>
                  </span>
                  <StatusBadge tone="cyan">Revocable</StatusBadge>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 border-t border-[#1E293B] pt-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
              Recent Denials ({recentDenials.length})
            </h3>
            {recentDenials.length === 0 ? (
              <p className="mt-2 text-[12px] text-[#64748B]">
                No denied calls recorded yet.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5">
                {recentDenials.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenAuditEntry(entry)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#0B1120]/80 px-3 py-2 text-left text-[12px] transition-colors hover:border-[#EF4444]/45 hover:bg-[#172033]/70"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 font-mono text-[#FCA5A5]">
                      <ShieldOff className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                      <span className="truncate">{entry.rule}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-[#94A3B8]">
                      {entry.tool}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Security Events Feed */}
      <section className="aegis-panel overflow-hidden rounded-2xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E293B] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
              Recent Security Events
            </h2>
            <StatusBadge tone={connected ? "emerald" : "slate"} dot={connected}>
              {connected ? "Live" : "Offline"}
            </StatusBadge>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("audit")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[#22D3EE] hover:text-[#67E8F9]"
          >
            Open full audit log
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </header>

        {recentActivity.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#F1F5F9]">
              {connected ? "No tool calls recorded yet" : "Unable to load security events"}
            </p>
            <p className="max-w-md text-[13px] text-[#64748B]">
              {connected
                ? "Run the attack or normal scenario in the Attack Simulator to inspect live proxy enforcement decisions."
                : "Backend disconnected. Start the local server and click Refresh."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1E293B]">
            {recentActivity.map((entry) => {
              const meta = getRuleMeta(entry.rule);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenAuditEntry(entry)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-3.5 text-left transition-colors duration-150 hover:bg-[#172033]/55"
                >
                  <div className="flex min-w-0 items-center gap-4">
                    <span className="hidden shrink-0 font-mono text-[11px] text-[#64748B] tabular-nums sm:inline">
                      {formatUtcTime(entry.time)}
                    </span>
                    <span className="truncate font-mono text-[12px] font-medium text-[#F1F5F9]">
                      {entry.agent} <span className="text-[#475569]">→</span>{" "}
                      <span className="text-[#A5F3FC]">{entry.tool}</span>
                    </span>
                    <span className="hidden truncate text-[12px] text-[#94A3B8] md:inline">
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden font-mono text-[11px] text-[#64748B] tabular-nums sm:inline">
                      {formatLatency(entry.latency_ms)}
                    </span>
                    <span
                      className={`hidden rounded-md border border-[#334155]/70 bg-[#0F172A] px-2 py-0.5 font-mono text-[11px] font-medium sm:inline ${
                        entry.allowed ? "text-[#94A3B8]" : "text-[#FCA5A5]"
                      }`}
                    >
                      {entry.rule}
                    </span>
                    <StatusBadge tone={entry.allowed ? "emerald" : "rose"}>
                      {entry.allowed ? (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ShieldOff className="h-3 w-3" aria-hidden="true" />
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
