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
    <div className="mx-auto flex w-full max-w-[1380px] flex-col gap-8 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <section className="flex flex-wrap items-end justify-between gap-4 border-b border-[#171717] pb-8">
        <div>
          <span className="neo-kicker text-[#354BFF]">08 / Diagnostics</span>
          <h1 className="neo-display mt-3 text-[36px] font-bold leading-none text-[#171717] sm:text-[48px]">
            Settings &amp; API Status.
          </h1>
          <p className="mt-3 text-[15px] text-[#52524E]">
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
          className="inline-flex items-center gap-2 rounded-sm bg-[#171717] px-5 py-3 text-[13px] font-semibold text-[#F7F7F2] transition-colors hover:bg-[#354BFF] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${probing ? "animate-spin" : ""}`} />
          Re-check API
        </button>
      </section>

      <section className="grid grid-cols-1 divide-y divide-[#171717]/15 border border-[#171717] bg-[#FFFFFF] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-6">
          <div className="neo-kicker">VITE_API_URL</div>
          <div className="mt-2 break-all font-mono text-[14px] font-semibold text-[#354BFF]">
            {API_BASE}
          </div>
        </div>
        <div className="p-6">
          <div className="neo-kicker">Connection / Guard</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {connectionState === "connecting" ? (
              <StatusBadge tone="blue"><Loader2 className="h-3 w-3 animate-spin" />Connecting</StatusBadge>
            ) : connectionState === "connected" ? (
              <StatusBadge tone="emerald" dot pulse><Wifi className="h-3 w-3" />Connected</StatusBadge>
            ) : (
              <StatusBadge tone="rose" dot><WifiOff className="h-3 w-3" />Disconnected</StatusBadge>
            )}
            {guardOn === null ? (
              <StatusBadge tone="slate"><Shield className="h-3 w-3" />Guard N/A</StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="lime"><ShieldCheck className="h-3 w-3" />Guard ON</StatusBadge>
            ) : (
              <StatusBadge tone="amber"><ShieldAlert className="h-3 w-3" />Guard OFF</StatusBadge>
            )}
          </div>
        </div>
        <div className="p-6">
          <div className="neo-kicker">Last Global Sync</div>
          <div className="mt-2 font-mono text-[13px] font-medium text-[#171717]">
            {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
          </div>
        </div>
      </section>

      <section className="neo-card overflow-hidden">
        <div className="border-b border-[#171717] px-6 py-4">
          <h2 className="neo-display text-[20px] font-bold text-[#171717]">
            Read-only Endpoint Probes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-[#171717]/20 bg-[#F7F7F2] font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#52524E]">
              <tr>
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">HTTP</th>
                <th className="px-6 py-3 text-right">Browser RTT</th>
                <th className="px-6 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#171717]/12">
              {probes === null ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-[#787872]">Running probes…</td></tr>
              ) : (
                probes.map((p) => (
                  <tr key={p.endpoint} className="hover:bg-[#F7F7F2]">
                    <td className="px-6 py-3 font-mono font-medium text-[#171717]">GET {p.endpoint}</td>
                    <td className="px-6 py-3">
                      {p.ok ? (
                        <StatusBadge tone="emerald"><CheckCircle2 className="h-3 w-3" />Reachable</StatusBadge>
                      ) : (
                        <StatusBadge tone="rose"><XCircle className="h-3 w-3" />Unavailable</StatusBadge>
                      )}
                    </td>
                    <td className="px-6 py-3 font-mono text-[#52524E]">{p.status ?? "—"}</td>
                    <td className="px-6 py-3 text-right font-mono text-[#52524E] tabular-nums">{p.latencyMs.toFixed(1)} ms</td>
                    <td className="px-6 py-3 font-mono text-[12px] text-[#C92A2A]">{p.error ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-l-[3px] border-[#171717] bg-[#FFFFFF] p-6 text-[13px] leading-6 text-[#52524E]">
        <div className="mb-2 flex items-center gap-2 font-semibold text-[#171717]">
          <ShieldAlert className="h-4 w-4 text-[#354BFF]" />
          Local Demo Security Boundaries
        </div>
        <ul className="list-disc space-y-1 pl-5">
          <li>Only calls routed through <span className="font-mono text-[#171717]">POST /proxy/execute</span> are guarded.</li>
          <li>Admin routes (<span className="font-mono text-[#171717]">/guard</span>, <span className="font-mono text-[#171717]">/revocations/apply</span>, <span className="font-mono text-[#171717]">/reset</span>, <span className="font-mono text-[#171717]">/demo/run</span>) are local-only (<span className="font-mono text-[#171717]">127.0.0.1</span>, <span className="font-mono text-[#171717]">Origin</span> checked).</li>
          <li>Browser never holds an agent key and never calls <span className="font-mono text-[#171717]">/sessions</span> or <span className="font-mono text-[#171717]">/proxy/execute</span>.</li>
          <li>Frontend URL must be <span className="font-mono text-[#171717]">http://localhost:5173</span> to match backend CORS/Origin allowlists.</li>
        </ul>
      </section>
    </div>
  );
}
