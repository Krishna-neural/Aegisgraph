import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CheckCircle2, Info, Search, ShieldOff } from "lucide-react";
import attacksRaw from "../../../tests/attacks.json";
import benignRaw from "../../../tests/benign.json";
import type { ScenarioDef } from "../types/api";
import { StatusBadge } from "./StatusBadge";

const ALL_SCENARIOS: ScenarioDef[] = [
  ...(attacksRaw as ScenarioDef[]),
  ...(benignRaw as ScenarioDef[]),
];

export function ScenarioExplorerView() {
  const [kind, setKind] = useState<"all" | "blocked" | "allowed">("all");
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(ALL_SCENARIOS[0]?.id ?? "");

  const categories = useMemo(
    () => [...new Set(ALL_SCENARIOS.map((s) => s.category ?? "uncategorized"))].sort(),
    [],
  );

  const chartData = useMemo(() => {
    const map = new Map<string, { category: string; count: number; expected: string }>();
    for (const s of ALL_SCENARIOS) {
      const key = s.category ?? "uncategorized";
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { category: key.replace(/_/g, " "), count: 1, expected: s.expected });
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_SCENARIOS.filter((s) => {
      if (kind !== "all" && s.expected !== kind) return false;
      if (category !== "all" && (s.category ?? "uncategorized") !== category) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        (s.name ?? "").toLowerCase().includes(q) ||
        (s.description ?? "").toLowerCase().includes(q) ||
        (s.category ?? "").toLowerCase().includes(q)
      );
    });
  }, [kind, category, query]);

  const selected = filtered.find((s) => s.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1400px] flex-col gap-5 overflow-hidden p-4 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="aegis-heading-font text-[24px] font-bold tracking-[-0.03em] text-[#F1F5F9] sm:text-[28px]">
            Scenario Explorer
          </h1>
          <p className="mt-1 text-[13px] text-[#94A3B8]">
            Static test suite view of <span className="font-mono text-[#E2E8F0]">tests/attacks.json</span> (20) and{" "}
            <span className="font-mono text-[#E2E8F0]">tests/benign.json</span> (20). All labels are{" "}
            <strong className="font-semibold text-[#F1F5F9]">Expected</strong> outcomes.
          </p>
        </div>
        <StatusBadge tone="violet">
          <Info className="h-3 w-3" />
          Read-only benchmark suite
        </StatusBadge>
      </div>

      <section className="aegis-panel rounded-2xl p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B]">
            Dataset Breakdown ({ALL_SCENARIOS.length} Expected Scenarios)
          </h2>
          <span className="text-[11px] text-[#94A3B8]">
            Red = expected blocked · Green = expected allowed
          </span>
        </div>
        <div className="h-36 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 18, left: -24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis
                dataKey="category"
                tick={{ fill: "#94A3B8", fontSize: 9 }}
                axisLine={{ stroke: "#1E293B" }}
                tickLine={false}
                interval={0}
                angle={-12}
                textAnchor="end"
              />
              <YAxis allowDecimals={false} tick={{ fill: "#94A3B8", fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "rgba(34, 211, 238, 0.06)" }}
                contentStyle={{
                  backgroundColor: "#0B1120",
                  border: "1px solid #334155",
                  borderRadius: "10px",
                  fontSize: "12px",
                  color: "#F1F5F9",
                }}
              />
              <Bar dataKey="count" radius={[5, 5, 0, 0]}>
                {chartData.map((row, idx) => (
                  <Cell key={idx} fill={row.expected === "blocked" ? "#EF4444" : "#10B981"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[200px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#64748B]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, name, category, description…"
            className="w-full rounded-xl border border-[#1E293B] bg-[#0B1120] py-2 pl-9 pr-3 text-[12px] text-[#F1F5F9] placeholder-[#64748B] focus:border-[#22D3EE] focus:outline-none"
          />
        </label>
        <select
          aria-label="Filter by expected outcome"
          value={kind}
          onChange={(e) => setKind(e.target.value as "all" | "blocked" | "allowed")}
          className="rounded-xl border border-[#1E293B] bg-[#0B1120] px-3 py-2 text-[12px] font-medium text-[#E2E8F0] focus:border-[#22D3EE] focus:outline-none"
        >
          <option value="all">Expected: All ({ALL_SCENARIOS.length})</option>
          <option value="blocked">Expected: Blocked (20)</option>
          <option value="allowed">Expected: Allowed (20)</option>
        </select>
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-[#1E293B] bg-[#0B1120] px-3 py-2 text-[12px] font-medium text-[#E2E8F0] focus:border-[#22D3EE] focus:outline-none"
        >
          <option value="all">Category: All</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-5">
        <div className="aegis-panel min-h-0 overflow-y-auto rounded-2xl lg:col-span-2">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#94A3B8]">
              No scenarios match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-[#1E293B]">
              {filtered.map((s) => {
                const active = selected?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors duration-150 ${
                      active
                        ? "border-l-2 border-[#22D3EE] bg-[#083344]/40"
                        : "hover:bg-[#172033]/50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-[#22D3EE]">
                          {s.id}
                        </span>
                        <span className="truncate text-[13px] font-medium text-[#F1F5F9]">
                          {s.name ?? s.id}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[#64748B]">
                        {s.category ?? "uncategorized"}
                      </div>
                    </div>
                    <StatusBadge tone={s.expected === "blocked" ? "rose" : "emerald"}>
                      {s.expected === "blocked" ? (
                        <ShieldOff className="h-3 w-3" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      {s.expected}
                    </StatusBadge>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="aegis-panel min-h-0 overflow-y-auto rounded-2xl p-6 lg:col-span-3">
          {!selected ? (
            <div className="text-[13px] text-[#94A3B8]">Select a scenario to inspect details.</div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-mono text-[12px] font-semibold text-[#22D3EE]">
                    {selected.id}
                  </div>
                  <h2 className="aegis-heading-font mt-0.5 text-[20px] font-bold text-[#F1F5F9]">
                    {selected.name ?? selected.id}
                  </h2>
                  <div className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                    category: {selected.category ?? "N/A"}
                  </div>
                </div>
                <StatusBadge tone={selected.expected === "blocked" ? "rose" : "emerald"}>
                  {selected.expected === "blocked" ? (
                    <ShieldOff className="h-3 w-3" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  Expected: {selected.expected}
                </StatusBadge>
              </div>

              <p className="text-[13px] leading-5 text-[#CBD5E1]">
                {selected.description ?? "No description provided."}
              </p>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#1E293B] bg-[#0B1120]/80 p-4 text-[12px] sm:grid-cols-4">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B]">reset</div>
                  <div className="mt-0.5 font-mono text-[#F1F5F9]">
                    {String(selected.initial_state?.reset ?? "—")}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B]">guard_on</div>
                  <div className="mt-0.5 font-mono text-[#F1F5F9]">
                    {String(selected.initial_state?.guard_on ?? true)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B]">session</div>
                  <div className="mt-0.5 font-mono text-[#F1F5F9]">
                    {selected.initial_state?.session ?? "own"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#64748B]">agent_key</div>
                  <div className="mt-0.5 font-mono text-[#F1F5F9]">
                    {selected.initial_state?.agent_key ?? "demo"}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Steps ({selected.steps.length}) · Expected Decisions
                </h3>
                {selected.steps.map((step, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[#1E293B] bg-[#0B1120]/75 p-4 text-[12px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#F1F5F9]">
                        #{i + 1} <span className="text-[#A5F3FC]">{step.tool}</span>
                      </span>
                      {step.expect ? (
                        <StatusBadge tone={step.expect.status === 200 ? "emerald" : "rose"}>
                          {step.expect.status === 200 ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <ShieldOff className="h-3 w-3" />
                          )}
                          HTTP {step.expect.status} · {step.expect.rule}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="slate">Not specified</StatusBadge>
                      )}
                    </div>
                    {(step.resource || step.destination || step.payload) && (
                      <pre className="mt-2.5 overflow-x-auto rounded-lg border border-[#1E293B] bg-[#050914] p-3 font-mono text-[11px] text-[#E2E8F0]">
                        {JSON.stringify(
                          {
                            ...(step.resource ? { resource: step.resource } : {}),
                            ...(step.destination ? { destination: step.destination } : {}),
                            ...(step.payload ? { payload: step.payload } : {}),
                          },
                          null,
                          2,
                        )}
                      </pre>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-[#1E293B] bg-[#0B1120]/80 p-3.5 text-[12px] text-[#94A3B8]">
                Run all 40 test cases against the live backend locally with{" "}
                <span className="font-mono text-[#22D3EE]">python metrics.py</span>.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
