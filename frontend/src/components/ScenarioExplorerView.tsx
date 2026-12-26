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
    <div className="mx-auto flex h-full w-full max-w-[1380px] flex-col gap-5 overflow-hidden px-4 py-6 sm:px-6 lg:px-10">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#171717] pb-5">
        <div>
          <span className="neo-kicker text-[#354BFF]">07 / Scenario Benchmark</span>
          <h1 className="neo-display mt-1 text-[32px] font-bold leading-none text-[#171717] sm:text-[40px]">
            Scenario Explorer
          </h1>
        </div>
        <StatusBadge tone="ink">
          <Info className="h-3 w-3" />
          40 Expected definitions (read-only)
        </StatusBadge>
      </div>

      <section className="neo-card p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="neo-kicker">Category Breakdown</span>
          <span className="font-mono text-[10px] text-[#52524E]">
            Red = blocked · Green = allowed
          </span>
        </div>
        <div className="h-32 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 16, left: -24 }}>
              <CartesianGrid strokeDasharray="2 4" stroke="rgba(23,23,23,0.1)" vertical={false} />
              <XAxis
                dataKey="category"
                tick={{ fill: "#52524E", fontSize: 9 }}
                axisLine={{ stroke: "#171717" }}
                tickLine={false}
                interval={0}
                angle={-10}
                textAnchor="end"
              />
              <YAxis allowDecimals={false} tick={{ fill: "#52524E", fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  border: "1px solid #171717",
                  borderRadius: "2px",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" radius={[2, 2, 0, 0]}>
                {chartData.map((row, idx) => (
                  <Cell key={idx} fill={row.expected === "blocked" ? "#C92A2A" : "#146C43"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex min-w-[200px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#787872]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, name, category, description…"
            className="w-full rounded-sm border border-[#171717]/25 bg-[#FFFFFF] py-2 pl-9 pr-3 text-[12px] text-[#171717] placeholder-[#787872] focus:border-[#354BFF] focus:outline-none"
          />
        </label>
        <select
          aria-label="Filter by expected outcome"
          value={kind}
          onChange={(e) => setKind(e.target.value as "all" | "blocked" | "allowed")}
          className="rounded-sm border border-[#171717]/25 bg-[#FFFFFF] px-3 py-2 font-mono text-[11px] font-medium text-[#171717] focus:border-[#354BFF] focus:outline-none"
        >
          <option value="all">All ({ALL_SCENARIOS.length})</option>
          <option value="blocked">Blocked (20)</option>
          <option value="allowed">Allowed (20)</option>
        </select>
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-sm border border-[#171717]/25 bg-[#FFFFFF] px-3 py-2 font-mono text-[11px] font-medium text-[#171717] focus:border-[#354BFF] focus:outline-none"
        >
          <option value="all">Category: All</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-5">
        <div className="neo-card min-h-0 overflow-y-auto lg:col-span-2">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-[13px] text-[#787872]">No scenarios match.</div>
          ) : (
            <div className="divide-y divide-[#171717]/12">
              {filtered.map((s) => {
                const active = selected?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors ${
                      active ? "border-l-[3px] border-[#354BFF] bg-[#EAEDFF]/60" : "hover:bg-[#F7F7F2]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-[#354BFF]">{s.id}</span>
                        <span className="truncate text-[13px] font-medium text-[#171717]">{s.name ?? s.id}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#787872]">{s.category ?? "uncategorized"}</div>
                    </div>
                    <StatusBadge tone={s.expected === "blocked" ? "rose" : "emerald"}>
                      {s.expected}
                    </StatusBadge>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="neo-card min-h-0 overflow-y-auto p-6 lg:col-span-3">
          {!selected ? (
            <div className="text-[13px] text-[#787872]">Select a scenario.</div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#171717]/15 pb-4">
                <div>
                  <div className="font-mono text-[12px] font-semibold text-[#354BFF]">{selected.id}</div>
                  <h2 className="neo-display mt-0.5 text-[24px] font-bold text-[#171717]">
                    {selected.name ?? selected.id}
                  </h2>
                  <div className="mt-0.5 font-mono text-[11px] text-[#787872]">
                    category: {selected.category ?? "N/A"}
                  </div>
                </div>
                <StatusBadge tone={selected.expected === "blocked" ? "rose" : "emerald"}>
                  {selected.expected === "blocked" ? <ShieldOff className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                  Expected: {selected.expected}
                </StatusBadge>
              </div>

              <p className="text-[14px] leading-6 text-[#52524E]">
                {selected.description ?? "No description provided."}
              </p>

              <div className="grid grid-cols-2 gap-3 border border-[#171717]/15 bg-[#F7F7F2] p-4 font-mono text-[12px] sm:grid-cols-4">
                <div><div className="text-[9px] uppercase text-[#787872]">reset</div><div className="mt-0.5 text-[#171717]">{String(selected.initial_state?.reset ?? "—")}</div></div>
                <div><div className="text-[9px] uppercase text-[#787872]">guard_on</div><div className="mt-0.5 text-[#171717]">{String(selected.initial_state?.guard_on ?? true)}</div></div>
                <div><div className="text-[9px] uppercase text-[#787872]">session</div><div className="mt-0.5 text-[#171717]">{selected.initial_state?.session ?? "own"}</div></div>
                <div><div className="text-[9px] uppercase text-[#787872]">agent_key</div><div className="mt-0.5 text-[#171717]">{selected.initial_state?.agent_key ?? "demo"}</div></div>
              </div>

              <div className="space-y-2.5">
                <div className="neo-kicker">Steps ({selected.steps.length})</div>
                {selected.steps.map((step, i) => (
                  <div key={i} className="border border-[#171717]/15 bg-[#F7F7F2] p-4 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#171717]">
                        #{i + 1} <span className="text-[#354BFF]">{step.tool}</span>
                      </span>
                      {step.expect ? (
                        <StatusBadge tone={step.expect.status === 200 ? "emerald" : "rose"}>
                          HTTP {step.expect.status} · {step.expect.rule}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="slate">Not specified</StatusBadge>
                      )}
                    </div>
                    {(step.resource || step.destination || step.payload) && (
                      <pre className="mt-2.5 overflow-x-auto border border-[#171717]/15 bg-[#FFFFFF] p-3 font-mono text-[11px] text-[#171717]">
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
