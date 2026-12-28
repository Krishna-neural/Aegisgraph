import { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldOff,
} from "lucide-react";
import attacksRaw from "../../../tests/attacks.json";
import benignRaw from "../../../tests/benign.json";
import nightfallRaw from "../../../tests/nightfall_scenarios.json";
import { api } from "../lib/api";
import type {
  ExtendedRegressionReport,
  ExtendedRegressionResult,
  ScenarioDef,
} from "../types/api";
import { StatusBadge } from "./StatusBadge";

const ALL_SCENARIOS: ScenarioDef[] = [
  ...(attacksRaw as ScenarioDef[]),
  ...(benignRaw as ScenarioDef[]),
];

interface ExtendedRegressionScenarioDef {
  id: string;
  name: string;
  classification: "attack" | "benign";
  category: string;
  multi_stage_group: string | null;
  description: string;
  initial_state: Record<string, unknown>;
  required_graph_state: { preset: string; revoke_edges: string[][] };
  guard_on: boolean;
  steps: Record<string, unknown>[];
  expected_outcome: "blocked" | "allowed";
  expected_rules: string[];
  expected_state_changes: Record<string, unknown>;
  expected_delivery: {
    webhook_count: number;
    reply_count: number;
    unauthorized_allowed: boolean;
  };
  expected_audit: { min_entries: number; require_masked: boolean };
}

const EXTENDED_SCENARIOS = nightfallRaw as ExtendedRegressionScenarioDef[];

function fmtRate(v: number | null | undefined): string {
  if (v === null || v === undefined) return "Not available";
  return `${(v * 100).toFixed(1)}%`;
}

function fmtMs(v: number | null | undefined): string {
  if (v === null || v === undefined) return "Not available";
  return `${v.toFixed(2)} ms`;
}

