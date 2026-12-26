import type { ReactNode } from "react";

export type BadgeTone = "emerald" | "rose" | "amber" | "cyan" | "violet" | "gold" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#06281E]/90 text-[#6EE7B7] border-[#10B981]/45",
  rose: "bg-[#2C0F14]/90 text-[#FCA5A5] border-[#EF4444]/45",
  amber: "bg-[#2D1A06]/90 text-[#FCD34D] border-[#F59E0B]/45",
  cyan: "bg-[#083344]/90 text-[#A5F3FC] border-[#22D3EE]/45",
  violet: "bg-[#2E1065]/80 text-[#DDD6FE] border-[#8B5CF6]/45",
  // Legacy alias mapped cleanly to electric cyan
  gold: "bg-[#083344]/90 text-[#A5F3FC] border-[#22D3EE]/45",
  slate: "bg-[#0F172A]/90 text-[#94A3B8] border-[#334155]/70",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#10B981]",
  rose: "bg-[#EF4444]",
  amber: "bg-[#F59E0B]",
  cyan: "bg-[#22D3EE]",
  violet: "bg-[#8B5CF6]",
  gold: "bg-[#22D3EE]",
  slate: "bg-[#64748B]",
};

interface StatusBadgeProps {
  tone: BadgeTone;
  children: ReactNode;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}

export function StatusBadge({
  tone,
  children,
  dot = false,
  pulse = false,
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-[0.01em] whitespace-nowrap transition-colors duration-150 ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && (
        <span className="relative inline-flex h-1.5 w-1.5 shrink-0">
          {pulse && (
            <span
              className={`animate-status-pulse absolute inline-flex h-full w-full rounded-full ${DOT_CLASSES[tone]}`}
            />
          )}
          <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]}`} />
        </span>
      )}
      {children}
    </span>
  );
}
