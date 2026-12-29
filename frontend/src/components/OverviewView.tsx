import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Play,
  RotateCcw,
  Scissors,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Upload,
} from "lucide-react";
import { formatDateTime, formatLatency, formatUtcTime, pad2 } from "../lib/format";
import { getRuleMeta, POLICY_RULES } from "../lib/rules";
import type {
  AuditEntry,
  ConnectionState,
  GraphResponse,
  GraphSourceResponse,
  NavTab,
  OverviewResponse,
} from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface OverviewViewProps {
  connectionState: ConnectionState;
  lastRefresh: string | null;
  guardOn: boolean | null;
  graph: GraphResponse | null;
  graphSource: GraphSourceResponse | null;
  overview: OverviewResponse | null;
  audit: AuditEntry[];
  busy: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenAuditEntry: (entry: AuditEntry) => void;
  onOpenImportJson: () => void;
  onRestoreDefaultGraph: () => void;
}

const CARD_CLASS =
  "rounded-md border border-[#30363D] bg-[#161B22] transition-colors duration-150 hover:border-[#484F58]";

export function OverviewView({
  connectionState,
  lastRefresh,
  guardOn,
  graph,
  graphSource,
  overview,
  audit,
  busy,
  onNavigate,
  onOpenAuditEntry,
  onOpenImportJson,
  onRestoreDefaultGraph,
}: OverviewViewProps) {
  const connected = connectionState === "connected";
  const criticalCount = overview?.critical_count ?? 0;
  const highCount = overview?.high_count ?? 0;
  const cutCount = overview?.revocations.length ?? 0;
  const revokedCount = overview?.revoked_edges.length ?? 0;
  const [showAllSecrets, setShowAllSecrets] = useState(false);
  const [showAllPaths, setShowAllPaths] = useState(false);

  const blockedCount = useMemo(
    () => audit.filter((entry) => !entry.allowed).length,
    [audit],
  );
  const recentDenials = useMemo(
    () => audit.filter((entry) => !entry.allowed).slice(0, 5),
    [audit],
  );
  const recentActivity = audit.slice(0, 8);

  const ruleChartData = useMemo(() => {
    const counts = new Map<
      string,
      { rule: string; shortLabel: string; count: number; allowed: boolean }
    >();
    for (const entry of audit) {
      const existing = counts.get(entry.rule);
      if (existing) {
        existing.count += 1;
      } else {
        const match = /^(R\d+)_/.exec(entry.rule);
        counts.set(entry.rule, {
          rule: entry.rule,
          shortLabel: match ? match[1] : entry.rule,
          count: 1,
          allowed: entry.allowed,
        });
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  }, [audit]);

  const seenIdsRef = useRef<Set<number>>(new Set());
  const [newRowIds, setNewRowIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (audit.length === 0) return;
    if (seenIdsRef.current.size === 0) {
      seenIdsRef.current = new Set(audit.map((a) => a.id));
      return;
    }
    const fresh = new Set<number>();
    for (const a of audit) {
      if (!seenIdsRef.current.has(a.id)) {
        fresh.add(a.id);
        seenIdsRef.current.add(a.id);
      }
    }
    if (fresh.size > 0) {
      setNewRowIds(fresh);
      const t = window.setTimeout(() => setNewRowIds(new Set()), 950);
      return () => window.clearTimeout(t);
    }
  }, [audit]);

  const [activeRuleIdx, setActiveRuleIdx] = useState<number>(0);
  const [stackPaused, setStackPaused] = useState<boolean>(false);

  useEffect(() => {
    if (stackPaused || POLICY_RULES.length === 0) return;
    const timer = window.setInterval(() => {
      setActiveRuleIdx((prev) => (prev + 1) % POLICY_RULES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [stackPaused]);

  const nextStepCta =
    criticalCount > 0 || cutCount > 0
      ? { label: "Inspect Map & Cuts", tab: "graph" as NavTab, icon: Scissors }
      : audit.length === 0
        ? { label: "Run Sample Attack", tab: "simulator" as NavTab, icon: Play }
        : { label: "Compare A/B Fixes", tab: "simulation_lab" as NavTab, icon: FlaskConical };

  const NextIcon = nextStepCta.icon;

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-5 p-4 sm:p-6 lg:p-8">
      {/* 1. Security Posture Strip */}
      <section
        aria-label="Workspace posture"
        className={`${CARD_CLASS} flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6`}
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#30363D] bg-[#0D1117] text-[#58A6FF]">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="text-[11px] text-[#8B949E]">Active organisation / map</div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold text-[#E6EDF3]">
                  {connected ? (graphSource?.label ?? "Active map") : "Not available"}
                </span>
                {connected && graphSource?.mode === "uploaded" && (
                  <StatusBadge tone="gold">Uploaded</StatusBadge>
                )}
              </div>
            </div>
          </div>

          <span className="hidden h-7 w-px bg-[#30363D] sm:inline-block" aria-hidden="true" />

          <div>
            <div className="text-[11px] text-[#8B949E]">Guard status</div>
            <div className="mt-0.5">
              {!connected || guardOn === null ? (
                <StatusBadge tone="slate">
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  Unavailable
                </StatusBadge>
              ) : guardOn ? (
                <StatusBadge tone="emerald" dot>
                  Enforcing
                </StatusBadge>
              ) : (
                <StatusBadge tone="amber" dot>
                  OFF (R0, R1 stay on)
                </StatusBadge>
              )}
            </div>
          </div>

          {lastRefresh && connected && (
            <>
              <span className="hidden h-7 w-px bg-[#30363D] md:inline-block" aria-hidden="true" />
              <div className="hidden md:block">
                <div className="text-[11px] text-[#8B949E]">Last synced</div>
                <div className="mt-0.5 font-mono text-[12px] text-[#6E7681] tabular-nums">
                  {formatDateTime(lastRefresh)}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {connected && (
            <button
              type="button"
              onClick={onOpenImportJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            >
              <Upload className="h-3.5 w-3.5 text-[#8B949E]" aria-hidden="true" />
              Import JSON
            </button>
          )}
          {connected && graphSource?.mode === "uploaded" && (
            <button
              type="button"
              disabled={busy}
              onClick={onRestoreDefaultGraph}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#8B949E]" aria-hidden="true" />
              Restore sample
            </button>
          )}
          <button
            type="button"
            disabled={!connected}
            onClick={() => onNavigate(nextStepCta.tab)}
            className="inline-flex items-center gap-2 rounded-md border border-[rgba(240,246,252,0.1)] bg-[#238636] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#2EA043] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3FB950] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <NextIcon className="h-4 w-4" aria-hidden="true" />
            {nextStepCta.label}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 2. Quick-Start Onboarding Strip */}
      {connected && (audit.length === 0 || !graph || graph.nodes.length === 0) && (
        <section
          aria-label="Quick start actions"
          className={`${CARD_CLASS} aegis-step-in flex flex-wrap items-center justify-between gap-4 border-[#2F81F7]/50 px-5 py-4 sm:px-6`}
        >
          <div>
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
              Get your first win in 30 seconds
            </h2>
            <p className="mt-0.5 text-[12px] text-[#8B949E]">
              Run a scripted attack scenario, restore the sample map, or upload your own JSON graph.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("simulator")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#F85149]/50 bg-[#DA3633]/15 px-3.5 py-2 text-[12px] font-medium text-[#FFA198] transition-colors hover:bg-[#DA3633]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F85149]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Run Sample Attack
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onRestoreDefaultGraph}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#8B949E]" aria-hidden="true" />
              Restore Sample Graph
            </button>
            <button
              type="button"
              onClick={onOpenImportJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            >
              <Upload className="h-3.5 w-3.5 text-[#8B949E]" aria-hidden="true" />
              Import JSON
            </button>
          </div>
        </section>
      )}

      {/* 3. Four Concise KPI Cards */}
      <section
        aria-label="Key posture metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <article
          className={`aegis-step-in flex flex-col justify-between gap-4 rounded-md border bg-[#161B22] p-5 transition-colors duration-150 ${
            connected && criticalCount > 0
              ? "border-[#F85149]/50 hover:border-[#F85149]"
              : "border-[#30363D] hover:border-[#484F58]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Critical secrets reachable
            </span>
            <ShieldAlert
              className={`h-4 w-4 shrink-0 ${
                !connected
                  ? "text-[#6E7681]"
                  : criticalCount > 0
                    ? "text-[#F85149]"
                    : "text-[#3FB950]"
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[34px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? criticalCount : "—"}
            </span>
            <span
              title={connected && criticalCount > 0 ? overview?.critical.join(", ") : undefined}
              className={`max-w-[160px] truncate font-mono text-[11px] ${
                !connected
                  ? "text-[#6E7681]"
                  : criticalCount > 0
                    ? "text-[#FFA198]"
                    : "text-[#7EE787]"
              }`}
            >
              {!connected
                ? "Not available"
                : criticalCount > 2
                  ? `${overview!.critical.slice(0, 2).join(", ")} +${criticalCount - 2}`
                  : criticalCount > 0
                    ? overview?.critical.join(", ")
                    : "Isolated"}
            </span>
          </div>
        </article>

        <article
          className={`${CARD_CLASS} aegis-step-in flex flex-col justify-between gap-4 p-5`}
          title={connected && highCount > 0 ? overview?.high.join(", ") : undefined}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#8B949E]">
              High secrets reachable
            </span>
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                !connected ? "text-[#6E7681]" : highCount > 0 ? "text-[#D29922]" : "text-[#8B949E]"
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[34px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? highCount : "—"}
            </span>
            <span className="font-mono text-[11px] text-[#E3B341]">
              {!connected ? "Not available" : `${pad2(cutCount)} suggested fixes`}
            </span>
          </div>
        </article>

        <article className={`${CARD_CLASS} aegis-step-in flex flex-col justify-between gap-4 p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Active connections
            </span>
            <GitBranch className="h-4 w-4 shrink-0 text-[#58A6FF]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[34px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected && graph ? graph.edges.length : "—"}
            </span>
            <span className="truncate font-mono text-[11px] text-[#8B949E]">
              {connected && graph
                ? `${pad2(graph.nodes.length)} nodes · ${revokedCount} cut`
                : "Not available"}
            </span>
          </div>
        </article>

        <article className={`${CARD_CLASS} aegis-step-in flex flex-col justify-between gap-4 p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Blocked calls (live audit)
            </span>
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#3FB950]" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[34px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? blockedCount : "—"}
            </span>
            <span className="font-mono text-[11px] text-[#7EE787]">
              {connected ? `${audit.length} total logged` : "Not available"}
            </span>
          </div>
        </article>
      </section>

      {/* 4. Exposure Paths + Recommended Revocations & Recent Denials (restored from main) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${CARD_CLASS} flex flex-col gap-4 p-5 lg:col-span-7`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#30363D] pb-3.5">
            <div>
              <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
                Critical attack paths
              </h2>
              <p className="mt-0.5 text-[12px] text-[#8B949E]">
                Shortest graph paths from entry points to critical secrets
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("graph")}
              className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[#58A6FF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            >
              Open map
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {!connected ? (
            <p className="text-[13px] text-[#8B949E]">Not available while disconnected or unauthenticated.</p>
          ) : criticalCount === 0 ? (
            <div className="flex flex-col gap-2 rounded-md border border-[#238636]/40 bg-[#238636]/10 p-4">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#7EE787]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                No agent, user, or device can reach any critical secret.
              </div>
              <p className="text-[12px] text-[#8B949E]">
                {revokedCount > 0
                  ? `${revokedCount} removable connection${revokedCount === 1 ? " is" : "s are"} currently removed on the live map.`
                  : "All critical exposure paths are currently isolated."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] leading-5 text-[#E6EDF3]">
                Across <span className="font-mono text-[#58A6FF]">{overview?.sources.length ?? 0}</span>{" "}
                entry points, paths still reach{" "}
                {criticalCount > 3 ? (
                  <span className="font-mono text-[#FFA198]">{criticalCount} critical secrets</span>
                ) : (
                  <span className="font-mono text-[#FFA198]">
                    {overview?.critical
                      .map((id) => graph?.nodes.find((n) => n.id === id)?.label ?? id)
                      .join(" & ")}
                  </span>
                )}
                .
                {cutCount > 0 && (
                  <span className="text-[#8B949E]">
                    {" "}
                    Suggested fix removes{" "}
                    <span className="font-mono text-[#E6EDF3]">{cutCount}</span>{" "}
                    connection{cutCount === 1 ? "" : "s"} (combined per secret, not guaranteed fewest overall).
                  </span>
                )}
              </p>

              {overview && overview.critical.length > 3 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(showAllSecrets ? overview.critical : overview.critical.slice(0, 4)).map(
                    (id) => (
                      <span
                        key={id}
                        title={graph?.nodes.find((n) => n.id === id)?.label ?? id}
                        className="rounded border border-[#F85149]/35 bg-[#DA3633]/15 px-2 py-0.5 font-mono text-[11px] text-[#FFA198]"
                      >
                        {id}
                      </span>
                    ),
                  )}
                  {overview.critical.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSecrets((v) => !v)}
                      className="rounded border border-[#30363D] bg-[#21262D] px-2 py-0.5 font-mono text-[11px] text-[#58A6FF] hover:bg-[#30363D]"
                    >
                      {showAllSecrets ? "Show fewer" : `+${overview.critical.length - 4} more`}
                    </button>
                  )}
                </div>
              )}

              {overview && overview.paths.length > 0 && (
                <div className="space-y-2 rounded-md border border-[#30363D] bg-[#0D1117] p-3.5">
                  {(showAllPaths ? overview.paths : overview.paths.slice(0, 4)).map(
                    (path, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-[#8B949E]"
                      >
                        {path.map((hop, hopIdx) => (
                          <span key={`${hop}-${hopIdx}`} className="inline-flex items-center gap-1.5">
                            <span
                              className={
                                overview.critical.includes(hop)
                                  ? "text-[#FFA198]"
                                  : hopIdx === 0
                                    ? "text-[#58A6FF]"
                                    : "text-[#E6EDF3]"
                              }
                            >
                              {hop}
                            </span>
                            {hopIdx < path.length - 1 && (
                              <ArrowRight className="h-3 w-3 text-[#6E7681]" aria-hidden="true" />
                            )}
                          </span>
                        ))}
                      </div>
                    ),
                  )}
                  {overview.paths.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPaths((v) => !v)}
                      className="pt-1 text-[12px] font-medium text-[#58A6FF] hover:underline"
                    >
                      {showAllPaths
                        ? "Show fewer paths"
                        : `Show all ${overview.paths.length} critical paths`}
                    </button>
                  )}
                </div>
              )}

              {overview?.message && (
                <p className="flex items-center gap-1.5 text-[12px] text-[#E3B341]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D29922]" aria-hidden="true" />
                  {overview.message}
                </p>
              )}
            </div>
          )}
        </div>

        <div className={`${CARD_CLASS} flex flex-col p-5 lg:col-span-5`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#30363D] pb-3.5">
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
              Recommended revocations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("revocation")}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#58A6FF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            >
              Analyze
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {!connected ? (
            <p className="mt-4 text-[13px] text-[#8B949E]">
              Not available while disconnected or unauthenticated.
            </p>
          ) : (overview?.revocations.length ?? 0) === 0 ? (
            <p className="mt-4 flex items-center gap-2 text-[13px] text-[#7EE787]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              No connections need to be removed right now.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {overview!.revocations.map(([u, v]) => (
                <div
                  key={`${u}->${v}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#F85149]/40 bg-[#DA3633]/10 px-3 py-2 font-mono text-[12px] text-[#FFA198]"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Scissors className="h-3.5 w-3.5 shrink-0 text-[#F85149]" aria-hidden="true" />
                    <span className="truncate">
                      {u} → {v}
                    </span>
                  </span>
                  <StatusBadge tone="gold">Can remove</StatusBadge>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 border-t border-[#30363D] pt-4">
            <h3 className="text-[12px] font-medium text-[#8B949E]">
              Recent denials ({recentDenials.length})
            </h3>
            {recentDenials.length === 0 ? (
              <p className="mt-2 text-[12px] text-[#6E7681]">
                No denied calls recorded in the audit log yet.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5">
                {recentDenials.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenAuditEntry(entry)}
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-[#30363D] bg-[#0D1117] px-3 py-2 text-left text-[12px] transition-colors hover:border-[#484F58] hover:bg-[#21262D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 text-[#E6EDF3]">
                      <ShieldOff className="h-3.5 w-3.5 shrink-0 text-[#F85149]" aria-hidden="true" />
                      <span className="truncate">{getRuleMeta(entry.rule).label}</span>
                      <span className="hidden shrink-0 font-mono text-[10px] text-[#6E7681] sm:inline">
                        {entry.rule}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-[#8B949E]">
                      {entry.tool}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. Decisions by Rule Chart (restored) + Deterministic Guard Spotlight */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className={`${CARD_CLASS} flex flex-col p-5 lg:col-span-7`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#30363D] pb-3.5">
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
              Decisions by rule (live audit)
            </h2>
            <span className="font-mono text-[12px] text-[#8B949E]">
              {connected ? `${audit.length} total` : "N/A"}
            </span>
          </div>
          {ruleChartData.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-center text-[13px] text-[#8B949E]">
              {connected
                ? "No audit events yet. Run a scripted scenario in 2. Simulate to populate this chart."
                : "Not available while disconnected or unauthenticated."}
            </div>
          ) : (
            <div className="mt-4 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ruleChartData} margin={{ top: 8, right: 10, bottom: 8, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#30363D" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: "#8B949E", fontSize: 11 }}
                    axisLine={{ stroke: "#30363D" }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#8B949E", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value) => [value ?? 0, "Decisions"]}
                    labelFormatter={(_label, payload) =>
                      payload && payload[0]?.payload?.rule
                        ? String(payload[0].payload.rule)
                        : ""
                    }
                    contentStyle={{
                      backgroundColor: "#161B22",
                      border: "1px solid #30363D",
                      borderRadius: "6px",
                      fontSize: "12px",
                      color: "#E6EDF3",
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {ruleChartData.map((row, idx) => (
                      <Cell key={idx} fill={row.allowed ? "#3FB950" : "#F85149"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Deterministic Guard Rules Spotlight (unknown state never shows ENFORCED/PAUSED) */}
        <div
          className={`${CARD_CLASS} flex flex-col p-5 lg:col-span-5`}
          onMouseEnter={() => setStackPaused(true)}
          onMouseLeave={() => setStackPaused(false)}
          onFocusCapture={() => setStackPaused(true)}
          onBlurCapture={() => setStackPaused(false)}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
              Deterministic guard rules
            </h2>
            <span className="font-mono text-[11px] text-[#6E7681] tabular-nums">
              {stackPaused ? "Paused" : "Cycling"} · {activeRuleIdx + 1}/{POLICY_RULES.length}
            </span>
          </div>

          <div className="aegis-mask-y relative h-[228px] overflow-hidden px-1">
            <div
              className="flex flex-col gap-3 transition-transform duration-500 ease-[var(--ease-out-expo)] motion-reduce:transition-none"
              style={{ transform: `translateY(${68 - activeRuleIdx * 96}px)` }}
            >
              {POLICY_RULES.map((rule, idx) => {
                const focused = idx === activeRuleIdx;
                const statusUnknown = !connected || guardOn === null;
                const isActive = statusUnknown ? null : rule.alwaysOn || guardOn;
                const shortCode = rule.code.split("_")[0];
                return (
                  <button
                    key={rule.code}
                    type="button"
                    data-active={focused}
                    onMouseEnter={() => setActiveRuleIdx(idx)}
                    onClick={() => onNavigate("guard")}
                    className={`aegis-focus-card flex h-[84px] w-full shrink-0 flex-col justify-center rounded-md border px-4 text-left ${
                      focused
                        ? "border-[#2F81F7] bg-[#21262D]"
                        : "border-[#30363D] bg-[#0D1117] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[#E6EDF3]">
                        {rule.label}{" "}
                        <span className="font-mono text-[10px] text-[#6E7681]">{shortCode}</span>
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[10px] ${
                          isActive === null
                            ? "text-[#8B949E]"
                            : isActive
                              ? "text-[#3FB950]"
                              : "text-[#D29922]"
                        }`}
                      >
                        {isActive === null ? "UNKNOWN" : isActive ? "ENFORCED" : "PAUSED"}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[#8B949E]">
                      {rule.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[#30363D] pt-3 text-[12px]">
            <span className="text-[#8B949E]">No LLM makes allow/block decisions</span>
            <button
              type="button"
              onClick={() => onNavigate("guard")}
              className="inline-flex items-center gap-1 font-medium text-[#58A6FF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
            >
              Manage rules
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 6. Recent Audit Activity Feed */}
      <section className={`${CARD_CLASS} overflow-hidden`}>
        <header className="flex items-center justify-between gap-4 border-b border-[#30363D] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">Recent audit entries</h2>
            <span className="font-mono text-[11px] text-[#8B949E]">
              {connected
                ? "Live"
                : connectionState === "unauthorized"
                  ? "No access code"
                  : "Offline"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("audit")}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] font-medium text-[#58A6FF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7]"
          >
            Full audit
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </header>

        {recentActivity.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#E6EDF3]">
              {connected ? "No tool calls recorded yet" : "Unable to load recent activity"}
            </p>
            <p className="max-w-md text-[12px] text-[#8B949E]">
              {connected
                ? "Run a scripted scenario in 2. Simulate to watch deterministic rules evaluate every tool call."
                : "Resolve the connection message above and click Refresh to load live audit entries."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#30363D]">
            {recentActivity.map((entry) => {
              const meta = getRuleMeta(entry.rule);
              const isNew = newRowIds.has(entry.id);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenAuditEntry(entry)}
                  className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors duration-150 hover:bg-[#21262D]/70 focus-visible:bg-[#21262D] focus-visible:outline-none ${
                    isNew ? "aegis-row-new" : ""
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="shrink-0 font-mono text-[11px] text-[#6E7681] tabular-nums">
                      {formatUtcTime(entry.time)}
                    </span>
                    <span className="truncate font-mono text-[12px] font-medium text-[#E6EDF3]">
                      {entry.agent} → {entry.tool}
                    </span>
                    <span className="hidden truncate text-[12px] text-[#8B949E] md:inline">
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden font-mono text-[11px] text-[#6E7681] tabular-nums sm:inline">
                      {formatLatency(entry.latency_ms)}
                    </span>
                    <span
                      className={`hidden rounded border border-[#30363D] bg-[#0D1117] px-2 py-0.5 font-mono text-[11px] font-medium sm:inline ${
                        entry.allowed ? "text-[#8B949E]" : "text-[#58A6FF]"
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
