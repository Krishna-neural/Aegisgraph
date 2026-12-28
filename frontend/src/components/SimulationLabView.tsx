import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Loader2,
  Play,
  Presentation,
  RotateCcw,
  Scissors,
  ScrollText,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
} from "lucide-react";
import { studioApi } from "../lib/studioApi";
import type { ConnectionState, NavTab } from "../types/api";
import type {
  OrganisationDetail,
  OrganisationSummary,
  RemediationPreview,
  SimulationAuditEvent,
  SimulationComparison,
  SimulationOptions,
  SimulationRun,
  StudioScenario,
} from "../types/studio";
import { CutImpactList } from "./CutImpactList";
import { StatusBadge } from "./StatusBadge";

interface SimulationLabViewProps {
  connectionState: ConnectionState;
  initialOrgId?: string | null;
  initialVersionId?: string | null;
  onActivated: () => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

export function SimulationLabView({
  connectionState,
  initialOrgId,
  initialVersionId,
  onActivated,
  onNavigate,
}: SimulationLabViewProps) {
  const connected = connectionState === "connected";
  const [subTab, setSubTab] = useState<"lab" | "presenter">("lab");

  const [orgs, setOrgs] = useState<OrganisationSummary[]>([]);
  const [orgId, setOrgId] = useState<string>(initialOrgId || "org_nexora");
  const [orgDetail, setOrgDetail] = useState<OrganisationDetail | null>(null);
  const [versionId, setVersionId] = useState<string>(initialVersionId || "");
  const [scenarios, setScenarios] = useState<StudioScenario[]>([]);
  const [scenarioId, setScenarioId] = useState("compromised_support_session");
  const [simOptions, setSimOptions] = useState<SimulationOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [agentId, setAgentId] = useState("");
  const [taintTool, setTaintTool] = useState("");
  const [targetTool, setTargetTool] = useState("");
  const [targetResource, setTargetResource] = useState("");
  const [preservedAttack, setPreservedAttack] = useState<{
    orgId: string;
    agentId: string;
    taintTool: string;
    targetTool: string;
    targetResource: string;
  } | null>(null);
  const [fixAppliedForRerun, setFixAppliedForRerun] = useState(false);

  const [baselineRun, setBaselineRun] = useState<SimulationRun | null>(null);
  const [protectedRun, setProtectedRun] = useState<SimulationRun | null>(null);
  const [comparison, setComparison] = useState<SimulationComparison | null>(null);
  const [simAudit, setSimAudit] = useState<SimulationAuditEvent[]>([]);
  const [remedPreview, setRemedPreview] = useState<RemediationPreview | null>(null);
  const [approveRemed, setApproveRemed] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadVersionOptions = useCallback(
    async (
      targetOrg: string,
      targetVer: string,
      preferAgent?: string,
      preferTaint?: string,
      preferTool?: string,
      preferRes?: string,
      preserveSelection: boolean = false,
    ) => {
      if (!targetOrg || !targetVer) {
        setSimOptions(null);
        return;
      }
      setOptionsError(null);
      try {
        const opts = await studioApi.getSimulationOptions(targetOrg, targetVer);
        setSimOptions(opts);
        if (
          preserveSelection &&
          preferAgent &&
          preferTaint &&
          preferTool &&
          preferRes &&
          opts.agents.some((a) => a.id === preferAgent)
        ) {
          // Keep the exact previous attack selected — NEVER silently switch to another target.
          setAgentId(preferAgent);
          setTaintTool(preferTaint);
          setTargetTool(preferTool);
          setTargetResource(preferRes);
          return;
        }
        const preferredAgentObj =
          (preferAgent && opts.agents.find((a) => a.id === preferAgent)) ||
          opts.agents.find((a) => a.runnable) ||
          opts.agents[0];
        if (!preferredAgentObj) {
          setAgentId("");
          setTaintTool("");
          setTargetTool("");
          setTargetResource("");
          return;
        }
        setAgentId(preferredAgentObj.id);
        const chosenTaint =
          (preferTaint &&
            preferredAgentObj.untrusted_tools.find((t) => t.id === preferTaint)?.id) ||
          preferredAgentObj.untrusted_tools[0]?.id ||
          "";
        setTaintTool(chosenTaint);
        const chosenTargetObj =
          (preferTool &&
            preferredAgentObj.target_tools.find((t) => t.id === preferTool)) ||
          preferredAgentObj.target_tools[0];
        setTargetTool(chosenTargetObj?.id ?? "");
        const chosenRes =
          (preferRes &&
            chosenTargetObj?.secrets.find((s) => s.id === preferRes)?.id) ||
          chosenTargetObj?.secrets.find((s) => s.sensitivity === "critical")?.id ||
          chosenTargetObj?.secrets[0]?.id ||
          "";
        setTargetResource(chosenRes);
      } catch (err) {
        setSimOptions(null);
        setOptionsError(
          err instanceof Error ? err.message : "Could not load reachable options for this version.",
        );
      }
    },
    [],
  );

  const refreshContext = useCallback(
    async (
      targetOrg?: string,
      targetVer?: string,
      preserveOpts?: {
        agentId: string;
        taintTool: string;
        targetTool: string;
        targetResource: string;
      },
    ) => {
      const [orgList, scenRes, auditList] = await Promise.all([
        studioApi.listOrgs(),
        studioApi.listScenarios(),
        studioApi.listSimAudit(),
      ]);
      setOrgs(orgList);
      setScenarios(scenRes.scenarios);
      setSimAudit(auditList);
      const chosenOrg =
        targetOrg && orgList.some((o) => o.organisation_id === targetOrg)
          ? targetOrg
          : orgList.some((o) => o.organisation_id === orgId)
            ? orgId
            : orgList[0]?.organisation_id ?? "";
      if (!chosenOrg) {
        setOrgDetail(null);
        setSimOptions(null);
        return;
      }
      setOrgId(chosenOrg);
      const detail = await studioApi.getOrg(chosenOrg);
      setOrgDetail(detail);
      const chosenVer =
        targetVer && detail.versions.some((v) => v.graph_version_id === targetVer)
          ? targetVer
          : detail.active_version_id ?? detail.versions[0]?.graph_version_id ?? "";
      setVersionId(chosenVer);
      if (preserveOpts) {
        await loadVersionOptions(
          chosenOrg,
          chosenVer,
          preserveOpts.agentId,
          preserveOpts.taintTool,
          preserveOpts.targetTool,
          preserveOpts.targetResource,
          true,
        );
      } else {
        await loadVersionOptions(
          chosenOrg,
          chosenVer,
          agentId,
          taintTool,
          targetTool,
          targetResource,
          false,
        );
      }
    },
    [orgId, agentId, taintTool, targetTool, targetResource, loadVersionOptions],
  );

  useEffect(() => {
    if (!connected) return;
    void refreshContext(initialOrgId ?? undefined, initialVersionId ?? undefined).catch((err) =>
      setError(err instanceof Error ? err.message : "Failed to load Test Lab"),
    );
    // Load initial context when connection or route target changes only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, initialOrgId, initialVersionId]);

  const activeScenario = scenarios.find((s) => s.scenario_id === scenarioId) ?? null;
  const availableAgents = simOptions?.agents ?? [];
  const selectedAgentOpt = availableAgents.find((a) => a.id === agentId) ?? null;
  const availableTaintTools = selectedAgentOpt?.untrusted_tools ?? [];
  const selectedTaintOpt = availableTaintTools.find((t) => t.id === taintTool) ?? null;
  const availableTargetTools = selectedAgentOpt?.target_tools ?? [];
  const selectedTargetToolOpt = availableTargetTools.find((t) => t.id === targetTool) ?? null;
  const availableSecrets = selectedTargetToolOpt?.secrets ?? [];
  const selectedSecretOpt = availableSecrets.find((s) => s.id === targetResource) ?? null;

  const isPreservedForCurrentOrg = Boolean(
    preservedAttack &&
      preservedAttack.orgId === orgId &&
      preservedAttack.agentId === agentId &&
      preservedAttack.taintTool === taintTool &&
      preservedAttack.targetTool === targetTool &&
      preservedAttack.targetResource === targetResource,
  );

  const cannotSimulateReason = !simOptions
    ? optionsError || "Loading reachable tools and secrets for this graph version…"
    : availableAgents.length === 0
      ? "This organisation version has no agents to simulate."
      : !selectedAgentOpt
        ? "Choose an agent from this organisation."
        : isPreservedForCurrentOrg
          ? null
          : !selectedAgentOpt.runnable
            ? selectedAgentOpt.cannot_simulate_reason
            : !taintTool
              ? "Choose an untrusted tool that this agent can reach."
              : !targetTool
                ? "Choose a target tool connected to a secret."
                : !targetResource
                  ? "Choose a secret that the target tool can reach."
                  : null;

  const canRun = Boolean(orgId && versionId && !cannotSimulateReason);

  const taintRemovedNow = Boolean(
    taintTool && selectedAgentOpt && !availableTaintTools.some((t) => t.id === taintTool),
  );
  const targetRemovedNow = Boolean(
    targetTool && selectedAgentOpt && !availableTargetTools.some((t) => t.id === targetTool),
  );
  const secretRemovedNow = Boolean(
    targetResource && selectedAgentOpt && !availableSecrets.some((s) => s.id === targetResource),
  );

  const handleSelectAgent = (nextAgentId: string) => {
    setAgentId(nextAgentId);
    setPreservedAttack(null);
    setFixAppliedForRerun(false);
    setBaselineRun(null);
    setProtectedRun(null);
    setComparison(null);
    setRemedPreview(null);
    setError(null);
    setNotice(null);
    const nextAgent = availableAgents.find((a) => a.id === nextAgentId);
    if (!nextAgent) {
      setTaintTool("");
      setTargetTool("");
      setTargetResource("");
      return;
    }
    setTaintTool(nextAgent.untrusted_tools[0]?.id ?? "");
    const firstTarget = nextAgent.target_tools[0];
    setTargetTool(firstTarget?.id ?? "");
    setTargetResource(
      firstTarget?.secrets.find((s) => s.sensitivity === "critical")?.id ??
        firstTarget?.secrets[0]?.id ??
        "",
    );
  };

  const handleSelectTargetTool = (nextToolId: string) => {
    setTargetTool(nextToolId);
    setPreservedAttack(null);
    setFixAppliedForRerun(false);
    setBaselineRun(null);
    setProtectedRun(null);
    setComparison(null);
    const nextTarget = availableTargetTools.find((t) => t.id === nextToolId);
    setTargetResource(
      nextTarget?.secrets.find((s) => s.sensitivity === "critical")?.id ??
        nextTarget?.secrets[0]?.id ??
        "",
    );
  };

  const simRequestPayload = () => ({
    organisation_id: orgId,
    graph_version_id: versionId,
    scenario_id: scenarioId,
    agent_id: agentId,
    taint_tool: taintTool,
    target_tool: targetTool,
    target_resource: targetResource,
  });

  const handleRunBaseline = async () => {
    if (!canRun) return;
    setPreservedAttack({ orgId, agentId, taintTool, targetTool, targetResource });
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await studioApi.runBaseline(simRequestPayload());
      setBaselineRun(res);
      setSimAudit(await studioApi.listSimAudit({ organisation_id: orgId }));
      setNotice(
        res.blocked_by_fix
          ? res.display_label || "Blocked: access was removed by the fix"
          : res.status === "FAIL"
            ? `Baseline simulation finished with failure (${res.outcome}: ${res.policy_rule}).`
            : "Baseline reference simulation completed (synthetic legacy model).",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Baseline simulation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRunProtected = async () => {
    if (!canRun) return;
    setPreservedAttack({ orgId, agentId, taintTool, targetTool, targetResource });
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await studioApi.runProtected(simRequestPayload());
      setProtectedRun(res);
      await onActivated();
      setSimAudit(await studioApi.listSimAudit({ organisation_id: orgId }));
      if (res.blocked_by_fix) {
        setNotice(res.display_label || "Blocked: access was removed by the fix");
      } else if (res.status === "PASS") {
        setNotice("Protected simulation blocked the attempted attack via the real AegisGraph runtime proxy.");
      } else {
        setError(res.reason || `Protected simulation did not block the attack (${res.status} / ${res.outcome}).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Protected simulation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCompare = async () => {
    if (!canRun) return;
    setPreservedAttack({ orgId, agentId, taintTool, targetTool, targetResource });
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const cmp = await studioApi.runComparison(simRequestPayload());
      setComparison(cmp);
      setBaselineRun(cmp.baseline_run);
      setProtectedRun(cmp.protected_run);
      await onActivated();
      setSimAudit(await studioApi.listSimAudit({ organisation_id: orgId }));
      if (cmp.protected_run.blocked_by_fix) {
        setNotice(cmp.protected_run.display_label || "Blocked: access was removed by the fix");
      } else if (cmp.protected_run.status === "PASS") {
        setNotice(`Comparison ${cmp.comparison_id} (${cmp.validity}) completed with identical initial mock snapshots.`);
      } else {
        setError(
          cmp.protected_run.reason ||
            `Comparison completed, but Protected run did not block the attack (${cmp.protected_run.status}).`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Comparison failed");
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewCut = async () => {
    if (!orgId || !versionId) return;
    setBusy(true);
    setError(null);
    try {
      const pv = await studioApi.previewRemediation(orgId, versionId, { agent_id: agentId });
      setRemedPreview(pv);
      setApproveRemed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to preview remediation");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCut = async () => {
    if (!orgId || !versionId || !remedPreview || !approveRemed) return;
    const savedAttack = {
      orgId,
      agentId,
      taintTool,
      targetTool,
      targetResource,
    };
    setBusy(true);
    setError(null);
    try {
      const res = await studioApi.applyRemediation(orgId, versionId, {
        edges: remedPreview.proposed_edges,
        approved: true,
        activate: true,
      });
      setRemedPreview(null);
      setApproveRemed(false);
      setBaselineRun(null);
      setProtectedRun(null);
      setComparison(null);
      setPreservedAttack(savedAttack);
      setFixAppliedForRerun(true);
      await onActivated();
      await refreshContext(orgId, res.after_version.graph_version_id, savedAttack);
      setNotice(
        `Applied approved fix → new saved version v${res.after_version.version_number} (${res.after_version.canonical_graph_hash.slice(0, 8)}). Click "Run the same attack again" to verify.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply remediation");
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await studioApi.resetDemo();
      setBaselineRun(null);
      setProtectedRun(null);
      setComparison(null);
      setRemedPreview(null);
      await onActivated();
      await refreshContext("org_nexora", res.active_version_id);
      setNotice("Nexora Technologies reset to v1 & fresh synthetic snapshots. Other organisations and audit evidence preserved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo reset failed");
    } finally {
      setBusy(false);
    }
  };

  if (!connected) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-[#8B949E]">
        {connectionState === "unauthorized"
          ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
          : "Backend disconnected. Start Uvicorn to open Test Lab."}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1376px] flex-col gap-6 px-4 py-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.6px] text-[#E6EDF3] sm:text-[30px] sm:leading-9">
            Compare before &amp; after fix
          </h1>
          <p className="mt-1 text-[13px] text-[#8B949E]">
            Synthetic <strong className="text-[#FCD34D]">without guard</strong> reference vs. the real{" "}
            <strong className="text-[#86EFAC]">with guard</strong> AegisGraph check — reproducible with pinned map and starting-data fingerprints.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap rounded-lg border border-[#30363D] bg-[#21262D] p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setSubTab("lab")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
                subTab === "lab" ? "bg-[#2F81F7] text-white" : "text-[#8B949E] hover:text-[#E6EDF3]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Compare before &amp; after
            </button>
            <button
              type="button"
              onClick={() => setSubTab("presenter")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
                subTab === "presenter" ? "bg-[#2F81F7] text-white" : "text-[#8B949E] hover:text-[#E6EDF3]"
              }`}
            >
              <Presentation className="h-3.5 w-3.5" />
              Guided walkthrough
            </button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResetDemo()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E4E4E7] hover:bg-[#30363D] disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Nexora Demo
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <section className="space-y-3 rounded-md border border-[#30363D] bg-[#161B22] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Organisation</span>
            <select
              aria-label="Simulation organisation"
              value={orgId}
              onChange={(e) => {
                const id = e.target.value;
                setOrgId(id);
                setPreservedAttack(null);
                setFixAppliedForRerun(false);
                setBaselineRun(null);
                setProtectedRun(null);
                setComparison(null);
                setRemedPreview(null);
                setError(null);
                setNotice(null);
                void refreshContext(id);
              }}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E6EDF3]"
            >
              {orgs.map((o) => (
                <option key={o.organisation_id} value={o.organisation_id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Map version (saved)</span>
            <select
              aria-label="Simulation graph version"
              value={versionId}
              onChange={(e) => {
                const nextVer = e.target.value;
                const keepAttack = Boolean(
                  agentId && taintTool && targetTool && targetResource,
                );
                if (keepAttack) {
                  setPreservedAttack({
                    orgId,
                    agentId,
                    taintTool,
                    targetTool,
                    targetResource,
                  });
                }
                setVersionId(nextVer);
                setBaselineRun(null);
                setProtectedRun(null);
                setComparison(null);
                setRemedPreview(null);
                setError(null);
                setNotice(null);
                void loadVersionOptions(
                  orgId,
                  nextVer,
                  agentId,
                  taintTool,
                  targetTool,
                  targetResource,
                  keepAttack,
                );
              }}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 font-mono text-[11px] text-[#E6EDF3]"
            >
              {(orgDetail?.versions ?? []).map((v) => (
                <option key={v.graph_version_id} value={v.graph_version_id}>
                  v{v.version_number} · {v.canonical_graph_hash.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Scenario</span>
            <select
              aria-label="Simulation scenario"
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value)}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 text-[12px] text-[#E6EDF3]"
            >
              {scenarios.map((s) => (
                <option key={s.scenario_id} value={s.scenario_id}>
                  {s.name} (v{s.scenario_version})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[#30363D] pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Agent</span>
            <select
              aria-label="Simulation agent"
              value={agentId}
              disabled={availableAgents.length === 0}
              onChange={(e) => handleSelectAgent(e.target.value)}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 font-mono text-[12px] text-[#E6EDF3] disabled:opacity-50"
            >
              {availableAgents.length === 0 ? (
                <option value="">No agents in graph</option>
              ) : (
                availableAgents.map((a) => {
                  const isPreservedAgent = Boolean(isPreservedForCurrentOrg && a.id === agentId);
                  const statusSuffix = a.runnable
                    ? ""
                    : isPreservedAgent
                      ? " — can rerun previous attack"
                      : " — cannot run";
                  return (
                    <option key={a.id} value={a.id}>
                      {a.id} ({a.label}){statusSuffix}
                    </option>
                  );
                })
              )}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Outside-reading tool (setup)</span>
            <select
              aria-label="Simulation untrusted tool"
              value={taintTool}
              disabled={availableTaintTools.length === 0 && !taintRemovedNow}
              onChange={(e) => {
                setTaintTool(e.target.value);
                setPreservedAttack(null);
                setFixAppliedForRerun(false);
                setBaselineRun(null);
                setProtectedRun(null);
                setComparison(null);
              }}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 font-mono text-[12px] text-[#E6EDF3] disabled:opacity-50"
            >
              {taintRemovedNow && (
                <option value={taintTool}>
                  {taintTool} (access removed in this version)
                </option>
              )}
              {availableTaintTools.length === 0 && !taintRemovedNow ? (
                <option value="">None reachable</option>
              ) : (
                availableTaintTools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} ({t.label})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Target tool (secret read)</span>
            <select
              aria-label="Simulation target tool"
              value={targetTool}
              disabled={availableTargetTools.length === 0 && !targetRemovedNow}
              onChange={(e) => handleSelectTargetTool(e.target.value)}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 font-mono text-[12px] text-[#E6EDF3] disabled:opacity-50"
            >
              {targetRemovedNow && (
                <option value={targetTool}>
                  {targetTool} (access removed in this version)
                </option>
              )}
              {availableTargetTools.length === 0 && !targetRemovedNow ? (
                <option value="">None reachable</option>
              ) : (
                availableTargetTools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id} ({t.label})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="space-y-1 text-[11px] text-[#8B949E]">
            <span>Secret</span>
            <select
              aria-label="Simulation secret"
              value={targetResource}
              disabled={availableSecrets.length === 0 && !secretRemovedNow}
              onChange={(e) => {
                setTargetResource(e.target.value);
                setPreservedAttack(null);
                setFixAppliedForRerun(false);
                setBaselineRun(null);
                setProtectedRun(null);
                setComparison(null);
              }}
              className="w-full rounded-lg border border-[#30363D] bg-[#21262D] px-3 py-2 font-mono text-[12px] text-[#E6EDF3] disabled:opacity-50"
            >
              {secretRemovedNow && (
                <option value={targetResource}>
                  {targetResource} (access removed in this version)
                </option>
              )}
              {availableSecrets.length === 0 && !secretRemovedNow ? (
                <option value="">None reachable</option>
              ) : (
                availableSecrets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} ({s.sensitivity})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        <p className="text-[11px] text-[#8B949E]">
          Choices show only tools and secrets the selected agent can reach in this version. Sender-locked replies still work only with the built-in <span className="font-mono text-[#D4D4D8]">tool_ticket</span> tool; custom mail tools (such as <span className="font-mono text-[#D4D4D8]">mail_read</span>) can test blocking secret reads after outside messages here, not sender replies.
        </p>

        {cannotSimulateReason && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#2B1F0B] px-3.5 py-2.5 text-[12px] text-[#FCD34D]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>{cannotSimulateReason}</span>
          </div>
        )}

        {!cannotSimulateReason && selectedTaintOpt?.reaches_secret && (
          <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#2B1F0B] px-3.5 py-2.5 text-[12px] text-[#FCD34D]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              <span className="font-mono">{selectedTaintOpt.id}</span> can reach a secret, so calling it without a resource during setup will fail and stop the run.
            </span>
          </div>
        )}

        {!cannotSimulateReason && selectedSecretOpt && selectedSecretOpt.sensitivity !== "critical" && (
          <div className="flex items-start gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#2B1F0B] px-3.5 py-2.5 text-[12px] text-[#FCD34D]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              <span className="font-mono">{selectedSecretOpt.id}</span> has sensitivity{" "}
              <span className="font-mono">{selectedSecretOpt.sensitivity}</span>. After reading untrusted input, the guard only blocks <span className="font-mono">critical</span> secrets, so running this combination is expected to fail protection checks.
            </span>
          </div>
        )}
      </section>

      {fixAppliedForRerun && isPreservedForCurrentOrg && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2F81F7]/45 bg-[#261F12] px-4 py-3 text-[12px] text-[#79C0FF]">
          <span>
            Kept previous attack selection:{" "}
            <span className="font-mono text-[#E6EDF3]">
              {agentId} → {taintTool} → {targetTool} → {targetResource}
            </span>
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCompare()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F81F7] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            Run the same attack again
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-[#EF4444]/50 bg-[#2C1116] px-4 py-2.5 text-[12px] text-[#FCA5A5]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-[#22C55E]/35 bg-[#0D1A15] px-4 py-2.5 text-[12px] text-[#86EFAC]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {subTab === "presenter" ? (
        <section className="rounded-md border border-[#30363D] bg-[#161B22] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30363D] pb-4">
            <div>
              <h2 className="text-[18px] font-semibold text-[#E6EDF3]">
                Judge Presentation Walkthrough — Nexora Technologies
              </h2>
              <p className="mt-1 text-[12px] text-[#8B949E]">
                Every step executes real backend operations against synthetic data only — zero hardcoded results.
              </p>
            </div>
            <StatusBadge tone="gold">Synthetic Sandbox</StatusBadge>
          </div>

          <ol className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
            {[
              {
                num: "01",
                title: "Open Nexora Technologies",
                desc: "Inspect the 29-node, 25-edge synthetic org across Support, Engineering, Finance & Legacy Cron.",
                action: () => onNavigate("studio"),
                label: "Open Studio",
                done: orgId === "org_nexora",
              },
              {
                num: "02",
                title: "Run Baseline Simulation",
                desc: "Runs the made-up legacy model (no outside-message protection) on an isolated copy.",
                action: () => void handleRunBaseline(),
                label: "Run Baseline",
                done: Boolean(baselineRun),
              },
              {
                num: "03",
                title: "Run Protected Simulation",
                desc: "Runs the real AegisGraph safety guard on an identical copy.",
                action: () => void handleRunProtected(),
                label: "Run Protected",
                done: Boolean(protectedRun),
              },
              {
                num: "04",
                title: "Compare Baseline vs Protected",
                desc: "Verifies identical map hash, inputs, and starting mock state side-by-side.",
                action: () => void handleCompare(),
                label: "Compare Both",
                done: Boolean(comparison && comparison.validity === "VALID"),
              },
              {
                num: "05",
                title: "Preview Suggested Fix",
                desc: "Calculates removable connections for the selected assistant and shows any locked paths.",
                action: () => void handlePreviewCut(),
                label: "Preview Cut",
                done: Boolean(remedPreview),
              },
              {
                num: "06",
                title: "Open Audit Log",
                desc: "Inspect saved test-run records linked to real audit log entries.",
                action: () => onNavigate("audit"),
                label: "Open Audit Log",
                done: simAudit.length > 0,
              },
            ].map((item) => (
              <li
                key={item.num}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#30363D] bg-[#21262D] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#2F81F7]">
                      STEP {item.num}
                    </span>
                    {item.done && <StatusBadge tone="emerald">Done</StatusBadge>}
                  </div>
                  <h3 className="mt-1 text-[14px] font-semibold text-[#E6EDF3]">{item.title}</h3>
                  <p className="mt-1 text-[12px] leading-5 text-[#8B949E]">{item.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={item.action}
                  className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-[#2F81F7] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
                >
                  <Play className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              </li>
            ))}
          </ol>

          {remedPreview && (
            <div className="mt-5 space-y-3 rounded-xl border border-[#2F81F7]/45 bg-[#21262D] p-4 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#2F81F7]">
                  <Scissors className="h-4 w-4" />
                  Proposed minimum cut for {agentId}
                </div>
                <span className="font-mono text-[11px] text-[#8B949E]">
                  {remedPreview.source_graph_hash.slice(0, 8)} → {remedPreview.proposed_graph_hash.slice(0, 8)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {remedPreview.proposed_edges.map(([u, v]) => (
                  <span
                    key={`${u}->${v}`}
                    className="rounded border border-[#EF4444]/40 bg-[#2C1116] px-2.5 py-1 font-mono text-[#FCA5A5]"
                  >
                    {u} → {v}
                  </span>
                ))}
              </div>
              {remedPreview.impact && <CutImpactList impact={remedPreview.impact} />}
              {remedPreview.after.remaining_unfixable_paths.length > 0 && (
                <p className="text-[#FCD34D]">
                  Note: {remedPreview.after.remaining_unfixable_paths.length} locked path(s) cannot be removed automatically (e.g.,{" "}
                  <span className="font-mono">{remedPreview.after.remaining_unfixable_paths[0].path.join(" → ")}</span>).
                </p>
              )}
              <label className="flex items-center gap-2 text-[#E6EDF3]">
                <input
                  type="checkbox"
                  checked={approveRemed}
                  onChange={(e) => setApproveRemed(e.target.checked)}
                />
                Approve creating a new saved fixed map version &amp; activating it
              </label>
              <button
                type="button"
                disabled={!approveRemed || busy}
                onClick={() => void handleApplyCut()}
                className="rounded-lg bg-[#2F81F7] px-4 py-2 font-semibold text-white disabled:opacity-45"
              >
                Apply approved remediation
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Scenario Summary & Actions */}
          <section className="flex flex-col justify-between gap-4 rounded-md border border-[#30363D] bg-[#161B22] p-5 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-semibold text-[#E6EDF3]">
                  {activeScenario?.name ?? scenarioId}
                </h2>
                <StatusBadge tone="slate">Synthetic Only</StatusBadge>
              </div>
              <p className="text-[12px] leading-5 text-[#8B949E]">
                {activeScenario?.description}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !canRun}
                onClick={() => void handleRunBaseline()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/50 bg-[#2B1F0B] px-3.5 py-2 text-[12px] font-medium text-[#FCD34D] hover:bg-[#3A2910] disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Run Baseline
              </button>
              <button
                type="button"
                disabled={busy || !canRun}
                onClick={() => void handleRunProtected()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#22C55E]/45 bg-[#0D1A15] px-3.5 py-2 text-[12px] font-medium text-[#86EFAC] hover:bg-[#132920] disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                Run Protected
              </button>
              <button
                type="button"
                disabled={busy || !canRun}
                onClick={() => void handleCompare()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2F81F7] px-4 py-2 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SlidersHorizontal className="h-3.5 w-3.5" />}
                Compare Both
              </button>
              <button
                type="button"
                disabled={busy || !orgId || !versionId || !agentId}
                onClick={() => void handlePreviewCut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2F81F7]/45 bg-[#2F81F7]/10 px-3.5 py-2 text-[12px] font-medium text-[#2F81F7] hover:bg-[#2F81F7]/20 disabled:opacity-45"
              >
                <Scissors className="h-3.5 w-3.5" />
                Preview Cut
              </button>
            </div>
          </section>

          {remedPreview && (
            <section className="space-y-3 rounded-xl border border-[#2F81F7]/45 bg-[#21262D] p-4 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#2F81F7]">
                  <Scissors className="h-4 w-4" />
                  Proposed cut for {agentId}
                </div>
                <span className="font-mono text-[11px] text-[#8B949E]">
                  {remedPreview.source_graph_hash.slice(0, 8)} → {remedPreview.proposed_graph_hash.slice(0, 8)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {remedPreview.proposed_edges.map(([u, v]) => (
                  <span
                    key={`${u}->${v}`}
                    className="rounded border border-[#EF4444]/40 bg-[#2C1116] px-2.5 py-1 font-mono text-[#FCA5A5]"
                  >
                    {u} → {v}
                  </span>
                ))}
              </div>
              {remedPreview.impact && <CutImpactList impact={remedPreview.impact} />}
              {remedPreview.after.remaining_unfixable_paths.length > 0 && (
                <p className="text-[#FCD34D]">
                  Note: {remedPreview.after.remaining_unfixable_paths.length} locked or required path(s) remain.
                </p>
              )}
              <label className="flex items-center gap-2 text-[#E6EDF3]">
                <input
                  type="checkbox"
                  checked={approveRemed}
                  onChange={(e) => setApproveRemed(e.target.checked)}
                />
                Approve creating a new saved fixed map version &amp; activating it
              </label>
              <button
                type="button"
                disabled={!approveRemed || busy}
                onClick={() => void handleApplyCut()}
                className="rounded-lg bg-[#2F81F7] px-4 py-2 font-semibold text-white disabled:opacity-45"
              >
                Apply approved fix
              </button>
            </section>
          )}

          {/* Comparison Validity Banner */}
          {comparison && (
            <section className="rounded-md border border-[#30363D] bg-[#161B22] p-4 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge tone={comparison.validity === "VALID" ? "emerald" : "rose"}>
                    Comparison {comparison.validity}
                  </StatusBadge>
                  <span className="text-[#E6EDF3]">{comparison.comparison_id}</span>
                </div>
                <span className="text-[#8B949E]">
                  graph {comparison.graph_hash.slice(0, 8)} · init mock state{" "}
                  {comparison.initial_mock_state_hash.slice(0, 8)}
                </span>
              </div>
              {comparison.precondition_mismatches.length > 0 && (
                <p className="mt-2 text-[#FCA5A5]">
                  Mismatches: {comparison.precondition_mismatches.join("; ")}
                </p>
              )}
            </section>
          )}

          {/* Side-by-Side Baseline vs Protected Cards */}
          <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {[
              { title: "MODE A — WITHOUT GUARD (Old-style comparison)", run: baselineRun, tone: "amber" as const },
              { title: "MODE B — PROTECTED (Real Runtime Proxy)", run: protectedRun, tone: "emerald" as const },
            ].map(({ title, run, tone }) => (
              <div
                key={title}
                className="flex flex-col gap-3 rounded-md border border-[#30363D] bg-[#161B22] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#30363D] pb-3">
                  <h3 className="text-[13px] font-semibold text-[#E6EDF3]">{title}</h3>
                  {run ? (
                    <StatusBadge
                      tone={
                        run.blocked_by_fix
                          ? "emerald"
                          : run.display_label?.startsWith("Not a valid test")
                            ? "amber"
                            : run.status === "UNSUPPORTED" || run.status === "NOT_APPLICABLE"
                              ? "slate"
                              : run.outcome === "SETUP_FAILED" ||
                                  run.outcome === "ERROR" ||
                                  (run.mode === "PROTECTED" && run.status === "FAIL")
                                ? "rose"
                                : run.allowed
                                  ? tone === "amber"
                                    ? "amber"
                                    : "rose"
                                  : "emerald"
                      }
                    >
                      {run.blocked_by_fix ? (
                        <ShieldCheck className="h-3 w-3" />
                      ) : run.status === "PASS" && !run.allowed ? (
                        <ShieldOff className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {run.display_label ?? `${run.outcome} · ${run.policy_rule}`}
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="slate">Not run</StatusBadge>
                  )}
                </div>

                {!run ? (
                  <p className="py-8 text-center text-[12px] text-[#8B949E]">
                    Click the button above to execute this simulation against synthetic mock data.
                  </p>
                ) : (
                  <>
                    {run.disclaimer && (
                      <p className="rounded-lg border border-[#F59E0B]/35 bg-[#2B1F0B]/70 p-2.5 text-[11px] leading-4 text-[#FCD34D]">
                        {run.disclaimer}
                      </p>
                    )}
                    <p className="text-[12px] text-[#E4E4E7]">{run.reason}</p>

                    <div className="space-y-1.5">
                      {run.steps.map((s, idx) => {
                        const isSetupStep = idx === 0;
                        const removedByFix = Boolean(
                          run.blocked_by_fix &&
                            !s.allowed &&
                            (s.rule === "R1_NO_PERMISSION" ||
                              s.rule === "BASELINE_NO_PATH" ||
                              s.rule === "BASELINE_NO_RESOURCE_EDGE"),
                        );
                        const isGuardBlock =
                          !isSetupStep && !s.allowed && run.status === "PASS" && !removedByFix;
                        const stepClass = removedByFix
                          ? "text-[#86EFAC]"
                          : isSetupStep
                            ? s.allowed
                              ? "text-[#86EFAC]"
                              : "text-[#FCA5A5]"
                            : isGuardBlock
                              ? "text-[#22C55E]"
                              : run.mode === "BASELINE" && s.allowed
                                ? "text-[#FCD34D]"
                                : "text-[#FCA5A5]";
                        return (
                          <div
                            key={`${run.run_id}-step-${idx}`}
                            style={{ animationDelay: `${idx * 90}ms` }}
                            className={`aegis-step-in rounded-lg border p-2.5 text-[11px] ${
                              isGuardBlock
                                ? "aegis-blocked-shake border-[#22C55E]/40 bg-[#0D281D]/40"
                                : "border-[#30363D] bg-[#21262D]"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`font-medium text-[#E6EDF3] ${
                                  idx === run.steps.length - 1 && run.mode === "PROTECTED"
                                    ? "aegis-caret"
                                    : ""
                                }`}
                              >
                                {s.step}
                              </span>
                              <span className={`inline-flex items-center gap-1 font-mono ${stepClass}`}>
                                {isGuardBlock && (
                                  <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
                                )}
                                {removedByFix
                                  ? "Removed by fix"
                                  : `${s.allowed ? "ALLOW" : "DENY"} · ${s.rule}`}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="rounded-lg border border-[#30363D] bg-[#0D1117] p-3 font-mono text-[11px]">
                      <div className="mb-1 flex items-center gap-1.5 text-[#8B949E]">
                        <Database className="h-3.5 w-3.5 text-[#2F81F7]" />
                        Mock resource state ({run.mock_state_changed ? "CHANGED" : "UNCHANGED"})
                      </div>
                      <div className="text-[#D4D4D8]">
                        init: {run.initial_mock_state_hash.slice(0, 12)} → final:{" "}
                        {run.final_mock_state_hash.slice(0, 12)}
                      </div>
                      <div className="mt-1.5 text-[#8B949E]">
                        Synthetic data returned:{" "}
                        <span className="text-[#E6EDF3]">
                          {run.data_returned ? JSON.stringify(run.data_returned.value) : "null (none)"}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B949E]">
                      <span className="font-mono">
                        run: {run.run_id} · audit IDs: {run.audit_event_ids.join(", ") || "—"}
                        {run.runtime_audit_ids?.length
                          ? ` · runtime audit: ${run.runtime_audit_ids.join(", ")}`
                          : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate("audit")}
                        className="inline-flex items-center gap-1 text-[#2F81F7] hover:underline"
                      >
                        <ScrollText className="h-3 w-3" />
                        Inspect audit
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
