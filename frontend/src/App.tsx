import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { AuditPanel } from "./components/AuditPanel";
import { BlastGraph, type SelectedEdgeInfo } from "./components/BlastGraph";
import { DemoLabView } from "./components/DemoLabView";
import { DrillPanel } from "./components/DrillPanel";
import { EditMapModal, type EditMapInitialTab } from "./components/EditMapModal";
import { GuardRulesView } from "./components/GuardRulesView";
import { ImportJsonModal } from "./components/ImportJsonModal";
import { LayoutShell } from "./components/LayoutShell";
import { OverviewView } from "./components/OverviewView";
import { RevocationAnalysisView } from "./components/RevocationAnalysisView";
import { RevokePanel } from "./components/RevokePanel";
import { ScenarioExplorerView } from "./components/ScenarioExplorerView";
import { SettingsView } from "./components/SettingsView";
import { ApiError, api } from "./lib/api";
import {
  analyzeBlastRadius,
  buildBackendBlastAnalysis,
  type FixViewMode,
} from "./lib/blastmapEngine";
import { SAMPLE_ORG_GRAPH } from "./lib/sampleOrgGraph";
import type {
  AuditEntry,
  ConnectionState,
  DemoRunResponse,
  DemoScenario,
  GraphNode,
  GraphResponse,
  GraphSourceResponse,
  NavTab,
  OverviewResponse,
  ReplyMessage,
  SimulateResponse,
  WebhookMessage,
} from "./types/api";

