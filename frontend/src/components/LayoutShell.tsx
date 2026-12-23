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
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { ConnectionState, NavTab } from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface NavItem {
  id: NavTab;
  label: string;
  icon: typeof Shield;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "simulator", label: "Attack Simulator", icon: FlaskConical },
  { id: "graph", label: "Security Graph", icon: GitBranch },
  { id: "guard", label: "Runtime Guard", icon: Shield },
  { id: "audit", label: "Audit Logs", icon: ScrollText },
  { id: "revocation", label: "Revocation Analysis", icon: Scissors },
  { id: "scenarios", label: "Scenario Explorer", icon: ListChecks },
  { id: "settings", label: "Settings / API Status", icon: Activity },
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
      {/* Slim Icon Rail Sidebar (Stitch design) */}
      <aside
        aria-label="Primary navigation"
        className="flex w-16 shrink-0 flex-col items-center justify-between border-r border-[#25252B] bg-[#101013] py-4"
      >
        <div className="flex flex-col items-center gap-6">
          {/* Brand Emblem */}
          <button
            type="button"
            onClick={() => onSelectTab("overview")}
            aria-label="AegisGraph Home"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2B96F] bg-[#261F12] text-[#E2B96F] transition-opacity duration-150 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
          </button>

          {/* 8 Section Rail Buttons with Hover/Focus Tooltips */}
          <nav className="flex flex-col items-center gap-2">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = id === activeTab;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  onClick={() => onSelectTab(id)}
                  className={`group relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] ${
                    active
                      ? "border border-[#E2B96F] bg-[#261F12] text-[#F5DFB0]"
                      : "text-[#9E9EA9] hover:bg-[#16161A] hover:text-[#F4F4F5]"
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-14 z-40 whitespace-nowrap rounded-lg border border-[#25252B] bg-[#1E1E24] px-2.5 py-1 text-[12px] font-medium text-[#F4F4F5] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Refresh Action */}
        <button
          type="button"
          disabled={busy}
          onClick={onRefresh}
          aria-label="Refresh backend state"
          className="group relative flex h-10 w-10 items-center justify-center rounded-lg text-[#9E9EA9] transition-colors duration-150 hover:bg-[#16161A] hover:text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-45"
        >
          <RefreshCw
            className={`h-[18px] w-[18px] ${busy ? "animate-spin text-[#E2B96F]" : ""}`}
            aria-hidden="true"
          />
          <span
            role="tooltip"
            className="pointer-events-none absolute left-14 z-40 whitespace-nowrap rounded-lg border border-[#25252B] bg-[#1E1E24] px-2.5 py-1 text-[12px] font-medium text-[#F4F4F5] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
          >
            Refresh
          </span>
        </button>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Global Top Header (Stitch breadcrumb + pill badges) */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#25252B] bg-[#101013] px-6 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => onSelectTab("overview")}
              className="text-[16px] font-semibold tracking-tight text-[#F4F4F5] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F]"
            >
              AegisGraph
            </button>
            <span className="hidden text-[#52525E] sm:inline" aria-hidden="true">
              /
            </span>
            <span className="hidden truncate text-[14px] sm:inline text-[#9E9EA9]">
              {activeMeta.label}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Connection status — never shows "Connected" before a real request succeeds */}
            {connectionState === "connecting" ? (
              <StatusBadge tone="slate">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Connecting
              </StatusBadge>
            ) : connectionState === "connected" ? (
              <StatusBadge tone="emerald">
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                Connected
              </StatusBadge>
            ) : (
              <StatusBadge tone="rose">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Disconnected
              </StatusBadge>
            )}

            {/* Guard state from GET /guard */}
            {connectionState !== "connected" || guardOn === null ? (
              <StatusBadge tone="slate">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Guard: N/A
              </StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="emerald">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Guard ON
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Guard OFF
              </StatusBadge>
            )}

            {/* Local demo pill */}
            <StatusBadge tone="slate" className="hidden sm:inline-flex">
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Local demo
            </StatusBadge>

            {/* Header Refresh button */}
            <button
              type="button"
              disabled={busy}
              onClick={onRefresh}
              className="hidden items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 py-1 text-[12px] font-medium text-[#F4F4F5] transition-colors duration-150 hover:bg-[#1E1E24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-45 md:inline-flex"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#9E9EA9] ${busy ? "animate-spin text-[#E2B96F]" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-[#09090B]">
          {children}
        </main>
      </div>
    </div>
  );
}
