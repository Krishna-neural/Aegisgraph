import type { ReactNode } from "react";
import {
  Building2,
  FlaskConical,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Settings,
  Shield,
} from "lucide-react";
import { API_BASE } from "../lib/api";
import type { ConnectionState, GraphSourceResponse, NavTab } from "../types/api";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");

export type PrimaryMenuId =
  | "overview"
  | "graph"
  | "simulation_lab"
  | "guard"
  | "studio"
  | "settings";

interface NavItem {
  id: PrimaryMenuId;
  label: string;
  mobileLabel: string;
  icon: typeof Shield;
}

export const WORKFLOW_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", mobileLabel: "Overview", icon: LayoutDashboard },
  { id: "graph", label: "1. Map", mobileLabel: "Map", icon: GitBranch },
  { id: "simulation_lab", label: "2. Simulate", mobileLabel: "Simulate", icon: FlaskConical },
  { id: "guard", label: "3. Guard & Audit", mobileLabel: "Guard", icon: Shield },
];

export const UTILITY_ITEMS: NavItem[] = [
  { id: "studio", label: "Organisations", mobileLabel: "Orgs", icon: Building2 },
  { id: "settings", label: "Settings", mobileLabel: "Settings", icon: Settings },
];

export const NAV_ITEMS: NavItem[] = [...WORKFLOW_ITEMS, ...UTILITY_ITEMS];

function primaryTabFor(tab: NavTab): PrimaryMenuId {
  if (tab === "overview") return "overview";
  if (tab === "studio") return "studio";
  if (tab === "settings") return "settings";
  if (tab === "graph" || tab === "revocation") return "graph";
  if (tab === "simulation_lab" || tab === "simulator") return "simulation_lab";
  return "guard";
}

interface LayoutShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connectionState: ConnectionState;
  guardOn: boolean | null;
  graphSource: GraphSourceResponse | null;
  busy: boolean;
  onRefresh: () => void;
  children: ReactNode;
}

