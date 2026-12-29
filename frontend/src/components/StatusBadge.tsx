import type { ReactNode } from "react";

type BadgeTone = "emerald" | "rose" | "amber" | "gold" | "cyan" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald:
    "bg-[#238636]/15 text-[#7EE787] border-[#238636]/60",
  rose:
    "bg-[#DA3633]/15 text-[#FFA198] border-[#F85149]/55",
  amber:
    "bg-[#BB8009]/15 text-[#E3B341] border-[#D29922]/55",
  gold:
    "bg-[#1F6FEB]/15 text-[#79C0FF] border-[#2F81F7]/55",
  // Kept for backwards compatibility with existing callers; mapped to GitHub Dark accent blue.
  cyan:
    "bg-[#1F6FEB]/15 text-[#79C0FF] border-[#2F81F7]/55",
  slate:
    "bg-[#21262D] text-[#8B949E] border-[#30363D]",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#3FB950]",
  rose: "bg-[#F85149]",
  amber: "bg-[#D29922]",
  gold: "bg-[#58A6FF]",
  cyan: "bg-[#58A6FF]",
  slate: "bg-[#8B949E]",
};

interface StatusBadgeProps {
  tone: BadgeTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}

export function StatusBadge({
  tone,
  children,
  dot = false,
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium leading-4 whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]}`} />}
      {children}
    </span>
  );
}
