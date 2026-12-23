import type { ReactNode } from "react";
import {
  Activity,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  Loader2,
  RefreshCw,
  Scissors,
  ScrollText,
  Shield,
} from "lucide-react";
import type { ConnectionState, NavTab } from "../types/api";

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel?: string;
  icon: typeof Shield;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "graph", label: "Security Graph", shortLabel: "Graph", icon: GitBranch },
  { id: "simulator", label: "Attack Simulator", shortLabel: "Simulator", icon: FlaskConical },
  { id: "revocation", label: "Revocation Analysis", shortLabel: "Revocations", icon: Scissors },
  { id: "guard", label: "Runtime Guard", shortLabel: "Guard Rules", icon: Shield },
  { id: "audit", label: "Audit Logs", shortLabel: "Audit Log", icon: ScrollText },
  { id: "scenarios", label: "Scenario Explorer", shortLabel: "Scenarios", icon: ListChecks },
  { id: "settings", label: "Settings / API Status", shortLabel: "API Status", icon: Activity },
];

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Monitor",
    items: NAV_ITEMS.filter((i) => i.id === "overview" || i.id === "graph"),
  },
  {
    label: "Simulate",
    items: NAV_ITEMS.filter((i) => i.id === "simulator" || i.id === "revocation"),
  },
  {
    label: "Protect",
    items: NAV_ITEMS.filter((i) => i.id === "guard" || i.id === "audit"),
  },
  {
    label: "Reference",
    items: NAV_ITEMS.filter((i) => i.id === "scenarios" || i.id === "settings"),
  },
];

interface LayoutShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connectionState: ConnectionState;
  guardOn: boolean | null;
  busy: boolean;
  onRefresh: () => void;
  children: ReactNode;
}

export function LayoutShell({
  activeTab,
  onSelectTab,
  connectionState,
  guardOn,
  busy,
  onRefresh,
  children,
}: LayoutShellProps) {
  const activeMeta = NAV_ITEMS.find((item) => item.id === activeTab)!;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090B] text-[#F4F4F5]">
      {/* Calm labeled sidebar on desktop (lg+), compact icon rail on narrow screens */}
      <aside
        aria-label="Primary navigation"
        className="flex w-16 shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#0C0C0F] py-3.5 lg:w-[220px]"
      >
        <div className="flex flex-col gap-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => onSelectTab("overview")}
            aria-label="AegisGraph Home"
            className="flex items-center gap-2.5 px-3 text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] lg:px-4"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E2B96F]/[0.12] text-[#E2B96F] ring-1 ring-inset ring-[#E2B96F]/30">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 2L4 5.5V11.5C4 16.8 7.4 21.6 12 23C16.6 21.6 20 16.8 20 11.5V5.5L12 2Z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="11" r="2.25" fill="currentColor" />
                <path
                  d="M12 13.25V17"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="hidden min-w-0 lg:block">
              <span className="block truncate text-[14px] font-semibold tracking-[-0.2px] text-[#F4F4F5]">
                AegisGraph
              </span>
              <span className="block truncate text-[11px] text-[#71717A]">
                Local demo
              </span>
            </span>
          </button>

          {/* Grouped navigation */}
          <nav className="flex flex-col gap-5 px-2.5 lg:px-3">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="flex flex-col gap-0.5">
                <div className="mb-1 hidden px-2.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#52525E] lg:block">
                  {group.label}
                </div>
                {group.items.map(({ id, label, shortLabel, icon: Icon }) => {
                  const active = id === activeTab;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      aria-label={label}
                      onClick={() => onSelectTab(id)}
                      className={`group relative flex h-9 items-center justify-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] lg:justify-start lg:px-2.5 ${
                        active
                          ? "bg-white/[0.07] font-medium text-[#FAFAFA]"
                          : "font-normal text-[#9E9EA9] hover:bg-white/[0.04] hover:text-[#F4F4F5]"
                      }`}
                    >
                      <Icon
                        className={`h-[16px] w-[16px] shrink-0 ${
                          active ? "text-[#E2B96F]" : "text-[#71717A] group-hover:text-[#D4D4D8]"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="hidden truncate lg:inline">
                        {shortLabel ?? label}
                      </span>
                      <span
                        role="tooltip"
                        className="pointer-events-none absolute left-14 z-40 whitespace-nowrap rounded-md border border-white/[0.08] bg-[#18181B] px-2.5 py-1 text-[12px] font-medium text-[#F4F4F5] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 lg:hidden"
                      >
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Footer subtle backend status */}
        <div className="px-3 pt-3 lg:border-t lg:border-white/[0.06] lg:px-4">
          <div className="hidden items-center gap-2 text-[11px] text-[#71717A] lg:flex">
            <span
              className={`h-1.5 w-1.5 shrink