export function LayoutShell({
  activeTab,
  onSelectTab,
  connectionState,
  guardOn,
  graphSource,
  busy,
  onRefresh,
  children,
}: LayoutShellProps) {
  const activePrimary = primaryTabFor(activeTab);
  const activeMeta = NAV_ITEMS.find((item) => item.id === activePrimary) ?? NAV_ITEMS[0];

  const renderNavButton = ({ id, label, icon: Icon }: NavItem) => {
    const active = id === activePrimary;
    return (
      <button
        key={id}
        type="button"
        aria-current={active ? "page" : undefined}
        aria-label={label}
        onClick={() => onSelectTab(id)}
        className={`group relative flex h-9 items-center justify-center gap-2.5 rounded-md px-2 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] lg:justify-start lg:px-3 ${
          active
            ? "bg-[#21262D] font-semibold text-[#E6EDF3]"
            : "font-normal text-[#8B949E] hover:bg-[#161B22] hover:text-[#E6EDF3]"
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#2F81F7] transition-opacity duration-150 ${
            active ? "opacity-100" : "opacity-0"
          }`}
        />
        <Icon
          className={`h-[16px] w-[16px] shrink-0 ${
            active ? "text-[#58A6FF]" : "text-[#8B949E] group-hover:text-[#E6EDF3]"
          }`}
          aria-hidden="true"
        />
        <span className="hidden truncate lg:inline">{label}</span>
        <span
          role="tooltip"
          className="pointer-events-none absolute left-14 z-40 whitespace-nowrap rounded-md border border-[#30363D] bg-[#161B22] px-2.5 py-1 text-[12px] font-medium text-[#E6EDF3] opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 lg:hidden"
        >
          {label}
        </span>
      </button>
    );
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0D1117] text-[#E6EDF3] md:flex-row">
      {/* GitHub Dark Left Sidebar */}
      <aside
        aria-label="Primary navigation"
        className="hidden shrink-0 flex-col justify-between border-r border-[#30363D] bg-[#010409] py-3.5 md:flex md:w-16 lg:w-[228px]"
      >
        <div className="flex flex-col gap-5">
          <button
            type="button"
            onClick={() => onSelectTab("overview")}
            aria-label="AegisGraph Home"
            className="flex items-center gap-2.5 px-3 text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] lg:px-4"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#30363D] bg-[#161B22] text-[#E6EDF3]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 2L4 5.5V11.5C4 16.8 7.4 21.6 12 23C16.6 21.6 20 16.8 20 11.5V5.5L12 2Z"
                  stroke="#58A6FF"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="11" r="2.25" fill="#58A6FF" />
                <path
                  d="M12 13.25V17"
                  stroke="#58A6FF"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="hidden min-w-0 lg:block">
              <span className="block truncate text-[14px] font-semibold tracking-[-0.2px] text-[#E6EDF3]">
                AegisGraph
              </span>
              <span className="block truncate text-[11px] text-[#8B949E]">
                {graphSource?.label ? graphSource.label : "GitHub Dark"}
              </span>
            </span>
          </button>

          <nav aria-label="Workflow steps" className="flex flex-col gap-1 px-2.5 lg:px-3">
            {WORKFLOW_ITEMS.map(renderNavButton)}
          </nav>
        </div>

        {/* Bottom Utility Links + Trust Status */}
        <div className="flex flex-col gap-3">
          <nav
            aria-label="Workspace utilities"
            className="flex flex-col gap-1 border-t border-[#21262D] px-2.5 pt-3 lg:px-3"
          >
            {UTILITY_ITEMS.map(renderNavButton)}
          </nav>

          <div className="px-3 pt-1 lg:border-t lg:border-[#21262D] lg:px-4 lg:pt-3">
            <div className="hidden items-center gap-2 text-[11px] text-[#8B949E] lg:flex">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  connectionState === "connected"
                    ? "bg-[#3FB950]"
                    : connectionState === "unauthorized"
                      ? "bg-[#D29922]"
                      : connectionState === "connecting"
                        ? "bg-[#8B949E]"
                        : "bg-[#F85149]"
                }`}
                aria-hidden="true"
              />
              <span className="truncate font-mono" title={API_BASE}>
                {API_HOST}
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onRefresh}
              aria-label="Refresh backend state"
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-md text-[#8B949E] transition-colors hover:bg-[#161B22] hover:text-[#E6EDF3] disabled:opacity-45 lg:hidden"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin text-[#58A6FF]" : ""}`} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* GitHub Dark Top Header */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-[#30363D] bg-[#010409] px-3 sm:h-14 sm:px-6">
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] sm:gap-2.5">
            <button
              type="button"
              onClick={() => onSelectTab("overview")}
              className="hidden shrink-0 font-medium text-[#8B949E] transition-colors hover:text-[#58A6FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] sm:inline"
            >
              AegisGraph
            </button>
            <span className="hidden text-[#6E7681] sm:inline" aria-hidden="true">
              /
            </span>
            <h1 className="truncate font-semibold text-[#E6EDF3]">{activeMeta.label}</h1>
            {graphSource && (
              <button
                type="button"
                onClick={() => onSelectTab("studio")}
                title="Switch active organisation or version"
                className="hidden items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1 text-[11px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] md:inline-flex"
              >
                <Building2 className="h-3 w-3 text-[#58A6FF]" aria-hidden="true" />
                <span className="max-w-[160px] truncate">{graphSource.label}</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px] sm:gap-3 sm:text-[12px]">
            {/* Backend & Token Trust Anchor */}
            <span
              title={`Backend ${API_HOST} (${connectionState})`}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#30363D] bg-[#161B22] px-2.5 py-1 text-[#8B949E]"
            >
              {connectionState === "connecting" ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin text-[#8B949E]" aria-hidden="true" />
                  <span className="hidden sm:inline">Connecting</span>
                </>
              ) : connectionState === "connected" ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#3FB950]" aria-hidden="true" />
                  <span className="hidden font-mono text-[11px] text-[#E6EDF3] sm:inline">
                    {API_HOST}
                  </span>
                  <span className="text-[#E6EDF3] sm:hidden">Live</span>
                </>
              ) : connectionState === "unauthorized" ? (
                <>
                  <KeyRound className="h-3 w-3 text-[#D29922]" aria-hidden="true" />
                  <span className="text-[#D29922]">No token</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F85149]" aria-hidden="true" />
                  <span className="text-[#F85149]">Offline</span>
                </>
              )}
            </span>

            {/* Guard Status Pill */}
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 ${
                connectionState !== "connected" || guardOn === null
                  ? "border-[#30363D] bg-[#161B22] text-[#8B949E]"
                  : guardOn
                    ? "border-[#238636]/60 bg-[#238636]/20 text-[#3FB950]"
                    : "border-[#F85149]/50 bg-[#DA3633]/15 text-[#F85149]"
              }`}
            >
              {connectionState !== "connected" || guardOn === null ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#6E7681]" aria-hidden="true" />
                  <span>Guard N/A</span>
                </>
              ) : guardOn ? (
                <>
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#3FB950] opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#3FB950]" />
                  </span>
                  <span>Guard ON</span>
                </>
              ) : (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F85149]" aria-hidden="true" />
                  <span>Guard OFF</span>
                </>
              )}
            </span>

            <button
              type="button"
              disabled={busy}
              onClick={onRefresh}
              aria-label="Refresh backend state"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-2 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:opacity-45 sm:h-auto sm:px-2.5 sm:py-1"
            >
              <RefreshCw
                className={`h-3 w-3 ${busy ? "animate-spin text-[#58A6FF]" : "text-[#8B949E]"}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="min-h-0 flex-1 overflow-y-auto bg-[#0D1117]">
          {children}
        </main>

        {/* Mobile Bottom Navigation Bar (< md) */}
        <nav
          aria-label="Mobile navigation"
          className="grid shrink-0 grid-cols-6 border-t border-[#30363D] bg-[#010409] px-1 py-1 md:hidden"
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
                className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1.5 text-[10px] font-medium transition-colors ${
                  active
                    ? "bg-[#21262D] text-[#58A6FF]"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="w-full truncate text-center">{mobileLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
