import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ChevronDown,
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
  X,
} from "lucide-react";
import type { ConnectionState, NavTab } from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface NavItem {
  id: NavTab;
  index: string;
  label: string;
  shortLabel: string;
  primary: boolean;
  icon: typeof Shield;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "graph", index: "01", label: "Graph Explorer", shortLabel: "Graph", primary: true, icon: GitBranch },
  { id: "simulator", index: "02", label: "Attack Simulator", shortLabel: "Simulate", primary: true, icon: FlaskConical },
  { id: "overview", index: "03", label: "Intelligence Brief", shortLabel: "Overview", primary: true, icon: LayoutDashboard },
  { id: "audit", index: "04", label: "Audit Logs", shortLabel: "Audit", primary: true, icon: ScrollText },
  { id: "guard", index: "05", label: "Runtime Guard Rules", shortLabel: "Guard Rules", primary: false, icon: Shield },
  { id: "revocation", index: "06", label: "Revocation Analysis", shortLabel: "Revocation", primary: false, icon: Scissors },
  { id: "scenarios", index: "07", label: "Scenario Explorer", shortLabel: "Scenarios", primary: false, icon: ListChecks },
  { id: "settings", index: "08", label: "Settings / API Status", shortLabel: "API Status", primary: false, icon: Activity },
];

const PRIMARY_ITEMS = NAV_ITEMS.filter((item) => item.primary);
const SECONDARY_ITEMS = NAV_ITEMS.filter((item) => !item.primary);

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

