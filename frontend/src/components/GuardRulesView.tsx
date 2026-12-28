import { useEffect, useState } from "react";
import {
  CheckCircle2,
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

  const activeCount =
    guardOn === null ? null : guardOn ? POLICY_RULES.length : POLICY_RULES.filter((r) => r.alwaysOn).length;

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      {/* Header matching Stitch rules / rules_guard_off */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-[38px]">
            {!connected || activeCount === null
              ? "Guard rules"
              : `${activeCount} of ${POLICY_RULES.length} rules enforcing`}
          </h1>
          <p className="mt-1 text-[14px] text-[#8B949E]">
            Sign-in and permission checks stay on even when the guard is off{" "}
            <span className="font-mono text-[11px] text-[#6E7681]">(R0, R1)</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !connected || guardOn === null}
          onClick={() => guardOn !== null && setConfirmTarget(!guardOn)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#2F81F7] px-4 py-2.5 text-[14px] font-medium text-white transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {guardOn ? (
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          )}
          {guardOn === null ? "Guard unavailable" : guardOn ? "Turn Guard OFF" : "Restore Guard ON"}
        </button>
      </div>

      {!connected && (
        <div className="rounded-xl border border-[#F59E0B]/50 bg-[#2B1F0B] px-4 py-3 text-[13px] text-[#FCD34D]">
          {connectionState === "unauthorized"
            ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
            : "Backend disconnected. Guard state is not available."}
        </div>
      )}

      {/* Scrolling Rule Stack with Active Focus (masked vertical stack) */}
      <section
        aria-label="Active rule spotlight"
        className="rounded-xl border border-[#30363D] bg-[#010409] p-5"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
            Live rule enforcement sequence
          </span>
          <span className="font-mono text-[11px] text-[#6E7681] tabular-nums">
            {paused ? "Paused on inspect" : "Auto-cycling"} · {activeRuleIdx + 1}/{POLICY_RULES.length}
          </span>
        </div>
        <div className="aegis-mask-y flex flex-col gap-2.5 py-3">
          {POLICY_RULES.map((rule, idx) => {
            const focused = idx === activeRuleIdx;
            const isActive = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
            return (
              <button
                key={`stack-${rule.code}`}
                type="button"
                data-active={focused}
                onMouseEnter={() => setActiveRuleIdx(idx)}
                onClick={() => setActiveRuleIdx(idx)}
                className={`aegis-focus-card w-full rounded-lg border px-4 py-3 text-left ${
                  focused
                    ? "border-[#2F81F7]/50 bg-[#161B22]"
                    : "border-[#30363D] bg-[#161B22]/80 opacity-75 hover:opacity-100"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[11px] text-[#2F81F7] tabular-nums">
                      0{idx + 1}
                    </span>
                    <span className="truncate text-[13px] font-semibold text-[#E6EDF3]">
                      {rule.label}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[11px] ${
                      isActive ? "text-[#86EFAC]" : "text-[#FCD34D]"
                    }`}
                  >
                    {isActive ? "ENFORCED" : "PAUSED"}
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
      <section aria-label="Rule definitions" className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
        {POLICY_RULES.map((rule) => {
          const isActive = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
          const shortCode = rule.code.split("_")[0];
          return (
            <article
              key={rule.code}
              className="flex h-full flex-col justify-between gap-4 rounded-md border border-[#30363D] bg-[#161B22] p-6"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <h2 className="truncate text-[16px] font-semibold text-[#E6EDF3]">
                      {rule.label}
                    </h2>
                    <span className="shrink-0 font-mono text-[11px] text-[#6E7681]">
                      {shortCode}
                    </span>
                  </div>
                  {rule.alwaysOn ? (
                    <StatusBadge tone="emerald">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Always ON
                    </StatusBadge>
                  ) : guardOn === null ? (
                    <StatusBadge tone="slate">Not available</StatusBadge>
                  ) : isActive ? (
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
                <span className="font-mono text-[10px] text-[#52525E]">
                  {rule.code}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#30363D] pt-3 text-[12px]">
                <span className="text-[#8B949E]">
                  When Guard is OFF · <span className="font-mono text-[#E6EDF3]">HTTP {rule.typicalStatus}</span>
                </span>
                <span
                  className={`font-mono font-medium ${
                    rule.alwaysOn ? "text-[#86EFAC]" : "text-[#FCD34D]"
                  }`}
                >
                  {rule.alwaysOn ? "Enforced" : "Bypassed"}
                </span>
              </div>
            </article>
          );
        })}
      </section>

      {/* Non-Policy Proxy Validation / Error Codes */}
      <section className="rounded-md border border-[#30363D] bg-[#161B22] p-6">
        <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
          Validation &amp; tool error codes
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {ERROR_CODES.map((item) => (
            <div
              key={item.code}
              className="rounded-lg border border-[#30363D] bg-[#21262D] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-medium text-[#2F81F7]">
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
