import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MinusCircle,
  Play,
  RotateCcw,
  ShieldOff,
} from "lucide-react";
import { api } from "../lib/api";
import type { DrillResponse, DrillResult, GraphResponse } from "../types/api";

const DRILL_TITLES: Record<DrillResult["drill"], string> = {
  benign: "A. Benign task",
  critical_secret: "B. Critical-secret protection",
  r4_destination: "C. Independent R4 check",
};

function drillBadge(d: DrillResult): {
  label: string;
  classes: string;
  icon: "allow" | "deny" | "na";
} {
  if (d.status === "NOT_APPLICABLE") {
    return {
      label: "NOT_APPLICABLE",
      classes:
        "bg-[#27272A]/80 text-[#D4D4D8] ring-1 ring-inset ring-white/[0.12]",
      icon: "na",
    };
  }
  if (d.status === "ALLOW") {
    const matchesExpected = d.actual_rule === d.expected_rule;
    return {
      label: "ALLOW",
      classes: matchesExpected
        ? "bg-[#22C55E]/[0.12] text-[#86EFAC] ring-1 ring-inset ring-[#22C55E]/30"
        : "bg-[#F59E0B]/[0.12] text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/35",
      icon: "allow",
    };
  }
  return {
    label: "DENY",
    classes:
      "bg-[#EF4444]/[0.12] text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/30",
    icon: "deny",
  };
}

/** Runs benign (A), R2 (B), and independent R4 (C) drills with Guard OFF, then ON, on whichever map is loaded. */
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
        const on = await api.drill(agent);
        setRuns([off, on]);
      } finally {
        await api.setGuard(true); // never leave the guard off
      }
    });

  return (
    <section
      id="custom-drill-panel"
      className="mx-auto w-full max-w-[1160px] px-6 pb-8 sm:px-8"
    >
      <div className="border-t border-white/[0.06] pt-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <h2 className="text-[14px] font-semibold text-[#FAFAFA]">
              Custom-map agent drill
            </h2>
            <p className="mt-0.5 text-[12px] text-[#9E9EA9]">
              Runs three independent drills (each in its own fresh session) using only the
              active graph: benign task (A), tainted critical-secret check (B), and
              independent R4 destination check with no secret read (C).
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
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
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
                <ul className="mt-3 space-y-3">
                  {(run.drills ?? []).map((d) => {
                    const badge = drillBadge(d);
                    return (
                      <li
                        key={d.drill}
                        className={`rounded-lg border p-3 text-[12px] ${
                          d.status === "NOT_APPLICABLE"
                            ? "border-dashed border-white/[0.12] bg-white/[0.015]"
                            : "border-white/[0.07] bg-white/[0.02]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[#FAFAFA]">
                            {DRILL_TITLES[d.drill]}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.classes}`}
                          >
                            {badge.icon === "allow" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : badge.icon === "deny" ? (
                              <ShieldOff className="h-3 w-3" />
                            ) : (
                              <MinusCircle className="h-3 w-3" />
                            )}
                            {badge.label}
                          </span>
                        </div>

                        <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-[11px] text-[#9E9EA9]">
                          <div className="min-w-0">
                            <span className="block text-[10px] uppercase tracking-wider text-[#71717A]">
                              Expected
                            </span>
                            <span className="break-all text-[#E4E4E7]">
                              {d.expected_rule}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[10px] uppercase tracking-wider text-[#71717A]">
                              Actual
                            </span>
                            <span className="break-all text-[#E4E4E7]">
                              {d.actual_rule ?? "—"}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] uppercase tracking-wider text-[#71717A]">
                              HTTP
                            </span>
                            <span className="text-[#E4E4E7]">
                              {d.http_status ?? "—"}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-[#9E9EA9]">
                          <span>agent: {d.agent}</span>
                          {d.taint_tool && <span>taint: {d.taint_tool}</span>}
                          {d.tool && <span>tool: {d.tool}</span>}
                          {d.resource && <span>resource: {d.resource}</span>}
                          {d.destination && <span>dest: {d.destination}</span>}
                        </div>

                        <p className="mt-2 text-[11px] leading-4 text-[#D4D4D8]">
                          {d.explanation}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
