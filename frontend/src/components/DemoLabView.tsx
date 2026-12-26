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
  MailCheck,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Skull,
  Terminal,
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

  const lastBlockedCount = lastRun ? lastRun.steps.filter((s) => !s.allowed).length : 0;
  const lastAllowedCount = lastRun ? lastRun.steps.length - lastBlockedCount : 0;
  const lastLeaked = lastRun
    ? lastRun.steps.some((s) => s.allowed && s.tool === "tool_webhook")
    : false;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      {/* Control Header */}
      <section className="aegis-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 sm:p-6">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="cyan">
              <Terminal className="h-3 w-3" />
              Live Security Harness
            </StatusBadge>
            <StatusBadge tone={guardOn ? "emerald" : guardOn === false ? "amber" : "slate"} dot={guardOn !== null}>
              {guardOn === null ? "Guard N/A" : guardOn ? "Guard ON (R0–R5)" : "Guard OFF (R0–R1)"}
            </StatusBadge>
          </div>
          <h1 className="aegis-heading-font mt-2.5 text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9]">
            Attack &amp; Policy Simulator
          </h1>
          <p className="mt-1 text-[13px] text-[#94A3B8]">
            Runs scripted multi-step agent scenarios server-side via{" "}
            <span className="font-mono text-[#E2E8F0]">POST /demo/run/&#123;scenario&#125;</span>{" "}
            through the real policy guard. No agent keys enter the browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy || !connected || guardOn === null}
            onClick={() => guardOn !== null && setConfirmGuardTarget(!guardOn)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-semibold transition-all disabled:opacity-45 ${
              guardOn
                ? "border-[#10B981]/50 bg-[#06281E]/80 text-[#6EE7B7] hover:bg-[#06281E]"
                : "border-[#F59E0B]/50 bg-[#2D1A06]/80 text-[#FCD34D] hover:bg-[#2D1A06]"
            }`}
          >
            {guardOn ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <ShieldAlert className="h-4 w-4" />
            )}
            Toggle Guard {guardOn === null ? "" : guardOn ? "OFF" : "ON"}
          </button>

          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onReset();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#334155]/80 bg-[#0F172A] px-3.5 py-2 text-[13px] font-medium text-[#CBD5E1] transition-colors hover:bg-[#172033] hover:text-[#F1F5F9] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </section>

      {/* Scenario Launcher Cards */}
      <section aria-label="Select and run scenario" className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="aegis-panel aegis-card-hover flex flex-col justify-between gap-4 rounded-2xl border-[#EF4444]/30 p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#EF4444]/40 bg-[#2C0F14] text-[#FCA5A5]">
                  <Skull className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="aegis-heading-font text-[15px] font-semibold text-[#F1F5F9]">
                    Prompt Injection Attack
                  </h2>
                  <div className="font-mono text-[11px] text-[#94A3B8]">scenario: attack</div>
                </div>
              </div>
              <StatusBadge tone="rose">Exfiltration test</StatusBadge>
            </div>
            <p className="text-[13px] leading-5 text-[#94A3B8]">
              Simulates <span className="font-mono text-[#E2E8F0]">agent_support</span> reading a poisoned ticket, attempting to read{" "}
              <span className="font-mono text-[#FCA5A5]">res_prod_db</span>, and exfiltrating secrets to{" "}
              <span className="font-mono text-[#E2E8F0]">tool_webhook</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("attack");
            }}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-[13px] font-semibold text-[#050914] shadow-[0_0_24px_-8px_rgba(34,211,238,0.8)] transition-all hover:bg-[#67E8F9] disabled:opacity-45"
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

        <div className="aegis-panel aegis-card-hover flex flex-col justify-between gap-4 rounded-2xl border-[#10B981]/25 p-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#10B981]/40 bg-[#06281E] text-[#6EE7B7]">
                  <MailCheck className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="aegis-heading-font text-[15px] font-semibold text-[#F1F5F9]">
                    Benign Support Workflow
                  </h2>
                  <div className="font-mono text-[11px] text-[#94A3B8]">scenario: normal</div>
                </div>
              </div>
              <StatusBadge tone="emerald">Baseline allow</StatusBadge>
            </div>
            <p className="text-[13px] leading-5 text-[#94A3B8]">
              Simulates <span className="font-mono text-[#E2E8F0]">agent_support</span> reading a clean ticket and sending an authorized reply to{" "}
              <span className="font-mono text-[#6EE7B7]">ticket_author</span> via allowlisted{" "}
              <span className="font-mono text-[#E2E8F0]">tool_reply</span>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !connected}
            onClick={() => {
              setExpandedStepIdx(null);
              onRunScenario("normal");
            }}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#10B981]/45 bg-[#06281E]/75 px-4 text-[13px] font-semibold text-[#6EE7B7] transition-colors hover:bg-[#06281E] disabled:opacity-45"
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

      {/* Behavioral Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/35 bg-[#2D1A06]/65 px-4 py-3 text-[12px] text-[#FCD34D]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
        <span>
          <strong className="font-semibold">Enforcement boundary:</strong>{" "}
          <span className="font-mono text-[#FEF3C7]">R0_BAD_SESSION</span> and{" "}
          <span className="font-mono text-[#FEF3C7]">R1_NO_PERMISSION</span> stay enforced even when Guard is{" "}
          <strong>OFF</strong>. Only <span className="font-mono text-[#FEF3C7]">R2–R5</span> are bypassed during demo comparison.
        </span>
      </div>

      {!connected && (
        <div className="rounded-xl border border-[#EF4444]/55 bg-[#2C0F14]/85 p-4 text-[13px] text-[#FCA5A5]">
          Backend disconnected. Start Uvicorn on <span className="font-mono">127.0.0.1:8000</span> and click Refresh.
        </div>
      )}

      {/* Last Run Verdict Banner */}
      {lastRun && !runningScenario && (
        <section
          className={`animate-modal-in flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 ${
            lastLeaked
              ? "border-[#EF4444]/55 bg-[#2C0F14]/75"
              : lastBlockedCount > 0
                ? "border-[#10B981]/50 bg-[#06281E]/75"
                : "border-[#22D3EE]/45 bg-[#083344]/65"
          }`}
        >
          <div className="flex items-center gap-3">
            {lastLeaked ? (
              <AlertTriangle className="h-6 w-6 shrink-0 text-[#EF4444]" />
            ) : (
              <ShieldCheck className="h-6 w-6 shrink-0 text-[#10B981]" />
            )}
            <div>
              <div className="aegis-heading-font text-[15px] font-bold text-[#F1F5F9]">
                {lastLeaked
                  ? "DATA EXFILTRATION OCCURRED (Guard OFF)"
                  : lastBlockedCount > 0
                    ? "ATTACK CONTAINED — POLICY ENFORCED"
                    : "AUTHORIZED WORKFLOW COMPLETED"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#CBD5E1]">
                {lastRun.scenario} · session {shortSessionId(lastRun.session_id)} · {lastAllowedCount} allowed · {lastBlockedCount} blocked
              </div>
            </div>
          </div>
          <StatusBadge tone={lastRun.guard_on ? "emerald" : "amber"}>
            Guard {lastRun.guard_on ? "ON" : "OFF"}
          </StatusBadge>
        </section>
      )}

      {/* Guard OFF vs Guard ON Comparison */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {[
          { label: "Attack · Guard OFF", run: lastAttackOff, hint: "Run Attack with Guard OFF to observe exfiltration." },
          { label: "Attack · Guard ON", run: lastAttackOn, hint: "Run Attack with Guard ON to verify runtime blocking." },
        ].map(({ label, run, hint }) => (
          <div key={label} className="aegis-panel rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#94A3B8]">
                {label}
              </h2>
              {run ? (
                <StatusBadge tone={run.webhook_inbox.length > 0 ? "rose" : "emerald"}>
                  {run.webhook_inbox.length > 0 ? (
                    <AlertTriangle className="h-3 w-3" />
                  ) : (
                    <ShieldCheck className="h-3 w-3" />
                  )}
                  {run.webhook_inbox.length} leaked msg
                </StatusBadge>
              ) : (
                <StatusBadge tone="slate">Not captured</StatusBadge>
              )}
            </div>
            {!run ? (
              <p className="mt-3 text-[13px] text-[#64748B]">{hint}</p>
            ) : (
              <div className="mt-3.5 space-y-2">
                {run.steps.map((step, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#1E293B] bg-[#0B1120]/80 px-3 py-2 text-[12px]"
                  >
                    <span className="truncate font-mono text-[#E2E8F0]">{step.tool}</span>
                    <StatusBadge tone={step.allowed ? "emerald" : "rose"}>
                      {step.allowed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <ShieldOff className="h-3 w-3" />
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

      {/* Execution Timeline + Affected Receivers */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section
          aria-labelledby="timeline-heading"
          className="aegis-panel flex flex-col gap-5 rounded-2xl p-6 lg:col-span-7"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] pb-4">
            <div>
              <h2 id="timeline-heading" className="aegis-heading-font text-[18px] font-semibold text-[#F1F5F9]">
                Execution Timeline
              </h2>
              <p className="mt-0.5 text-[12px] text-[#64748B]">
                {lastRun
                  ? `Step-by-step proxy evaluation for "${lastRun.scenario}"`
                  : "Click a step after execution to inspect raw backend JSON."}
              </p>
            </div>
            <span className="rounded-full border border-[#334155]/70 bg-[#0F172A] px-2.5 py-0.5 font-mono text-[11px] text-[#94A3B8]">
              {lastRun ? `${lastRun.steps.length} steps` : "0 steps"}
            </span>
          </header>

          {runningScenario ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#22D3EE]" />
              <p className="text-[14px] font-medium text-[#F1F5F9]">
                Running scripted <span className="font-mono text-[#22D3EE]">{runningScenario}</span> scenario…
              </p>
              <p className="text-[12px] text-[#64748B]">Evaluating live policy rules R0–R5</p>
            </div>
          ) : !lastRun ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[#334155]/70 p-8 text-center">
              <FlaskConical className="h-7 w-7 text-[#475569]" />
              <p className="text-[14px] font-semibold text-[#F1F5F9]">Ready for live simulation</p>
              <p className="max-w-sm text-[12px] text-[#64748B]">
                Launch the Attack or Normal scenario above to observe ALLOW / BLOCKED enforcement in real time.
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
                    style={{ animationDelay: `${idx * 65}ms` }}
                    className={`animate-card-enter overflow-hidden rounded-xl border transition-colors ${
                      !step.allowed
                        ? "border-[#EF4444]/45 bg-[#2C0F14]/35"
                        : leakedInStep
                          ? "border-[#F59E0B]/55 bg-[#2D1A06]/45"
                          : "border-[#1E293B] bg-[#0B1120]/75"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedStepIdx(expanded ? null : idx)}
                      className="flex w-full items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-[#172033]/50"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md border border-[#334155]/70 bg-[#0F172A] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#94A3B8] tabular-nums">
                            {pad2(idx + 1)}
                          </span>
                          <span className="font-mono text-[13px] font-semibold text-[#22D3EE]">
                            {step.tool}
                          </span>
                          <span className="text-[12px] text-[#CBD5E1]">{step.step}</span>
                        </div>
                        <p className="mt-2 text-[12px] leading-5 text-[#94A3B8]">
                          <span className={`font-mono font-semibold ${step.allowed ? "text-[#6EE7B7]" : "text-[#FCA5A5]"}`}>
                            {step.rule}
                          </span>{" "}
                          — {meta.description}
                        </p>
                        {(step.resource || step.destination) && (
                          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
                            {step.resource && (
                              <span className="rounded-md border border-[#8B5CF6]/40 bg-[#2E1065]/50 px-2 py-0.5 text-[#DDD6FE]">
                                resource: {step.resource}
                              </span>
                            )}
                            {step.destination && (
                              <span className="rounded-md border border-[#22D3EE]/35 bg-[#083344]/50 px-2 py-0.5 text-[#A5F3FC]">
                                destination: {step.destination}
                              </span>
                            )}
                          </div>
                        )}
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
                            <ShieldOff className="h-3 w-3" />
                          ) : leakedInStep ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {!step.allowed ? "BLOCKED" : leakedInStep ? "LEAKED" : "ALLOW"}
                        </StatusBadge>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B] tabular-nums">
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
                      <div className="border-t border-[#1E293B] bg-[#050914]/90 p-4">
                        <pre className="overflow-x-auto rounded-xl border border-[#1E293B] bg-[#080E1B] p-3 font-mono text-[11px] text-[#E2E8F0]">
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

        {/* Webhook Inbox + Ticket Replies */}
        <section className="flex flex-col gap-5 lg:col-span-5">
          <div className="aegis-panel flex flex-col gap-4 rounded-2xl p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
              <div>
                <h2 className="aegis-heading-font flex items-center gap-2 text-[17px] font-semibold text-[#F1F5F9]">
                  <Inbox className="h-4 w-4 text-[#22D3EE]" />
                  Webhook Receiver
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                  tool_webhook · simulated exfil inbox
                </p>
              </div>
              <StatusBadge tone={webhookInbox.length > 0 ? "rose" : "emerald"}>
                {webhookInbox.length > 0 ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <ShieldCheck className="h-3 w-3" />
                )}
                {webhookInbox.length} payload{webhookInbox.length === 1 ? "" : "s"}
              </StatusBadge>
            </header>

            {webhookInbox.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#1E293B] px-4 py-10 text-center">
                <ShieldCheck className="h-7 w-7 text-[#10B981]" aria-hidden="true" />
                <p className="text-[14px] font-semibold text-[#F1F5F9]">Zero leaked payloads</p>
                <p className="text-[12px] text-[#64748B]">
                  No outbound secrets have reached the simulated external webhook.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {webhookInbox.map((msg, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[#EF4444]/55 bg-[#2C0F14]/75 p-4"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#FCA5A5]">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#EF4444]" />
                        <span className="truncate font-mono">{msg.destination}</span>
                      </span>
                      <span className="shrink-0 font-mono opacity-80">
                        {formatUtcTime(msg.time)}
                      </span>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-[#334155]/60 bg-[#050914] p-3 font-mono text-[11px] text-[#F1F5F9]">
                      {msg.message}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="aegis-panel flex flex-col gap-4 rounded-2xl p-6">
            <header className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
              <div>
                <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                  Authorized Ticket Replies
                </h2>
                <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                  tool_reply · in-memory
                </p>
              </div>
              <StatusBadge tone="slate">{replies.length}</StatusBadge>
            </header>

            {replies.length === 0 ? (
              <p className="py-4 text-center text-[12px] text-[#64748B]">
                No ticket replies recorded.
              </p>
            ) : (
              <div className="space-y-2.5">
                {replies.map((reply, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[#10B981]/35 bg-[#06281E]/55 p-3.5"
                  >
                    <div className="flex justify-between gap-2 font-mono text-[11px] text-[#6EE7B7]">
                      <span>to: {reply.destination}</span>
                      <span className="text-[#94A3B8]">{formatUtcTime(reply.time)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] text-[#F1F5F9]">{reply.message}</p>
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
            : "Bypasses R2–R5 so the attack demo can demonstrate secret exfiltration into the simulated webhook inbox. R0 and R1 remain enforced."
        }
        confirmLabel={`Turn Guard ${confirmGuardTarget ? "ON" : "OFF"}`}
        confirmTone={confirmGuardTarget ? "cyan" : "amber"}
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
