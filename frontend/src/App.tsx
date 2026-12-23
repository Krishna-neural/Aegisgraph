import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { AuditPanel } from "./components/AuditPanel";
import { BlastGraph, type SelectedEdgeInfo } from "./components/BlastGraph";
import { DrillPanel } from "./components/DrillPanel";
import { toBackendGraphPayload } from "./lib/blastmapAdapter";
import { DemoLabView } from "./components/DemoLabView";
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
import { analyzeBlastRadius, type FixViewMode } from "./lib/blastmapEngine";
import { SAMPLE_ORG_GRAPH } from "./lib/sampleOrgGraph";
import type {
  AuditEntry,
  ConnectionState,
  DemoRunResponse,
  DemoScenario,
  GraphNode,
  GraphResponse,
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

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const [nextGraph, nextOverview, nextGuard, nextAudit, nextInbox, nextReplies] =
        await Promise.all([
          api.getGraph(),
          api.getOverview(),
          api.getGuard(),
          api.getAudit(),
          api.getWebhookInbox(),
          api.getReplies(),
        ]);
      setGraph(nextGraph);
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
      setConnectionState("disconnected");
      setConnectionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSelectNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedEdge(null);
    setCompromisedNodeId(null);
    setSimulation(null);
  }, []);

  const handleSelectEdge = useCallback((edge: SelectedEdgeInfo) => {
    setSelectedEdge(edge);
    setSelectedNodeId(null);
  }, []);

  const handleSimulate = useCallback(async (nodeId: string) => {
    setBusy(true);
    setToastError(null);
    try {
      const sim = await api.simulateCompromise(nodeId);
      setCompromisedNodeId(nodeId);
      setSimulation(sim);
    } catch (err) {
      setToastError(errorMessage(err));
    } finally {
      setBusy(false);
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
      setSelectedEdge(null);
      setSimulation(null);
      setCompromisedNodeId(null);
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

  const isLocalBlastMode = localGraph !== null || connectionState !== "connected";
  const activeBlastGraph: GraphResponse = localGraph ?? graph ?? SAMPLE_ORG_GRAPH;

  const blastBaselineGraph: GraphResponse = useMemo(() => {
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
    return SAMPLE_ORG_GRAPH;
  }, [localGraph, localBaselineGraph, graph, overview]);

  const effectiveBlastCompromised = useMemo(
    () =>
      blastCompromisedNodeId &&
      activeBlastGraph.nodes.some((n) => n.id === blastCompromisedNodeId)
        ? blastCompromisedNodeId
        : null,
    [blastCompromisedNodeId, activeBlastGraph.nodes],
  );

  const blastAnalysis = useMemo(
    () =>
      analyzeBlastRadius(
        activeBlastGraph,
        effectiveBlastCompromised,
        blastBaselineGraph,
      ),
    [activeBlastGraph, effectiveBlastCompromised, blastBaselineGraph],
  );

  const blastSourceBadgeLabel = useMemo(() => {
    if (localSourceLabel) return localSourceLabel;
    if (localGraph !== null) return "Local edits";
    if (connectionState === "connected" && graph) return "Synced with backend";
    return "Local sample demo";
  }, [localSourceLabel, localGraph, connectionState, graph]);

  const handleBlastChangeGraph = useCallback(
    (nextGraph: GraphResponse) => {
      if (localGraph === null) {
        setLocalBaselineGraph(blastBaselineGraph);
      }
      setLocalGraph(nextGraph);
      if (!localSourceLabel) {
        setLocalSourceLabel("Local edits");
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

  // Send a map to the backend so the runtime guard enforces the same one the simulator shows.
  const enforceMap = useCallback(
    async (next: GraphResponse) => {
      setBusy(true);
      setToastError(null);
      try {
        await api.importGraph(toBackendGraphPayload(next));
        setLocalGraph(null);
        setLocalBaselineGraph(null);
        setLocalSourceLabel(null);
        setSimulation(null);
        setCompromisedNodeId(null);
        setLastDemoRun(null);
        setLastAttackOff(null);
        setLastAttackOn(null);
        await loadAll();
      } catch (err) {
        setToastError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [loadAll],
  );

  const handleBlastImportJson = useCallback(
    (importedGraph: GraphResponse, sourceLabel: string) => {
      if (connectionState === "connected") {
        setBlastCompromisedNodeId(null);
        setBlastViewMode("before");
        setSelectedNodeId(null);
        setSelectedEdge(null);
        void enforceMap(importedGraph);
        return;
      }
      setLocalGraph(importedGraph);
      setLocalBaselineGraph(importedGraph);
      setLocalSourceLabel(`Imported: ${sourceLabel}`);
      setBlastCompromisedNodeId(null);
      setBlastViewMode("before");
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setToastError(null);
    },
    [connectionState, enforceMap],
  );

  const handleBlastApplyRevocation = useCallback(
    async (edges: [string, string][]) => {
      if (isLocalBlastMode) {
        const cutSet = new Set(edges.map(([u, v]) => `${u}->${v}`));
        const nextEdges = activeBlastGraph.edges.filter(
          (e) => !cutSet.has(`${e.source}->${e.target}`),
        );
        if (localGraph === null) {
          setLocalBaselineGraph(blastBaselineGraph);
        }
        setLocalGraph({ nodes: activeBlastGraph.nodes, edges: nextEdges });
        if (!localSourceLabel) {
          setLocalSourceLabel("Local edits");
        }
        setSelectedEdge(null);
        return;
      }
      await handleApplyRevocation(edges);
    },
    [
      isLocalBlastMode,
      activeBlastGraph,
      localGraph,
      blastBaselineGraph,
      localSourceLabel,
      handleApplyRevocation,
    ],
  );

  const handleBlastResetDemo = useCallback(() => {
    setBlastCompromisedNodeId(null);
    setBlastViewMode("before");
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setToastError(null);
    if (localGraph !== null) {
      setLocalGraph(null);
      setLocalBaselineGraph(null);
      setLocalSourceLabel(null);
      return;
    }
    if (connectionState === "connected") {
      void handleReset();
    }
  }, [localGraph, connectionState, handleReset]);

  const handleBlastDeleteNode = useCallback(
    (nodeId: string) => {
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
    activeBlastGraph.nodes.find((node) => node.id === selectedNodeId) ?? null;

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
          overview={overview}
          audit={audit}
          busy={busy}
          onRetry={() => void loadAll()}
          onNavigate={setActiveTab}
          onOpenAuditEntry={handleOpenAuditEntry}
        />
      )}

      {activeTab === "simulator" && connectionState === "connected" && graph && (
        <DrillPanel graph={graph} onDone={() => void loadAll()} />
      )}

      {/* The scripted scenarios only make sense on the sample map. */}
      {activeTab === "simulator" &&
        (!graph || ["agent_support", "res_prod_db"].every((id) => graph.nodes.some((n) => n.id === id))) && (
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
      )}

      {activeTab === "graph" && (
        <div className="flex h-full min-h-0 overflow-hidden">
          <div className="flex min-w-0 flex-1 flex-col">
            {localGraph && connectionState === "connected" && (
              <div className="flex flex-wrap items-center gap-3 border-b border-[#F59E0B]/50 bg-[#2B1F0B] px-4 py-2 text-[13px] text-[#FCD34D]">
                <span>These edits are only in your browser. The guard is still using the old map.</span>
                <button type="button" disabled={busy} onClick={() => void enforceMap(localGraph)} className="rounded-lg bg-[#E2B96F] px-3 py-1 font-medium text-[#140F05] disabled:opacity-50">
                  Enforce this map
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1">
            <BlastGraph
              graph={activeBlastGraph}
              analysis={blastAnalysis}
              viewMode={blastViewMode}
              selectedNodeId={selectedNodeId}
              selectedEdge={selectedEdge}
              compromisedNodeId={effectiveBlastCompromised}
              sourceBadgeLabel={blastSourceBadgeLabel}
              backendConnected={connectionState === "connected"}
              busy={busy}
              onSelectNode={handleSelectNode}
              onSelectEdge={handleSelectEdge}
              onAssumeCompromised={(nodeId) => {
                setBlastCompromisedNodeId(nodeId);
                setBlastViewMode("before");
              }}
              onOpenEditMap={() => {
                setEditMapInitialTab("nodes");
                setEditMapInitialNodeId(null);
                setEditMapOpen(true);
              }}
              onOpenImportJson={() => setImportJsonOpen(true)}
              onResetDemo={handleBlastResetDemo}
              onRefresh={() => void loadAll()}
            />
            </div>
          </div>
          <RevokePanel
            graph={activeBlastGraph}
            analysis={blastAnalysis}
            viewMode={blastViewMode}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            compromisedNodeId={effectiveBlastCompromised}
            isLocalOverride={isLocalBlastMode}
            busy={busy}
            onChangeViewMode={setBlastViewMode}
            onSelectNode={handleSelectNode}
            onAssumeCompromised={(nodeId) => {
              setBlastCompromisedNodeId(nodeId);
              setBlastViewMode("before");
            }}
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
          <ImportJsonModal
            open={importJsonOpen}
            onClose={() => setImportJsonOpen(false)}
            onImport={handleBlastImportJson}
          />
        </div>
      )}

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
          onRefreshGlobal={() => void loadAll()}
        />
      )}
    </LayoutShell>
  );
}
