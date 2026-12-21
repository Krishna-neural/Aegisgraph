import type { ReactNode } from "react";

type BadgeTone = "emerald" | "rose" | "amber" | "gold" | "cyan" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald:
    "bg-[#0D281D] text-[#86EFAC] border-[#22C55E]",
  rose:
    "bg-[#2C1116] text-[#FCA5A5] border-[#EF4444]",
  amber:
    "bg-[#2B1F0B] text-[#FCD34D] border-[#F59E0B]",
  gold:
    "bg-[#261F12] text-[#F5DFB0] border-[#E2B96F]",
  // Kept for backwards compatibility with any caller; mapped to primary champagne gold.
  cyan:
    "bg-[#261F12] text-[#F5DFB0] border-[#E2B96F]",
  slate:
    "bg-[#16161A] text-[#9E9EA9] border-[#25252B]",
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  emerald: "bg-[#22C55E]",
  rose: "bg-[#EF4444]",
  amber: "bg-[#F59E0B]",
  gold: "bg-[#E2B96F]",
  cyan: "bg-[#E2B96F]",
  slate: "bg-[#9E9EA9]",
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
