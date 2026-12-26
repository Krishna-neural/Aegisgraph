import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { API_BASE, api, type EndpointProbeResult } from "../lib/api";
import { formatDateTime } from "../lib/format";
import type { ConnectionState } from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface SettingsViewProps {
  connectionState: ConnectionState;
  lastRefresh: string | null;
  guardOn: boolean | null;
  onRefreshGlobal: () => void;
}

export function SettingsView({
  connectionState,
  lastRefresh,
  guardOn,
  onRefreshGlobal,
}: SettingsViewProps) {
  const [probes, setProbes] = useState<EndpointProbeResult[] | null>(null);
  const [probing, setProbing] = useState(false);

  const runProbes = useCallback(async () => {
    setProbing(true);
    try {
      const results = await api.probeReadEndpoints();
      setProbes(results);
    } finally {
      setProbing(false);
    }
  }, []);

  useEffect(() => {
    void runProbes();
  }, [runProbes]);

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="aegis-heading-font text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9] sm:text-[28px]">
            Settings / API Status
          </h1>
          <p className="mt-1 text-[13px] text-[#94A3B8]">
            Live read-only endpoint probes and local security architecture boundaries.
          </p>
        </div>
        <button
          type="button"
          disabled={probing}
          onClick={() => {
            onRefreshGlobal();
            void runProbes();
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-[#22D3EE] px-4 py-2 text-[13px] font-semibold text-[#050914] shadow-[0_0_24px_-8px_rgba(34,211,238,0.75)] transition-colors hover:bg-[#67E8F9] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${probing ? "animate-spin" : ""}`} />
          Re-check API
        </button>
      </div>

      <section className="aegis-panel grid grid-cols-1 divide-y divide-[#1E293B] rounded-2xl sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Configured VITE_API_URL
          </div>
          <div className="mt-2 break-all font-mono text-[13px] font-semibold text-[#22D3EE]">
            {API_BASE}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Connection / Guard
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {connectionState === "connecting" ? (
              <StatusBadge tone="cyan">
                <Loader2 className="h-3 w-3 animate-spin" />
                Connecting
              </StatusBadge>
            ) : connectionState === "connected" ? (
              <StatusBadge tone="emerald" dot pulse>
                <Wifi className="h-3 w-3" />
                Connected
              </StatusBadge>
            ) : (
              <StatusBadge tone="rose" dot>
                <WifiOff className="h-3 w-3" />
                Disconnected
              </StatusBadge>
            )}
            {guardOn === null ? (
              <StatusBadge tone="slate">
                <Shield className="h-3 w-3" />
                Guard: N/A
              </StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="emerald">
                <ShieldCheck className="h-3 w-3" />
                Guard: ON
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3 w-3" />
                Guard: OFF
              </StatusBadge>
            )}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Last Global Refresh
          </div>
          <div className="mt-2 font-mono text-[13px] text-[#F1F5F9]">
            {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
          </div>
        </div>
      </section>

      <section className="aegis-panel overflow-hidden rounded-2xl">
        <div className="border-b border-[#1E293B] px-6 py-4">
          <h2 className="aegis-heading-font text-[16px] font-semibold text-[#F1F5F9]">
            Read-only Endpoint Probes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-[#1E293B] bg-[#0B1120] text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748B]">
              <tr>
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">HTTP</th>
                <th className="px-6 py-3 text-right">Browser RTT</th>
                <th className="px-6 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]">
              {probes === null ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-[#94A3B8]">
                    Running endpoint probes…
                  </td>
                </tr>
              ) : (
                probes.map((p) => (
                  <tr key={p.endpoint} className="transition-colors hover:bg-[#172033]/50">
                    <td className="px-6 py-3 font-mono text-[#E2E8F0]">GET {p.endpoint}</td>
                    <td className="px-6 py-3">
                      {p.ok ? (
                        <StatusBadge tone="emerald">
                          <CheckCircle2 className="h-3 w-3" />
                          Reachable
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="rose">
                          <XCircle className="h-3 w-3" />
                          Unavailable
                        </StatusBadge>
                      )}
                    </td>
                    <td className="px-6 py-3 font-mono text-[#94A3B8]">{p.status ?? "—"}</td>
                    <td className="px-6 py-3 text-right font-mono text-[#94A3B8] tabular-nums">
                      {p.latencyMs.toFixed(1)} ms
                    </td>
                    <td className="px-6 py-3 font-mono text-[12px] text-[#FCA5A5]">
                      {p.error ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-[#F59E0B]/35 bg-[#2D1A06]/55 p-5 text-[13px] leading-6 text-[#FCD34D]">
        <div className="mb-1.5 flex items-center gap-2 font-semibold text-[#FEF3C7]">
          <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
          Local Demo Security Boundaries
        </div>
        <ul className="list-disc space-y-1 pl-5 text-[#FDE68A]/90">
          <li>Only calls routed through <span className="font-mono text-[#FFFFFF]">POST /proxy/execute</span> are guarded.</li>
          <li>Admin routes (<span className="font-mono text-[#FFFFFF]">/guard</span>, <span className="font-mono text-[#FFFFFF]">/revocations/apply</span>, <span className="font-mono text-[#FFFFFF]">/reset</span>, <span className="font-mono text-[#FFFFFF]">/demo/run</span>) have no login and are local-only (<span className="font-mono text-[#FFFFFF]">127.0.0.1</span>, <span className="font-mono text-[#FFFFFF]">Origin</span> checked).</li>
          <li>Browser never holds an agent key and never calls <span className="font-mono text-[#FFFFFF]">/sessions</span> or <span className="font-mono text-[#FFFFFF]">/proxy/execute</span>.</li>
          <li>Frontend URL must be <span className="font-mono text-[#FFFFFF]">http://localhost:5173</span> to match backend CORS/Origin allowlists.</li>
        </ul>
      </section>
    </div>
  );
}
