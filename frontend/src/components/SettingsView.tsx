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
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#F4F4F5] sm:text-[30px] sm:leading-[38px]">
            Settings / API status
          </h1>
          <p className="mt-1 text-[13px] text-[#9E9EA9]">
            Live read-only endpoint probes and local security configuration boundaries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || connectionState !== "connected"}
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-4 py-2 text-[13px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#3A161D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EF4444] disabled:opacity-45"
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
            className="inline-flex items-center gap-2 rounded-lg bg-[#E2B96F] px-4 py-2 text-[13px] font-medium text-[#140F05] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E2B96F] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${probing ? "animate-spin" : ""}`} />
            Re-check API
          </button>
        </div>
      </div>

      {/* Unified Metadata Strip */}
      <section className="grid grid-cols-1 divide-y divide-[#25252B] rounded-xl border border-[#25252B] bg-[#101013] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <div className="text-[12px] text-[#9E9EA9]">Configured VITE_API_URL</div>
          <div className="mt-2 break-all font-mono text-[13px] text-[#E2B96F]">
            {API_BASE}
          </div>
        </div>
        <div className="p-5">
          <div className="text-[12px] text-[#9E9EA9]">Connection / Guard</div>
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
          <div className="text-[12px] text-[#9E9EA9]">Last global refresh</div>
          <div className="mt-2 font-mono text-[13px] text-[#F4F4F5]">
            {lastRefresh ? formatDateTime(lastRefresh) : "Not available"}
          </div>
        </div>
      </section>

      {/* Endpoint Probe Table */}
      <section className="overflow-hidden rounded-xl border border-[#25252B] bg-[#101013]">
        <div className="border-b border-[#25252B] px-6 py-4">
          <h2 className="text-[16px] font-semibold text-[#F4F4F5]">
            Read-only endpoint probes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-b border-[#25252B] bg-[#16161A] text-[12px] font-medium text-[#9E9EA9]">
              <tr>
                <th className="px-6 py-3">Endpoint</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">HTTP</th>
                <th className="px-6 py-3 text-right">Browser RTT</th>
                <th className="px-6 py-3">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#25252B]">
              {probes === null ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-[#9E9EA9]">
                    Running endpoint probes…
                  </td>
                </tr>
              ) : (
                probes.map((p) => (
                  <tr key={p.endpoint} className="transition-colors hover:bg-[#16161A]">
                    <td className="px-6 py-3 font-mono text-[#F4F4F5]">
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
                    <td className="px-6 py-3 font-mono text-[#9E9EA9]">
                      {p.status ?? "—"}
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-[#9E9EA9] tabular-nums">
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

      {/* Local Demo Security Boundaries */}
      <section className="rounded-xl border border-[#F59E0B]/50 bg-[#2B1F0B] p-5 text-[13px] leading-6 text-[#FCD34D]">
        <div className="mb-1.5 flex items-center gap-2 font-semibold text-[#FAFAFA]">
          <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
          Local demo security boundaries
        </div>
        <ul className="list-disc space-y-1 pl-5 text-[#FCD34D]/95">
          <li>Only calls that pass through <span className="font-mono text-[#FAFAFA]">POST /proxy/execute</span> are guarded.</li>
          <li>Admin routes (<span className="font-mono text-[#FAFAFA]">/guard</span>, <span className="font-mono text-[#FAFAFA]">/revocations/apply</span>, <span className="font-mono text-[#FAFAFA]">/reset</span>, <span className="font-mono text-[#FAFAFA]">/demo/run</span>) have no login and are local-only (<span className="font-mono text-[#FAFAFA]">127.0.0.1</span>, <span className="font-mono text-[#FAFAFA]">Origin</span> checked).</li>
          <li>Browser never holds an agent key and never calls <span className="font-mono text-[#FAFAFA]">/sessions</span> or <span className="font-mono text-[#FAFAFA]">/proxy/execute</span>.</li>
          <li>Frontend URL must be <span className="font-mono text-[#FAFAFA]">http://localhost:5173</span> to match backend CORS/Origin allowlists.</li>
        </ul>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset backend demo state?"
        description="Calls POST /reset to restore the baseline graph, clear sessions, webhook inbox, replies, and audit logs, and turn Runtime Guard ON."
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
