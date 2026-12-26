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
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="aegis-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-6">
        <div>
          <StatusBadge tone={guardOn ? "emerald" : guardOn === false ? "amber" : "slate"} dot={guardOn !== null}>
            {guardOn === null ? "Guard Unavailable" : guardOn ? "Full Protection Active" : "Baseline Only"}
          </StatusBadge>
          <h1 className="aegis-heading-font mt-2.5 text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9] sm:text-[28px]">
            {!connected || activeCount === null
              ? "Runtime Guard Rules"
              : `${activeCount} of ${POLICY_RULES.length} policy rules enforcing`}
          </h1>
          <p className="mt-1 text-[13px] text-[#94A3B8]">
            Baseline rules <span className="font-mono text-[#E2E8F0]">R0</span> and{" "}
            <span className="font-mono text-[#E2E8F0]">R1</span> remain enforced even when Guard is OFF.
            Descriptions match <span className="font-mono text-[#E2E8F0]">docs/API_CONTRACT.md</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !connected || guardOn === null}
          onClick={() => guardOn !== null && setConfirmTarget(!guardOn)}
          className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-all disabled:opacity-45 ${
            guardOn
              ? "border border-[#F59E0B]/50 bg-[#2D1A06] text-[#FCD34D] hover:bg-[#3A2208]"
              : "bg-[#22D3EE] text-[#050914] shadow-[0_0_24px_-8px_rgba(34,211,238,0.8)] hover:bg-[#67E8F9]"
          }`}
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
        <div className="rounded-xl border border-[#EF4444]/55 bg-[#2C0F14]/85 px-4 py-3 text-[13px] text-[#FCA5A5]">
          Backend disconnected. Guard state is not available.
        </div>
      )}

      <section aria-label="Rule definitions" className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
        {POLICY_RULES.map((rule, idx) => {
          const isActive = guardOn === null ? rule.alwaysOn : rule.alwaysOn || guardOn;
          const shortCode = rule.code.split("_")[0];
          return (
            <article
              key={rule.code}
              style={{ animationDelay: `${idx * 45}ms` }}
              className="animate-card-enter aegis-panel aegis-card-hover flex h-full flex-col justify-between gap-4 rounded-2xl p-6"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg border px-2 py-0.5 font-mono text-[12px] font-bold ${
                        isActive
                          ? "border-[#22D3EE]/40 bg-[#083344]/80 text-[#67E8F9]"
                          : "border-[#334155] bg-[#0F172A] text-[#64748B]"
                      }`}
                    >
                      {shortCode}
                    </span>
                    <span className="font-mono text-[12px] text-[#94A3B8]">{rule.code}</span>
                  </div>
                  {rule.alwaysOn ? (
                    <StatusBadge tone="emerald">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      Always ON
                    </StatusBadge>
                  ) : guardOn === null ? (
                    <StatusBadge tone="slate">N/A</StatusBadge>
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

                <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
                  {rule.label}
                </h2>
                <p className="text-[13px] leading-5 text-[#94A3B8]">{rule.description}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B] pt-3 text-[12px]">
                <span className="text-[#64748B]">
                  Typical status · <span className="font-mono text-[#CBD5E1]">HTTP {rule.typicalStatus}</span>
                </span>
                <span className={`font-mono font-semibold ${rule.alwaysOn ? "text-[#6EE7B7]" : "text-[#FCD34D]"}`}>
                  {rule.alwaysOn ? "Always enforced" : "Guard-controlled"}
                </span>
              </div>
            </article>
          );
        })}
      </section>

      <section className="aegis-panel rounded-2xl p-6">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
          Validation &amp; Tool Error Codes
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {ERROR_CODES.map((item) => (
            <div
              key={item.code}
              className="rounded-xl border border-[#1E293B] bg-[#0B1120]/80 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-semibold text-[#A78BFA]">
                  {item.code}
                </span>
                <span className="font-mono text-[11px] text-[#64748B]">
                  HTTP {item.typicalStatus}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] text-[#94A3B8]">{item.description}</p>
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
        confirmTone={confirmTarget ? "cyan" : "amber"}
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
