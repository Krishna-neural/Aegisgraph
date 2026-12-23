import { useState } from "react";
import { AlertTriangle, Loader2, Play, RotateCcw } from "lucide-react";
import { api } from "../lib/api";
import type { DrillResponse, GraphResponse } from "../types/api";

/** Runs the same prompt-injection chain with Guard OFF, then ON, on whichever map is loaded. */
export function DrillPanel({
  graph,
  onDone,
}: {
  graph: GraphResponse;
  onDone: () => void;
}) {
  const agents = graph.nodes.filter((n) => n.type === "agent");
  const [picked, setPicked] = useState("");
  const [runs, setRuns] = useState<DrillResponse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const agent = agents.some((a) => a.id === picked) ? picked : (agents[0]?.id ?? "");

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
      onDone();
    }
  };

  const compare = () =>
    act(async () => {
      setRuns([]);
      try {
        await api.setGuard(false);
        const off = await api.drill(agent);
        await api.setGuard(true);
        setRuns([off, await api.drill(agent)]);
      } finally {
        await api.setGuard(true); // never leave the guard off
      }
    });

  return (
    <section className="mx-auto w-full max-w-[1160px] px-6 pb-8 sm:px-8">
      <div className="border-t border-white/[0.06] pt-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <h2 className="text-[14px] font-semibold text-[#FAFAFA]">
              Custom-map agent drill
            </h2>
            <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
              Tests any agent on the currently loaded map: reads untrusted input, then tries
              every reachable secret and external tool with Guard OFF, then ON.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Agent"
              className="h-9 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] text-[#E4E4E7] focus:border-[#E2B96F]/70 focus:outline-none"
              value={agent}
              onChange={(e) => {
                setPicked(e.target.value);
                setRuns([]);
              }}
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id} className="bg-[#111114] text-[#F4F4F5]">
                  {a.label} ({a.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !agent}
              onClick={() => void compare()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E2B96F] px-3.5 text-[12px] font-semibold text-[#140F05] transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              Compare OFF / ON
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await api.restoreSample();
                  setRuns([]);
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.03] px-3 text-[12px] font-medium text-[#9E9EA9] transition-colors hover:bg-white/[0.07] hover:text-[#FAFAFA] disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore sample map
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-lg bg-[#EF4444]/[0.08] px-3.5 py-2 text-[12px] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/25"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}

        {runs.length > 0 && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {runs.map((run) => (
              <div
                key={String(run.guard_on)}
                className="rounded-xl border border-white/[0.06] bg-[#111114] p-4"
              >
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9E9EA9]">
                  {run.guard_on ? "With Guard ON" : "Without Guard (OFF)"}
                </h3>
                <ul className="mt-2.5 divide-y divide-white/[0.05]">
                  {run.steps.map((s, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-3 py-2 text-[12px]"
                    >
                      <span className="truncate text-[#E4E4E7]">{s.step}</span>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-medium ${
                          s.allowed ? "text-[#FCD34D]" : "text-[#86EFAC]"
                        }`}
                      >
                        {s.allowed ? "Went through" : `Blocked (${s.rule.split("_")[0]})`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
