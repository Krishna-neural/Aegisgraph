import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Loader2,
  Play,
  RefreshCw,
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

const GH_CARD =
  "rounded-md border border-[#30363D] bg-[#161B22] transition-colors duration-150 hover:border-[#484F58]";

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
  const blockedCount = useMemo(
    () => audit.filter((entry) => !entry.allowed).length,
    [audit],
  );
  const recentActivity = audit.slice(0, 8);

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
    }, 2600);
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
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-5 p-6 sm:p-8">
      {/* Recovery Banner when offline / unauthorized */}
      {!connected && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-[#D29922]/50 bg-[#BB8009]/10 px-5 py-4">
          <div className="flex items-start gap-3">
            {connectionState === "connecting" ? (
              <Loader2 className="mt-0.5 h-5 w-5 animate-spin text-[#58A6FF]" />
            ) : (
              <ShieldAlert className="mt-0.5 h-5 w-5 text-[#D29922]" />
            )}
            <div>
              <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
                {connectionState === "connecting"
                  ? "Connecting to AegisGraph…"
                  : connectionState === "unauthorized"
                    ? "Session token missing or invalid"
                    : "Backend disconnected"}
              </h2>
              <p className="mt-0.5 text-[13px] text-[#D29922]">
                {connectionState === "connecting"
                  ? "Waiting for responses from the local server."
                  : connectionState === "unauthorized"
                    ? "Open the full http://localhost:5173/#admin_token=... link from your terminal, or verify your token in Settings."
                    : error || "Start the local server (python start.py) and retry."}
              </p>
            </div>
          </div>
          {connectionState !== "connecting" && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate("settings")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
              >
                Open diagnostics
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-md bg-[#238636] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#2EA043] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry connection
              </button>
            </div>
          )}
        </section>
      )}

      {/* Top Posture Strip */}
      <section
        aria-label="Workspace posture"
        className={`${GH_CARD} flex flex-wrap items-center justify-between gap-4 px-6 py-4`}
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-md border border-[#30363D] bg-[#0D1117] text-[#58A6FF]">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="text-[11px] text-[#8B949E]">Active organisation / map</div>
              <div className="text-[14px] font-semibold text-[#E6EDF3]">
                {graphSource?.label ?? "Sample Organisation"}
              </div>
            </div>
          </div>

          <span className="hidden h-7 w-px bg-[#30363D] sm:inline-block" aria-hidden="true" />

          <div>
            <div className="text-[11px] text-[#8B949E]">Runtime Guard</div>
            <div className="mt-0.5">
              {!connected || guardOn === null ? (
                <StatusBadge tone="slate">
                  <Shield className="h-3 w-3" />
                  Not available
                </StatusBadge>
              ) : guardOn ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#238636]/60 bg-[#238636]/20 px-2.5 py-0.5 text-[12px] font-medium text-[#3FB950]">
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#3FB950] opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#3FB950]" />
                  </span>
                  Enforcing
                </span>
              ) : (
                <StatusBadge tone="rose">
                  <ShieldOff className="h-3 w-3" />
                  Disabled
                </StatusBadge>
              )}
            </div>
          </div>

          {lastRefresh && (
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

        <button
          type="button"
          onClick={() => onNavigate(nextStepCta.tab)}
          className="inline-flex items-center gap-2 rounded-md border border-[rgba(240,246,252,0.1)] bg-[#238636] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#2EA043]"
        >
          <NextIcon className="h-4 w-4" aria-hidden="true" />
          {nextStepCta.label}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>

      {/* First-Run / First-Win Onboarding Strip */}
      {connected && (audit.length === 0 || !graph || graph.nodes.length === 0) && (
        <section
          aria-label="Quick start actions"
          className={`${GH_CARD} aegis-step-in flex flex-wrap items-center justify-between gap-4 border-[#2F81F7]/50 px-6 py-4`}
        >
          <div>
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
              Get your first win in 30 seconds
            </h2>
            <p className="mt-0.5 text-[12px] text-[#8B949E]">
              Run a simulated prompt-injection attack, restore the sample map, or upload your own JSON graph.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate("simulator")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#F85149]/50 bg-[#DA3633]/15 px-3.5 py-2 text-[12px] font-medium text-[#F85149] transition-colors hover:bg-[#DA3633]/25"
            >
              <Play className="h-3.5 w-3.5" />
              Run Sample Attack
            </button>
            <button
              type="button"
              onClick={onRestoreDefaultGraph}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#8B949E]" />
              Restore Sample Graph
            </button>
            <button
              type="button"
              onClick={onOpenImportJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
            >
              <Upload className="h-3.5 w-3.5 text-[#8B949E]" />
              Import JSON
            </button>
          </div>
        </section>
      )}

      {/* 4 KPI Cards (tabular-nums) */}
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
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Critical secrets reachable
            </span>
            <ShieldAlert
              className={`h-4 w-4 ${
                !connected
                  ? "text-[#6E7681]"
                  : criticalCount > 0
                    ? "text-[#F85149]"
                    : "text-[#3FB950]"
              }`}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[36px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? criticalCount : "—"}
            </span>
            <span
              className={`truncate font-mono text-[11px] ${
                !connected
                  ? "text-[#6E7681]"
                  : criticalCount > 0
                    ? "text-[#F85149]"
                    : "text-[#3FB950]"
              }`}
            >
              {!connected
                ? "Offline"
                : criticalCount > 0
                  ? overview?.critical.slice(0, 2).join(", ")
                  : "Isolated"}
            </span>
          </div>
        </article>

        <article
          style={{ animationDelay: "60ms" }}
          className={`${GH_CARD} aegis-step-in flex flex-col justify-between gap-4 p-5`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#8B949E]">
              High secrets reachable
            </span>
            <Scissors className="h-4 w-4 text-[#D29922]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[36px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? highCount : "—"}
            </span>
            <span className="font-mono text-[11px] text-[#D29922] tabular-nums">
              {connected ? `${cutCount} suggested cuts` : "Offline"}
            </span>
          </div>
        </article>

        <article
          style={{ animationDelay: "120ms" }}
          className={`${GH_CARD} aegis-step-in flex flex-col justify-between gap-4 p-5`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Active connections
            </span>
            <GitBranch className="h-4 w-4 text-[#58A6FF]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[36px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected && graph ? graph.edges.length : "—"}
            </span>
            <span className="font-mono text-[11px] text-[#8B949E] tabular-nums">
              {connected && graph
                ? `${pad2(graph.nodes.length)} nodes · ${revokedCount} cut`
                : "Offline"}
            </span>
          </div>
        </article>

        <article
          style={{ animationDelay: "180ms" }}
          className={`${GH_CARD} aegis-step-in flex flex-col justify-between gap-4 p-5`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#8B949E]">
              Blocked calls (live audit)
            </span>
            <ShieldCheck className="h-4 w-4 text-[#3FB950]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[36px] font-semibold leading-none tracking-tight text-[#E6EDF3] tabular-nums">
              {connected ? blockedCount : "—"}
            </span>
            <span className="font-mono text-[11px] text-[#3FB950] tabular-nums">
              {connected ? `${audit.length} total logged` : "Offline"}
            </span>
          </div>
        </article>
      </section>

      {/* 2-Column Lower Section: Recent Audit Activity + Masked Vertical Rule Stack */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Recent Audit Entries */}
        <div className={`${GH_CARD} flex flex-col overflow-hidden lg:col-span-7`}>
          <header className="flex items-center justify-between border-b border-[#30363D] px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-[#E6EDF3]">Recent audit entries</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenImportJson}
                className="rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
              >
                Import JSON
              </button>
              <button
                type="button"
                onClick={() => onNavigate("audit")}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#58A6FF] hover:underline"
              >
                Full audit
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          {recentActivity.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-12 text-center">
              <p className="text-[14px] font-semibold text-[#E6EDF3]">
                {connected ? "No tool calls recorded yet" : "Unable to load recent activity"}
              </p>
              <p className="max-w-sm text-[12px] text-[#8B949E]">
                {connected
                  ? "Run a sample attack in Simulate to watch deterministic rules evaluate every tool call."
                  : "Start the local server and click Retry."}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#21262D]">
              {recentActivity.map((entry) => {
                const meta = getRuleMeta(entry.rule);
                const isNew = newRowIds.has(entry.id);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onOpenAuditEntry(entry)}
                    className={`flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors duration-150 hover:bg-[#21262D]/60 ${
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
                      <span className="hidden truncate text-[12px] text-[#8B949E] xl:inline">
                        {meta.label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="hidden font-mono text-[11px] text-[#6E7681] tabular-nums sm:inline">
                        {formatLatency(entry.latency_ms)}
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
        </div>

        {/* Right: Framer-style Masked Vertical Trigger/Rule Stack */}
        <div
          className={`${GH_CARD} flex flex-col p-5 lg:col-span-5`}
          onMouseEnter={() => setStackPaused(true)}
          onMouseLeave={() => setStackPaused(false)}
          onFocusCapture={() => setStackPaused(true)}
          onBlurCapture={() => setStackPaused(false)}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-[#E6EDF3]">
              Deterministic guard rules
            </h2>
            <span className="font-mono text-[11px] text-[#6E7681] tabular-nums">
              {stackPaused ? "Paused" : "Cycling"} · {activeRuleIdx + 1}/{POLICY_RULES.length}
            </span>
          </div>

          <div className="aegis-mask-y relative h-[236px] overflow-hidden px-1">
            <div
              className="flex flex-col gap-3 transition-transform duration-700 ease-[var(--ease-out-expo)] motion-reduce:transition-none"
              style={{ transform: `translateY(${72 - activeRuleIdx * 98}px)` }}
            >
              {POLICY_RULES.map((rule, idx) => {
                const focused = idx === activeRuleIdx;
                const active = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
                return (
                  <button
                    key={rule.code}
                    type="button"
                    data-active={focused}
                    onMouseEnter={() => setActiveRuleIdx(idx)}
                    onClick={() => onNavigate("guard")}
                    className={`aegis-focus-card flex h-[86px] shrink-0 w-full flex-col justify-center rounded-md border px-4 text-left ${
                      focused
                        ? "border-[#2F81F7] bg-[#21262D]"
                        : "border-[#30363D] bg-[#0D1117] opacity-70 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-[#E6EDF3]">
                        {rule.label}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[10px] ${
                          active ? "text-[#3FB950]" : "text-[#D29922]"
                        }`}
                      >
                        {active ? "ENFORCED" : "PAUSED"}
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
            <span className="text-[#8B949E]">No AI makes security decisions</span>
            <button
              type="button"
              onClick={() => onNavigate("guard")}
              className="inline-flex items-center gap-1 font-medium text-[#58A6FF] hover:underline"
            >
              Manage rules
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
