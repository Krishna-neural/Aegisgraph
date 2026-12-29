import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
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
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";

interface SettingsViewProps {
  connectionState: ConnectionState;
  lastRefresh: string | null;
  guardOn: boolean | null;
  busy: boolean;
  onRefreshGlobal: () => void;
  onReset: () => void;
}

export function SettingsView({
  connectionState,
  lastRefresh,
  guardOn,
  busy,
  onRefreshGlobal,
  onReset,
}: SettingsViewProps) {
  const [probes, setProbes] = useState<EndpointProbeResult[] | null>(null);
  const [probing, setProbing] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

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
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-[38px]">
            Settings / API status
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            Live read-only endpoint probes and local security configuration boundaries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || connectionState !== "connected"}
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#F85149]/50 bg-[#2D1215] px-4 py-2 text-[13px] font-medium text-[#FFA198] transition-colors hover:bg-[#3D1A1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F85149] disabled:opacity-45"
          >
            <RotateCcw className="h-4 w-4" />
            Reset backend
          </button>
          <button
            type="button"
            disabled={probing}
            onClick={() => {
              onRefreshGlobal();
              void runProbes();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1F6FEB] px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F81F7] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${probing ? "animate-spin" : ""}`} />
            Re-check API
          </button>
        </div>
      </div>

      {/* Unified Metadata Strip */}
      <section className="grid grid-cols-1 divide-y divide-[#30363D] rounded-md border border-[#30363D] bg-[#161B22] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <div className="text-[12px] text-[#8B949E]">Configured VITE_API_URL</div>
          <div className="mt-2 break-all font-mono text-[13px] text-[#58A6FF]">
            {API_BASE}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[12px] text-[#8B949E]">Connection / Guard</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {connectionState === "connecting" ? (
              <StatusBadge tone="slate">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Connecting
              </StatusBadge>
            ) : connectionState === "connected" ? (
              <StatusBadge tone="emerald">
                <Wifi className="h-3.5 w-3.5" />
                Connected
              </StatusBadge>
            ) : connectionState === "unauthorized" ? (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3.5 w-3.5" />
                No access code
              </StatusBadge>
            ) : (
              <StatusBadge tone="rose">
                <WifiOff className="h-3.5 w-3.5" />
                Disconnected
              </StatusBadge>
            )}
            {guardOn === null ? (
              <StatusBadge tone="slate">
                <Shield className="h-3.5 w-3.5" />
                Guard: Not available
              </StatusBadge>
            ) : guardOn ? (
              <StatusBadge tone="emerald">
                <ShieldCheck className="h-3.5 w-3.5" />
                Guard: ON
              </StatusBadge>
            ) : (
              <StatusBadge tone="amber">
                <ShieldAlert className="h-3.5 w-3.5" />
                Guard: OFF
              </StatusBadge>
            )}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[12px] text-[#8B949E]">Last global refresh</div>
          <div className="mt-2 font-mono text-[13px] text-[#E6EDF3]">
            {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
          </div>
        </div>
      </section>

      {/* Endpoint Probe Table */}
      <section className="overflow-hidden rounded-md border border-[#30363D] bg-[#161B22]">
        <div className="border-b border-[#30363D] px-6 py-4">
          <h2 className="text-[16px] font-semibold text-[#E6EDF3]">
            Read-only endpoint probes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-[#30363D] bg-[#21262D] text-[12px] font-medium text-[#8B949E]">
              <tr>
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">HTTP</th>
                <th className="px-6 py-3 text-right">Browser RTT</th>
                <th className="px-6 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#30363D]">
              {probes === null ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-[#8B949E]">
                    Running endpoint probes…
                  </td>
                </tr>
              ) : (
                probes.map((p) => (
                  <tr key={p.endpoint} className="transition-colors hover:bg-[#21262D]">
                    <td className="px-6 py-3 font-mono text-[#E6EDF3]">
                      GET {p.endpoint}
                    </td>
                    <td className="px-6 py-3">
                      {p.ok ? (
                        <StatusBadge tone="emerald">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Reachable
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="rose">
                          <XCircle className="h-3.5 w-3.5" />
                          Unavailable
                        </StatusBadge>
                      )}
                    </td>
                    <td className="px-6 py-3 font-mono text-[#8B949E]">
                      {p.status ?? "—"}
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-[#8B949E] tabular-nums">
                      {p.latencyMs.toFixed(1)} ms
                    </td>
                    <td className="px-6 py-3 font-mono text-[12px] text-[#FFA198]">
                      {p.error ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Local Demo Security Boundaries */}
      <section className="rounded-md border border-[#D29922]/50 bg-[#2B2109] p-5 text-[13px] leading-6 text-[#E3B341]">
        <div className="mb-1.5 flex items-center gap-2 font-semibold text-[#E6EDF3]">
          <ShieldAlert className="h-4 w-4 text-[#D29922]" />
          Local demo security boundaries
        </div>
        <ul className="list-disc space-y-1 pl-5 text-[#E3B341]/95">
          <li>Only calls that pass through <span className="font-mono text-[#E6EDF3]">POST /proxy/execute</span> are guarded.</li>
          <li>Admin, demo, audit, and <span className="font-mono text-[#E6EDF3]">/studio/*</span> routes require the startup <span className="font-mono text-[#E6EDF3]">X-Admin-Token</span> (from the backend terminal dashboard link) and are local-only (<span className="font-mono text-[#E6EDF3]">127.0.0.1</span>, <span className="font-mono text-[#E6EDF3]">Origin</span> checked).</li>
          <li>Browser never holds an agent key and never calls <span className="font-mono text-[#E6EDF3]">/sessions</span> or <span className="font-mono text-[#E6EDF3]">/proxy/execute</span>.</li>
          <li>Frontend URL must be <span className="font-mono text-[#E6EDF3]">http://localhost:5173</span> to match backend CORS/Origin allowlists.</li>
        </ul>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset backend demo state?"
        description="Calls POST /reset to restore the baseline graph, clear sessions, webhook inbox, replies, and audit logs, and turn Guard ON."
        confirmLabel="Reset backend"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setConfirmResetOpen(false);
          onReset();
        }}
      />
    </div>
  );
}