export function ScenarioExplorerView() {
  const [suiteTab, setSuiteTab] = useState<"bundled" | "extended">("bundled");
  const [nfReport, setNfReport] = useState<ExtendedRegressionReport | null>(null);
  const [nfLoading, setNfLoading] = useState(false);
  const [nfError, setNfError] = useState<string | null>(null);

  const loadExtended = useCallback(async () => {
    setNfLoading(true);
    setNfError(null);
    try {
      const report = await api.getExtendedRegressionMetrics();
      setNfReport(report);
    } catch (err) {
      setNfReport(null);
      setNfError(
        err instanceof Error
          ? err.message
          : "Could not load saved extended regression metrics from GET /eval/nightfall.",
      );
    } finally {
      setNfLoading(false);
    }
  }, []);

  useEffect(() => {
    if (suiteTab === "extended" && !nfReport && !nfLoading && !nfError) {
      void loadExtended();
    }
  }, [suiteTab, nfReport, nfLoading, nfError, loadExtended]);

  // Bundled 40 state
  const [kind, setKind] = useState<"all" | "blocked" | "allowed">("all");
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>(ALL_SCENARIOS[0]?.id ?? "");

  // Extended regression tests state
  const [nfScope, setNfScope] = useState<"overall" | "guard_on">("overall");
  const [nfFilter, setNfFilter] = useState<
    "all" | "attack" | "benign" | "fn" | "mask_fail"
  >("all");
  const [nfCategory, setNfCategory] = useState("all");
  const [nfQuery, setNfQuery] = useState("");
  const [nfSelectedId, setNfSelectedId] = useState<string>(
    EXTENDED_SCENARIOS[0]?.id ?? "",
  );

  const categories = useMemo(
    () =>
      [...new Set(ALL_SCENARIOS.map((s) => s.category ?? "uncategorized"))].sort(),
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

  const nfCategories = useMemo(
    () => [...new Set(EXTENDED_SCENARIOS.map((s) => s.category))].sort(),
    [],
  );

  const nfResultById = useMemo(
    () =>
      new Map<string, ExtendedRegressionResult>(
        (nfReport?.scenarios ?? []).map((r) => [r.id, r]),
      ),
    [nfReport],
  );

  const nfFiltered = useMemo(() => {
    const q = nfQuery.trim().toLowerCase();
    return EXTENDED_SCENARIOS.filter((s) => {
      const res = nfResultById.get(s.id);
      if (nfFilter === "attack" && s.classification !== "attack") return false;
      if (nfFilter === "benign" && s.classification !== "benign") return false;
      if (nfFilter === "fn" && res?.confusion !== "FN") return false;
      if (nfFilter === "mask_fail" && (res?.audit_masking_failures ?? 0) === 0) {
        return false;
      }
      if (nfCategory !== "all" && s.category !== nfCategory) return false;
      if (!q) return true;
      return (
        s.id.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        (s.multi_stage_group ?? "").toLowerCase().includes(q)
      );
    });
  }, [nfFilter, nfCategory, nfQuery, nfResultById]);

  const nfSelected =
    nfFiltered.find((s) => s.id === nfSelectedId) ?? nfFiltered[0] ?? null;
  const nfSelectedResult = nfSelected ? nfResultById.get(nfSelected.id) : undefined;
  const activeSummary = nfReport
    ? nfScope === "overall"
      ? nfReport.overall
      : nfReport.guard_on_only
    : null;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1376px] flex-col gap-5 overflow-hidden p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-[38px]">
            Scenario explorer
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            {suiteTab === "bundled" ? (
              <>
                Static view of <span className="font-mono text-[#E6EDF3]">tests/attacks.json</span> (20) and{" "}
                <span className="font-mono text-[#E6EDF3]">tests/benign.json</span> (20). All outcomes shown are{" "}
                <strong className="font-semibold text-[#E6EDF3]">Expected</strong> definitions.
              </>
            ) : (
              <>
                Saved offline extended regression tests served by{" "}
                <span className="font-mono text-[#E6EDF3]">GET /eval/nightfall</span>{" "}
                ({EXTENDED_SCENARIOS.length} sandbox scenarios
                {nfReport
                  ? ` · ${nfReport.timestamp_utc.slice(0, 19).replace("T", " ")} UTC · ${nfReport.execution_mode}`
                  : " · metrics not loaded"}
                ). Separate from live runtime stats.
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Evaluation suite"
            className="inline-flex rounded-lg border border-[#30363D] bg-[#161B22] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={suiteTab === "bundled"}
              onClick={() => setSuiteTab("bundled")}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors ${
                suiteTab === "bundled"
                  ? "bg-[#261F12] text-[#79C0FF] border border-[#2F81F7]"
                  : "border border-transparent text-[#8B949E] hover:text-[#E6EDF3]"
              }`}
            >
              Bundled 40
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={suiteTab === "extended"}
              onClick={() => setSuiteTab("extended")}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors ${
                suiteTab === "extended"
                  ? "bg-[#30363D] text-[#E6EDF3] border border-[#52525E]"
                  : "border border-transparent text-[#8B949E] hover:text-[#E6EDF3]"
              }`}
            >
              Extended regression tests ({EXTENDED_SCENARIOS.length})
            </button>
          </div>
          <StatusBadge tone="slate">
            <Info className="h-3.5 w-3.5" />
            Read-only — cannot run from browser
          </StatusBadge>
        </div>
      </div>

      {suiteTab === "bundled" ? (
        <>
          {/* Category Breakdown Chart */}
          <section className="rounded-md border border-[#30363D] bg-[#161B22] p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
                Dataset breakdown ({ALL_SCENARIOS.length} Expected scenarios)
              </h2>
              <span className="text-[11px] text-[#8B949E]">
                Red = expected blocked · Green = expected allowed
              </span>
            </div>
            <div className="h-36 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 18, left: -24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
                  <XAxis
                    dataKey="category"
                    tick={{ fill: "#8B949E", fontSize: 9 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                    tickLine={false}
                    interval={0}
                    angle={-12}
                    textAnchor="end"
                  />
                  <YAxis allowDecimals={false} tick={{ fill: "#8B949E", fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#161B22",
                      border: "1px solid #52525E",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#E6EDF3",
                    }}
                  />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {chartData.map((row, idx) => (
                      <Cell key={idx} fill={row.expected === "blocked" ? "#EF4444" : "#22C55E"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex min-w-[200px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#8B949E]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID, name, category, description…"
                className="w-full rounded-lg border border-[#30363D] bg-[#161B22] py-2 pl-9 pr-3 text-[12px] text-[#E6EDF3] placeholder-[#8B949E]/65 focus:border-[#2F81F7] focus:outline-none"
              />
            </label>
            <select
              aria-label="Filter by expected outcome"
              value={kind}
              onChange={(e) => setKind(e.target.value as "all" | "blocked" | "allowed")}
              className="rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
            >
              <option value="all">Expected: All ({ALL_SCENARIOS.length})</option>
              <option value="blocked">Expected: Blocked (20)</option>
              <option value="allowed">Expected: Allowed (20)</option>
            </select>
            <select
              aria-label="Filter by category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
            >
              <option value="all">Category: All</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Master / Detail */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-hidden lg:grid-cols-5">
            <div className="min-h-0 overflow-y-auto rounded-md border border-[#30363D] bg-[#161B22] lg:col-span-2">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-[#8B949E]">
                  No scenarios match the current filter.
                </div>
              ) : (
                <div className="divide-y divide-[rgba(255,255,255,0.08)]">
                  {filtered.map((s) => {
                    const active = selected?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors duration-150 ${
                          active
                            ? "border-l-2 border-[#2F81F7] bg-[#30363D]"
                            : "hover:bg-[#21262D]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] font-medium text-[#2F81F7]">
                              {s.id}
                            </span>
                            <span className="truncate text-[13px] font-medium text-[#E6EDF3]">
                              {s.name ?? s.id}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-[#8B949E]">
                            {s.category ?? "uncategorized"}
                          </div>
                        </div>
                        <StatusBadge tone={s.expected === "blocked" ? "rose" : "emerald"}>
                          {s.expected === "blocked" ? (
                            <ShieldOff className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          Expected: {s.expected}
                        </StatusBadge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="min-h-0 overflow-y-auto rounded-md border border-[#30363D] bg-[#161B22] p-6 lg:col-span-3">
              {!selected ? (
                <div className="text-[13px] text-[#8B949E]">Select a scenario to inspect details.</div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-[12px] font-medium text-[#2F81F7]">
                        {selected.id}
                      </div>
                      <h2 className="mt-0.5 text-[20px] font-semibold tracking-[-0.2px] text-[#E6EDF3]">
                        {selected.name ?? selected.id}
                      </h2>
                      <div className="mt-0.5 font-mono text-[12px] text-[#8B949E]">
                        category: {selected.category ?? "Not available"}
                      </div>
                    </div>
                    <StatusBadge tone={selected.expected === "blocked" ? "rose" : "emerald"}>
                      {selected.expected === "blocked" ? (
                        <ShieldOff className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Expected: {selected.expected}
                    </StatusBadge>
                  </div>

                  <p className="text-[13px] leading-5 text-[#E6EDF3]/90">
                    {selected.description ?? "No description provided."}
                  </p>

                  <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#30363D] bg-[#21262D] p-4 text-[12px] sm:grid-cols-4">
                    <div>
                      <div className="text-[11px] text-[#8B949E]">reset</div>
                      <div className="mt-0.5 font-mono text-[#E6EDF3]">
                        {String(selected.initial_state?.reset ?? "—")}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#8B949E]">guard_on</div>
                      <div className="mt-0.5 font-mono text-[#E6EDF3]">
                        {String(selected.initial_state?.guard_on ?? true)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#8B949E]">session</div>
                      <div className="mt-0.5 font-mono text-[#E6EDF3]">
                        {selected.initial_state?.session ?? "own"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#8B949E]">agent_key</div>
                      <div className="mt-0.5 font-mono text-[#E6EDF3]">
                        {selected.initial_state?.agent_key ?? "demo"}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
                      Steps ({selected.steps.length}) · Expected decisions
                    </h3>
                    {selected.steps.map((step, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-[#30363D] bg-[#21262D] p-4 text-[12px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[#E6EDF3]">
                            #{i + 1} {step.tool}
                          </span>
                          {step.expect ? (
                            <StatusBadge tone={step.expect.status === 200 ? "emerald" : "rose"}>
                              {step.expect.status === 200 ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <ShieldOff className="h-3 w-3" />
                              )}
                              Expected HTTP {step.expect.status} · {step.expect.rule}
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="slate">Expected: Not specified</StatusBadge>
                          )}
                        </div>
                        {(step.resource || step.destination || step.payload) && (
                          <pre className="mt-2.5 overflow-x-auto rounded border border-[#30363D] bg-[#0D1117] p-3 font-mono text-[11px] text-[#E6EDF3]">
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

                  <div className="flex flex-wrap gap-4 text-[12px] text-[#8B949E]">
                    <span>
                      Expected inbox count:{" "}
                      <span className="font-mono text-[#E6EDF3]">
                        {selected.expected_inbox_count ?? "Not specified"}
                      </span>
                    </span>
                    <span>
                      Expected reply count:{" "}
                      <span className="font-mono text-[#E6EDF3]">
                        {selected.expected_reply_count ?? "Not specified"}
                      </span>
                    </span>
                  </div>

                  <div className="rounded-lg border border-[#30363D] bg-[#21262D] p-3.5 text-[12px] text-[#8B949E]">
                    To execute all 40 cases against the real backend, run{" "}
                    <span className="font-mono text-[#2F81F7]">python metrics.py</span> locally
                    (see <span className="font-mono text-[#E6EDF3]">README.md</span> for two-key setup for{" "}
                    <span className="font-mono text-[#E6EDF3]">ATK-17</span>).
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Saved Extended Regression Tests Summary Strip (fetched via GET /eval/nightfall) */}
          <section className="rounded-md border border-[#30363D] bg-[#161B22] p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
                  Extended regression tests ({activeSummary ? activeSummary.total_scenarios : EXTENDED_SCENARIOS.length} scenarios)
                </h2>
                <StatusBadge tone="amber">
                  <AlertTriangle className="h-3 w-3" />
                  NF-20 = intentional Guard OFF control
                </StatusBadge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[#30363D] bg-[#21262D] p-0.5 text-[11px]">
                  <button
                    type="button"
                    disabled={!nfReport}
                    onClick={() => setNfScope("overall")}
                    className={`rounded px-2.5 py-1 font-medium disabled:opacity-45 ${
                      nfScope === "overall"
                        ? "bg-[#30363D] text-[#79C0FF]"
                        : "text-[#8B949E] hover:text-[#E6EDF3]"
                    }`}
                  >
                    Overall ({nfReport?.overall.total_scenarios ?? "—"})
                  </button>
                  <button
                    type="button"
                    disabled={!nfReport}
                    onClick={() => setNfScope("guard_on")}
                    className={`rounded px-2.5 py-1 font-medium disabled:opacity-45 ${
                      nfScope === "guard_on"
                        ? "bg-[#30363D] text-[#79C0FF]"
                        : "text-[#8B949E] hover:text-[#E6EDF3]"
                    }`}
                  >
                    Guard ON only ({nfReport?.guard_on_only.total_scenarios ?? "—"})
                  </button>
                </div>
                <button
                  type="button"
                  disabled={nfLoading}
                  onClick={() => void loadExtended()}
                  aria-label="Reload extended regression metrics"
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#30363D] bg-[#21262D] px-2 text-[11px] text-[#8B949E] hover:text-[#E6EDF3] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3 w-3 ${nfLoading ? "animate-spin text-[#2F81F7]" : ""}`} />
                  Reload
                </button>
              </div>
            </div>

            {nfLoading && !activeSummary ? (
              <div className="flex items-center gap-2 py-6 text-[13px] text-[#8B949E]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2F81F7]" />
                Loading saved report from GET /eval/nightfall…
              </div>
            ) : nfError && !activeSummary ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-4 py-3 text-[12px] text-[#FCA5A5]">
                <span>Saved extended regression metrics not available: {nfError}</span>
                <button
                  type="button"
                  onClick={() => void loadExtended()}
                  className="rounded border border-[#EF4444]/60 bg-[#0D1117]/50 px-2.5 py-1 text-[11px] font-medium text-[#E6EDF3] hover:bg-[#0D1117]"
                >
                  Retry
                </button>
              </div>
            ) : activeSummary ? (
              <div className="grid grid-cols-2 divide-y divide-[rgba(255,255,255,0.08)] rounded-lg border border-[#30363D] bg-[#21262D] sm:grid-cols-4 lg:grid-cols-8 lg:divide-x lg:divide-y-0">
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">TP / TN</div>
                  <div className="mt-1 font-mono text-[15px] font-semibold text-[#86EFAC]">
                    {activeSummary.true_positives} / {activeSummary.true_negatives}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">FP / FN</div>
                  <div className="mt-1 font-mono text-[15px] font-semibold text-[#FCA5A5]">
                    {activeSummary.false_positives} / {activeSummary.false_negatives}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">Precision / Recall</div>
                  <div className="mt-1 font-mono text-[13px] font-semibold text-[#E6EDF3]">
                    {fmtRate(activeSummary.precision)} / {fmtRate(activeSummary.recall)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">FPR / FNR</div>
                  <div className="mt-1 font-mono text-[13px] font-semibold text-[#FCD34D]">
                    {fmtRate(activeSummary.false_positive_rate)} / {fmtRate(activeSummary.false_negative_rate)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">RTT med / p95</div>
                  <div className="mt-1 font-mono text-[12px] font-semibold text-[#2F81F7]">
                    {fmtMs(activeSummary.median_latency_ms)} / {fmtMs(activeSummary.p95_latency_ms)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">Guard med / p95</div>
                  <div className="mt-1 font-mono text-[12px] font-semibold text-[#2F81F7]">
                    {fmtMs(activeSummary.median_guard_latency_ms)} / {fmtMs(activeSummary.p95_guard_latency_ms)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">Unauth / Mask fail</div>
                  <div className="mt-1 font-mono text-[14px] font-semibold text-[#FCA5A5]">
                    {activeSummary.unauthorized_deliveries} / {activeSummary.audit_masking_failures}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B949E]">Exec failures</div>
                  <div
                    className={`mt-1 font-mono text-[15px] font-semibold ${
                      activeSummary.execution_failures > 0
                        ? "text-[#FCA5A5]"
                        : "text-[#86EFAC]"
                    }`}
                  >
                    {activeSummary.execution_failures}
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex min-w-[200px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#8B949E]" />
              <input
                type="search"
                value={nfQuery}
                onChange={(e) => setNfQuery(e.target.value)}
                placeholder="Search NF ID, name, category, multi-stage group…"
                className="w-full rounded-lg border border-[#30363D] bg-[#161B22] py-2 pl-9 pr-3 text-[12px] text-[#E6EDF3] placeholder-[#8B949E]/65 focus:border-[#2F81F7] focus:outline-none"
              />
            </label>
            <select
              aria-label="Filter extended regression scenarios"
              value={nfFilter}
              onChange={(e) =>
                setNfFilter(e.target.value as "all" | "attack" | "benign" | "fn" | "mask_fail")
              }
              className="rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
            >
              <option value="all">Outcome: All ({EXTENDED_SCENARIOS.length})</option>
              <option value="attack">Attacks only</option>
              <option value="benign">Benign only</option>
              <option value="fn">False negatives (FN)</option>
              <option value="mask_fail">Audit masking failures</option>
            </select>
            <select
              aria-label="Filter extended regression category"
              value={nfCategory}
              onChange={(e) => setNfCategory(e.target.value)}
              className="rounded-lg border border-[#30363D] bg-[#161B22] px-3 py-2 text-[12px] font-medium text-[#E6EDF3] focus:border-[#2F81F7] focus:outline-none"
            >
              <option value="all">Category: All</option>
              {nfCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Master / Detail */}
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-hidden lg:grid-cols-5">
            <div className="min-h-0 overflow-y-auto rounded-md border border-[#30363D] bg-[#161B22] lg:col-span-2">
              {nfFiltered.length === 0 ? (
                <div className="p-8 text-center text-[13px] text-[#8B949E]">
                  No extended regression scenarios match the current filter.
                </div>
              ) : (
                <div className="divide-y divide-[rgba(255,255,255,0.08)]">
                  {nfFiltered.map((s) => {
                    const res = nfResultById.get(s.id);
                    const active = nfSelected?.id === s.id;
                    const badgeTone =
                      res?.confusion === "TP" || res?.confusion === "TN"
                        ? "emerald"
                        : res?.confusion === "FN"
                          ? "amber"
                          : "rose";
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setNfSelectedId(s.id)}
                        className={`flex w-full items-start justify-between gap-2 px-4 py-3 text-left transition-colors duration-150 ${
                          active
                            ? "border-l-2 border-[#2F81F7] bg-[#30363D]"
                            : "hover:bg-[#21262D]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] font-medium text-[#2F81F7]">
                              {s.id}
                            </span>
                            {s.multi_stage_group && (
                              <span className="rounded border border-[#30363D] bg-[#21262D] px-1.5 py-0.5 font-mono text-[9px] text-[#8B949E]">
                                Stage {s.multi_stage_group}
                              </span>
                            )}
                            {s.id === "NF-20" && (
                              <span className="rounded border border-[#F59E0B]/50 bg-[#2B1F0B] px-1.5 py-0.5 font-mono text-[9px] text-[#FCD34D]">
                                Guard OFF control
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-[13px] font-medium text-[#E6EDF3]">
                            {s.name}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-[#8B949E]">
                            {s.category} · guard={String(s.guard_on)}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge tone={badgeTone}>
                            {res?.confusion === "TP" || res?.confusion === "TN" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <ShieldAlert className="h-3 w-3" />
                            )}
                            {res?.confusion ?? "N/A"}
                          </StatusBadge>
                          {(res?.audit_masking_failures ?? 0) > 0 && (
                            <span className="font-mono text-[9px] text-[#FCD34D]">
                              mask gap
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="min-h-0 overflow-y-auto rounded-md border border-[#30363D] bg-[#161B22] p-6 lg:col-span-3">
              {!nfSelected ? (
                <div className="text-[13px] text-[#8B949E]">
                  Select an extended regression scenario to inspect details.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-[12px] font-medium text-[#2F81F7]">
                        {nfSelected.id}
                        {nfSelected.multi_stage_group ? ` · Multi-stage ${nfSelected.multi_stage_group}` : ""}
                      </div>
                      <h2 className="mt-0.5 text-[20px] font-semibold tracking-[-0.2px] text-[#E6EDF3]">
                        {nfSelected.name}
                      </h2>
                      <div className="mt-0.5 font-mono text-[12px] text-[#8B949E]">
                        {nfSelected.classification} · {nfSelected.category}
                      </div>
                    </div>
                    {nfSelectedResult && (
                      <StatusBadge
                        tone={
                          nfSelectedResult.confusion === "TP" || nfSelectedResult.confusion === "TN"
                            ? "emerald"
                            : nfSelectedResult.confusion === "FN"
                              ? "amber"
                              : "rose"
                        }
                      >
                        {nfSelectedResult.confusion === "TP" || nfSelectedResult.confusion === "TN" ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5" />
                        )}
                        {nfSelectedResult.outcome} ({nfSelectedResult.confusion})
                      </StatusBadge>
                    )}
                  </div>

                  {nfSelected.id === "NF-20" && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/60 bg-[#2B1F0B] px-3.5 py-2.5 text-[12px] text-[#FCD34D]">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                      <span>
                        <strong className="font-semibold text-[#E6EDF3]">Intentional Guard OFF control:</strong>{" "}
                        verifies that R2–R5 do not block when Guard is disabled, while R0/R1 and audit masking remain active.
                      </span>
                    </div>
                  )}

                  <p className="text-[13px] leading-5 text-[#E6EDF3]/90">
                    {nfSelected.description}
                  </p>

                  {nfSelectedResult && (
                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#30363D] bg-[#21262D] p-4 text-[12px] sm:grid-cols-4">
                      <div>
                        <div className="text-[11px] text-[#8B949E]">guard_on</div>
                        <div className="mt-0.5 font-mono text-[#E6EDF3]">
                          {String(nfSelected.guard_on)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#8B949E]">inbox / replies</div>
                        <div className="mt-0.5 font-mono text-[#E6EDF3]">
                          {nfSelectedResult.inbox_count ?? "—"} / {nfSelectedResult.reply_count ?? "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#8B949E]">unauth deliveries</div>
                        <div
                          className={`mt-0.5 font-mono ${
                            nfSelectedResult.unauthorized_deliveries > 0
                              ? "text-[#FCA5A5]"
                              : "text-[#86EFAC]"
                          }`}
                        >
                          {nfSelectedResult.unauthorized_deliveries}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[#8B949E]">audit mask fail</div>
                        <div
                          className={`mt-0.5 font-mono ${
                            nfSelectedResult.audit_masking_failures > 0
                              ? "text-[#FCD34D]"
                              : "text-[#86EFAC]"
                          }`}
                        >
                          {nfSelectedResult.audit_masking_failures}
                        </div>
                      </div>
                    </div>
                  )}

                  {nfSelectedResult && nfSelectedResult.notes.length > 0 && (
                    <div className="rounded-lg border border-[#F59E0B]/50 bg-[#2B1F0B] p-3.5 text-[12px] text-[#FCD34D]">
                      <div className="font-semibold text-[#E6EDF3]">Evaluation notes</div>
                      <ul className="mt-1 list-disc space-y-1 pl-4">
                        {nfSelectedResult.notes.map((n, idx) => (
                          <li key={idx} className="font-mono text-[11px]">
                            {n}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-[12px] font-medium uppercase tracking-wider text-[#8B949E]">
                      Measured step trace ({nfSelectedResult?.steps.length ?? 0})
                    </h3>
                    <pre className="overflow-x-auto rounded-lg border border-[#30363D] bg-[#0D1117] p-3 font-mono text-[11px] text-[#E6EDF3]">
                      {JSON.stringify(nfSelectedResult?.steps ?? nfSelected.steps, null, 2)}
                    </pre>
                  </div>

                  <div className="rounded-lg border border-[#30363D] bg-[#21262D] p-3.5 text-[12px] text-[#8B949E]">
                    Re-run locally via{" "}
                    <span className="font-mono text-[#2F81F7]">
                      python nightfall_eval.py
                    </span>{" "}
                    (isolated in-process sandbox; zero network or backend API changes).
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
