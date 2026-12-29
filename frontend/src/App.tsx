import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, KeyRound, RefreshCw, X } from "lucide-react";
import { AuditPanel } from "./components/AuditPanel";
import {
  BlastGraph,
  type BackendGraphAnalysis,
  type FixViewMode,
  type SelectedEdgeInfo,
} from "./components/BlastGraph";
import { DemoLabView } from "./components/DemoLabView";
import { DrillPanel } from "./components/DrillPanel";
import { GuardRulesView } from "./components/GuardRulesView";
import { ImportJsonModal } from "./components/ImportJsonModal";
import { LayoutShell } from "./components/LayoutShell";
import { OrganisationStudioView } from "./components/OrganisationStudioView";
import { OverviewView } from "./components/OverviewView";
import { RevocationAnalysisView } from "./components/RevocationAnalysisView";
import { RevokePanel } from "./components/RevokePanel";
import { SecurityReportsView } from "./components/SecurityReportsView";
import { SettingsView } from "./components/SettingsView";
import { SimulationLabView } from "./components/SimulationLabView";
import { API_BASE, ApiError, api, captureAdminTokenFromHash, setAdminToken } from "./lib/api";

const API_HOST = API_BASE.replace(/^https?:\/\//, "");
const NO_ACCESS_CODE_MSG =
  "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py.";
import type {
  AuditEntry,
  ConnectionState,
  DemoRunResponse,
  DemoScenario,
  GraphNode,
  GraphResponse,
  GraphSourceResponse,
  NavTab,
  NodeReachResponse,
  OverviewResponse,
  ReplyMessage,
  ReversePathsResponse,
  SimulateResponse,
  WebhookMessage,
} from "./types/api";

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 401) {
    return NO_ACCESS_CODE_MSG;
  }
  if (err instanceof ApiError) return `HTTP ${err.status}: ${err.detail}`;
  if (err instanceof Error) return err.message;
  return "Request failed";
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  // Never show "Connected" before a real request succeeds.
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [graphSource, setGraphSource] = useState<GraphSourceResponse | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [guardOn, setGuardOn] = useState<boolean | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [webhookInbox, setWebhookInbox] = useState<WebhookMessage[]>([]);
  const [replies, setReplies] = useState<ReplyMessage[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<SelectedEdgeInfo | null>(null);
  const [compromisedNodeId, setCompromisedNodeId] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<SimulateResponse | null>(null);
  const [reversePaths, setReversePaths] = useState<ReversePathsResponse | null>(null);
  const [reversePathsLoading, setReversePathsLoading] = useState(false);
  const [reversePathsError, setReversePathsError] = useState<string | null>(null);
  const [agentDownstream, setAgentDownstream] = useState<SimulateResponse | null>(null);
  const [nodeReach, setNodeReach] = useState<NodeReachResponse | null>(null);
  const [nodeReachLoading, setNodeReachLoading] = useState(false);
  const [nodeReachError, setNodeReachError] = useState<string | null>(null);
  const [graphGen, setGraphGen] = useState(0);
  const [blastViewMode, setBlastViewMode] = useState<FixViewMode>("before");
  const [importJsonOpen, setImportJsonOpen] = useState(false);

  const [lastDemoRun, setLastDemoRun] = useState<DemoRunResponse | null>(null);
  const [lastAttackOff, setLastAttackOff] = useState<DemoRunResponse | null>(null);
  const [lastAttackOn, setLastAttackOn] = useState<DemoRunResponse | null>(null);
  const [runningScenario, setRunningScenario] = useState<DemoScenario | null>(null);
  const [comparingGuard, setComparingGuard] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [selectedAuditEntry, setSelectedAuditEntry] = useState<AuditEntry | null>(null);
  const [simTargetOrgId, setSimTargetOrgId] = useState<string | null>(null);
  const [simTargetVersionId, setSimTargetVersionId] = useState<string | null>(null);
  const [studioOrgId, setStudioOrgId] = useState<string>("org_nexora");
  const [studioVersionId, setStudioVersionId] = useState<string>("");
  const [simDrillsOnly, setSimDrillsOnly] = useState<boolean>(false);
  const [tokenInput, setTokenInput] = useState<string>("");
  const [probeMessage, setProbeMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadSeqRef = useRef(0);
  const simSeqRef = useRef(0);
  const graphGenRef = useRef(0);
  const reachTokenRef = useRef("");
  const reachAbortRef = useRef<AbortController | null>(null);

  const bumpGraphGen = useCallback(() => {
    graphGenRef.current += 1;
    setGraphGen(graphGenRef.current);
  }, []);

  const abortReach = useCallback(() => {
    reachAbortRef.current?.abort();
    reachAbortRef.current = null;
    reachTokenRef.current = "";
  }, []);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    abortReach();
    setBusy(true);
    try {
      const [
        nextGraph,
        nextGraphSource,
        nextOverview,
        nextGuard,
        nextAudit,
        nextInbox,
        nextReplies,
      ] = await Promise.all([
        api.getGraph(),
        api.getGraphSource(),
        api.getOverview(),
        api.getGuard(),
        api.getAudit(),
        api.getWebhookInbox(),
        api.getReplies(),
      ]);
      if (seq !== loadSeqRef.current) return;
      setGraph(nextGraph);
      setGraphSource(nextGraphSource);
      setOverview(nextOverview);
      setGuardOn(nextGuard.guard_on);
      setAudit(nextAudit);
      setWebhookInbox(nextInbox);
      setReplies(nextReplies);
      setConnectionState("connected");
      setConnectionError(null);
      setLastRefresh(new Date().toISOString());
      setSelectedNodeId((prev) =>
        prev && nextGraph.nodes.some((n) => n.id === prev) ? prev : null,
      );
      bumpGraphGen();
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      simSeqRef.current += 1;
      abortReach();
      setGraph(null);
      setGraphSource(null);
      setOverview(null);
      setGuardOn(null);
      setAudit([]);
      setWebhookInbox([]);
      setReplies([]);
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setCompromisedNodeId(null);
      setSimulation(null);
      setReversePaths(null);
      setReversePathsError(null);
      setReversePathsLoading(false);
      setAgentDownstream(null);
      setNodeReach(null);
      setNodeReachError(null);
      setNodeReachLoading(false);
      setLastDemoRun(null);
      setLastAttackOff(null);
      setLastAttackOn(null);
      setSelectedAuditEntry(null);
      setConnectionState(
        err instanceof ApiError && err.status === 401 ? "unauthorized" : "disconnected",
      );
      setConnectionError(errorMessage(err));
    } finally {
      if (seq === loadSeqRef.current) {
        setBusy(false);
      }
    }
  }, [bumpGraphGen, abortReach]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onHashChange = () => {
      if (captureAdminTokenFromHash()) {
        void loadAll();
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [loadAll]);

  const handleClearSelection = useCallback(() => {
    abortReach();
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setNodeReach(null);
    setNodeReachError(null);
    setNodeReachLoading(false);
    setInspectorOpen(false);
  }, [abortReach]);

  const handleSelectEdge = useCallback((edge: SelectedEdgeInfo) => {
    abortReach();
    setSelectedEdge(edge);
    setSelectedNodeId(null);
    setNodeReach(null);
    setNodeReachError(null);
    setNodeReachLoading(false);
    setInspectorOpen(true);
  }, [abortReach]);

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdge(null);
    setInspectorOpen(true);
  }, []);

  const handleSimulate = useCallback(async (nodeId: string) => {
    const seq = ++simSeqRef.current;
    setBusy(true);
    setToastError(null);
    try {
      const sim = await api.simulateCompromise(nodeId);
      if (seq !== simSeqRef.current) return;
      setCompromisedNodeId(nodeId);
      setSimulation(sim);
    } catch (err) {
      if (seq !== simSeqRef.current) return;
      setToastError(errorMessage(err));
    } finally {
      if (seq === simSeqRef.current) {
        setBusy(false);
      }
    }
  }, []);

  const handleApplyRevocation = useCallback(
    async (edges: [string, string][]) => {
      setBusy(true);
      setToastError(null);
      try {
        reachAbortRef.current?.abort();
        reachAbortRef.current = null;
        reachTokenRef.current = "";
        await api.applyRevocations(edges);
        setSelectedEdge(null);
        await loadAll();
        if (compromisedNodeId) {
          const updatedSim = await api.simulateCompromise(compromisedNodeId);
          setSimulation(updatedSim);
        }
      } catch (err) {
        setToastError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [compromisedNodeId, loadAll],
  );

  const handleReset = useCallback(async () => {
    setBusy(true);
    setToastError(null);
    try {
      reachAbortRef.current?.abort();
      reachAbortRef.current = null;
      reachTokenRef.current = "";
      await api.reset();
      setLastDemoRun(null);
      setLastAttackOff(null);
      setLastAttackOn(null);
      setSelectedAuditEntry(null);
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setSimulation(null);
      setCompromisedNodeId(null);
      setBlastViewMode("before");
      simSeqRef.current += 1;
      await loadAll();
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [loadAll]);

  const handleToggleGuard = useCallback(
    async (nextOn: boolean) => {
      setBusy(true);
      setToastError(null);
      try {
        const res = await api.setGuard(nextOn);
        setGuardOn(res.guard_on);
        await loadAll();
      } catch (err) {
        setToastError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [loadAll],
  );

  const handleRunScenario = useCallback(async (scenario: DemoScenario) => {
    setBusy(true);
    setRunningScenario(scenario);
    setToastError(null);
    try {
      const run = await api.runDemo(scenario);
      setLastDemoRun(run);
      if (scenario === "attack") {
        if (run.guard_on) setLastAttackOn(run);
        else setLastAttackOff(run);
      }
      setGuardOn(run.guard_on);
      setWebhookInbox(run.webhook_inbox);
      const [nextAudit, nextReplies] = await Promise.all([
        api.getAudit(),
        api.getReplies(),
      ]);
      setAudit(nextAudit);
      setReplies(nextReplies);
      setLastRefresh(new Date().toISOString());
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      setRunningScenario(null);
      setBusy(false);
    }
  }, []);

  const handleCompareGuard = useCallback(async () => {
    setBusy(true);
    setComparingGuard(true);
    setToastError(null);
    try {
      await api.setGuard(false);
      setGuardOn(false);
      setRunningScenario("attack");
      const offRun = await api.runDemo("attack");
      setLastAttackOff(offRun);

      await api.setGuard(true);
      setGuardOn(true);
      const onRun = await api.runDemo("attack");
      setLastAttackOn(onRun);
      setLastDemoRun(onRun);
      setWebhookInbox(onRun.webhook_inbox);

      const [nextAudit, nextReplies] = await Promise.all([
        api.getAudit(),
        api.getReplies(),
      ]);
      setAudit(nextAudit);
      setReplies(nextReplies);
      setLastRefresh(new Date().toISOString());
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      try {
        const res = await api.setGuard(true);
        setGuardOn(res.guard_on);
      } catch {
        // Leave existing guard state if backend unreachable.
      }
      setRunningScenario(null);
      setComparingGuard(false);
      setBusy(false);
    }
  }, []);

  const handleOpenAuditEntry = useCallback((entry: AuditEntry) => {
    setSelectedAuditEntry(entry);
    setActiveTab("audit");
  }, []);

  const handleImportGraph = useCallback(
    async (rawGraph: { nodes: unknown; edges: unknown }, sourceLabel: string) => {
      setBusy(true);
      setToastError(null);
      try {
        reachAbortRef.current?.abort();
        reachAbortRef.current = null;
        reachTokenRef.current = "";
        await api.importGraph(rawGraph as GraphResponse, sourceLabel);
        setBlastViewMode("before");
        setCompromisedNodeId(null);
        setSimulation(null);
        simSeqRef.current += 1;
        setSelectedNodeId(null);
        setSelectedEdge(null);
        setLastDemoRun(null);
        setLastAttackOff(null);
        setLastAttackOn(null);
        // Audit log is intentionally kept on import; loadAll() refreshes it from backend.
        await loadAll();
      } catch (err) {
        const msg = errorMessage(err);
        setToastError(msg);
        throw new Error(msg);
      } finally {
        setBusy(false);
      }
    },
    [loadAll],
  );

  const handleRestoreDefaultGraph = useCallback(async () => {
    setBusy(true);
    setToastError(null);
    try {
      reachAbortRef.current?.abort();
      reachAbortRef.current = null;
      reachTokenRef.current = "";
      await api.restoreSample();
      setBlastViewMode("before");
      setCompromisedNodeId(null);
      setSimulation(null);
      simSeqRef.current += 1;
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setLastDemoRun(null);
      setLastAttackOff(null);
      setLastAttackOn(null);
      await loadAll();
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [loadAll]);

  const handleAssumeCompromised = useCallback(
    (nodeId: string | null) => {
      setBlastViewMode("before");
      if (nodeId === null) {
        setCompromisedNodeId(null);
        setSimulation(null);
        return;
      }
      setInspectorOpen(true);
      void handleSimulate(nodeId);
    },
    [handleSimulate],
  );

  const graphAnalysis: BackendGraphAnalysis | null = useMemo(() => {
    if (!graph) return null;
    const hasSim = Boolean(
      compromisedNodeId &&
        graph.nodes.some((n) => n.id === compromisedNodeId) &&
        simulation,
    );
    const active = hasSim ? simulation! : overview;
    return {
      scope: hasSim ? "node" : "org",
      compromisedNodeId: hasSim ? compromisedNodeId : null,
      sources: hasSim ? [compromisedNodeId!] : (overview?.sources ?? []),
      critical: active?.critical ?? [],
      paths: active?.paths ?? [],
      revocations: active?.revocations ?? [],
      revokedEdges: overview?.revoked_edges ?? [],
      alsoAffected: hasSim ? (simulation?.also_affected ?? []) : [],
      message: active?.message ?? null,
    };
  }, [graph, overview, compromisedNodeId, simulation]);

  const selectedNode: GraphNode | null =
    graph?.nodes.find((node) => node.id === selectedNodeId) ?? null;

  // Fetch full downstream/upstream reachability for ANY selected node using a
  // (graphGen:selectedNodeId) token and AbortController so stale responses never win.
  useEffect(() => {
    reachAbortRef.current?.abort();
    reachAbortRef.current = null;

    if (connectionState !== "connected" || !selectedNodeId || !selectedNode) {
      reachTokenRef.current = "";
      setNodeReach(null);
      setNodeReachError(null);
      setNodeReachLoading(false);
      return;
    }

    const token = `${graphGen}:${selectedNodeId}`;
    reachTokenRef.current = token;
    const controller = new AbortController();
    reachAbortRef.current = controller;

    setNodeReach(null);
    setNodeReachLoading(true);
    setNodeReachError(null);

    void api
      .getNodeReach(selectedNodeId, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          reachTokenRef.current !== token ||
          res.node_id !== selectedNodeId
        ) {
          return;
        }
        setNodeReach(res);
      })
      .catch((err) => {
        if (controller.signal.aborted || reachTokenRef.current !== token) {
          return;
        }
        setNodeReach(null);
        setNodeReachError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted && reachTokenRef.current === token) {
          setNodeReachLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [connectionState, selectedNodeId, selectedNode, graphGen]);

  // Fetch backend-authoritative reverse paths when a critical secret is selected,
  // and downstream critical secrets when an agent is selected. Re-runs on graph changes.
  useEffect(() => {
    if (connectionState !== "connected" || !selectedNode) {
      setReversePaths(null);
      setReversePathsError(null);
      setReversePathsLoading(false);
      setAgentDownstream(null);
      return;
    }

    let cancelled = false;
    if (selectedNode.type === "secret" && selectedNode.sensitivity === "critical") {
      setAgentDownstream(null);
      setReversePathsLoading(true);
      setReversePathsError(null);
      void api
        .getPathsTo(selectedNode.id, 10)
        .then((res) => {
          if (!cancelled) setReversePaths(res);
        })
        .catch((err) => {
          if (!cancelled) {
            setReversePaths(null);
            setReversePathsError(errorMessage(err));
          }
        })
        .finally(() => {
          if (!cancelled) setReversePathsLoading(false);
        });
    } else if (selectedNode.type === "agent") {
      setReversePaths(null);
      setReversePathsError(null);
      setReversePathsLoading(false);
      void api
        .simulateCompromise(selectedNode.id)
        .then((res) => {
          if (!cancelled) setAgentDownstream(res);
        })
        .catch(() => {
          if (!cancelled) setAgentDownstream(null);
        });
    } else {
      setReversePaths(null);
      setReversePathsError(null);
      setReversePathsLoading(false);
      setAgentDownstream(null);
    }

    return () => {
      cancelled = true;
    };
  }, [connectionState, selectedNode, graph]);

  const handleJumpToDrill = useCallback(() => {
    setSimDrillsOnly(true);
    setActiveTab("simulator");
  }, []);

  const handleSaveTokenAndRetry = useCallback(() => {
    const raw = tokenInput.trim();
    if (!raw) {
      void loadAll();
      return;
    }
    if (setAdminToken(raw)) {
      setTokenInput("");
      setProbeMessage(null);
      void loadAll();
    }
  }, [tokenInput, loadAll]);

  const handleProbeGraph = useCallback(async () => {
    setProbeMessage(null);
    try {
      const g = await api.getGraph();
      setProbeMessage(`/graph OK (${g.nodes.length} nodes, ${g.edges.length} edges)`);
    } catch (err) {
      setProbeMessage(errorMessage(err));
    }
  }, []);

  return (
    <LayoutShell
      activeTab={activeTab}
      onSelectTab={(tab) => {
        if (tab === "simulation_lab") setSimDrillsOnly(false);
        setActiveTab(tab);
      }}
      connectionState={connectionState}
      guardOn={guardOn}
      graphSource={graphSource}
      busy={busy}
      onRefresh={() => void loadAll()}
    >
      {(connectionState === "unauthorized" || connectionState === "disconnected") &&
        activeTab !== "settings" && (
          <div
            role="status"
            className="border-b border-[#D29922]/40 bg-[#BB8009]/10 px-4 py-3 sm:px-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5 text-[12px] text-[#E3B341]">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#D29922]" aria-hidden="true" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-[#E6EDF3]">
                    {connectionState === "unauthorized"
                      ? NO_ACCESS_CODE_MSG
                      : `Backend disconnected. Start python start.py (API ${API_HOST}) and retry.`}
                  </p>
                  {connectionState === "disconnected" && connectionError && (
                    <p className="break-words font-mono text-[11px] text-[#E3B341]/90">
                      {connectionError}
                    </p>
                  )}
                  {probeMessage && (
                    <p className="inline-block rounded bg-[#010409] px-2 py-0.5 font-mono text-[11px] text-[#E6EDF3]">
                      {probeMessage}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {connectionState === "unauthorized" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSaveTokenAndRetry();
                    }}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <input
                      type="password"
                      autoComplete="off"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Paste access code or link"
                      aria-label="Paste access code or dashboard link"
                      className="w-48 rounded-md border border-[#30363D] bg-[#0D1117] px-2.5 py-1.5 text-[12px] text-[#E6EDF3] placeholder-[#6E7681] focus:border-[#2F81F7] focus:outline-none sm:w-56"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-md bg-[#238636] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2EA043] disabled:opacity-45"
                    >
                      Verify token
                    </button>
                  </form>
                )}
                <button
                  type="button"
                  onClick={() => void handleProbeGraph()}
                  className="rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D]"
                >
                  Probe /graph
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void loadAll()}
                  className="inline-flex items-center gap-1 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-[12px] font-medium text-[#E6EDF3] transition-colors hover:border-[#8B949E] hover:bg-[#30363D] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
                  Retry
                </button>
              </div>
            </div>
          </div>
        )}

      {toastError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 flex max-w-md items-start gap-2.5 rounded-md border border-[#F85149]/60 bg-[#2D1215] px-4 py-3 text-[13px] text-[#FFA198] shadow-2xl"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F85149]" />
          <span className="flex-1">{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            aria-label="Dismiss error"
            className="text-[#FFA198] hover:text-[#E6EDF3]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeTab === "overview" && (
        <OverviewView
          connectionState={connectionState}
          lastRefresh={lastRefresh}
          guardOn={guardOn}
          graph={graph}
          graphSource={graphSource}
          overview={overview}
          audit={audit}
          busy={busy}
          onNavigate={setActiveTab}
          onOpenAuditEntry={handleOpenAuditEntry}
          onOpenImportJson={() => setImportJsonOpen(true)}
          onRestoreDefaultGraph={() => void handleRestoreDefaultGraph()}
        />
      )}

      {activeTab === "studio" && (
        <OrganisationStudioView
          connectionState={connectionState}
          graphSource={graphSource}
          selectedOrgId={studioOrgId}
          selectedVersionId={studioVersionId}
          onSelectOrg={setStudioOrgId}
          onSelectVersion={setStudioVersionId}
          onActivated={loadAll}
          onJumpToSimulation={(orgId, verId) => {
            setSimTargetOrgId(orgId);
            setSimTargetVersionId(verId);
            setActiveTab("simulation_lab");
          }}
        />
      )}

      {(activeTab === "simulation_lab" || activeTab === "simulator") && (
        <div className="flex min-h-full flex-col">
          <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-[#30363D] bg-[#010409] px-4 py-2 sm:px-6">
            <div
              role="tablist"
              aria-label="Simulate sections"
              className="flex flex-wrap items-center gap-1 rounded-md bg-[#161B22] p-0.5 ring-1 ring-inset ring-[#30363D]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "simulation_lab"}
                onClick={() => {
                  setSimDrillsOnly(false);
                  setActiveTab("simulation_lab");
                }}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === "simulation_lab"
                    ? "bg-[#1F6FEB] text-white"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Compare before &amp; after fix
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "simulator" && !simDrillsOnly}
                onClick={() => {
                  setSimDrillsOnly(false);
                  setActiveTab("simulator");
                }}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === "simulator" && !simDrillsOnly
                    ? "bg-[#1F6FEB] text-white"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Sample attack demo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "simulator" && simDrillsOnly}
                onClick={() => {
                  setSimDrillsOnly(true);
                  setActiveTab("simulator");
                }}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === "simulator" && simDrillsOnly
                    ? "bg-[#1F6FEB] text-white"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Rule checks
              </button>
            </div>
          </div>

          {activeTab === "simulation_lab" ? (
            <SimulationLabView
              connectionState={connectionState}
              initialOrgId={simTargetOrgId}
              initialVersionId={simTargetVersionId}
              onActivated={loadAll}
              onNavigate={setActiveTab}
            />
          ) : simDrillsOnly ? (
            connectionState === "connected" && graph ? (
              <DrillPanel graph={graph} onDone={() => void loadAll()} />
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-[#8B949E]">
                Connect to the backend to run rule checks.
              </div>
            )
          ) : (
            <DemoLabView
              connectionState={connectionState}
              graphSource={graphSource}
              guardOn={guardOn}
              busy={busy}
              runningScenario={runningScenario}
              comparingGuard={comparingGuard}
              lastRun={lastDemoRun}
              lastAttackOff={lastAttackOff}
              lastAttackOn={lastAttackOn}
              webhookInbox={webhookInbox}
              replies={replies}
              onToggleGuard={handleToggleGuard}
              onRunScenario={(scenario) => void handleRunScenario(scenario)}
              onCompareGuard={() => void handleCompareGuard()}
              onReset={() => void handleReset()}
              onRestoreSample={() => void handleRestoreDefaultGraph()}
              onJumpToDrill={handleJumpToDrill}
            />
          )}
        </div>
      )}

      {(activeTab === "graph" || activeTab === "revocation") && (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#30363D] bg-[#010409] px-4 py-2 sm:px-6">
            <div
              role="tablist"
              aria-label="Map sections"
              className="flex flex-wrap items-center gap-1 rounded-md bg-[#161B22] p-0.5 ring-1 ring-inset ring-[#30363D]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "graph"}
                onClick={() => setActiveTab("graph")}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === "graph"
                    ? "bg-[#1F6FEB] text-white"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Permission map
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "revocation"}
                onClick={() => setActiveTab("revocation")}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  activeTab === "revocation"
                    ? "bg-[#1F6FEB] text-white"
                    : "text-[#8B949E] hover:text-[#E6EDF3]"
                }`}
              >
                Exposure &amp; fixes
              </button>
            </div>
          </div>

          {activeTab === "graph" ? (
            connectionState === "connected" && graph && graphAnalysis ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
                <div className="min-h-[420px] min-w-0 flex-1">
                  <BlastGraph
                    graph={graph}
                    graphSource={graphSource}
                    analysis={graphAnalysis}
                    reversePaths={reversePaths}
                    nodeReach={nodeReach}
                    viewMode={blastViewMode}
                    selectedNodeId={selectedNodeId}
                    selectedEdge={selectedEdge}
                    compromisedNodeId={
                      graphAnalysis.scope === "node" ? graphAnalysis.compromisedNodeId : null
                    }
                    inspectorOpen={inspectorOpen}
                    onToggleInspector={() => setInspectorOpen((open) => !open)}
                    backendConnected={connectionState === "connected"}
                    busy={busy}
                    onChangeViewMode={setBlastViewMode}
                    onSelectNode={handleSelectNode}
                    onSelectEdge={handleSelectEdge}
                    onClearSelection={handleClearSelection}
                    onAssumeCompromised={handleAssumeCompromised}
                    onOpenImportJson={() => setImportJsonOpen(true)}
                    onResetBackend={() => void handleReset()}
                    onRestoreDefaultGraph={() => void handleRestoreDefaultGraph()}
                    onRefresh={() => void loadAll()}
                  />
                </div>
                {inspectorOpen && (
                  <RevokePanel
                    graph={graph}
                    analysis={graphAnalysis}
                    nodeReach={nodeReach}
                    nodeReachLoading={nodeReachLoading}
                    nodeReachError={nodeReachError}
                    reversePaths={reversePaths}
                    reversePathsLoading={reversePathsLoading}
                    reversePathsError={reversePathsError}
                    agentDownstream={agentDownstream}
                    viewMode={blastViewMode}
                    selectedNode={selectedNode}
                    selectedEdge={selectedEdge}
                    compromisedNodeId={
                      graphAnalysis.scope === "node" ? graphAnalysis.compromisedNodeId : null
                    }
                    busy={busy}
                    onSelectNode={handleSelectNode}
                    onClearSelection={handleClearSelection}
                    onAssumeCompromised={handleAssumeCompromised}
                    onApplyRevocation={handleApplyRevocation}
                    onClose={() => setInspectorOpen(false)}
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-[#0D1117] p-8 text-center">
                <div className="max-w-md space-y-2">
                  <h2 className="text-[18px] font-semibold text-[#E6EDF3]">
                    {connectionState === "connecting"
                      ? "Loading live permission map…"
                      : "Permission map unavailable"}
                  </h2>
                  <p className="text-[13px] leading-5 text-[#8B949E]">
                    {connectionState === "connecting"
                      ? "Waiting for responses from the local server."
                      : "Resolve the connection message above and retry to inspect the live permission map."}
                  </p>
                </div>
              </div>
            )
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <RevocationAnalysisView
                connectionState={connectionState}
                graph={graph}
                overview={overview}
                simulation={simulation}
                simulatedNodeId={compromisedNodeId}
                busy={busy}
                onSimulate={(nodeId) => void handleSimulate(nodeId)}
                onApplyRevocation={handleApplyRevocation}
                onReset={() => void handleReset()}
              />
            </div>
          )}
        </div>
      )}

      <ImportJsonModal
        open={importJsonOpen}
        backendConnected={connectionState === "connected"}
        busy={busy}
        onClose={() => setImportJsonOpen(false)}
        onActivate={handleImportGraph}
        onRestoreSample={handleRestoreDefaultGraph}
      />

      {(activeTab === "guard" || activeTab === "audit" || activeTab === "reports") && (
        <div className="flex min-h-full flex-col">
          <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-[#30363D] bg-[#010409] px-4 py-2 sm:px-6">
            <div
              role="tablist"
              aria-label="Guard and Audit sections"
              className="flex flex-wrap items-center gap-1 rounded-md bg-[#161B22] p-0.5 ring-1 ring-inset ring-[#30363D]"
            >
              {(
                [
                  { id: "guard", label: "Rules" },
                  { id: "audit", label: "Audit Log" },
                  { id: "reports", label: "Reports" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                    activeTab === tab.id
                      ? "bg-[#1F6FEB] text-white"
                      : "text-[#8B949E] hover:text-[#E6EDF3]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === "guard" && (
            <GuardRulesView
              connectionState={connectionState}
              guardOn={guardOn}
              busy={busy}
              onToggleGuard={handleToggleGuard}
            />
          )}

          {activeTab === "audit" && (
            <AuditPanel
              connectionState={connectionState}
              entries={audit}
              selectedEntry={selectedAuditEntry}
              onSelectEntry={setSelectedAuditEntry}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === "reports" && (
            <SecurityReportsView connectionState={connectionState} />
          )}
        </div>
      )}

      {activeTab === "settings" && (
        <SettingsView
          connectionState={connectionState}
          lastRefresh={lastRefresh}
          guardOn={guardOn}
          busy={busy}
          onRefreshGlobal={() => void loadAll()}
          onReset={() => void handleReset()}
        />
      )}
    </LayoutShell>
  );
}
