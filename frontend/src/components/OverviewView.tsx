import { useMemo, useState } from "react";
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
  CheckCircle2,
  Clock,
  FlaskConical,
  GitBranch,
  Loader2,
  RefreshCw,
  RotateCcw,
  Scissors,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import { API_BASE } from "../lib/api";
import { formatDateTime, formatLatency, formatUtcTime, pad2 } from "../lib/format";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");
import { getRuleMeta } from "../lib/rules";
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
  error: string | null;
  lastRefresh: string | null;
  guardOn: boolean | null;
  graph: GraphResponse | null;
  graphSource: GraphSourceResponse | null;
  overview: OverviewResponse | null;
  audit: AuditEntry[];
  busy: boolean;
  onRetry: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenAuditEntry: (entry: AuditEntry) => void;
  onOpenImportJson: () => void;
  onRestoreDefaultGraph: () => void;
}

export function OverviewView({
  connectionState,
  error,
  lastRefresh,
  guardOn,
  graph,
  graphSource,
  overview,
  audit,
  busy,
  onRetry,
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

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-8 p-6 sm:p-8">
      {/* Editorial Hero Risk Section (Stitch layout) */}
      <section
        aria-labelledby="overview-hero-heading"
        className="flex flex-col justify-between gap-6 border-b border-[#25252B] pb-8 pt-1 lg:flex-row lg:items-end"
      >
        {connectionState === "connecting" ? (
          <div className="flex items-start gap-3">
            <Loader2 className="mt-1 h-5 w-5 animate-spin text-[#E2B96F]" />
            <div>
              <StatusBadge tone="slate">
                <Loader2 className="h-3 w-3 animate-spin" />
                Connecting
              </StatusBadge>
              <h1
                id="overview-hero-heading"
                className="mt-3 text-[26px] font-semibold leading-9 tracking-[-0.5px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]"
              >
                Connecting to the local AegisGraph backend…
              </h1>
              <p className="mt-2 text-[14px] text-[#9E9EA9]">
                Waiting for live responses from <span className="font-mono text-[#F4F4F5]">/graph</span>,{" "}
                <span className="font-mono text-[#F4F4F5]">/overview</span>, and{" "}
                <span className="font-mono text-[#F4F4F5]">/guard</span>.
              </p>
            </div>
          </div>
        ) : connectionState === "unauthorized" ? (
          <>
            <div className="flex max-w-3xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge tone="amber">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  No access code
                </StatusBadge>
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[#9E9EA9]">
                  <Clock className="h-3.5 w-3.5" />
                  {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
                </span>
              </div>
              <h1
                id="overview-hero-heading"
                className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]"
              >
                AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py.
              </h1>
              <p className="text-[14px] leading-[22px] text-[#9E9EA9]">
                The local server at <span className="font-mono text-[#F4F4F5]">{API_HOST}</span> answered, but rejected this tab&apos;s request. Paste the full link from the terminal into this tab, or open it directly.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={onRetry}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-5 py-3 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                Reconnect
              </button>
            </div>
          </>
        ) : !connected ? (
          <>
            <div className="flex max-w-3xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge tone="amber">
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  Backend offline
                </StatusBadge>
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[#9E9EA9]">
                  <Clock className="h-3.5 w-3.5" />
                  {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
                </span>
              </div>
              <h1
                id="overview-hero-heading"
                className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]"
              >
                AegisGraph can&apos;t verify current risk while the local backend is disconnected.
              </h1>
              <p className="text-[14px] leading-[22px] text-[#9E9EA9]">
                Start Uvicorn on <span className="font-mono text-[#F4F4F5]">{API_HOST}</span> and retry to load live graph exposure, Guard status, and audit telemetry.
              </p>
              {error && (
                <p className="font-mono text-[12px] text-[#FCA5A5]">{error}</p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={onRetry}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-5 py-3 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
                Reconnect
              </button>
            </div>
          </>
        ) : criticalCount > 0 ? (
          <>
            <div className="flex max-w-3xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge tone="rose">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {criticalCount} critical exposure{criticalCount === 1 ? "" : "s"}
                </StatusBadge>
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[#9E9EA9]">
                  <Clock className="h-3.5 w-3.5" />
                  Last refresh: {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
                </span>
                {graphSource && (
                  <StatusBadge tone={graphSource.mode === "uploaded" ? "gold" : "slate"}>
                    {graphSource.mode === "uploaded"
                      ? `Uploaded: ${graphSource.label}`
                      : `Graph: ${graphSource.label}`}
                  </StatusBadge>
                )}
                {graphSource?.mode === "uploaded" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onRestoreDefaultGraph}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#E2B96F] hover:underline disabled:opacity-45"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore default
                  </button>
                )}
              </div>
              <h1
                id="overview-hero-heading"
                className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[#F4F4F5] sm:text-[28px] sm:leading-[36px]"
              >
                Across <span className="font-mono text-[#E2B96F]">{overview?.sources.length ?? 0}</span>{" "}
                entry points, paths still reach{" "}
                {criticalCount > 3 ? (
                  <span className="font-mono text-[#FCA5A5]">
                    {criticalCount} critical secrets
                  </span>
                ) : (
                  <span className="font-mono text-[#FCA5A5]">
                    {overview?.critical
                      .map((id) => graph?.nodes.find((n) => n.id === id)?.label ?? id)
                      .join(" & ")}
                  </span>
                )}
                .
              </h1>
              {overview && criticalCount > 3 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(showAllSecrets ? overview.critical : overview.critical.slice(0, 4)).map(
                    (id) => (
                      <span
                        key={id}
                        title={graph?.nodes.find((n) => n.id === id)?.label ?? id}
                        className="rounded border border-[#EF4444]/35 bg-[#2C1116] px-2 py-0.5 font-mono text-[11px] text-[#FCA5A5]"
                      >
                        {id}
                      </span>
                    ),
                  )}
                  {overview.critical.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSecrets((v) => !v)}
                      className="rounded border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-[#E2B96F] hover:bg-white/[0.08]"
                    >
                      {showAllSecrets
                        ? "Show fewer"
                        : `+${overview.critical.length - 4} more`}
                    </button>
                  )}
                </div>
              )}
              <p className="text-[14px] leading-[22px] text-[#9E9EA9]">
                {guardOn
                  ? "The guard is on and enforcing all safety rules."
                  : "The guard is off. Only sign-in and permission checks remain on."}{" "}
                {cutCount > 0 && (
                  <>
                    Suggested fix removes{" "}
                    <span className="font-mono text-[#F4F4F5]">{cutCount}</span>{" "}
                    connection{cutCount === 1 ? "" : "s"} to disconnect removable access
                    (when multiple secrets are combined, this may not be the fewest possible).
                  </>
                )}
              </p>
              {overview && overview.paths.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {(showAllPaths ? overview.paths : overview.paths.slice(0, 3)).map(
                    (path, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-[#9E9EA9]"
                      >
                        {path.map((hop, hopIdx) => (
                          <span key={`${hop}-${hopIdx}`} className="inline-flex items-center gap-1.5">
                            <span
                              className={
                                overview.critical.includes(hop)
                                  ? "text-[#FCA5A5]"
                                  : hopIdx === 0
                                    ? "text-[#E2B96F]"
                                    : "text-[#F4F4F5]"
                              }
                            >
                              {hop}
                            </span>
                            {hopIdx < path.length - 1 && (
                              <ArrowRight className="h-3 w-3 text-[#52525E]" />
                            )}
                          </span>
                        ))}
                      </div>
                    ),
                  )}
                  {overview.paths.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPaths((v) => !v)}
                      className="pt-0.5 text-[12px] font-medium text-[#E2B96F] hover:underline"
                    >
                      {showAllPaths
                        ? "Show fewer paths"
                        : `Show all ${overview.paths.length} critical paths`}
                    </button>
                  )}
                </div>
              )}
              {overview?.message && (
                <p className="flex items-center gap-1.5 text-[13px] text-[#FCD34D]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
                  {overview.message}
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenImportJson}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-3 text-[14px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:border-[#E2B96F]/70 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
              >
                <Upload className="h-4 w-4 text-[#E2B96F]" />
                Upload JSON
              </button>
              <button
                type="button"
                onClick={() => onNavigate("revocation")}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-5 py-3 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
              >
                <Scissors className="h-4 w-4" />
                Review cuts
              </button>
              <button
                type="button"
                onClick={() => onNavigate("simulator")}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-3 text-[14px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
              >
                <FlaskConical className="h-4 w-4 text-[#E2B96F]" />
                Run demo
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex max-w-3xl flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge tone="emerald">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Paths severed
                </StatusBadge>
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-[#9E9EA9]">
                  <Clock className="h-3.5 w-3.5" />
                  Last refresh: {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
                </span>
                {graphSource && (
                  <StatusBadge tone={graphSource.mode === "uploaded" ? "gold" : "slate"}>
                    {graphSource.mode === "uploaded"
                      ? `Uploaded: ${graphSource.label}`
                      : `Graph: ${graphSource.label}`}
                  </StatusBadge>
                )}
                {graphSource?.mode === "uploaded" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onRestoreDefaultGraph}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#E2B96F] hover:underline disabled:opacity-45"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore default
                  </button>
                )}
              </div>
              <h1
                id="overview-hero-heading"
                className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]"
              >
                No <span className="font-mono text-[#E2B96F]">agent</span>,{" "}
                <span className="font-mono text-[#E2B96F]">user</span>, or{" "}
                <span className="font-mono text-[#E2B96F]">device</span> can reach any critical secret.
              </h1>
              <p className="text-[14px] leading-[22px] text-[#9E9EA9]">
                {revokedCount > 0
                  ? `${revokedCount} cuttable connection${revokedCount === 1 ? " is" : "s are"} currently removed on the live map.`
                  : "All critical exposure paths are currently isolated."}{" "}
                {guardOn
                  ? "The guard is on."
                  : "The guard is off. Sign-in and permission checks stay on."}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenImportJson}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-3 text-[14px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:border-[#E2B96F]/70 hover:bg-[#1E1E24]"
              >
                <Upload className="h-4 w-4 text-[#E2B96F]" />
                Upload JSON
              </button>
              <button
                type="button"
                onClick={() => onNavigate("simulator")}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-5 py-3 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
              >
                <FlaskConical className="h-4 w-4" />
                Run attack demo
              </button>
            </div>
          </>
        )}
      </section>

      {/* Hairline-Divided 3-Column Hero Metric Strip (Stitch signature component) */}
      <section
        aria-label="Key security metrics"
        className="grid grid-cols-1 divide-y divide-[#25252B] rounded-xl border border-[#25252B] bg-[#101013] md:grid-cols-3 md:divide-x md:divide-y-0"
      >
        <article className="flex flex-col justify-between gap-6 p-7">
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium tracking-[0.25px] text-[#9E9EA9]">
              Critical secrets reachable
            </h2>
            <ShieldAlert
              className={`h-[18px] w-[18px] ${
                !connected
                  ? "text-[#9E9EA9]"
                  : criticalCount > 0
                    ? "text-[#EF4444]"
                    : "text-[#22C55E]"
              }`}
              aria-hidden="true"
            />
          </header>
          <div className="flex items-end justify-between gap-3">
            <span className="font-sans text-[52px] font-semibold leading-[56px] tracking-[-1.5px] text-[#F4F4F5] tabular-nums">
              {connected ? criticalCount : "—"}
            </span>
            <span
              title={
                connected && criticalCount > 0
                  ? overview?.critical.join(", ")
                  : undefined
              }
              className={`max-w-[200px] truncate font-mono text-[12px] ${
                !connected
                  ? "text-[#9E9EA9]"
                  : criticalCount > 0
                    ? "text-[#FCA5A5]"
                    : "text-[#86EFAC]"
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

        <article className="flex flex-col justify-between gap-6 p-7">
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium tracking-[0.25px] text-[#9E9EA9]">
              Active connections
            </h2>
            <GitBranch className="h-[18px] w-[18px] text-[#E2B96F]" aria-hidden="true" />
          </header>
          <div className="flex items-end justify-between gap-3">
            <span className="font-sans text-[52px] font-semibold leading-[56px] tracking-[-1.5px] text-[#F4F4F5] tabular-nums">
              {connected && graph ? graph.edges.length : "—"}
            </span>
            <span className="text-right font-mono text-[12px] text-[#9E9EA9]">
              {connected && graph
                ? `${pad2(graph.nodes.length)} nodes · ${revokedCount} revoked`
                : "Not available"}
            </span>
          </div>
        </article>

        <article className="flex flex-col justify-between gap-6 p-7">
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[12px] font-medium tracking-[0.25px] text-[#9E9EA9]">
              Blocked calls (live audit)
            </h2>
            <ShieldCheck className="h-[18px] w-[18px] text-[#22C55E]" aria-hidden="true" />
          </header>
          <div className="flex items-end justify-between gap-3">
            <span className="font-sans text-[52px] font-semibold leading-[56px] tracking-[-1.5px] text-[#F4F4F5] tabular-nums">
              {connected ? blockedCount : "—"}
            </span>
            <span className="font-mono text-[12px] text-[#86EFAC]">
              {connected ? `${audit.length} total logged` : "Not available"}
            </span>
          </div>
        </article>
      </section>

      {/* Secondary Status Strip (preserves all metadata from previous Overview + separate high secret count) */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-lg border border-[#25252B] bg-[#101013] px-4 py-3">
          <div className="text-[11px] text-[#9E9EA9]">Connection</div>
          <div className="mt-1.5">
            {connected ? (
              <StatusBadge tone="emerald">
                <Wifi className="h-3 w-3" />
                Connected
              </StatusBadge>
            ) : connectionState === "connecting" ? (
              <StatusBadge tone="slate">
                <Loader2 className="h-3 w-3 animate-spin" />
                Connecting
              </StatusBadge>
            ) : connectionState === "unauthorized" ? (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3 w-3" />
                No access code
              </StatusBadge>
            ) : (
              <StatusBadge tone="rose">
                <WifiOff className="h-3 w-3" />
                Offline
              </StatusBadge>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#25252B] bg-[#101013] px-4 py-3">
          <div className="text-[11px] text-[#9E9EA9]">Guard state</div>
          <div className="mt-1.5">
            {!connected || guardOn === null ? (
              <StatusBadge tone="slate">
                <Shield className="h-3 w-3" />
                Not available
              </StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="emerald">
                <ShieldCheck className="h-3 w-3" />
                ON
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3 w-3" />
                OFF
              </StatusBadge>
            )}
          </div>
        </div>

        <div
          className="rounded-lg border border-[#25252B] bg-[#101013] px-4 py-3"
          title={
            connected && highCount > 0 ? overview?.high.join(", ") : undefined
          }
        >
          <div className="text-[11px] text-[#9E9EA9]">High secrets reachable</div>
          <div
            className={`mt-1 font-mono text-[18px] font-semibold tabular-nums ${
              !connected
                ? "text-[#9E9EA9]"
                : highCount > 0
                  ? "text-[#FCD34D]"
                  : "text-[#F4F4F5]"
            }`}
          >
            {connected ? pad2(highCount) : "—"}
          </div>
        </div>

        <div className="rounded-lg border border-[#25252B] bg-[#101013] px-4 py-3">
          <div className="text-[11px] text-[#9E9EA9]">Fixes suggested</div>
          <div className="mt-1 font-mono text-[18px] font-semibold text-[#E2B96F] tabular-nums">
            {connected ? pad2(cutCount) : "—"}
          </div>
        </div>

        <div className="rounded-lg border border-[#25252B] bg-[#101013] px-4 py-3">
          <div className="text-[11px] text-[#9E9EA9]">Nodes in graph</div>
          <div className="mt-1 font-mono text-[18px] font-semibold text-[#F4F4F5] tabular-nums">
            {connected && graph ? pad2(graph.nodes.length) : "—"}
          </div>
        </div>
      </section>

      {/* Recommended Revocations + Live Audit Chart */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col rounded-xl border border-[#25252B] bg-[#101013] p-6">
          <div className="flex items-center justify-between gap-2 border-b border-[#25252B] pb-4">
            <h2 className="text-[16px] font-semibold text-[#F4F4F5]">
              Recommended revocations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate("revocation")}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#E2B96F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
            >
              Analyze
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {!connected ? (
            <p className="mt-4 text-[13px] text-[#9E9EA9]">
              {connectionState === "unauthorized"
                ? "Open the link with the access code to view suggested fixes."
                : "Not available while disconnected."}
            </p>
          ) : (overview?.revocations.length ?? 0) === 0 ? (
            <p className="mt-4 flex items-center gap-2 text-[13px] text-[#86EFAC]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              No connections need to be removed right now.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {overview!.revocations.map(([u, v]) => (
                <div
                  key={`${u}->${v}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#EF4444]/40 bg-[#2C1116] px-3.5 py-2.5 font-mono text-[13px] text-[#FCA5A5]"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Scissors className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                    {u} → {v}
                  </span>
                  <StatusBadge tone="gold">Can remove</StatusBadge>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 border-t border-[#25252B] pt-4">
            <h3 className="text-[12px] font-medium tracking-[0.25px] text-[#9E9EA9]">
              Recent denials ({recentDenials.length})
            </h3>
            {recentDenials.length === 0 ? (
              <p className="mt-2 text-[13px] text-[#9E9EA9]">
                No denied calls recorded in the audit log yet.
              </p>
            ) : (
              <div className="mt-2.5 space-y-1.5">
                {recentDenials.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenAuditEntry(entry)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-left text-[12px] transition-colors duration-150 hover:bg-[#1E1E24]"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 text-[#E2B96F]">
                      <ShieldOff className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                      <span className="truncate">{getRuleMeta(entry.rule).label}</span>
                      <span className="hidden shrink-0 font-mono text-[10px] text-[#71717A] sm:inline">
                        {entry.rule}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[#9E9EA9]">
                      {entry.tool}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-[#25252B] bg-[#101013] p-6">
          <div className="flex items-center justify-between border-b border-[#25252B] pb-4">
            <h2 className="text-[16px] font-semibold text-[#F4F4F5]">
              Decisions by rule (live audit)
            </h2>
            <span className="font-mono text-[12px] text-[#9E9EA9]">
              {audit.length} total
            </span>
          </div>
          {ruleChartData.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-center text-[13px] text-[#9E9EA9]">
              No audit events yet. Run a demo in Test Lab to populate this chart.
            </div>
          ) : (
            <div className="mt-4 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ruleChartData} margin={{ top: 8, right: 10, bottom: 8, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#25252B" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: "#9E9EA9", fontSize: 11 }}
                    axisLine={{ stroke: "#25252B" }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#9E9EA9", fontSize: 11 }}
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
                      backgroundColor: "#101013",
                      border: "1px solid #52525E",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#F4F4F5",
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {ruleChartData.map((row, idx) => (
                      <Cell key={idx} fill={row.allowed ? "#22C55E" : "#EF4444"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Recent Activity Feed (Stitch overview list design) */}
      <section className="overflow-hidden rounded-xl border border-[#25252B] bg-[#101013]">
        <header className="flex items-center justify-between gap-4 border-b border-[#25252B] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-semibold text-[#F4F4F5]">Recent activity</h2>
            <span className="font-mono text-[12px] text-[#9E9EA9]">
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
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[12px] font-medium text-[#E2B96F] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
          >
            View full audit
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </header>

        {recentActivity.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <p className="text-[15px] font-semibold text-[#F4F4F5]">
              {connected ? "No tool calls recorded yet" : "Unable to load recent activity"}
            </p>
            <p className="max-w-md text-[13px] text-[#9E9EA9]">
              {connected
                ? "Run the attack or normal demo in Test Lab to see how AegisGraph evaluates agent tool calls in real time."
                : connectionState === "unauthorized"
                  ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
                  : "Backend disconnected. Start the local server and click Refresh."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#25252B]">
            {recentActivity.map((entry) => {
              const meta = getRuleMeta(entry.rule);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onOpenAuditEntry(entry)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors duration-150 hover:bg-[#16161A] focus-visible:bg-[#1E1E24] focus-visible:outline-none"
                >
                  <div className="flex min-w-0 items-center gap-4">
                    <span className="shrink-0 font-mono text-[12px] text-[#9E9EA9] tabular-nums">
                      {formatUtcTime(entry.time)}
                    </span>
                    <span className="truncate font-mono text-[13px] font-medium text-[#F4F4F5]">
                      {entry.agent} → {entry.tool}
                    </span>
                    <span className="hidden truncate text-[13px] text-[#9E9EA9] md:inline">
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="hidden font-mono text-[12px] text-[#9E9EA9] tabular-nums sm:inline">
                      {formatLatency(entry.latency_ms)}
                    </span>
                    <span
                      className={`rounded border border-[#25252B] bg-[#1E1E24] px-2 py-0.5 font-mono text-[12px] font-medium ${
                        entry.allowed ? "text-[#9E9EA9]" : "text-[#E2B96F]"
                      }`}
                    >
                      {entry.rule}
                    </span>
                    <StatusBadge tone={entry.allowed ? "emerald" : "rose"}>
                      {entry.allowed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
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
