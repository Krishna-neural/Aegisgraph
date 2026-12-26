import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Menu,
  RefreshCw,
  Scissors,
  ScrollText,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type { ConnectionState, NavTab } from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  group: "command" | "defense" | "system";
  icon: typeof Shield;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Overview", shortLabel: "Overview", group: "command", icon: LayoutDashboard },
  { id: "simulator", label: "Attack Simulator", shortLabel: "Simulator", group: "command", icon: FlaskConical },
  { id: "graph", label: "Security Graph", shortLabel: "Graph", group: "command", icon: GitBranch },
  { id: "guard", label: "Runtime Guard", shortLabel: "Guard Rules", group: "defense", icon: Shield },
  { id: "revocation", label: "Revocation Analysis", shortLabel: "Revocation", group: "defense", icon: Scissors },
  { id: "audit", label: "Audit Logs", shortLabel: "Audit Logs", group: "defense", icon: ScrollText },
  { id: "scenarios", label: "Scenario Explorer", shortLabel: "Scenarios", group: "system", icon: ListChecks },
  { id: "settings", label: "Settings / API Status", shortLabel: "API Status", group: "system", icon: Activity },
];

const GROUP_LABELS: Record<NavItem["group"], string> = {
  command: "Command",
  defense: "Enforcement",
  system: "Diagnostics",
};

interface LayoutShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  connectionState: ConnectionState;
  guardOn: boolean | null;
  criticalCount: number | null;
  auditCount: number | null;
  busy: boolean;
  onRefresh: () => void;
  children: ReactNode;
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/55 bg-gradient-to-br from-[#083344] via-[#0F172A] to-[#2E1065] text-[#22D3EE] shadow-[0_0_20px_-6px_rgba(34,211,238,0.65)]">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 2.25L4.5 5.6V11.4C4.5 16.5 7.7 21.1 12 22.5C16.3 21.1 19.5 16.5 19.5 11.4V5.6L12 2.25Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="10.8" r="2.2" fill="#A5F3FC" />
          <path d="M12 13V16.8" stroke="#8B5CF6" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="aegis-heading-font truncate text-[15px] font-bold tracking-[-0.02em] text-[#F1F5F9]">
            Aegis<span className="text-[#22D3EE]">Graph</span>
          </div>
          <div className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-[#64748B]">
            Agent Security
          </div>
        </div>
      )}
    </div>
  );
}

