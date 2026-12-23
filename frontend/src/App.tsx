import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  const loadSeqRef = useRef(0);
  const simSeqRef = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeqRef.current;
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
      if (seq !== loadSeqRef.current) return;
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