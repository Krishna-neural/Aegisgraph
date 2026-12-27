import { useState } from "react";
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

  const activeCount =
    guardOn === null ? null : guardOn ? POLICY_RULES.length : POLICY_RULES.filter((r) => r.alwaysOn).length;

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      {/* Header matching Stitch rules / rules_guard_off */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]">
            {!connected || activeCount === null
              ? "Guard rules"
              : `${activeCount} of ${POLICY_RULES.length} rules enforcing`}
          </h1>
          <p className="mt-1 text-[14px] text-[#9E9EA9]">
            Sign-in and permission checks stay on even when the guard is off{" "}
            <span className="font-mono text-[11px] text-[#71717A]">(R0, R1)</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !connected || guardOn === null}
          onClick={() => guardOn !== null && setConfirmTarget(!guardOn)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#E2B96F] px-4 py-2.5 text-[14px] font-medium text-[#140F05] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:cursor-not-allowed disabled:opacity-45"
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

      {/* 2-Column Equal-Height Rule Cards */}
      <section aria-label="Rule definitions" className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
        {POLICY_RULES.map((rule) => {
          const isActive = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
          const shortCode = rule.code.split("_")[0];
          return (
            <article
              key={rule.code}
              className="flex h-full flex-col justify-between gap-4 rounded-xl border border-[#25252B] bg-[#101013] p-6"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <h2 className="truncate text-[16px] font-semibold text-[#F4F4F5]">
                      {rule.label}
                    </h2>
                    <span className="shrink-0 font-mono text-[11px] text-[#71717A]">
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

                <p className="text-[13px] leading-5 text-[#9E9EA9]">
                  {rule.description}
                </p>
                <span className="font-mono text-[10px] text-[#52525E]">
                  {rule.code}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#25252B] pt-3 text-[12px]">
                <span className="text-[#9E9EA9]">
                  When Guard is OFF · <span className="font-mono text-[#F4F4F5]">HTTP {rule.typicalStatus}</span>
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
      <section className="rounded-xl border border-[#25252B] bg-[#101013] p-6">
        <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#9E9EA9]">
          Validation &amp; tool error codes
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {ERROR_CODES.map((item) => (
            <div
              key={item.code}
              className="rounded-lg border border-[#25252B] bg-[#16161A] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-medium text-[#E2B96F]">
                  {item.code}
                </span>
                <span className="font-mono text-[11px] text-[#9E9EA9]">
                  HTTP {item.typicalStatus}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] text-[#9E9EA9]">{item.description}</p>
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
