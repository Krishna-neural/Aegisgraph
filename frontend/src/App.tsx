import { useCallback, useEffect, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { AuditPanel } from "./components/AuditPanel";
import { BlastGraph, type SelectedEdgeInfo } from "./components/BlastGraph";
import { DemoLabView } from "./components/DemoLabView";
import { GuardRulesView } from "./components/GuardRulesView";
import { LayoutShell } from "./components/LayoutShell";
import { OverviewView } from "./components/OverviewView";
import { RevocationAnalysisView } from "./components/RevocationAnalysisView";
import { RevokePanel } from "./components/RevokePanel";
import { ScenarioExplorerView } from "./components/ScenarioExplorerView";
import { SettingsView } from "./components/SettingsView";
import { ApiError, api } from "./lib/api";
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

  const selectedNode: GraphNode | null =
    graph?.nodes.find((node) => node.id === selectedNodeId) ?? null;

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

      {activeTab === "simulator" && (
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
          <div className="min-w-0 flex-1">
            {graph ? (
              <BlastGraph
                graph={graph}
                overview={overview}
                selectedNodeId={selectedNodeId}
                selectedEdge={selectedEdge}
                compromisedNodeId={compromisedNodeId}
                simulation={simulation}
                busy={busy}
                onSelectNode={handleSelectNode}
                onSelectEdge={handleSelectEdge}
                onRefresh={() => void loadAll()}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-[#09090B] p-8 text-[13px] text-[#9E9EA9]">
                {connectionState === "connecting"
                  ? "Loading security graph…"
                  : "Backend disconnected. Start Uvicorn on 127.0.0.1:8000 and click Refresh."}
              </div>
            )}
          </div>
          <RevokePanel
            graph={graph}
            overview={overview}
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            compromisedNodeId={compromisedNodeId}
            simulation={simulation}
            busy={busy || connectionState !== "connected"}
            onSelectNode={handleSelectNode}
            onSimulate={(nodeId) => void handleSimulate(nodeId)}
            onApplyRevocation={handleApplyRevocation}
            onReset={() => void handleReset()}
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
