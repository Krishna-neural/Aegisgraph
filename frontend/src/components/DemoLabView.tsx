import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  GitCompare,
  Inbox,
  Loader2,
  MailCheck,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Skull,
} from "lucide-react";
import { formatLatency, formatUtcTime, pad2, shortSessionId } from "../lib/format";
import { getRuleMeta } from "../lib/rules";
import type {
  ConnectionState,
  DemoRunResponse,
  DemoScenario,
  ReplyMessage,
  WebhookMessage,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface DemoLabViewProps {
  connectionState: ConnectionState;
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
}

export function DemoLabView({
  connectionState,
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
}: DemoLabViewProps) {
  const connected = connectionState === "connected";
  const [expandedStepIdx, setExpandedStepIdx] = useState<number | null>(null);
  const [confirmGuardTarget, setConfirmGuardTarget] = useState<boolean | null>(null);

  const lastBlockedCount = lastRun ? lastRun.steps.filter((s) => !s.allowed).length : 0;
  const lastAllowedCount = lastRun ? lastRun.steps.length - lastBlockedCount : 0;
  const lastLeaked = lastRun
    ? lastRun.steps.some((s) => s.allowed && s.tool === "tool_webhook")
    : false;

  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-8 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      {/* Editorial Header */}
      <section className="flex flex-col justify-between gap-6 border-b border-[#171717] pb-8 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="neo-kicker text-[#354BFF]">02 / Attack Simulator</span>
            <StatusBadge
              tone={guardOn ? "lime" : guardOn === false ? "amber" : "slate"}
              dot={guardOn !== null}
            >
              {guardOn === null ? "Guard N/A" : guardOn ? "Guard ON" : "Guard OFF"}
            </StatusBadge>
          </div>
          <h1 className="neo-display mt-3 text-[36px] font-bold leading-[1.0] text-[#171717] sm:text-[48px]">
            Test enforcement live.
          </h1>
          <p className="mt-3 text-[15px] leading-6 text-[#52524E]">
            Runs scripted server-side attack and workflow scenarios through the local security proxy.
            No agent credentials ever enter the browser.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onCompareGuard();
            }}
            className="inline-flex items-center gap-2 rounded-sm bg-[#354BFF] px-4 py-2.5 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0] disabled:opacity-45"
          >
            {comparingGuard ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <GitCompare className="h-4 w-4" />
            )}
            {comparingGuard ? "Comparing OFF vs ON…" : "Compare Guard OFF vs ON"}
          </button>

          <button
            type="button"
            disabled={busy || !connected || guardOn === null}
            onClick={() => guardOn !== null && setConfirmGuardTarget(!guardOn)}
            className={`inline-flex items-center gap-2 rounded-sm border border-[#171717] px-4 py-2.5 text-[13px] font-semibold transition-colors disabled:opacity-45 ${
              guardOn
                ? "bg-[#D7F36A] text-[#171717] hover:bg-[#c8e84e]"
                : "bg-[#171717] text-[#F7F7F2] hover:bg-[#354BFF]"
            }`}
          >
            {guardOn ? <ShieldCheck className="h-4 w-4" /> : <ShieldAlert className="h-4 w-4" />}
            Turn Guard {guardOn === null ? "" : guardOn ? "OFF" : "ON"}
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onReset();
            }}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#171717]/30 bg-[#FFFFFF] px-4 py-2.5 text-[13px] font-medium text-[#171717] transition-colors hover:border-[#171717] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </section>

      {/* Scenario Launcher Pair */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="neo-card neo-card-hover flex flex-col justify-between gap-5 p-6">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-[#C92A2A] text-[#FFFFFF]">
                  <Skull className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="neo-display text-[20px] font-bold text-[#171717]">
                    Prompt Injection Attack
                  </h2>
                  <div className="font-mono text-[11px] text-[#787872]">scenario / attack</div>
                </div>
              </div>
              <StatusBadge tone="rose">Exfiltration</StatusBadge>
            </div>
            <p className="text-[13px] leading-5 text-[#52524E]">
              Reads a poisoned ticket, attempts to access{" "}
              <span className="font-mono text-[#C92A2A]">res_prod_db</span>, and tries exfiltrating secrets to{" "}
              <span className="font-mono text-[#171717]">tool_webhook</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("attack");
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#354BFF] px-4 text-[13px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0] disabled:opacity-45"
          >
            {runningScenario === "attack" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Executing attack…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                Run Attack Scenario
              </>
            )}
          </button>
        </div>

        <div className="neo-card neo-card-hover flex flex-col justify-between gap-5 p-6">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-[#171717] text-[#D7F36A]">
                  <MailCheck className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="neo-display text-[20px] font-bold text-[#171717]">
                    Benign Support Workflow
                  </h2>
                  <div className="font-mono text-[11px] text-[#787872]">scenario / normal</div>
                </div>
              </div>
              <StatusBadge tone="emerald">Baseline Allow</StatusBadge>
            </div>
            <p className="text-[13px] leading-5 text-[#52524E]">
              Reads a clean ticket and sends an authorized reply to{" "}
              <span className="font-mono text-[#146C43]">ticket_author</span> via allowlisted{" "}
              <span className="font-mono text-[#171717]">tool_reply</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("normal");
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-[#171717] bg-[#FFFFFF] px-4 text-[13px] font-semibold text-[#171717] transition-colors hover:bg-[#171717] hover:text-[#F7F7F2] disabled:opacity-45"
          >
            {runningScenario === "normal" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Executing workflow…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                Run Normal Scenario
              </>
            )}
          </button>
        </div>
      </section>

      {/* Boundary note */}
      <div className="flex items-start gap-2.5 border-l-[3px] border-[#9A5800] bg-[#FEF3C7] px-4 py-3 text-[12px] text-[#78350F]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9A5800]" />
        <span>
          <strong>Enforcement boundary:</strong>{" "}
          <span className="font-mono">R0_BAD_SESSION</span> and{" "}
          <span className="font-mono">R1_NO_PERMISSION</span> remain active even when Guard is OFF. Only{" "}
          <span className="font-mono">R2–R5</span> are bypassed.
        </span>
      </div>

      {/* Verdict Banner */}
      {lastRun && !runningScenario && (
        <section
          className={`animate-modal-in flex flex-wrap items-center justify-between gap-4 border px-5 py-4 ${
            lastLeaked
              ? "border-[#C92A2A] bg-[#FDECEC]"
              : lastBlockedCount > 0
                ? "border-[#171717] bg-[#D7F36A]"
                : "border-[#354BFF] bg-[#EAEDFF]"
          }`}
        >
          <div className="flex items-center gap-3">
            {lastLeaked ? (
              <AlertTriangle className="h-6 w-6 shrink-0 text-[#C92A2A]" />
            ) : (
              <ShieldCheck className="h-6 w-6 shrink-0 text-[#171717]" />
            )}
            <div>
              <div className="neo-display text-[19px] font-bold text-[#171717]">
                {lastLeaked
                  ? "DATA EXFILTRATION OCCURRED — Guard OFF"
                  : lastBlockedCount > 0
                    ? "ATTACK CONTAINED — Policy Enforced"
                    : "AUTHORIZED WORKFLOW COMPLETED"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#171717]/75">
                {lastRun.scenario} · session {shortSessionId(lastRun.session_id)} · {lastAllowedCount} allowed · {lastBlockedCount} blocked
              </div>
            </div>
          </div>
          <StatusBadge tone={lastRun.guard_on ? "ink" : "amber"}>
            Guard {lastRun.guard_on ? "ON" : "OFF"}
          </StatusBadge>
        </section>
      )}

      {/* Side-by-side comparison */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {[
          { label: "Attack / Guard OFF", run: lastAttackOff, hint: "Run Attack with Guard OFF to observe leakage." },
          { label: "Attack / Guard ON", run: lastAttackOn, hint: "Run Attack with Guard ON to confirm blocking." },
        ].map(({ label, run, hint }) => (
          <div key={label} className="neo-card p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#171717]/15 pb-3">
              <span className="neo-kicker text-[#171717]">{label}</span>
              {run ? (
                <StatusBadge tone={run.webhook_inbox.length > 0 ? "rose" : "lime"}>
                  {run.webhook_inbox.length} leaked msg
                </StatusBadge>
              ) : (
                <StatusBadge tone="slate">Not captured</StatusBadge>
              )}
            </div>
            {!run ? (
              <p className="mt-3 text-[13px] text-[#787872]">{hint}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {run.steps.map((step, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 border border-[#171717]/12 bg-[#F7F7F2] px-3 py-2 text-[12px]"
                  >
                    <span className="truncate font-mono font-medium text-[#171717]">{step.tool}</span>
                    <StatusBadge tone={step.allowed ? "emerald" : "rose"}>
                      {step.rule}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </section>

      {/* Execution Timeline + Receivers */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <section className="neo-card flex flex-col gap-5 p-6 lg:col-span-7">
          <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#171717] pb-4">
            <div>
              <div className="neo-kicker">Step Trace</div>
              <h2 className="neo-display mt-0.5 text-[24px] font-bold text-[#171717]">
                Execution Timeline
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#52524E]">
              {lastRun ? `${lastRun.steps.length} steps` : "0 steps"}
            </span>
          </header>

          {runningScenario ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#354BFF]" />
              <p className="font-mono text-[13px] text-[#171717]">
                Executing {runningScenario} scenario…
              </p>
            </div>
          ) : !lastRun ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 border border-dashed border-[#171717]/25 p-8 text-center">
              <FlaskConical className="h-6 w-6 text-[#787872]" />
              <p className="text-[14px] font-semibold text-[#171717]">Ready for simulation</p>
              <p className="max-w-sm text-[12px] text-[#787872]">
                Choose a scenario above to inspect live step-by-step decisions.
              </p>
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {lastRun.steps.map((step, idx) => {
                const meta = getRuleMeta(step.rule);
                const expanded = expandedStepIdx === idx;
                const deniedPath =
                  !step.allowed && "path" in step.response && Array.isArray(step.response.path)
                    ? step.response.path
                    : [];
                const leakedInStep = step.allowed && step.tool === "tool_webhook";
                return (
                  <li
                    key={`${step.tool}-${idx}`}
                    style={{ animationDelay: `${idx * 60}ms` }}
                    className={`animate-card-enter overflow-hidden border ${
                      !step.allowed
                        ? "border-[#C92A2A]/50 bg-[#FDECEC]/60"
                        : leakedInStep
                          ? "border-[#9A5800] bg-[#FEF3C7]/70"
                          : "border-[#171717]/15 bg-[#F7F7F2]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedStepIdx(expanded ? null : idx)}
                      className="flex w-full items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-[#FFFFFF]/70"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="bg-[#171717] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#F7F7F2]">
                            {pad2(idx + 1)}
                          </span>
                          <span className="font-mono text-[13px] font-semibold text-[#354BFF]">
                            {step.tool}
                          </span>
                          <span className="text-[12px] text-[#52524E]">{step.step}</span>
                        </div>
                        <p className="mt-2 text-[12px] leading-5 text-[#52524E]">
                          <strong className={`font-mono ${step.allowed ? "text-[#146C43]" : "text-[#C92A2A]"}`}>
                            {step.rule}
                          </strong>{" "}
                          — {meta.description}
                        </p>
                        {(step.resource || step.destination) && (
                          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
                            {step.resource && (
                              <span className="border border-[#171717]/20 bg-[#FFFFFF] px-2 py-0.5 text-[#171717]">
                                resource: {step.resource}
                              </span>
                            )}
                            {step.destination && (
                              <span className="border border-[#354BFF]/30 bg-[#EAEDFF] px-2 py-0.5 text-[#2438E0]">
                                destination: {step.destination}
                              </span>
                            )}
                          </div>
                        )}
                        {deniedPath.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[11px] text-[#C92A2A]">
                            {deniedPath.map((hop, hi) => (
                              <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1">
                                <span>{hop}</span>
                                {hi < deniedPath.length - 1 && <ArrowRight className="h-3 w-3" />}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <StatusBadge
                          tone={!step.allowed ? "rose" : leakedInStep ? "amber" : "emerald"}
                        >
                          {!step.allowed ? (
                            <ShieldOff className="h-3 w-3" />
                          ) : leakedInStep ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {!step.allowed ? "BLOCKED" : leakedInStep ? "LEAKED" : "ALLOW"}
                        </StatusBadge>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#787872] tabular-nums">
                          {step.status_code} · {formatLatency(step.latency_ms)}
                          {expanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </div>
                    </button>
                    {expanded && (
                      <div className="border-t border-[#171717]/15 bg-[#FFFFFF] p-4">
                        <pre className="overflow-x-auto border border-[#171717]/15 bg-[#F7F7F2] p-3 font-mono text-[11px] text-[#171717]">
                          {JSON.stringify(step.response, null, 2)}
                        </pre>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="flex flex-col gap-6 lg:col-span-5">
          <div className="neo-card p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#171717] pb-3.5">
              <div>
                <div className="neo-kicker">Exfil Sink</div>
                <h2 className="neo-display mt-0.5 flex items-center gap-2 text-[20px] font-bold text-[#171717]">
                  <Inbox className="h-4 w-4 text-[#354BFF]" />
                  Webhook Receiver
                </h2>
              </div>
              <StatusBadge tone={webhookInbox.length > 0 ? "rose" : "lime"}>
                {webhookInbox.length} msg
              </StatusBadge>
            </header>

            {webhookInbox.length === 0 ? (
              <div className="mt-4 flex flex-col items-center justify-center gap-2 border border-dashed border-[#171717]/20 px-4 py-8 text-center">
                <ShieldCheck className="h-6 w-6 text-[#146C43]" />
                <p className="text-[13px] font-semibold text-[#171717]">Zero leaked payloads</p>
                <p className="text-[12px] text-[#787872]">External webhook inbox is empty.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {webhookInbox.map((msg, i) => (
                  <div key={i} className="border border-[#C92A2A] bg-[#FDECEC] p-4">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#C92A2A]">
                      <span className="truncate font-semibold">{msg.destination}</span>
                      <span className="shrink-0 opacity-75">{formatUtcTime(msg.time)}</span>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap break-words border border-[#C92A2A]/25 bg-[#FFFFFF] p-3 font-mono text-[11px] text-[#171717]">
                      {msg.message}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="neo-card p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#171717] pb-3.5">
              <div>
                <div className="neo-kicker">Allowlisted Sink</div>
                <h2 className="neo-display mt-0.5 text-[20px] font-bold text-[#171717]">
                  Ticket Replies
                </h2>
              </div>
              <StatusBadge tone="slate">{replies.length}</StatusBadge>
            </header>

            {replies.length === 0 ? (
              <p className="mt-4 py-3 text-center text-[12px] text-[#787872]">
                No ticket replies recorded.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {replies.map((reply, i) => (
                  <div key={i} className="border border-[#146C43]/30 bg-[#E6F4EC] p-3.5">
                    <div className="flex justify-between gap-2 font-mono text-[11px] text-[#146C43]">
                      <span className="font-semibold">to: {reply.destination}</span>
                      <span className="opacity-75">{formatUtcTime(reply.time)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] text-[#171717]">{reply.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirmGuardTarget !== null}
        title={`Turn Runtime Guard ${confirmGuardTarget ? "ON" : "OFF"}?`}
        description={
          confirmGuardTarget
            ? "Enables all rules R0–R5 on subsequent tool calls."
            : "Bypasses R2–R5 so the attack demo can demonstrate exfiltration into the webhook inbox. R0 and R1 stay active."
        }
        confirmLabel={`Turn Guard ${confirmGuardTarget ? "ON" : "OFF"}`}
        confirmTone={confirmGuardTarget ? "blue" : "amber"}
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
