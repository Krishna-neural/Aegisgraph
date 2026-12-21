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
            Baseline rules <span className="font-mono text-[#F4F4F5]">R0</span> and{" "}
            <span className="font-mono text-[#F4F4F5]">R1</span> stay active even when Guard is OFF.
            Descriptions match <span className="font-mono text-[#F4F4F5]">docs/API_CONTRACT.md</span>.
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
        <div className="rounded-xl border border-[#EF4444]/60 bg-[#2C1116] px-4 py-3 text-[13px] text-[#FCA5A5]">
          Backend disconnected. Guard state is not available.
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
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border border-[#25252B] bg-[#1E1E24] px-2 py-0.5 font-mono text-[13px] font-medium ${
                        isActive ? "text-[#E2B96F]" : "text-[#9E9EA9]"
                      }`}
                    >
                      {shortCode}
                    </span>
                    <span className="font-mono text-[12px] text-[#9E9EA9]">
                      {rule.code}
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
                      Bypassed
                    </StatusBadge>
                  )}
                </div>

                <h2 className="text-[16px] font-semibold text-[#F4F4F5]">
                  {rule.label}
                </h2>
                <p className="text-[13px] leading-5 text-[#9E9EA9]">
                  {rule.description}
                </p>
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
        title={`Turn Runtime Guard ${confirmTarget ? "ON" : "OFF"}?`}
        description={
          confirmTarget
            ? "Enables R2–R5 alongside R0 and R1, then refreshes Guard state."
            : "Bypasses R2–R5 while keeping R0 and R1 active, then refreshes Guard state."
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
