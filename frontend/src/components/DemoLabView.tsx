import { useState } from "react";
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
  ShieldOff,
} from "lucide-react";
import { formatLatency, formatUtcTime, pad2, shortSessionId } from "../lib/format";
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
      colorClass: "text-[#FFA198]",
      dotClass: "bg-[#F85149]",
    };
  }
  if (leaked) {
    return {
      label: "Leaked to inbox",
      colorClass: "text-[#E3B341]",
      dotClass: "bg-[#D29922]",
    };
  }
  return {
    label: "Allowed",
    colorClass: "text-[#7EE787]",
    dotClass: "bg-[#3FB950]",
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
  const [confirmGuardTarget, setConfirmGuardTarget] = useState<boolean | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("trace");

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
                The fixed sample scenarios target <span className="font-mono text-[#E6EDF3]">sample_org.json</span>{" "}
                names and are turned off while{" "}
                <span className="font-mono text-[#79C0FF]">{graphSource.label}</span> is active.
                Use the Guard rule check below for this organisation.
              </>
            ) : (
              <>
                Scripted scenarios with simulated tool execution. Watch how AegisGraph handles a poisoned ticket with the guard{" "}
                <span className="text-[#E6EDF3]">ON</span> versus{" "}
                <span className="text-[#E6EDF3]">OFF</span>. All runs happen on the local server — no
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
              onClick={() => {
                setExpandedStepIdx(null);
                setDetailTab("trace");
                onRunScenario("attack");
              }}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/70 disabled:opacity-45"
            >
              Triage exposed secret
            </button>
            <button
              type="button"
              disabled={!sampleDemoEnabled || busy}
              onClick={() => {
                setExpandedStepIdx(null);
                setDetailTab("trace");
                onCompareGuard();
              }}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/70 disabled:opacity-45"
            >
              Verify rule block
            </button>
            <button
              type="button"
              disabled={!sampleDemoEnabled || busy}
              onClick={() => {
                setExpandedStepIdx(null);
                setDetailTab("trace");
                onRunScenario("normal");
              }}
              className="rounded-full border border-[#30363D] bg-[#161B22] px-3 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#2F81F7]/70 disabled:opacity-45"
            >
              Pre-release check
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !sampleDemoEnabled}
            onClick={() => {
              setExpandedStepIdx(null);
              setDetailTab("trace");
              onCompareGuard();
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#1F6FEB] px-3.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-45"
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
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
          >
            {guardOn ? (
              <ShieldCheck className="h-3.5 w-3.5 text-[#3FB950]" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-[#D29922]" />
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
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:bg-white/[0.07] disabled:opacity-45"
          >
            {runningScenario === "normal" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3FB950]" />
            ) : (
              <Play className="h-3.5 w-3.5 text-[#3FB950]" />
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
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#2F81F7]/45 bg-[#1F6FEB]/15 px-3.5 text-[12px] font-medium text-[#79C0FF] transition-colors hover:bg-[#1F6FEB]/25 disabled:opacity-45"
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

      {isCustomGraph && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-lg bg-[#D29922]/[0.08] px-4 py-3 text-[13px] text-[#E3B341] ring-1 ring-inset ring-[#D29922]/30 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D29922]" />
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onJumpToDrill}
              className="rounded-lg bg-[#1F6FEB] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90"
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
                ? "bg-[#3FB950]/[0.08] text-[#7EE787] ring-[#3FB950]/25"
                : verdict.tone === "amber"
                  ? "bg-[#D29922]/[0.08] text-[#E3B341] ring-[#D29922]/30"
                  : "bg-white/[0.04] text-[#C9D1D9] ring-white/[0.08]"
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
          <div className="flex min-h-[120px] items-center justify-center gap-2.5 rounded-md border border-white/[0.06] bg-[#161B22] text-[13px] text-[#8B949E]">
            <Loader2 className="h-4 w-4 animate-spin text-[#58A6FF]" />
            Running {runningScenario} scenario through proxy…
          </div>
        ) : !lastRun ? (
          isCustomGraph ? (
            <div className="rounded-md border border-dashed border-white/[0.09] bg-[#161B22]/60 px-4 py-5 text-[13px] text-[#8B949E]">
              Fixed sample-graph steps are hidden while an uploaded graph is active. Scroll to{" "}
              <button
                type="button"
                onClick={onJumpToDrill}
                className="font-medium text-[#58A6FF] hover:underline"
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
                  <div className="rounded-md border border-dashed border-white/[0.09] bg-[#161B22]/60 p-4">
                    <div className="flex items-center justify-between text-[11px] text-[#6E7681]">
                      <span className="font-mono">{stage.num}</span>
                      <span>{stage.note}</span>
                    </div>
                    <div className="mt-2 text-[14px] font-medium text-[#E6EDF3]">
                      {stage.title}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#6E7681]">
                      {stage.tool}
                    </div>
                  </div>
                  {i < IDLE_PREVIEW_STAGES.length - 1 && (
                    <ArrowRight className="hidden h-4 w-4 text-[#484F58] md:block" />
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
                ? "border-[#F85149]/45 bg-[#2D1215]"
                : leaked
                  ? "border-[#D29922]/45 bg-[#2B2109]"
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
                    className={`flex-1 rounded-md border p-4 text-left transition-colors hover:brightness-110 ${ringClass}`}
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
                    <ArrowRight className="hidden h-4 w-4 shrink-0 self-center text-[#484F58] md:block" />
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
                    ? "text-[#E3B341]"
                    : "text-[#C9D1D9]"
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
                      ? "text-[#7EE787]"
                      : "text-[#FFA198]"
                    : "text-[#C9D1D9]"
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
                          <span className="text-[#484F58]">Not run</span>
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
                          <span className="text-[#484F58]">Not run</span>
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
                    : "border-transparent text-[#6E7681] hover:text-[#C9D1D9]"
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
              {lastRun.steps.map((step, idx) => {
                const meta = getRuleMeta(step.rule);
                const expanded = expandedStepIdx === idx;
                const deniedPath =
                  !step.allowed &&
                  "path" in step.response &&
                  Array.isArray(step.response.path)
                    ? step.response.path
                    : [];
                const leaked = step.allowed && step.tool === "tool_webhook";
                return (
                  <li
                    key={`${step.tool}-${idx}`}
                    className={`aegis-step-in ${!step.allowed ? "aegis-blocked-shake" : ""}`}
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedStepIdx(expanded ? null : idx)}
                      className="flex w-full items-start justify-between gap-4 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-[12px] text-[#6E7681]">
                            {pad2(idx + 1)}
                          </span>
                          <span className="font-mono text-[13px] font-medium text-[#E6EDF3]">
                            {step.tool}
                          </span>
                          <span className="text-[12px] text-[#8B949E]">
                            {meta.label} · {meta.description}
                          </span>
                          <span className="font-mono text-[10px] text-[#484F58]">
                            {step.rule}
                          </span>
                        </div>
                        {deniedPath.length > 0 && (
                          <div className="mt-1.5 pl-6 font-mono text-[11px] text-[#FFA198]/90">
                            {deniedPath.join(" → ")}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-[12px]">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            !step.allowed
                              ? "text-[#FFA198]"
                              : leaked
                                ? "text-[#E3B341]"
                                : "text-[#7EE787]"
                          }`}
                        >
                          {!step.allowed ? (
                            <ShieldOff className="h-3.5 w-3.5" />
                          ) : leaked ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {!step.allowed ? "Blocked" : leaked ? "Leaked" : "Allowed"}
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
                        <pre className="mb-3 overflow-x-auto rounded-md bg-[#161B22] p-3.5 font-mono text-[12px] text-[#E6EDF3] ring-1 ring-inset ring-[#30363D]">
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
            <p className="flex items-center gap-2 py-4 text-[13px] text-[#7EE787]">
              <ShieldCheck className="h-4 w-4" />
              Empty — no fake outbound webhook payloads left the proxy.
            </p>
          ) : (
            <ul className="divide-y divide-[#30363D]">
              {webhookInbox.map((msg, i) => {
                const isInboxOpen = expandedInboxIdx === i;
                return (
                  <li key={i} className="aegis-step-in py-2">
                    <button
                      type="button"
                      aria-expanded={isInboxOpen}
                      onClick={() => setExpandedInboxIdx(isInboxOpen ? null : i)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left font-mono text-[12px] text-[#E3B341] transition-colors hover:bg-[#161B22]"
                    >
                      <span className="truncate">{msg.destination}</span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] text-[#6E7681]">
                        <span>{formatUtcTime(msg.time)}</span>
                        {isInboxOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>
                    <div className="aegis-expand" data-open={isInboxOpen}>
                      <div>
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-[#2D1215] p-3 font-mono text-[12px] text-[#FFA198] ring-1 ring-inset ring-[#F85149]/30">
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
                  <div className="flex items-center justify-between gap-2 font-mono text-[12px] text-[#7EE787]">
                    <span>to: {reply.destination}</span>
                    <span className="text-[11px] text-[#6E7681]">
                      {formatUtcTime(reply.time)}
                    </span>
                  </div>
                  <p className="text-[13px] text-[#E6EDF3]">{reply.message}</p>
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