function errorMessage(err: unknown): string {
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

  // BlastMap local-first state for the Security Graph tab (leaves other 7 tabs untouched).
  const [localGraph, setLocalGraph] = useState<GraphResponse | null>(null);
  const [localBaselineGraph, setLocalBaselineGraph] = useState<GraphResponse | null>(null);
  const [localSourceLabel, setLocalSourceLabel] = useState<string | null>(null);
  const [blastViewMode, setBlastViewMode] = useState<FixViewMode>("before");
  const [blastCompromisedNodeId, setBlastCompromisedNodeId] = useState<string | null>(null);
  const [editMapOpen, setEditMapOpen] = useState(false);
  const [editMapInitialTab, setEditMapInitialTab] = useState<EditMapInitialTab>("nodes");
  const [editMapInitialNodeId, setEditMapInitialNodeId] = useState<string | null>(null);
  const [importJsonOpen, setImportJsonOpen] = useState(false);

  const [lastDemoRun, setLastDemoRun] = useState<DemoRunResponse | null>(null);
  const [lastAttackOff, setLastAttackOff] = useState<DemoRunResponse | null>(null);
  const [lastAttackOn, setLastAttackOn] = useState<DemoRunResponse | null>(null);
  const [runningScenario, setRunningScenario] = useState<DemoScenario | null>(null);
  const [selectedAuditEntry, setSelectedAuditEntry] = useState<AuditEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const loadSeqRef = useRef(0);
  const simSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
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
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setConnectionState("disconnected");
      setConnectionError(errorMessage(err));
    } finally {
      if (seq === loadSeqRef.current) {
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectEdge = useCallback((edge: SelectedEdgeInfo) => {
    setSelectedEdge(edge);
    setSelectedNodeId(null);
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
      await api.reset();
      setLastDemoRun(null);
      setLastAttackOff(null);
      setLastAttackOn(null);
      setSelectedAuditEntry(null);
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setSimulation(null);
      setCompromisedNodeId(null);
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

  const handleOpenAuditEntry = useCallback((entry: AuditEntry) => {
    setSelectedAuditEntry(entry);
    setActiveTab("audit");
  }, []);

  const handleSelectBlastNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdge(null);
  }, []);

  const isLocalSandbox = localGraph !== null;
  const activeBlastGraph: GraphResponse | null = isLocalSandbox ? localGraph : graph;

  const blastBaselineGraph: GraphResponse | null = useMemo(() => {
    if (localGraph !== null) {
      return localBaselineGraph ?? localGraph;
    }
    if (graph && overview) {
      const existing = new Set(graph.edges.map((e) => `${e.source}->${e.target}`));
      const extraRevoked = overview.revoked_edges
        .filter(([u, v]) => !existing.has(`${u}->${v}`))
        .map(([source, target]) => ({ source, target, revocable: true }));
      return { nodes: graph.nodes, edges: [...graph.edges, ...extraRevoked] };
    }
    return graph;
  }, [localGraph, localBaselineGraph, graph, overview]);

  const effectiveBlastCompromised = useMemo(() => {
    if (!activeBlastGraph) return null;
    const candidate = isLocalSandbox ? blastCompromisedNodeId : compromisedNodeId;
    return candidate && activeBlastGraph.nodes.some((n) => n.id === candidate)
      ? candidate
      : null;
  }, [isLocalSandbox, blastCompromisedNodeId, compromisedNodeId, activeBlastGraph]);

  const blastAnalysis = useMemo(() => {
    if (!activeBlastGraph) return null;
    if (isLocalSandbox) {
      return analyzeBlastRadius(
        activeBlastGraph,
        effectiveBlastCompromised,
        blastBaselineGraph,
      );
    }
    return buildBackendBlastAnalysis(
      activeBlastGraph,
      overview,
      effectiveBlastCompromised,
      simulation,
    );
  }, [
    isLocalSandbox,
    activeBlastGraph,
    effectiveBlastCompromised,
    blastBaselineGraph,
    overview,
    simulation,
  ]);

  const blastSourceBadgeLabel = useMemo(() => {
    if (localSourceLabel) return `${localSourceLabel} — not enforced`;
    if (localGraph !== null) return "Local sandbox — not enforced";
    return "Synced with backend";
  }, [localSourceLabel, localGraph]);

  const handleOpenOfflineSandbox = useCallback(() => {
    setLocalGraph(SAMPLE_ORG_GRAPH);
    setLocalBaselineGraph(SAMPLE_ORG_GRAPH);
    setLocalSourceLabel("Offline sandbox (sample data)");
    setBlastCompromisedNodeId(null);
    setBlastViewMode("before");
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setToastError(null);
  }, []);

  const handleBlastChangeGraph = useCallback(
    (nextGraph: GraphResponse) => {
      if (localGraph === null) {
        setLocalBaselineGraph(blastBaselineGraph);
      }
      setLocalGraph(nextGraph);
      if (!localSourceLabel) {
        setLocalSourceLabel("Local sandbox (unsaved edits)");
      }
      setSelectedNodeId((prev) =>
        prev && nextGraph.nodes.some((n) => n.id === prev) ? prev : null,
      );
      setSelectedEdge((prev) =>
        prev &&
        nextGraph.edges.some(
          (e) => e.source === prev.source && e.target === prev.target,
        )
          ? prev
          : null,
      );
    },
    [localGraph, blastBaselineGraph, localSourceLabel],
  );

  const handleBlastImportJson = useCallback(
    async (importedGraph: GraphResponse, sourceLabel: string) => {
      if (connectionState === "connected") {
        setBusy(true);
        setToastError(null);
        try {
          await api.importGraph(importedGraph, sourceLabel);
          setLocalGraph(null);
          setLocalBaselineGraph(null);
          setLocalSourceLabel(null);
          setBlastCompromisedNodeId(null);
          setBlastViewMode("before");
          setCompromisedNodeId(null);
          setSimulation(null);
          simSeqRef.current += 1;
          setSelectedNodeId(null);
          setSelectedEdge(null);
          setLastDemoRun(null);
          setLastAttackOff(null);
          setLastAttackOn(null);
          setSelectedAuditEntry(null);
          await loadAll();
        } catch (err) {
          const msg = errorMessage(err);
          setToastError(msg);
          throw new Error(msg);
        } finally {
          setBusy(false);
        }
        return;
      }
      setLocalGraph(importedGraph);
      setLocalBaselineGraph(importedGraph);
      setLocalSourceLabel(`Offline sandbox: ${sourceLabel}`);
      setBlastCompromisedNodeId(null);
      setBlastViewMode("before");
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setToastError(null);
    },
    [connectionState, loadAll],
  );

  const handleRestoreDefaultGraph = useCallback(async () => {
    setBusy(true);
    setToastError(null);
    try {
      await api.restoreSample();
      setLocalGraph(null);
      setLocalBaselineGraph(null);
      setLocalSourceLabel(null);
      setBlastCompromisedNodeId(null);
      setBlastViewMode("before");
      setCompromisedNodeId(null);
      setSimulation(null);
      simSeqRef.current += 1;
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setLastDemoRun(null);
      setLastAttackOff(null);
      setLastAttackOn(null);
      setSelectedAuditEntry(null);
      await loadAll();
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [loadAll]);

  const handleBlastAssumeCompromised = useCallback(
    (nodeId: string | null) => {
      setBlastViewMode("before");
      if (isLocalSandbox) {
        setBlastCompromisedNodeId(nodeId);
        return;
      }
      if (nodeId === null) {
        setCompromisedNodeId(null);
        setSimulation(null);
        return;
      }
      void handleSimulate(nodeId);
    },
    [isLocalSandbox, handleSimulate],
  );

  const handleBlastApplyRevocation = useCallback(
    async (edges: [string, string][]) => {
      if (isLocalSandbox && activeBlastGraph) {
        const cutSet = new Set(edges.map(([u, v]) => `${u}->${v}`));
        const nextEdges = activeBlastGraph.edges.filter(
          (e) => !cutSet.has(`${e.source}->${e.target}`),
        );
        if (localGraph === null) {
          setLocalBaselineGraph(blastBaselineGraph);
        }
        setLocalGraph({ nodes: activeBlastGraph.nodes, edges: nextEdges });
        if (!localSourceLabel) {
          setLocalSourceLabel("Local sandbox (unsaved edits)");
        }
        setSelectedEdge(null);
        return;
      }
      await handleApplyRevocation(edges);
    },
    [
      isLocalSandbox,
      activeBlastGraph,
      localGraph,
      blastBaselineGraph,
      localSourceLabel,
      handleApplyRevocation,
    ],
  );

  const handleExitSandbox = useCallback(() => {
    setLocalGraph(null);
    setLocalBaselineGraph(null);
    setLocalSourceLabel(null);
    setBlastCompromisedNodeId(null);
    setBlastViewMode("before");
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setToastError(null);
  }, []);

  const handleResetSample = useCallback(() => {
    setLocalGraph(SAMPLE_ORG_GRAPH);
    setLocalBaselineGraph(SAMPLE_ORG_GRAPH);
    setLocalSourceLabel("Offline sandbox (sample data)");
    setBlastCompromisedNodeId(null);
    setBlastViewMode("before");
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setToastError(null);
  }, []);

  const handleBlastResetBackend = useCallback(() => {
    setBlastCompromisedNodeId(null);
    setBlastViewMode("before");
    void handleReset();
  }, [handleReset]);

  const handleBlastDeleteNode = useCallback(
    (nodeId: string) => {
      if (!activeBlastGraph) return;
      handleBlastChangeGraph({
        nodes: activeBlastGraph.nodes.filter((n) => n.id !== nodeId),
        edges: activeBlastGraph.edges.filter(
          (e) => e.source !== nodeId && e.target !== nodeId,
        ),
      });
    },
    [activeBlastGraph, handleBlastChangeGraph],
  );

  const handleBlastToggleEdgeRevocable = useCallback(
    (source: string, target: string) => {
      if (!activeBlastGraph) return;
      handleBlastChangeGraph({
        nodes: activeBlastGraph.nodes,
        edges: activeBlastGraph.edges.map((e) =>
          e.source === source && e.target === target
            ? { ...e, revocable: !e.revocable }
            : e,
        ),
      });
      setSelectedEdge((prev) =>
        prev && prev.source === source && prev.target === target
          ? { ...prev, revocable: !prev.revocable }
          : prev,
      );
    },
    [activeBlastGraph, handleBlastChangeGraph],
  );

  const handleBlastDeleteEdge = useCallback(
    (source: string, target: string) => {
      if (!activeBlastGraph) return;
      handleBlastChangeGraph({
        nodes: activeBlastGraph.nodes,
        edges: activeBlastGraph.edges.filter(
          (e) => !(e.source === source && e.target === target),
        ),
      });
      setSelectedEdge(null);
    },
    [activeBlastGraph, handleBlastChangeGraph],
  );

  const selectedNode: GraphNode | null =
    activeBlastGraph?.nodes.find((node) => node.id === selectedNodeId) ?? null;

  return (
    <LayoutShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      connectionState={connectionState}
      guardOn={guardOn}
      busy={busy}
      onRefresh={() => void loadAll()}
    >
      {toastError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-50 flex max-w-md items-start gap-2.5 rounded-lg border border-[#EF4444] bg-[#2C1116] px-4 py-3 text-[13px] text-[#FCA5A5] shadow-2xl"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
          <span className="flex-1">{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            aria-label="Dismiss error"
            className="text-[#FCA5A5] hover:text-[#FAFAFA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeTab === "overview" && (
        <OverviewView
          connectionState={connectionState}
          error={connectionError}
          lastRefresh={lastRefresh}
          guardOn={guardOn}
          graph={graph}
          graphSource={graphSource}
          overview={overview}
          audit={audit}
          busy={busy}
          onRetry={() => void loadAll()}
          onNavigate={setActiveTab}
          onOpenAuditEntry={handleOpenAuditEntry}
          onOpenImportJson={() => setImportJsonOpen(true)}
          onRestoreDefaultGraph={() => void handleRestoreDefaultGraph()}
        />
      )}

      {activeTab === "simulator" && (
        <>
          <DemoLabView
            connectionState={connectionState}
            guardOn={guardOn}
            busy={busy}
            runningScenario={runningScenario}
            lastRun={lastDemoRun}
            lastAttackOff={lastAttackOff}
            lastAttackOn={lastAttackOn}
            webhookInbox={webhookInbox}
            replies={replies}
            onToggleGuard={handleToggleGuard}
            onRunScenario={(scenario) => void handleRunScenario(scenario)}
            onReset={() => void handleReset()}
          />
          {connectionState === "connected" && graph && (
            <DrillPanel graph={graph} onDone={() => void loadAll()} />
          )}
        </>
      )}

      {activeTab === "graph" && (
        <>
          {activeBlastGraph && blastAnalysis ? (
            <div className="flex h-full min-h-0 overflow-hidden">
              <div className="min-w-0 flex-1">
                <BlastGraph
                  graph={activeBlastGraph}
                  graphSource={graphSource}
                  analysis={blastAnalysis}
                  viewMode={blastViewMode}
                  selectedNodeId={selectedNodeId}
                  selectedEdge={selectedEdge}
                  compromisedNodeId={effectiveBlastCompromised}
                  isLocalSandbox={isLocalSandbox}
                  sourceBadgeLabel={blastSourceBadgeLabel}
                  backendConnected={connectionState === "connected"}
                  busy={busy}
                  onChangeViewMode={setBlastViewMode}
                  onSelectNode={handleSelectBlastNode}
                  onSelectEdge={handleSelectEdge}
                  onAssumeCompromised={handleBlastAssumeCompromised}
                  onOpenEditMap={() => {
                    setEditMapInitialTab("nodes");
                    setEditMapInitialNodeId(null);
                    setEditMapOpen(true);
                  }}
                  onOpenImportJson={() => setImportJsonOpen(true)}
                  onExitSandbox={handleExitSandbox}
                  onResetSample={handleResetSample}
                  onResetBackend={handleBlastResetBackend}
                  onRestoreDefaultGraph={() => void handleRestoreDefaultGraph()}
                  onRefresh={() => void loadAll()}
                />
              </div>
              <RevokePanel
                graph={activeBlastGraph}
                analysis={blastAnalysis}
                viewMode={blastViewMode}
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                compromisedNodeId={effectiveBlastCompromised}
                isLocalOverride={isLocalSandbox}
                busy={busy}
                onChangeViewMode={setBlastViewMode}
                onSelectNode={handleSelectBlastNode}
                onClearSelection={() => {
                  setSelectedNodeId(null);
                  setSelectedEdge(null);
                }}
                onAssumeCompromised={handleBlastAssumeCompromised}
                onApplyRevocation={handleBlastApplyRevocation}
                onEditNode={(nodeId) => {
                  setEditMapInitialTab("nodes");
                  setEditMapInitialNodeId(nodeId);
                  setEditMapOpen(true);
                }}
                onDeleteNode={handleBlastDeleteNode}
                onToggleEdgeRevocable={handleBlastToggleEdgeRevocable}
                onDeleteEdge={handleBlastDeleteEdge}
              />
              <EditMapModal
                open={editMapOpen}
                graph={activeBlastGraph}
                initialTab={editMapInitialTab}
                initialNodeId={editMapInitialNodeId}
                onClose={() => setEditMapOpen(false)}
                onChangeGraph={handleBlastChangeGraph}
              />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#09090B] p-8 text-center">
              <div className="max-w-md space-y-2">
                <h2 className="text-[18px] font-semibold text-[#F4F4F5]">
                  {connectionState === "connecting"
                    ? "Loading live security graph…"
                    : "Backend disconnected"}
                </h2>
                <p className="text-[13px] leading-5 text-[#9E9EA9]">
                  {connectionState === "connecting"
                    ? "Waiting for responses from /graph and /overview."
                    : "Start Uvicorn on 127.0.0.1:8000 and retry to view live backend data, or explicitly open the local sandbox to explore sample data or an imported JSON map."}
                </p>
              </div>
              {connectionState !== "connecting" && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    disabled={busy}
                    className="rounded-lg bg-[#E2B96F] px-4 py-2 text-[13px] font-medium text-[#140F05] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    Retry connection
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenOfflineSandbox}
                    className="rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors hover:border-[#E2B96F]/70 hover:bg-[#1E1E24]"
                  >
                    Open local sandbox
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportJsonOpen(true)}
                    className="rounded-lg border border-[#25252B] bg-[#16161A] px-4 py-2 text-[13px] font-medium text-[#F4F4F5] transition-colors hover:border-[#E2B96F]/70 hover:bg-[#1E1E24]"
                  >
                    Import JSON
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <ImportJsonModal
        open={importJsonOpen}
        backendConnected={connectionState === "connected"}
        busy={busy}
        onClose={() => setImportJsonOpen(false)}
        onImport={handleBlastImportJson}
      />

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

      {activeTab === "revocation" && (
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
      )}

      {activeTab === "scenarios" && <ScenarioExplorerView />}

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
