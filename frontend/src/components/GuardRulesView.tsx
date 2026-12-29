import { useEffect, useState } from "react";
import {
  CheckCircle2,
  HelpCircle,
  Lock,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { ERROR_CODES, POLICY_RULES } from "../lib/rules";
import type { ConnectionState } from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface GuardRulesViewProps {
  connectionState: ConnectionState;
  guardOn: boolean | null;
  busy: boolean;
  onToggleGuard: (on: boolean) => Promise<void>;
}

export function GuardRulesView({
  connectionState,
  guardOn,
  busy,
  onToggleGuard,
}: GuardRulesViewProps) {
  const connected = connectionState === "connected";
  const statusUnknown = !connected || guardOn === null;
  const [confirmTarget, setConfirmTarget] = useState<boolean | null>(null);
  const [activeRuleIdx, setActiveRuleIdx] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);

  useEffect(() => {
    if (paused || POLICY_RULES.length === 0) return;
    const timer = window.setInterval(() => {
      setActiveRuleIdx((prev) => (prev + 1) % POLICY_RULES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [paused]);

  const activeCount = statusUnknown
    ? null
    : guardOn
      ? POLICY_RULES.length
      : POLICY_RULES.filter((r) => r.alwaysOn).length;

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[#E6EDF3] sm:text-[28px] sm:leading-9">
            {statusUnknown || activeCount === null
              ? "Guard rules"
              : `${activeCount} of ${POLICY_RULES.length} rules enforcing`}
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            Sign-in and permission checks are designed to stay active even when the guard is off{" "}
            <span className="font-mono text-[11px] text-[#6E7681]">(R0, R1)</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || statusUnknown}
          onClick={() => guardOn !== null && setConfirmTarget(!guardOn)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-[#1F6FEB] px-4 py-2 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-[#388BFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {statusUnknown ? (
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          ) : guardOn ? (
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          )}
          {statusUnknown
            ? "Guard unavailable"
            : guardOn
              ? "Turn Guard OFF"
              : "Restore Guard ON"}
        </button>
      </div>

      {/* Interactive Rule Sequence (never shows ENFORCED or PAUSED when backend status is unknown) */}
      <section
        aria-label="Rule evaluation sequence"
        className="rounded-md border border-[#30363D] bg-[#010409] p-5"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
            Rule evaluation sequence
          </span>
          <span className="font-mono text-[11px] text-[#6E7681] tabular-nums">
            {statusUnknown ? "Status unavailable · " : ""}
            {paused ? "Paused on inspect" : "Auto-cycling"} · {activeRuleIdx + 1}/{POLICY_RULES.length}
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {POLICY_RULES.map((rule, idx) => {
            const focused = idx === activeRuleIdx;
            const liveActive = statusUnknown ? null : rule.alwaysOn || guardOn;
            const shortCode = rule.code.split("_")[0];
            return (
              <button
                key={`stack-${rule.code}`}
                type="button"
                data-active={focused}
                onMouseEnter={() => setActiveRuleIdx(idx)}
                onClick={() => setActiveRuleIdx(idx)}
                className={`aegis-focus-card w-full rounded-md border px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] ${
                  focused
                    ? "border-[#2F81F7] bg-[#161B22]"
                    : "border-[#30363D] bg-[#0D1117] hover:bg-[#161B22]"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <span className="font-mono text-[11px] text-[#58A6FF] tabular-nums">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="truncate text-[13px] font-semibold text-[#E6EDF3]">
                      {rule.label}
                    </span>
                    <span className="hidden shrink-0 font-mono text-[10px] text-[#6E7681] sm:inline">
                      {shortCode}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[10px] font-semibold ${
                      liveActive === null
                        ? "text-[#8B949E]"
                        : liveActive
                          ? "text-[#3FB950]"
                          : "text-[#D29922]"
                    }`}
                  >
                    {liveActive === null
                      ? "UNKNOWN"
                      : liveActive
                        ? "ENFORCED"
                        : "PAUSED"}
                  </span>
                </div>
                <div className="aegis-expand" data-open={focused}>
                  <div>
                    <p className="mt-2 text-[12px] leading-5 text-[#8B949E]">
                      {rule.description}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2-Column Equal-Height Rule Cards */}
      <section aria-label="Rule definitions" className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
        {POLICY_RULES.map((rule) => {
          const liveActive = statusUnknown ? null : rule.alwaysOn || guardOn;
          const shortCode = rule.code.split("_")[0];
          return (
            <article
              key={rule.code}
              className="flex h-full flex-col justify-between gap-4 rounded-md border border-[#30363D] bg-[#161B22] p-5 transition-colors hover:border-[#484F58]"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <h2 className="truncate text-[15px] font-semibold text-[#E6EDF3]">
                      {rule.label}
                    </h2>
                    <span className="shrink-0 font-mono text-[11px] text-[#6E7681]">
                      {shortCode}
                    </span>
                  </div>
                  {liveActive === null ? (
                    <StatusBadge tone="slate">
                      <HelpCircle className="h-3 w-3" aria-hidden="true" />
                      Unavailable
                    </StatusBadge>
                  ) : rule.alwaysOn ? (
                    <StatusBadge tone="emerald">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Always ON
                    </StatusBadge>
                  ) : liveActive ? (
                    <StatusBadge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Active
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="amber">
                      <PauseCircle className="h-3 w-3" aria-hidden="true" />
                      Paused
                    </StatusBadge>
                  )}
                </div>

                <p className="text-[13px] leading-5 text-[#8B949E]">
                  {rule.description}
                </p>
                <span className="font-mono text-[10px] text-[#6E7681]">
                  {rule.code}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#30363D] pt-3 text-[12px]">
                <span className="text-[#8B949E]">
                  When Guard is OFF · <span className="font-mono text-[#E6EDF3]">HTTP {rule.typicalStatus}</span>
                </span>
                <span
                  className={`font-mono font-medium ${
                    rule.alwaysOn ? "text-[#7EE787]" : "text-[#E3B341]"
                  }`}
                >
                  {rule.alwaysOn ? "Stays active" : "Bypassed"}
                </span>
              </div>
            </article>
          );
        })}
      </section>

      {/* Non-Policy Proxy Validation / Error Codes */}
      <section className="rounded-md border border-[#30363D] bg-[#161B22] p-5">
        <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
          Validation &amp; tool error codes
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {ERROR_CODES.map((item) => (
            <div
              key={item.code}
              className="rounded-md border border-[#30363D] bg-[#0D1117] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-medium text-[#58A6FF]">
                  {item.code}
                </span>
                <span className="font-mono text-[11px] text-[#8B949E]">
                  HTTP {item.typicalStatus}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] text-[#8B949E]">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={`Turn Guard ${confirmTarget ? "ON" : "OFF"}?`}
        description={
          confirmTarget
            ? "Turns all safety rules back on, then refreshes guard state."
            : "Pauses content-safety rules while keeping sign-in and permission checks on, then refreshes guard state."
        }
        confirmLabel={`Turn Guard ${confirmTarget ? "ON" : "OFF"}`}
        confirmTone={confirmTarget ? "gold" : "amber"}
        busy={busy}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          const target = confirmTarget;
          setConfirmTarget(null);
          if (target !== null) void onToggleGuard(target);
        }}
      />
    </div>
  );
}
