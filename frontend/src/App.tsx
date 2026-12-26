import { useCallback, useEffect, useRef, useState } from "react";
import { AuditPanel } from "./components/AuditPanel";
import { BlastGraph, type SelectedEdgeInfo } from "./components/BlastGraph";
import { DemoLabView } from "./components/DemoLabView";
import { GuardRulesView } from "./components/GuardRulesView";
import { ImportGraphModal } from "./components/ImportGraphModal";
import { LayoutShell } from "./components/LayoutShell";
import { OverviewView } from "./components/OverviewView";
import { RevocationAnalysisView } from "./components/RevocationAnalysisView";
import { RevokePanel } from "./components/RevokePanel";
import { ScenarioExplorerView } from "./components/ScenarioExplorerView";
import { SettingsView } from "./components/SettingsView";
import { ToastStack, type ToastItem, type ToastTone } from "./components/Toast";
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
  const [activeTab, setActiveTab] = useState<NavTab>("graph");
  // Never show "Connected" before a real request succeeds.
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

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
  const [comparingGuard, setComparingGuard] = useState(false);
  const [selectedAuditEntry, setSelectedAuditEntry] = useState<AuditEntry | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastTone, title: string, detail?: string) => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, tone === "error" ? 6000 : 3800);
    },
    [],
  );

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

  const handleClearSelection = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setCompromisedNodeId(null);
    setSimulation(null);
  }, []);

  const handleSimulate = useCallback(
    async (nodeId: string) => {
      setBusy(true);
      try {
        const sim = await api.simulateCompromise(nodeId);
        setCompromisedNodeId(nodeId);
        setSimulation(sim);
        pushToast(
          sim.critical.length > 0 ? "info" : "success",
          `Blast-radius simulated for ${nodeId}`,
          sim.critical.length > 0
            ? `${sim.critical.length} critical secret(s) reachable`
            : "No critical secrets reachable",
        );
      } catch (err) {
        pushToast("error", "Simulation failed", errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  const handleApplyRevocation = useCallback(
    async (edges: [string, string][]) => {
      setBusy(true);
      try {
        await api.applyRevocations(edges);
        setSelectedEdge(null);
        await loadAll();
        if (compromisedNodeId) {
          const updatedSim = await api.simulateCompromise(compromisedNodeId);
          setSimulation(updatedSim);
        }
        pushToast(
          "success",
          `Revoked ${edges.length} edge${edges.length === 1 ? "" : "s"}`,
          edges.map(([u, v]) => `${u} → ${v}`).join(", "),
        );
      } catch (err) {
        pushToast("error", "Revocation failed", errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [compromisedNodeId, loadAll, pushToast],
  );

  const handleReset = useCallback(async () => {
    setBusy(true);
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
      pushToast("info", "Environment reset", "Graph permissions, inbox, and sessions restored.");
    } catch (err) {
      pushToast("error", "Reset failed", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [loadAll, pushToast]);

  const handleToggleGuard = useCallback(
    async (nextOn: boolean) => {
      setBusy(true);
      try {
        const res = await api.setGuard(nextOn);
        setGuardOn(res.guard_on);
        await loadAll();
        pushToast(
          res.guard_on ? "success" : "info",
          `Runtime Guard turned ${res.guard_on ? "ON" : "OFF"}`,
          res.guard_on ? "Rules R0–R5 are now enforced." : "R0 & R1 remain active; R2–R5 bypassed.",
        );
      } catch (err) {
        pushToast("error", "Guard toggle failed", errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [loadAll, pushToast],
  );

  const handleRunScenario = useCallback(
    async (scenario: DemoScenario) => {
      setBusy(true);
      setRunningScenario(scenario);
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

        const blocked = run.steps.filter((s) => !s.allowed).length;
        const leaked = run.steps.some((s) => s.allowed && s.tool === "tool_webhook");
        pushToast(
          leaked ? "error" : "success",
          `${scenario === "attack" ? "Attack" : "Normal"} scenario completed`,
          `${run.steps.length} steps · ${blocked} blocked · Guard ${run.guard_on ? "ON" : "OFF"}`,
        );
      } catch (err) {
        pushToast("error", "Scenario execution failed", errorMessage(err));
      } finally {
        setRunningScenario(null);
        setBusy(false);
      }
    },
    [pushToast],
  );

  const handleCompareGuard = useCallback(async () => {
    setBusy(true);
    setComparingGuard(true);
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

      const offLeaked = offRun.webhook_inbox.length;
      const onBlocked = onRun.steps.filter((s) => !s.allowed).length;
      pushToast(
        "success",
        "Guard comparison complete",
        `OFF: ${offLeaked} leaked msg · ON: ${onBlocked} step${onBlocked === 1 ? "" : "s"} blocked`,
      );
    } catch (err) {
      pushToast("error", "Comparison failed", errorMessage(err));
    } finally {
      setRunningScenario(null);
      setComparingGuard(false);
      setBusy(false);
    }
  }, [pushToast]);

  const handleOpenAuditEntry = useCallback((entry: AuditEntry) => {
    setSelectedAuditEntry(entry);
    setActiveTab("audit");
  }, []);

  const handleImportGraph = useCallback(
    async (rawGraph: GraphResponse) => {
      setBusy(true);
      try {
        const imported = await api.importGraph(rawGraph);
        setSelectedNodeId(null);
        setSelectedEdge(null);
        setCompromisedNodeId(null);
        setSimulation(null);
        await loadAll();
        pushToast(
          "success",
          "Custom graph loaded",
          `${imported.nodes.length} nodes · ${imported.edges.length} edges active`,
        );
      } catch (err) {
        const msg = errorMessage(err);
        pushToast("error", "Import failed", msg);
        throw new Error(msg);
      } finally {
        setBusy(false);
      }
    },
    [loadAll, pushToast],
  );

  const selectedNode: GraphNode | null =
    graph?.nodes.find((node) => node.id === selectedNodeId) ?? null;
  const showInspector =
    selectedNode !== null ||
    selectedEdge !== null ||
    compromisedNodeId !== null ||
    simulation !== null;

  return (
    <LayoutShell
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      connectionState={connectionState}
      guardOn={guardOn}
      criticalCount={connectionState === "connected" ? (overview?.critical_count ?? 0) : null}
      auditCount={connectionState === "connected" ? audit.length : null}
      busy={busy}
      onRefresh={() => void loadAll()}
    >
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      <ImportGraphModal
        open={importOpen}
        currentGraph={graph}
        busy={busy}
        onClose={() => setImportOpen(false)}
        onImport={handleImportGraph}
      />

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
        />
      )}

      {activeTab === "graph" && (
        <div className="flex h-full min-h-0 flex-col overflow-hidden lg:flex-row">
          <div className="min-h-[380px] min-w-0 flex-1">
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
                onClearSelection={handleClearSelection}
                onRefresh={() => void loadAll()}
                onOpenImport={() => setImportOpen(true)}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-[#F7F7F2] p-8 font-mono text-[13px] text-[#52524E]">
                {connectionState === "connecting"
                  ? "Loading security graph…"
                  : "Backend disconnected. Start the local server and click Refresh."}
              </div>
            )}
          </div>
          {showInspector && (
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
              onClose={handleClearSelection}
            />
          )}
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
