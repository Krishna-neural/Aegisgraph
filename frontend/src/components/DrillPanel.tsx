import { useState } from "react";
import { api } from "../lib/api";
import type { DrillResponse, GraphResponse } from "../types/api";

/** Runs the same prompt-injection chain with the guard off, then on, on the active map. */
export function DrillPanel({ graph, onDone }: { graph: GraphResponse; onDone: () => void }) {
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

  const button =
    "rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[13px] font-medium disabled:opacity-50";

  return (
    <section className="mx-6 mt-6 rounded-xl border border-[#E2B96F]/60 bg-[#101013] p-6 sm:mx-8">
      <h2 className="text-[18px] font-semibold">What happens if this agent gets tricked?</h2>
      <p className="mt-1 text-[13px] text-[#9E9EA9]">
        Works on whatever map is loaded. The agent reads outside content, then tries every secret
        and every external tool it can reach, first without the guard and then with it.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select aria-label="Agent" className={button} value={agent} onChange={(e) => { setPicked(e.target.value); setRuns([]); }}>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
        <button type="button" disabled={busy || !agent} onClick={() => void compare()} className="rounded-lg bg-[#E2B96F] px-4 py-2 text-[13px] font-medium text-[#140F05] disabled:opacity-50">
          Compare guard off and on
        </button>
        <button type="button" disabled={busy} onClick={() => void act(async () => { await api.restoreSample(); setRuns([]); })} className={button}>
          Restore sample map
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-[13px] text-[#FCA5A5]">{error}</p>}
      {runs.length > 0 && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {runs.map((run) => (
            <div key={String(run.guard_on)}>
              <h3 className="text-[14px] font-semibold">{run.guard_on ? "With guard" : "Without guard"}</h3>
              <ul className="mt-2 space-y-1.5">
                {run.steps.map((s, i) => (
                  <li key={i} className="flex justify-between gap-3 rounded-lg border border-[#25252B] px-3 py-2 text-[13px]">
                    <span>{s.step}</span>
                    <span className={s.allowed ? "text-[#FCD34D]" : "text-[#86EFAC]"}>
                      {s.allowed ? "Went through" : `Blocked (${s.rule.split("_")[0]})`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
