import { useState } from "react";
import { CheckCircle2, Lock, PauseCircle, ShieldAlert, ShieldCheck } from "lucide-react";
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
    guardOn === null
      ? null
      : guardOn
        ? POLICY_RULES.length
        : POLICY_RULES.filter((r) => r.alwaysOn).length;

  return (
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-8 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <section className="flex flex-wrap items-end justify-between gap-6 border-b border-[#171717] pb-8">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="neo-kicker text-[#354BFF]">05 / Runtime Guard</span>
            <StatusBadge tone={guardOn ? "lime" : guardOn === false ? "amber" : "slate"}>
              {guardOn === null ? "Unavailable" : guardOn ? "Full Policy" : "Baseline Only"}
            </StatusBadge>
          </div>
          <h1 className="neo-display mt-3 text-[36px] font-bold leading-none text-[#171717] sm:text-[48px]">
            {!connected || activeCount === null
              ? "Guard Policy Rules"
              : `${activeCount} of ${POLICY_RULES.length} rules active.`}
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-6 text-[#52524E]">
            Baseline checks <span className="font-mono text-[#171717]">R0</span> and{" "}
            <span className="font-mono text-[#171717]">R1</span> stay enforced even when Guard is OFF.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !connected || guardOn === null}
          onClick={() => guardOn !== null && setConfirmTarget(!guardOn)}
          className={`inline-flex shrink-0 items-center gap-2 rounded-sm border border-[#171717] px-5 py-3 text-[13px] font-semibold transition-colors disabled:opacity-45 ${
            guardOn
              ? "bg-[#D7F36A] text-[#171717] hover:bg-[#c8e84e]"
              : "bg-[#354BFF] text-[#FFFFFF] hover:bg-[#2438E0]"
          }`}
        >
          {guardOn ? <ShieldAlert className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {guardOn === null ? "Unavailable" : guardOn ? "Turn Guard OFF" : "Restore Guard ON"}
        </button>
      </section>

      <section className="grid grid-cols-1 gap-0 border border-[#171717] bg-[#FFFFFF] md:grid-cols-2">
        {POLICY_RULES.map((rule, idx) => {
          const isActive = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
          const shortCode = rule.code.split("_")[0];
          return (
            <article
              key={rule.code}
              className={`flex flex-col justify-between gap-5 p-6 ${
                idx % 2 === 1 ? "md:border-l md:border-[#171717]/15" : ""
              } ${idx >= 2 ? "border-t border-[#171717]/15" : ""}`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2 py-0.5 font-mono text-[12px] font-bold ${
                        isActive ? "bg-[#171717] text-[#D7F36A]" : "bg-[#EFEFE7] text-[#787872]"
                      }`}
                    >
                      {shortCode}
                    </span>
                    <span className="font-mono text-[11px] text-[#52524E]">{rule.code}</span>
                  </div>
                  {rule.alwaysOn ? (
                    <StatusBadge tone="ink">
                      <Lock className="h-3 w-3" />
                      Always ON
                    </StatusBadge>
                  ) : guardOn === null ? (
                    <StatusBadge tone="slate">N/A</StatusBadge>
                  ) : isActive ? (
                    <StatusBadge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" />
                      Active
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="amber">
                      <PauseCircle className="h-3 w-3" />
                      Bypassed
                    </StatusBadge>
                  )}
                </div>
                <h2 className="neo-display text-[22px] font-bold text-[#171717]">{rule.label}</h2>
                <p className="text-[13px] leading-5 text-[#52524E]">{rule.description}</p>
              </div>

              <div className="flex items-center justify-between border-t border-[#171717]/12 pt-3 font-mono text-[11px]">
                <span className="text-[#787872]">HTTP {rule.typicalStatus}</span>
                <span className={rule.alwaysOn ? "font-semibold text-[#146C43]" : "font-semibold text-[#9A5800]"}>
                  {rule.alwaysOn ? "ALWAYS ENFORCED" : "GUARD-CONTROLLED"}
                </span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="neo-card p-6">
        <div className="neo-kicker mb-4">Validation &amp; Tool Error Codes</div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {ERROR_CODES.map((item) => (
            <div key={item.code} className="border border-[#171717]/15 bg-[#F7F7F2] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-semibold text-[#354BFF]">{item.code}</span>
                <span className="font-mono text-[11px] text-[#787872]">HTTP {item.typicalStatus}</span>
              </div>
              <p className="mt-1.5 text-[13px] text-[#52524E]">{item.description}</p>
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
        confirmTone={confirmTarget ? "blue" : "amber"}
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