function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="3" fill="#171717" />
        <line x1="8" y1="19" x2="14" y2="9" stroke="#F7F7F2" strokeWidth="1.6" />
        <line x1="14" y1="9" x2="20" y2="18" stroke="#F7F7F2" strokeWidth="1.6" />
        <line x1="8" y1="19" x2="20" y2="18" stroke="#D7F36A" strokeWidth="1.4" strokeDasharray="2 2" />
        <circle cx="8" cy="19" r="2.6" fill="#F7F7F2" />
        <circle cx="14" cy="9" r="2.8" fill="#354BFF" />
        <circle cx="20" cy="18" r="2.6" fill="#D7F36A" />
      </svg>
      <div className="leading-none">
        <div className="neo-display text-[17px] font-bold tracking-[-0.04em] text-[#171717]">
          AegisGraph
        </div>
        <div className="mt-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-[#787872]">
          Cyber Intel · v1
        </div>
      </div>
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  const isSecondaryActive = SECONDARY_ITEMS.some((i) => i.id === activeTab);
  const activeSecondary = SECONDARY_ITEMS.find((i) => i.id === activeTab);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setMobileOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, []);

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    setMoreOpen(false);
    setMobileOpen(false);
  };

  return (
    <div className="neo-paper-bg flex h-screen w-screen flex-col overflow-hidden text-[#171717]">
      {/* Simplified Editorial Top Masthead */}
      <header className="relative z-30 flex h-[62px] shrink-0 items-center justify-between gap-4 border-b border-[#171717] bg-[#F7F7F2]/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
        {/* Left: Brand + Mobile Trigger */}
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-sm border border-[#171717]/25 bg-[#FFFFFF] text-[#171717] hover:border-[#171717] lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => handleSelect("graph")}
            aria-label="AegisGraph Home"
            className="rounded-sm text-left transition-opacity hover:opacity-80"
          >
            <BrandMark />
          </button>
        </div>

        {/* Center: Clean Primary Navigation */}
        <nav aria-label="Primary navigation" className="hidden h-full items-center gap-1 lg:flex">
          {PRIMARY_ITEMS.map(({ id, index, shortLabel }) => {
            const active = activeTab === id;
            const badge =
              id === "graph" && criticalCount !== null && criticalCount > 0
                ? { text: String(criticalCount), className: "bg-[#C92A2A] text-[#FFFFFF]" }
                : id === "audit" && auditCount !== null && auditCount > 0
                  ? { text: String(auditCount), className: "bg-[#171717]/10 text-[#171717]" }
                  : null;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelect(id)}
                className={`relative flex h-full items-center gap-2 px-4 text-[13px] transition-colors ${
                  active
                    ? "font-semibold text-[#171717]"
                    : "font-medium text-[#52524E] hover:text-[#171717]"
                }`}
              >
                <span className={`font-mono text-[10px] ${active ? "text-[#354BFF]" : "text-[#787872]"}`}>
                  {index}
                </span>
                <span>{shortLabel}</span>
                {badge && (
                  <span className={`rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-semibold leading-none ${badge.className}`}>
                    {badge.text}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-[3px] bg-[#354BFF]" />
                )}
              </button>
            );
          })}

          {/* Secondary tools dropdown */}
          <div ref={menuRef} className="relative flex h-full items-center">
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={`relative flex h-full items-center gap-1.5 px-4 text-[13px] transition-colors ${
                isSecondaryActive
                  ? "font-semibold text-[#171717]"
                  : "font-medium text-[#52524E] hover:text-[#171717]"
              }`}
            >
              <span className={`font-mono text-[10px] ${isSecondaryActive ? "text-[#354BFF]" : "text-[#787872]"}`}>
                {activeSecondary ? activeSecondary.index : "+"}
              </span>
              <span>{activeSecondary ? activeSecondary.shortLabel : "More"}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${moreOpen ? "rotate-180" : ""}`}
              />
              {isSecondaryActive && (
                <span className="absolute bottom-0 left-3 right-3 h-[3px] bg-[#354BFF]" />
              )}
            </button>

            {moreOpen && (
              <div className="animate-modal-in absolute left-0 top-[calc(100%+1px)] z-50 w-60 border border-[#171717] bg-[#FFFFFF] p-1.5 shadow-[6px_6px_0_rgba(23,23,23,0.1)]">
                <div className="px-2.5 pb-1.5 pt-1 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-[#787872]">
                  System &amp; Analysis
                </div>
                {SECONDARY_ITEMS.map(({ id, index, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelect(id)}
                      className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-[13px] transition-colors ${
                        active
                          ? "bg-[#171717] font-semibold text-[#F7F7F2]"
                          : "text-[#171717] hover:bg-[#F7F7F2]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`h-3.5 w-3.5 ${active ? "text-[#D7F36A]" : "text-[#354BFF]"}`} />
                        <span>{label}</span>
                      </span>
                      <span className={`font-mono text-[10px] ${active ? "text-[#D7F36A]" : "text-[#787872]"}`}>
                        {index}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* Right: Minimal Status Telemetry */}
        <div className="flex shrink-0 items-center gap-2">
          {connectionState === "connecting" ? (
            <StatusBadge tone="blue">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="hidden sm:inline">Syncing</span>
            </StatusBadge>
          ) : connectionState === "connected" ? (
            <StatusBadge tone="emerald" dot pulse>
              Live
            </StatusBadge>
          ) : (
            <StatusBadge tone="rose" dot>
              Offline
            </StatusBadge>
          )}

          {connectionState !== "connected" || guardOn === null ? (
            <StatusBadge tone="slate" className="hidden sm:inline-flex">
              <Shield className="h-3 w-3" />
              Guard N/A
            </StatusBadge>
          ) : guardOn ? (
            <StatusBadge tone="lime" className="hidden sm:inline-flex">
              <ShieldCheck className="h-3 w-3" />
              Guard ON
            </StatusBadge>
          ) : (
            <StatusBadge tone="amber" dot pulse className="hidden sm:inline-flex">
              <ShieldAlert className="h-3 w-3" />
              Guard OFF
            </StatusBadge>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onRefresh}
            aria-label="Refresh backend state"
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[#171717] bg-[#FFFFFF] px-2.5 font-mono text-[11px] font-medium text-[#171717] transition-colors hover:bg-[#171717] hover:text-[#F7F7F2] disabled:opacity-45"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Sync</span>
          </button>
        </div>
      </header>

      {/* Mobile Full Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-[#171717]/40 backdrop-blur-[2px]"
          />
          <aside className="animate-drawer-in relative z-10 flex h-full w-[280px] flex-col border-r border-[#171717] bg-[#F7F7F2]">
            <div className="flex h-[62px] items-center justify-between border-b border-[#171717] px-4">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="flex h-8 w-8 items-center justify-center rounded-sm border border-[#171717]/25 bg-[#FFFFFF] text-[#171717]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex flex-1 flex-col divide-y divide-[#171717]/10 overflow-y-auto p-3">
              {NAV_ITEMS.map(({ id, index, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelect(id)}
                    className={`flex w-full items-center justify-between px-3 py-3 text-left text-[14px] transition-colors ${
                      active
                        ? "bg-[#171717] font-semibold text-[#F7F7F2]"
                        : "text-[#171717] hover:bg-[#EFEFE7]"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`h-4 w-4 ${active ? "text-[#D7F36A]" : "text-[#354BFF]"}`} />
                      <span>{label}</span>
                    </span>
                    <span className={`font-mono text-[11px] ${active ? "text-[#D7F36A]" : "text-[#787872]"}`}>
                      {index}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Workspace Body */}
      <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto">
        <div key={activeTab} className="animate-page-enter h-full min-h-0">
          {children}
        </div>
      </main>
    </div>
  );
}
