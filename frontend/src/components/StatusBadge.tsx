import type { ReactNode } from "react";

export type BadgeTone = "emerald" | "rose" | "amber" | "blue" | "lime" | "ink" | "slate" | "cyan" | "violet" | "gold";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#E6F4EC] text-[#146C43] border-[#146C43]/30",
  rose: "bg-[#FDECEC] text-[#C92A2A] border-[#C92A2A]/35",
  amber: "bg-[#FEF3C7] text-[#9A5800] border-[#9A5800]/35",
  blue: "bg-[#EAEDFF] text-[#2438E0] border-[#354BFF]/35",
  lime: "bg-[#D7F36A] text-[#171717] border-[#171717]/20",
  ink: "bg-[#171717] text-[#F7F7F2] border-[#171717]",
  slate: "bg-[#EFEFE7] text-[#52524E] border-[#171717]/15",
  // Legacy aliases mapped seamlessly into the Neo-Editorial system
  cyan: "bg-[#EAEDFF] text-[#2438E0] border-[#354BFF]/35",
  violet: "bg-[#EFEFE7] text-[#171717] border-[#171717]/20",
  gold: "bg-[#D7F36A] text-[#171717] border-[#171717]/20",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#146C43]",
  rose: "bg-[#C92A2A]",
  amber: "bg-[#9A5800]",
  blue: "bg-[#354BFF]",
  lime: "bg-[#171717]",
  ink: "bg-[#D7F36A]",
  slate: "bg-[#52524E]",
  cyan: "bg-[#354BFF]",
  violet: "bg-[#171717]",
  gold: "bg-[#171717]",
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
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[10px] font-medium leading-4 tracking-[0.04em] uppercase whitespace-nowrap transition-colors duration-150 ${TONE_CLASSES[tone]} ${className}`}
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
