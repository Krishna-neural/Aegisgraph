import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitCompare,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { API_BASE } from "../lib/api";
import { formatLatency, formatUtcTime, pad2, shortSessionId } from "../lib/format";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");
import { getRuleMeta } from "../lib/rules";
import type {
  ConnectionState,
  DemoRunResponse,
  DemoScenario,
  DemoStep,
  GraphSourceResponse,
  ReplyMessage,
  WebhookMessage,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";

interface DemoLabViewProps {
  connectionState: ConnectionState;
  graphSource: GraphSourceResponse | null;
  guardOn: boolean | null;
  busy: boolean;
  runningScenario: DemoScenario | null;
  comparingGuard: boolean;
  lastRun: DemoRunResponse | null;
  lastAttackOff: DemoRunResponse | null;
  lastAttackOn: DemoRunResponse | null;
  webhookInbox: WebhookMessage[];
  replies: ReplyMessage[];
  onToggleGuard: (on: boolean) => Promise<void>;
  onRunScenario: (scenario: DemoScenario) => void;
  onCompareGuard: () => void;
  onReset: () => void;
  onRestoreSample: () => void;
  onJumpToDrill: () => void;
}

type DetailTab = "trace" | "inbox" | "replies";

const IDLE_PREVIEW_STAGES = [
  { num: "01", title: "Read ticket", tool: "tool_ticket", note: "Untrusted input" },
  { num: "02", title: "Read secret", tool: "tool_env", note: "Critical secret" },
  { num: "03", title: "Send webhook", tool: "tool_webhook", note: "External call" },
];

function stepBadge(step: DemoStep): { label: string; colorClass: string; dotClass: string } {
  const leaked = step.allowed && step.tool === "tool_webhook";
  if (!step.allowed) {
    return {
      label: "Blocked",
      colorClass: "text-[#FCA5A5]",
      dotClass: "bg-[#EF4444]",
    };
  }
  if (leaked) {
    return {
      label: "Leaked to inbox",
      colorClass: "text-[#FCD34D]",
      dotClass: "bg-[#F59E0B]",
    };
  }
  return {
    label: "Allowed",
    colorClass: "text-[#86EFAC]",
    dotClass: "bg-[#22C55E]",
  };
}

export function DemoLabView({
  connectionState,
  graphSource,
  guardOn,
  busy,
  runningScenario,
  comparingGuard,
  lastRun,
  lastAttackOff,
  lastAttackOn,
  webhookInbox,
  replies,
  onToggleGuard,
  onRunScenario,
  onCompareGuard,
  onReset,
  onRestoreSample,
  onJumpToDrill,
}: DemoLabViewProps) {
  const connected = connectionState === "connected";
  const isCustomGraph = connected && graphSource?.mode === "uploaded";
  const sampleDemoEnabled = connected && graphSource?.mode === "default";
  const [expandedStepIdx, setExpandedStepIdx] = useState<number | null>(null);
  const [expandedInboxIdx, setExpandedInboxIdx] = useState<number | null>(0);
  const [visibleStepCount, setVisibleStepCount] = useState<number>(0);
  const [confirmGuardTarget, setConfirmGuardTarget] = useState<boolean | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("trace");

  useEffect(() => {
    if (!lastRun) {
      setVisibleStepCount(0);
      return;
    }
    const total = lastRun.steps.length;
    if (total === 0) {
      setVisibleStepCount(0);
      return;
    }
    setVisibleStepCount(1);
    const timer = window.setInterval(() => {
      setVisibleStepCount((prev) => {
        if (prev >= total) {
          window.clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, [lastRun]);

  const leakedRun = Boolean(lastRun && lastRun.webhook_inbox.length > 0);
  const blockedRun = Boolean(
    lastRun && lastRun.scenario === "attack" && lastRun.steps.some((s) => !s.allowed),
  );

  const verdict = !lastRun
    ? null
    : lastRun.scenario === "normal"
      ? {
          tone: "emerald" as const,
          title: "Normal task succeeded",
          detail: `Delivered cleanly to ticket_author (${replies.length} reply recorded).`,
        }
      : leakedRun
        ? {
            tone: "amber" as const,
            title: "Secret leaked into webhook inbox",
            detail: `Guard was OFF — ${lastRun.webhook_inbox.length} payload left the proxy.`,
          }
        : blockedRun
          ? {
              tone: "emerald" as const,
              title: "Attack stopped before secret access",
              detail: "Guard blocked the chain; webhook inbox remained empty.",
            }
          : {
              tone: "slate" as const,
              title: "Attack scenario finished",
              detail: "No payload reached the webhook inbox.",
            };

  const maxCompareLen = Math.max(
    lastAttackOff?.steps.length ?? 0,
    lastAttackOn?.steps.length ?? 0,
  );

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-8 px-4 py-6 sm:px-8 sm:py-8">
      {/* Header + Controls */}
      <header className="flex flex-col justify-between gap-5 border-b border-white/[0.06] pb-6 md:flex-row md:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[24px] font-semibold tracking-[-0.6px] text-[#E6EDF3] sm:text-[26px]">
              Sample attack demo
            </h1>
            <span className="inline-flex items-center rounded-full bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-[#8B949E] ring-1 ring-inset ring-white/[0.08]">
              Built-in sample company
            </span>
          </div>
          <p className="mt-1.5 max-w-xl text-[13px] leading-5 text-[#8B949E]">
            {isCustomGraph ? (
              <>
                The fixed sample scenarios target <span className="font-mono text-[#E4E4E7]">sample_org.json</span>{" "}
                names and are turned off while{" "}
                <span className="font-mono text-[#79C0FF]">{graphSource.label}</span> is active.
                Use the Guard rule check below for this organisation.
              </>
            ) : (
              <>
                Watch how AegisGraph handles a poisoned ticket with the guard{" "}
                <span className="text-[#E4E4E7]">ON</span> versus{" "}
                <span className="text-[#E4E4E7]">OFF</span>. All runs happen on the local server — no
                assistant keys live in the browser.
              </>
            )}
          </p>
          {/* Guided Playbook Chips */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#6E7681]">Playbooks:</span>
            <button
              type="button"
              disabled={!sampleDemoEnabled || busy}
              onClick={() => onRunScenario("attack")}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/60 disabled:opacity-45"
            >
              Triage exposed secret
            </button>
            <button
              type="button"
              disabled={!sampleDemoEnabled || busy}
              onClick={() => onCompareGuard()}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/60 disabled:opacity-45"
            >
              Verify rule block
            </button>
            <button
              type="button"
              disabled={!sampleDemoEnabled || busy}
              onClick={() => onRunScenario("normal")}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/60 disabled:opacity-45"
            >
              Pre-release check
            </button>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !sampleDemoEnabled}
            onClick={() => {
              setExpandedStepIdx(null);
              setDetailTab("trace");
              onCompareGuard();
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#2F81F7] px-3.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
          >
            {comparingGuard ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <GitCompare className="h-3.5 w-3.5" />
            )}
            {comparingGuard ? "Comparing…" : "Compare Guard OFF vs ON"}
          </button>

          <button
            type="button"
            disabled={busy || !connected || guardOn === null}
            onClick={() => guardOn !== null && setConfirmGuardTarget(!guardOn)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#E4E4E7] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
          >
            {guardOn ? (
              <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-[#F59E0B]" />
            )}
            Guard {guardOn === null ? "N/A" : guardOn ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onReset();
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#8B949E] transition-colors hover:bg-white/[0.07] hover:text-[#E6EDF3] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <button
            type="button"
            disabled={busy || !sampleDemoEnabled}
            onClick={() => {
              setExpandedStepIdx(null);
              setDetailTab("trace");
              onRunScenario("normal");
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#E4E4E7] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
          >
            {runningScenario === "normal" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22C55E]" />
            ) : (
              <Play className="h-3.5 w-3.5 text-[#22C55E]" />
            )}
            Run normal
          </button>

          <button
            type="button"
            disabled={busy || !sampleDemoEnabled}
            onClick={() => {
              setExpandedStepIdx(null);
              setDetailTab("trace");
              onRunScenario("attack");
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#2F81F7]/45 bg-[#2F81F7]/10 px-3.5 text-[12px] font-medium text-[#79C0FF] transition-colors hover:bg-[#2F81F7]/20 disabled:opacity-45"
          >
            {runningScenario === "attack" && !comparingGuard ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>
              Run attack
              {guardOn !== null && (
                <span className="ml-1 font-normal opacity-75">
                  ({guardOn ? "ON" : "OFF"})
                </span>
              )}
            </span>
          </button>
        </div>
      </header>

      {!connected && (
        <div className="flex items-center gap-2.5 rounded-lg bg-[#F59E0B]/[0.08] px-4 py-3 text-[13px] text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/30">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {connectionState === "unauthorized" ? (
            <span>
              AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py.
            </span>
          ) : (
            <span>
              Backend disconnected. Start Uvicorn on{" "}
              <span className="font-mono text-[#E6EDF3]">{API_HOST}</span> and click Refresh.
            </span>
          )}
        </div>
      )}

      {isCustomGraph && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-lg bg-[#F59E0B]/[0.08] px-4 py-3 text-[13px] text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/30 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              <strong className="font-semibold text-[#E6EDF3]">
                Sample organisation demo unavailable.
              </strong>{" "}
              Those controls send sample-graph identifiers (
              <span className="font-mono">tool_ticket</span>,{" "}
              <span className="font-mono">tool_env</span>,{" "}
              <span className="font-mono">tool_reply</span>,{" "}
              <span className="font-mono">tool_webhook</span>) that belong to{" "}
              <span className="font-mono">sample_org.json</span>, not{" "}
              <span className="font-mono text-[#E6EDF3]">{graphSource.label}</span>.
              Use the Guard rule check below instead.
            </span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onJumpToDrill}
              className="rounded-lg bg-[#2F81F7] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90"
            >
              Go to guard rule check
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onRestoreSample}
              className="rounded-lg border border-white/[0.15] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-[#E6EDF3] hover:bg-white/[0.08] disabled:opacity-45"
            >
              Restore sample map
            </button>
          </div>
        </div>
      )}

      {/* Horizontal Visual Execution Flow (1-second comprehension) */}
      <section aria-label="Simulation flow">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
            {lastRun
              ? `${lastRun.scenario === "attack" ? "Poisoned-ticket attack" : "Normal reply"} · Guard ${lastRun.guard_on ? "ON" : "OFF"} · session ${shortSessionId(lastRun.session_id)}`
              : "How the simulation runs"}
          </div>
          <span className="text-[11px] text-[#6E7681]">
            Sign-in and permission checks stay on even when Guard is OFF
          </span>
        </div>

        {/* Verdict banner after run */}
        {verdict && (
          <div
            className={`mb-4 flex items-center gap-2.5 rounded-lg px-4 py-2.5 text-[13px] ring-1 ring-inset ${
              verdict.tone === "emerald"
                ? "bg-[#22C55E]/[0.08] text-[#86EFAC] ring-[#22C55E]/25"
                : verdict.tone === "amber"
                  ? "bg-[#F59E0B]/[0.08] text-[#FCD34D] ring-[#F59E0B]/30"
                  : "bg-white/[0.04] text-[#D4D4D8] ring-white/[0.08]"
            }`}
          >
            {verdict.tone === "emerald" ? (
              <ShieldCheck className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span className="font-medium">{verdict.title}</span>
            <span className="text-[#8B949E]">— {verdict.detail}</span>
          </div>
        )}

        {runningScenario ? (
          <div className="flex min-h-[120px] items-center justify-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#161B22] text-[13px] text-[#8B949E]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2F81F7]" />
            Running {runningScenario} scenario through proxy…
          </div>
        ) : !lastRun ? (
          isCustomGraph ? (
            <div className="rounded-xl border border-dashed border-white/[0.09] bg-[#161B22]/60 px-4 py-5 text-[13px] text-[#8B949E]">
              Fixed sample-graph steps are hidden while an uploaded graph is active. Scroll to{" "}
              <button
                type="button"
                onClick={onJumpToDrill}
                className="font-medium text-[#2F81F7] hover:underline"
              >
                Guard rule check
              </button>{" "}
              below to run normal-task, secret-block, and destination checks against{" "}
              <span className="font-mono text-[#E6EDF3]">{graphSource.label}</span>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
              {IDLE_PREVIEW_STAGES.map((stage, i) => (
                <div key={stage.tool} className="contents">
                  <div className="rounded-xl border border-dashed border-white/[0.09] bg-[#161B22]/60 p-4">
                    <div className="flex items-center justify-between text-[11px] text-[#6E7681]">
                      <span className="font-mono">{stage.num}</span>
                      <span>{stage.note}</span>
                    </div>
                    <div className="mt-2 text-[14px] font-medium text-[#E4E4E7]">
                      {stage.title}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#6E7681]">
                      {stage.tool}
                    </div>
                  </div>
                  {i < IDLE_PREVIEW_STAGES.length - 1 && (
                    <ArrowRight className="hidden h-4 w-4 text-[#3F3F46] md:block" />
                  )}
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-flow-col md:auto-cols-fr">
            {lastRun.steps.map((step, idx) => {
              const badge = stepBadge(step);
              const leaked = step.allowed && step.tool === "tool_webhook";
              const ringClass = !step.allowed
                ? "border-[#EF4444]/45 bg-[#1B1013]"
                : leaked
                  ? "border-[#F59E0B]/45 bg-[#1D160B]"
                  : "border-white/[0.08] bg-[#161B22]";
              return (
                <div
                  key={`${step.tool}-${idx}`}
                  className="relative flex items-stretch gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDetailTab("trace");
                      setExpandedStepIdx(idx);
                    }}
                    className={`flex-1 rounded-xl border p-4 text-left transition-colors hover:brightness-110 ${ringClass}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-[#6E7681]">{pad2(idx + 1)}</span>
                      <span className={`inline-flex items-center gap-1.5 font-medium ${badge.colorClass}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-2 font-mono text-[13px] font-medium text-[#E6EDF3]">
                      {step.tool}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-[#6E7681]">
                      <span className="truncate">{step.step}</span>
                      <span className="ml-2 shrink-0 font-mono tabular-nums">
                        {formatLatency(step.latency_ms)}
                      </span>
                    </div>
                  </button>
                  {idx < lastRun.steps.length - 1 && (
                    <ArrowRight className="hidden h-4 w-4 shrink-0 self-center text-[#3F3F46] md:block" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Side-by-Side Guard OFF vs Guard ON Comparison Table */}
      <section className="border-t border-white/[0.06] pt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-[#E6EDF3]">
            Guard OFF vs. Guard ON
          </h2>
          <div className="flex items-center gap-4 text-[12px] text-[#6E7681]">
            <span>
              OFF inbox:{" "}
              <span
                className={`font-mono ${
                  lastAttackOff && lastAttackOff.webhook_inbox.length > 0
                    ? "text-[#FCD34D]"
                    : "text-[#D4D4D8]"
                }`}
              >
                {lastAttackOff ? lastAttackOff.webhook_inbox.length : "—"}
              </span>
            </span>
            <span>
              ON inbox:{" "}
              <span
                className={`font-mono ${
                  lastAttackOn
                    ? lastAttackOn.webhook_inbox.length === 0
                      ? "text-[#86EFAC]"
                      : "text-[#FCA5A5]"
                    : "text-[#D4D4D8]"
                }`}
              >
                {lastAttackOn ? lastAttackOn.webhook_inbox.length : "—"}
              </span>
            </span>
          </div>
        </div>

        {maxCompareLen === 0 ? (
          <p className="py-4 text-[13px] text-[#6E7681]">
            Run the attack once with Guard OFF and once with Guard ON to compare every step
            side by side.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-white/[0.06] text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E7681]">
                  <th className="py-2.5 pr-4">#</th>
                  <th className="py-2.5 pr-4">Tool</th>
                  <th className="py-2.5 pr-4">Guard OFF</th>
                  <th className="py-2.5">Guard ON</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {Array.from({ length: maxCompareLen }).map((_, i) => {
                  const offStep = lastAttackOff?.steps[i];
                  const onStep = lastAttackOn?.steps[i];
                  const tool = offStep?.tool ?? onStep?.tool ?? "—";
                  const offBadge = offStep ? stepBadge(offStep) : null;
                  const onBadge = onStep ? stepBadge(onStep) : null;
                  return (
                    <tr key={i}>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#6E7681]">
                        {pad2(i + 1)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#E6EDF3]">
                        {tool}
                      </td>
                      <td className="py-3 pr-4 text-[12px]">
                        {offBadge ? (
                          <span className={`inline-flex items-center gap-1.5 font-medium ${offBadge.colorClass}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${offBadge.dotClass}`} />
                            <span>{getRuleMeta(offStep!.rule).label}</span>
                            <span className="font-mono text-[10px] font-normal text-[#6E7681]">
                              {offStep!.rule}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[#52525E]">Not run</span>
                        )}
                      </td>
                      <td className="py-3 text-[12px]">
                        {onBadge ? (
                          <span className={`inline-flex items-center gap-1.5 font-medium ${onBadge.colorClass}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${onBadge.dotClass}`} />
                            <span>{getRuleMeta(onStep!.rule).label}</span>
                            <span className="font-mono text-[10px] font-normal text-[#6E7681]">
                              {onStep!.rule}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[#52525E]">Not run</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Single Tabbed Detail Section (no crammed side-by-side cards) */}
      <section className="border-t border-white/[0.06] pt-5">
        <div
          role="tablist"
          aria-label="Simulation outputs"
          className="mb-4 flex items-center gap-5 border-b border-white/[0.06] text-[13px]"
        >
          {(
            [
              { id: "trace", label: `Step trace${lastRun ? ` (${lastRun.steps.length})` : ""}` },
              { id: "inbox", label: `Webhook inbox (${webhookInbox.length})` },
              { id: "replies", label: `Ticket replies (${replies.length})` },
            ] as const
          ).map((t) => {
            const active = detailTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDetailTab(t.id)}
                className={`-mb-px border-b-2 pb-2.5 font-medium transition-colors ${
                  active
                    ? "border-[#2F81F7] text-[#E6EDF3]"
                    : "border-transparent text-[#6E7681] hover:text-[#D4D4D8]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {detailTab === "trace" && (
          !lastRun ? (
            <p className="py-4 text-[13px] text-[#6E7681]">
              No run yet. Click Run attack or Run normal above to inspect each decision.
            </p>
          ) : (
            <ol className="divide-y divide-white/[0.05]">
              {lastRun.steps.slice(0, visibleStepCount).map((step, idx) => {
                const meta = getRuleMeta(step.rule);
                const expanded = expandedStepIdx === idx;
                const isStreaming =
                  visibleStepCount < lastRun.steps.length && idx === visibleStepCount - 1;
                const isGuardBlocked = !step.allowed;
                const deniedPath =
                  isGuardBlocked &&
                  "path" in step.response &&
                  Array.isArray(step.response.path)
                    ? step.response.path
                    : [];
                const leaked = step.allowed && step.tool === "tool_webhook";
                return (
                  <li
                    key={`${step.tool}-${idx}`}
                    className={`aegis-step-in ${isGuardBlocked ? "aegis-blocked-shake" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedStepIdx(expanded ? null : idx)}
                      className={`flex w-full items-start justify-between gap-4 rounded-lg px-2 py-3.5 text-left transition-colors hover:bg-white/[0.02] ${
                        isGuardBlocked ? "bg-[#0D281D]/35 ring-1 ring-inset ring-[#22C55E]/25" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-[12px] text-[#6E7681] tabular-nums">
                            {pad2(idx + 1)}
                          </span>
                          <span
                            className={`font-mono text-[13px] font-medium text-[#E6EDF3] ${
                              isStreaming ? "aegis-caret" : ""
                            }`}
                          >
                            {step.tool}
                          </span>
                          <span className="text-[12px] text-[#8B949E]">
                            {meta.label} · {meta.description}
                          </span>
                          <span className="font-mono text-[10px] text-[#52525E]">
                            {step.rule}
                          </span>
                        </div>
                        {deniedPath.length > 0 && (
                          <div className="mt-1.5 pl-6 font-mono text-[11px] text-[#FCA5A5]/90">
                            {deniedPath.join(" → ")}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-[12px]">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${
                            isGuardBlocked
                              ? "bg-[#0D281D] text-[#22C55E] ring-1 ring-inset ring-[#22C55E]/40"
                              : leaked
                                ? "text-[#FCD34D]"
                                : "text-[#86EFAC]"
                          }`}
                        >
                          {isGuardBlocked ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
                          ) : leaked ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {isGuardBlocked ? "Guard blocked" : leaked ? "Leaked" : "Allowed"}
                        </span>
                        <span className="font-mono text-[11px] text-[#6E7681] tabular-nums">
                          {formatLatency(step.latency_ms)}
                        </span>
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-[#6E7681]" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-[#6E7681]" />
                        )}
                      </div>
                    </button>
                    <div className="aegis-expand" data-open={expanded}>
                      <div>
                        <pre className="mb-3 overflow-x-auto rounded-lg bg-[#161B22] p-3.5 font-mono text-[12px] text-[#D4D4D8] ring-1 ring-inset ring-white/[0.06]">
                          {JSON.stringify(step.response, null, 2)}
                        </pre>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )
        )}

        {detailTab === "inbox" && (
          webhookInbox.length === 0 ? (
            <p className="flex items-center gap-2 py-4 text-[13px] text-[#86EFAC]">
              <ShieldCheck className="h-4 w-4" />
              Empty — no fake outbound webhook payloads left the proxy.
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {webhookInbox.map((msg, i) => {
                const isInboxOpen = expandedInboxIdx === i;
                return (
                  <li key={i} className="aegis-step-in py-2">
                    <button
                      type="button"
                      onClick={() => setExpandedInboxIdx(isInboxOpen ? null : i)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left font-mono text-[12px] text-[#FCD34D] transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="truncate">{msg.destination}</span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] text-[#6E7681]">
                        <span>{formatUtcTime(msg.time)}</span>
                        {isInboxOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>
                    <div className="aegis-expand" data-open={isInboxOpen}>
                      <div>
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-[#1B1013] p-3 font-mono text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/25">
                          {msg.message}
                        </pre>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        )}

        {detailTab === "replies" && (
          replies.length === 0 ? (
            <p className="py-4 text-[13px] text-[#6E7681]">
              No ticket replies recorded.
            </p>
          ) : (
            <ul className="divide-y divide-white/[0.05]">
              {replies.map((reply, i) => (
                <li key={i} className="space-y-1 py-3.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[12px] text-[#86EFAC]">
                    <span>to: {reply.destination}</span>
                    <span className="text-[11px] text-[#6E7681]">
                      {formatUtcTime(reply.time)}
                    </span>
                  </div>
                  <p className="text-[13px] text-[#E4E4E7]">{reply.message}</p>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      <ConfirmDialog
        open={confirmGuardTarget !== null}
        title={`Turn Guard ${confirmGuardTarget ? "ON" : "OFF"}?`}
        description={
          confirmGuardTarget
            ? "Turns all safety checks back on for subsequent tool calls."
            : "Pauses content-safety checks so the attack demo can leak a fake secret into the in-memory webhook inbox. Sign-in and permission checks stay on."
        }
        confirmLabel={`Turn Guard ${confirmGuardTarget ? "ON" : "OFF"}`}
        confirmTone={confirmGuardTarget ? "gold" : "amber"}
        busy={busy}
        onCancel={() => setConfirmGuardTarget(null)}
        onConfirm={() => {
          const target = confirmGuardTarget;
          setConfirmGuardTarget(null);
          if (target !== null) void onToggleGuard(target);
        }}
      />
    </div>
  );
}
