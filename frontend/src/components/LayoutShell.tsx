import type { ReactNode } from "react";
import {
  Building2,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Shield,
} from "lucide-react";
import { API_BASE } from "../lib/api";
import type { ConnectionState, NavTab } from "../types/api";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");

export type PrimaryMenuId = "overview" | "studio" | "graph" | "simulation_lab" | "guard";

interface NavItem {
  id: PrimaryMenuId;
  label: string;
  mobileLabel: string;
  icon: typeof Shield;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", mobileLabel: "Overview", icon: LayoutDashboard },
  { id: "studio", label: "My Organisation", mobileLabel: "Org", icon: Building2 },
  { id: "graph", label: "Graph & Fixes", mobileLabel: "Graph", icon: GitBranch },
  { id: "simulation_lab", label: "Test Lab", mobileLabel: "Test Lab", icon: FlaskConical },
  { id: "guard", label: "Guard", mobileLabel: "Guard", icon: Shield },
];

function primaryTabFor(tab: NavTab): PrimaryMenuId {
  if (tab === "overview") return "overview";
  if (tab === "studio") return "studio";
  if (tab === "graph" || tab === "revocation") return "graph";
  if (tab === "simulation_lab" || tab === "simulator") return "simulation_lab";
  return "guard";
}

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
  const activePrimary = primaryTabFor(activeTab);
  const activeMeta = NAV_ITEMS.find((item) => item.id === activePrimary) ?? NAV_ITEMS[0];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#09090B] text-[#F4F4F5] md:flex-row">
      {/* Desktop / Tablet Sidebar */}
      <aside
        aria-label="Primary navigation"
        className="hidden shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#0C0C0F] py-3.5 md:flex md:w-16 lg:w-[220px]"
      >
        <div className="flex flex-col gap-6">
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

          <nav className="flex flex-col gap-1 px-2.5 lg:px-3">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = id === activePrimary;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  onClick={() => onSelectTab(id)}
                  className={`group relative flex h-10 items-center justify-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] lg:justify-start lg:px-3 ${
                    active
                      ? "bg-white/[0.08] font-medium text-[#FAFAFA]"
                      : "font-normal text-[#9E9EA9] hover:bg-white/[0.04] hover:text-[#F4F4F5]"
                  }`}
                >
                  <Icon
                    className={`h-[16px] w-[16px] shrink-0 ${
                      active ? "text-[#E2B96F]" : "text-[#71717A] group-hover:text-[#D4D4D8]"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="hidden truncate lg:inline">{label}</span>
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-14 z-40 whitespace-nowrap rounded-md border border-white/[0.08] bg-[#18181B] px-2.5 py-1 text-[12px] font-medium text-[#F4F4F5] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 lg:hidden"
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="px-3 pt-3 lg:border-t lg:border-white/[0.06] lg:px-4">
          <div className="hidden items-center gap-2 text-[11px] text-[#71717A] lg:flex">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                connectionState === "connected"
                  ? "bg-[#22C55E]"
                  : connectionState === "unauthorized"
                    ? "bg-[#F59E0B]"
                    : connectionState === "connecting"
                      ? "bg-[#9E9EA9]"
                      : "bg-[#EF4444]"
              }`}
              aria-hidden="true"
            />
            <span className="truncate font-mono" title={API_BASE}>{API_HOST}</span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onRefresh}
            aria-label="Refresh backend state"
            className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-[#71717A] transition-colors hover:bg-white/[0.05] hover:text-[#F4F4F5] disabled:opacity-45 lg:hidden"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin text-[#E2B96F]" : ""}`} />
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0C0C0F] px-3 sm:h-14 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] sm:gap-2">
            <button
              type="button"
              onClick={() => onSelectTab("overview")}
              className="hidden shrink-0 text-[#71717A] transition-colors hover:text-[#F4F4F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] sm:inline"
            >
              AegisGraph
            </button>
            <span className="hidden text-[#3F3F46] sm:inline" aria-hidden="true">
              /
            </span>
            <h1 className="truncate font-medium text-[#FAFAFA]">
              {activeMeta.label}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 text-[11px] sm:gap-4 sm:text-[12px]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#D4D4D8]">
              {connectionState === "connecting" ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-[#71717A]" aria-hidden="true" />
                  <span className="hidden text-[#9E9EA9] sm:inline">Connecting</span>
                </>
              ) : connectionState === "connected" ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
                  <span className="hidden sm:inline">Connected</span>
                  <span className="sm:hidden">Live</span>
                </>
              ) : connectionState === "unauthorized" ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" aria-hidden="true" />
                  <span className="hidden text-[#FCD34D] sm:inline">No access code</span>
                  <span className="text-[#FCD34D] sm:hidden">No code</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" aria-hidden="true" />
                  <span className="text-[#FCA5A5]">Offline</span>
                </>
              )}
            </span>

            <span className="h-3.5 w-px bg-white/[0.08]" aria-hidden="true" />

            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {connectionState !== "connected" || guardOn === null ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#52525E]" aria-hidden="true" />
                  <span className="text-[#71717A]">Guard N/A</span>
                </>
              ) : guardOn ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
                  <span className="text-[#D4D4D8]">Guard ON</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" aria-hidden="true" />
                  <span className="text-[#FCD34D]">Guard OFF</span>
                </>
              )}
            </span>

            <button
              type="button"
              disabled={busy}
              onClick={onRefresh}
              aria-label="Refresh backend state"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-white/[0.07] hover:text-[#FAFAFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-45 sm:h-auto sm:px-2.5 sm:py-1"
            >
              <RefreshCw
                className={`h-3 w-3 ${busy ? "animate-spin text-[#E2B96F]" : "text-[#71717A]"}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-[#09090B]">
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar (< md) — prevents overlap at 390px */}
        <nav
          aria-label="Mobile navigation"
          className="grid shrink-0 grid-cols-5 border-t border-white/[0.08] bg-[#0C0C0F] px-1 py-1 md:hidden"
        >
          {NAV_ITEMS.map(({ id, label, mobileLabel, icon: Icon }) => {
            const active = id === activePrimary;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                aria-label={label}
                onClick={() => onSelectTab(id)}
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-medium transition-colors ${
                  active
                    ? "bg-white/[0.08] text-[#FAFAFA]"
                    : "text-[#8C8C96] hover:text-[#E4E4E7]"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? "text-[#E2B96F]" : ""}`}
                  aria-hidden="true"
                />
                <span className="w-full truncate text-center">{mobileLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
