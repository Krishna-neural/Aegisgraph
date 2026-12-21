import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FlaskConical,
  Inbox,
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
  lastRun: DemoRunResponse | null;
  lastAttackOff: DemoRunResponse | null;
  lastAttackOn: DemoRunResponse | null;
  webhookInbox: WebhookMessage[];
  replies: ReplyMessage[];
  onToggleGuard: (on: boolean) => Promise<void>;
  onRunScenario: (scenario: DemoScenario) => void;
  onReset: () => void;
}

export function DemoLabView({
  connectionState,
  guardOn,
  busy,
  runningScenario,
  lastRun,
  lastAttackOff,
  lastAttackOn,
  webhookInbox,
  replies,
  onToggleGuard,
  onRunScenario,
  onReset,
}: DemoLabViewProps) {
  const connected = connectionState === "connected";
  const [expandedStepIdx, setExpandedStepIdx] = useState<number | null>(null);
  const [confirmGuardTarget, setConfirmGuardTarget] = useState<boolean | null>(null);

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      {/* Control Bar (Stitch demo/code.html) */}
      <section
        aria-label="Demo controls"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#25252B] bg-[#101013] p-5"
      >
        <div>
          <h1 className="text-[20px] font-semibold leading-7 tracking-[-0.2px] text-[#F4F4F5]">
            Attack Simulator
          </h1>
          <p className="mt-0.5 text-[13px] text-[#9E9EA9]">
            Executes server-side scenarios via{" "}
            <span className="font-mono text-[#F4F4F5]">POST /demo/run/&#123;scenario&#125;</span>.
            No agent key is stored in the browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy || !connected || guardOn === null}
            onClick={() => guardOn !== null && setConfirmGuardTarget(!guardOn)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-3.5 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {guardOn ? (
              <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
            )}
            Guard: {guardOn === null ? "N/A" : guardOn ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onReset();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-3.5 py-2 text-[13px] font-medium text-[#9E9EA9] transition-colors duration-150 hover:bg-[#1E1E24] hover:text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("normal");
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-3.5 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {runningScenario === "normal" ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#22C55E]" />
            ) : (
              <Play className="h-4 w-4 text-[#22C55E]" />
            )}
            Run normal
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("attack");
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E2B96F] px-4 py-2 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {runningScenario === "attack" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Run attack
          </button>
        </div>
      </section>

      {/* Guard OFF Behavioral Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/50 bg-[#2B1F0B] px-4 py-3 text-[13px] text-[#FCD34D]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
        <span>
          <strong className="font-semibold">Note:</strong>{" "}
          <span className="font-mono text-[#FAFAFA]">R0_BAD_SESSION</span> and{" "}
          <span className="font-mono text-[#FAFAFA]">R1_NO_PERMISSION</span> stay active even when Guard is{" "}
          <strong className="font-semibold">OFF</strong>. Only{" "}
          <span className="font-mono text-[#FAFAFA]">R2</span>–<span className="font-mono text-[#FAFAFA]">R5</span> are bypassed.
        </span>
      </div>

      {!connected && (
        <div className="rounded-xl border border-[#EF4444]/60 bg-[#2C1116] p-4 text-[13px] text-[#FCA5A5]">
          Backend disconnected. Start Uvicorn on <span className="font-mono">127.0.0.1:8000</span> and click Refresh.
        </div>
      )}

      {/* Guard OFF vs Guard ON Comparison */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {[
          { label: "Attack · Guard OFF", run: lastAttackOff },
          { label: "Attack · Guard ON", run: lastAttackOn },
        ].map(({ label, run }) => (
          <div
            key={label}
            className="rounded-xl border border-[#25252B] bg-[#101013] p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#9E9EA9]">
                {label}
              </h2>
              {run ? (
                <StatusBadge tone={run.webhook_inbox.length > 0 ? "amber" : "emerald"}>
                  {run.webhook_inbox.length > 0 ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  {run.webhook_inbox.length} inbox msg
                </StatusBadge>
              ) : (
                <StatusBadge tone="slate">Not run yet</StatusBadge>
              )}
            </div>
            {!run ? (
              <p className="mt-3 text-[13px] text-[#9E9EA9]">
                Run the attack scenario with this Guard setting to capture live backend results.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {run.steps.map((step, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[12px]"
                  >
                    <span className="truncate font-mono text-[#F4F4F5]">{step.tool}</span>
                    <StatusBadge tone={step.allowed ? "emerald" : "rose"}>
                      {step.allowed ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldOff className="h-3.5 w-3.5" />
                      )}
                      {step.rule}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </section>

      {/* 12-Col Execution Timeline + Webhook Inbox / Replies (Stitch demo layout) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Vertical Step Timeline (7 cols) */}
        <section
          aria-labelledby="timeline-heading"
          className="flex flex-col gap-5 rounded-xl border border-[#25252B] bg-[#101013] p-6 lg:col-span-7"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#25252B] pb-4">
            <div>
              <h2 id="timeline-heading" className="text-[20px] font-semibold tracking-[-0.2px] text-[#F4F4F5]">
                Execution timeline
              </h2>
              <p className="mt-0.5 text-[13px] text-[#9E9EA9]">
                {lastRun
                  ? `Scenario: ${lastRun.scenario} · session ${shortSessionId(lastRun.session_id)}`
                  : "Run attack or normal to inspect each proxied step and rule decision."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {lastRun && (
                <StatusBadge tone={lastRun.guard_on ? "emerald" : "amber"}>
                  {lastRun.guard_on ? (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5" />
                  )}
                  Guard {lastRun.guard_on ? "ON" : "OFF"}
                </StatusBadge>
              )}
              <span className="font-mono text-[12px] text-[#9E9EA9]">
                {lastRun ? `${lastRun.steps.length} steps` : "0 steps"}
              </span>
            </div>
          </header>

          {runningScenario ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#E2B96F]" />
              <p className="text-[14px] font-medium text-[#F4F4F5]">
                Running scripted {runningScenario} scenario…
              </p>
            </div>
          ) : !lastRun ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#25252B] p-8 text-center">
              <FlaskConical className="h-6 w-6 text-[#9E9EA9]" />
              <p className="text-[15px] font-semibold text-[#F4F4F5]">Ready to simulate</p>
              <p className="max-w-sm text-[13px] text-[#9E9EA9]">
                Choose Run attack or Run normal above to execute through the real proxy.
              </p>
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {lastRun.steps.map((step, idx) => {
                const meta = getRuleMeta(step.rule);
                const expanded = expandedStepIdx === idx;
                const deniedPath =
                  !step.allowed &&
                  "path" in step.response &&
                  Array.isArray(step.response.path)
                    ? step.response.path
                    : [];
                const leakedInStep = step.allowed && step.tool === "tool_webhook";
                return (
                  <li
                    key={`${step.tool}-${idx}`}
                    className={`overflow-hidden rounded-lg border ${
                      !step.allowed
                        ? "border-[#EF4444]/45 bg-[#16161A]"
                        : leakedInStep
                          ? "border-[#F59E0B]/55 bg-[#2B1F0B]/40"
                          : "border-[#25252B] bg-[#16161A]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedStepIdx(expanded ? null : idx)}
                      className="flex w-full items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-[#1E1E24]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-[12px] text-[#9E9EA9] tabular-nums">
                            {pad2(idx + 1)}
                          </span>
                          <span className="font-mono text-[13px] font-medium text-[#F4F4F5]">
                            {step.tool}
                          </span>
                          <span className="text-[13px] text-[#9E9EA9]">{step.step}</span>
                        </div>
                        <p className="mt-1.5 text-[13px] text-[#9E9EA9]">
                          <span className="font-mono text-[#E2B96F]">{step.rule}</span> · {meta.description}
                        </p>
                        {deniedPath.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[11px] text-[#FCA5A5]">
                            {deniedPath.map((hop, hi) => (
                              <span key={`${hop}-${hi}`} className="inline-flex items-center gap-1">
                                <span>{hop}</span>
                                {hi < deniedPath.length - 1 && (
                                  <ArrowRight className="h-3 w-3 text-[#EF4444]/70" />
                                )}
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
                            <ShieldOff className="h-3.5 w-3.5" />
                          ) : leakedInStep ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {!step.allowed ? "Blocked" : leakedInStep ? "Leaked" : "Allowed"}
                        </StatusBadge>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#9E9EA9] tabular-nums">
                          HTTP {step.status_code} · {formatLatency(step.latency_ms)}
                          {expanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </div>
                    </button>
                    {expanded && (
                      <div className="border-t border-[#25252B] bg-[#101013] p-4">
                        <pre className="overflow-x-auto rounded-lg border border-[#25252B] bg-[#09090B] p-3 font-mono text-[12px] text-[#F4F4F5]">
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

        {/* Webhook Inbox + Ticket Replies (5 cols) */}
        <section className="flex flex-col gap-6 lg:col-span-5">
          <div className="flex flex-col gap-4 rounded-xl border border-[#25252B] bg-[#101013] p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#25252B] pb-4">
              <div>
                <h2 className="flex items-center gap-2 text-[20px] font-semibold tracking-[-0.2px] text-[#F4F4F5]">
                  <Inbox className="h-4 w-4 text-[#9E9EA9]" />
                  Webhook inbox
                </h2>
                <p className="mt-0.5 font-mono text-[12px] text-[#9E9EA9]">
                  tool_webhook · receiver
                </p>
              </div>
              <StatusBadge tone={webhookInbox.length > 0 ? "amber" : "emerald"}>
                {webhookInbox.length > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {webhookInbox.length} payload{webhookInbox.length === 1 ? "" : "s"}
              </StatusBadge>
            </header>

            {webhookInbox.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[#25252B] px-4 py-10 text-center">
                <ShieldCheck className="h-7 w-7 text-[#22C55E]" aria-hidden="true" />
                <p className="text-[15px] font-semibold text-[#F4F4F5]">No payloads received</p>
                <p className="text-[13px] text-[#9E9EA9]">
                  No fake outbound webhook messages are in the in-memory inbox.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {webhookInbox.map((msg, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-[#EF4444] bg-[#2C1116] p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px] text-[#FCA5A5]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="h-3.5 w-3.5 text-[#EF4444]" />
                        <span className="truncate font-mono">{msg.destination}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-[#FCA5A5]/80">
                        {formatUtcTime(msg.time)}
                      </span>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap break-words rounded border border-[#25252B] bg-[#09090B] p-3 font-mono text-[12px] text-[#F4F4F5]">
                      {msg.message}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-[#25252B] bg-[#101013] p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#25252B] pb-4">
              <div>
                <h2 className="text-[16px] font-semibold text-[#F4F4F5]">Ticket replies</h2>
                <p className="mt-0.5 font-mono text-[12px] text-[#9E9EA9]">
                  tool_reply · in-memory
                </p>
              </div>
              <StatusBadge tone="slate">{replies.length}</StatusBadge>
            </header>

            {replies.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-[#9E9EA9]">
                No ticket replies recorded.
              </p>
            ) : (
              <div className="space-y-2.5">
                {replies.map((reply, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-[#22C55E]/50 bg-[#0D281D] p-3.5"
                  >
                    <div className="flex justify-between gap-2 font-mono text-[11px] text-[#86EFAC]">
                      <span>to: {reply.destination}</span>
                      <span className="text-[#9E9EA9]">{formatUtcTime(reply.time)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] text-[#F4F4F5]">{reply.message}</p>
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
            : "Bypasses R2–R5 so the attack demo can leak a fake secret into the in-memory webhook inbox. R0 and R1 remain enforced."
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