export function LayoutShell({
  activeTab,
  onSelectTab,
  connectionState,
  guardOn,
  criticalCount,
  auditCount,
  busy,
  onRefresh,
  children,
}: LayoutShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const activeMeta = NAV_ITEMS.find((item) => item.id === activeTab)!;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mobileOpen) setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const groups: NavItem["group"][] = ["command", "defense", "system"];

  const renderNav = (isCompact: boolean) => (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 py-4" aria-label="Primary navigation">
      {groups.map((group) => {
        const items = NAV_ITEMS.filter((item) => item.group === group);
        return (
          <div key={group} className="flex flex-col gap-1">
            {!isCompact && (
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64748B]">
                {GROUP_LABELS[group]}
              </div>
            )}
            {items.map(({ id, label, shortLabel, icon: Icon }) => {
              const active = id === activeTab;
              const badge =
                id === "revocation" && criticalCount !== null && criticalCount > 0
                  ? { text: String(criticalCount), tone: "danger" as const }
                  : id === "audit" && auditCount !== null && auditCount > 0
                    ? { text: String(auditCount), tone: "neutral" as const }
                    : null;

              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  aria-label={label}
                  onClick={() => handleSelect(id)}
                  className={`group relative flex items-center rounded-xl transition-all duration-150 ${
                    isCompact ? "h-10 w-full justify-center" : "h-10 w-full justify-between gap-2.5 px-3"
                  } ${
                    active
                      ? "border border-[#22D3EE]/35 bg-gradient-to-r from-[#22D3EE]/16 via-[#22D3EE]/8 to-transparent text-[#F1F5F9] shadow-[inset_2px_0_0_#22D3EE]"
                      : "border border-transparent text-[#94A3B8] hover:bg-[#172033]/75 hover:text-[#F1F5F9]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 transition-colors duration-150 ${
                        active ? "text-[#22D3EE]" : "text-[#64748B] group-hover:text-[#CBD5E1]"
                      }`}
                      aria-hidden="true"
                    />
                    {!isCompact && (
                      <span className="truncate text-[13px] font-medium">{shortLabel}</span>
                    )}
                  </span>

                  {!isCompact && badge && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        badge.tone === "danger"
                          ? "bg-[#2C0F14] text-[#FCA5A5] ring-1 ring-[#EF4444]/40"
                          : "bg-[#172033] text-[#94A3B8]"
                      }`}
                    >
                      {badge.text}
                    </span>
                  )}

                  {isCompact && badge?.tone === "danger" && (
                    <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#EF4444]" />
                  )}

                  {isCompact && (
                    <span
                      role="tooltip"
                      className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg border border-[#334155] bg-[#0F172A] px-2.5 py-1.5 text-[12px] font-medium text-[#F1F5F9] opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                    >
                      {label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="aegis-grid-bg flex h-screen w-screen overflow-hidden text-[#F1F5F9]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-[#1E293B] bg-[#080E1B]/95 backdrop-blur-xl transition-[width] duration-200 ease-out lg:flex ${
          collapsed ? "w-[68px]" : "w-[238px]"
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[#1E293B] ${
            collapsed ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelect("overview")}
            aria-label="AegisGraph Home"
            className="rounded-xl text-left transition-opacity hover:opacity-90"
          >
            <BrandMark compact={collapsed} />
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#1E293B] bg-[#0F172A] text-[#64748B] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {renderNav(collapsed)}

        {/* Sidebar Footer */}
        <div className="border-t border-[#1E293B] p-2.5">
          {!collapsed ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl border border-[#1E293B] bg-[#0B1120] px-3 py-2">
                <div className="flex items-center gap-2 text-[11px] font-medium text-[#94A3B8]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connectionState === "connected"
                        ? "animate-status-pulse bg-[#10B981]"
                        : connectionState === "connecting"
                          ? "bg-[#22D3EE]"
                          : "bg-[#EF4444]"
                    }`}
                  />
                  {connectionState === "connected"
                    ? "Proxy Online"
                    : connectionState === "connecting"
                      ? "Connecting…"
                      : "Proxy Offline"}
                </div>
                <span className="font-mono text-[10px] text-[#64748B]">:8000</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onRefresh}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-[#1E293B] bg-[#0F172A] text-[12px] font-medium text-[#CBD5E1] transition-colors hover:border-[#22D3EE]/40 hover:text-[#F1F5F9] disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${busy ? "animate-spin text-[#22D3EE]" : "text-[#94A3B8]"}`}
                  aria-hidden="true"
                />
                Sync live state
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand sidebar"
                className="flex h-9 w-10 items-center justify-center rounded-xl border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] transition-colors hover:border-[#334155] hover:text-[#F1F5F9]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onRefresh}
                aria-label="Refresh backend state"
                className="flex h-9 w-10 items-center justify-center rounded-xl border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] transition-colors hover:border-[#22D3EE]/40 hover:text-[#F1F5F9] disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${busy ? "animate-spin text-[#22D3EE]" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-[#050914]/75 backdrop-blur-sm"
          />
          <aside className="animate-drawer-in relative z-10 flex h-full w-[264px] flex-col border-r border-[#1E293B] bg-[#080E1B] shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-[#1E293B] px-4">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNav(false)}
            <div className="border-t border-[#1E293B] p-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onRefresh();
                  setMobileOpen(false);
                }}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#1E293B] bg-[#0F172A] text-[13px] font-medium text-[#F1F5F9]"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin text-[#22D3EE]" : ""}`} />
                Sync live state
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#1E293B] bg-[#080E1B]/80 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1E293B] bg-[#0F172A] text-[#94A3B8] hover:text-[#F1F5F9] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-[14px]">
              <button
                type="button"
                onClick={() => handleSelect("overview")}
                className="aegis-heading-font hidden font-semibold text-[#94A3B8] transition-colors hover:text-[#F1F5F9] sm:inline"
              >
                AegisGraph
              </button>
              <span className="hidden text-[#334155] sm:inline" aria-hidden="true">
                /
              </span>
              <span className="aegis-heading-font truncate text-[15px] font-semibold tracking-[-0.01em] text-[#F1F5F9]">
                {activeMeta.label}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Connection status — never shows "Connected" before a real request succeeds */}
            {connectionState === "connecting" ? (
              <StatusBadge tone="cyan">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                <span className="hidden sm:inline">Connecting</span>
              </StatusBadge>
            ) : connectionState === "connected" ? (
              <StatusBadge tone="emerald" dot pulse>
                <Wifi className="h-3 w-3 hidden sm:inline" aria-hidden="true" />
                Connected
              </StatusBadge>
            ) : (
              <StatusBadge tone="rose" dot>
                <WifiOff className="h-3 w-3 hidden sm:inline" aria-hidden="true" />
                Disconnected
              </StatusBadge>
            )}

            {/* Guard state from GET /guard */}
            {connectionState !== "connected" || guardOn === null ? (
              <StatusBadge tone="slate">
                <Shield className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">Guard: N/A</span>
              </StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="emerald">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Guard ON
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber" dot pulse>
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                Guard OFF
              </StatusBadge>
            )}

            <StatusBadge tone="violet" className="hidden md:inline-flex">
              <FlaskConical className="h-3 w-3" aria-hidden="true" />
              Local sandbox
            </StatusBadge>

            <button
              type="button"
              disabled={busy}
              onClick={onRefresh}
              aria-label="Refresh backend state"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#334155]/70 bg-[#0F172A] px-2.5 text-[12px] font-medium text-[#E2E8F0] transition-colors duration-150 hover:border-[#22D3EE]/50 hover:bg-[#172033] disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busy ? "animate-spin text-[#22D3EE]" : "text-[#94A3B8]"}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div key={activeTab} className="animate-page-enter h-full min-h-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
