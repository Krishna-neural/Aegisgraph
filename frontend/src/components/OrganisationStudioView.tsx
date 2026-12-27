import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Code2,
  Download,
  GitBranch,
  KeyRound,
  Laptop,
  Lock,
  Plus,
  Redo2,
  Save,
  Scissors,
  Search,
  ShieldAlert,
  Trash2,
  Undo2,
  Upload,
  User,
  Wrench,
  Zap,
} from "lucide-react";
import { studioApi } from "../lib/studioApi";
import type { ConnectionState, GraphNode, GraphResponse, GraphSourceResponse, NodeType } from "../types/api";
import type {
  DepartmentMeta,
  OrganisationDetail,
  OrganisationSummary,
  RemediationPreview,
  StudioAnalysis,
  StudioValidationResult,
} from "../types/studio";
import { ConfirmDialog } from "./ConfirmDialog";
import { CutImpactList } from "./CutImpactList";
import { StatusBadge } from "./StatusBadge";

const NODE_TYPES_ORDER: NodeType[] = ["user", "device", "agent", "token", "tool", "secret"];

const TYPE_META: Record<NodeType, { label: string; color: string; bg: string; icon: typeof User }> = {
  user: { label: "User", color: "#93C5FD", bg: "#142033", icon: User },
  device: { label: "Device", color: "#CBD5E1", bg: "#1B1E26", icon: Laptop },
  agent: { label: "Agent", color: "#E2B96F", bg: "#261E11", icon: Bot },
  token: { label: "Token", color: "#C4B5FD", bg: "#1E1630", icon: KeyRound },
  tool: { label: "Tool", color: "#7DD3FC", bg: "#11222C", icon: Wrench },
  secret: { label: "Secret", color: "#FCA5A5", bg: "#2B1418", icon: ShieldAlert },
};

interface BuilderNodeData extends Record<string, unknown> {
  node: GraphNode;
  compact: boolean;
  department?: string;
  selectedNode?: boolean;
}

function StudioNode({ data }: NodeProps<Node<BuilderNodeData>>) {
  const meta = TYPE_META[data.node.type];
  const Icon = meta.icon;
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 shadow-sm transition-colors ${
        data.selectedNode ? "border-[#E2B96F] ring-2 ring-[#E2B96F]/30" : "border-white/[0.12]"
      }`}
      style={{ backgroundColor: meta.bg, width: data.compact ? 148 : 204 }}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !bg-[#E2B96F]" />
      <div className="flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: meta.color }} />
        <span className="truncate font-mono text-[12px] font-medium text-[#FAFAFA]">
          {data.compact ? data.node.id : data.node.label || data.node.id}
        </span>
      </div>
      {!data.compact && (
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-[#9E9EA9]">
          <span className="truncate font-mono">{data.node.id}</span>
          {data.node.sensitivity === "critical" && (
            <span className="rounded bg-[#EF4444]/20 px-1 text-[#FCA5A5]">critical</span>
          )}
          {data.node.untrusted_input && (
            <span className="rounded bg-[#F59E0B]/20 px-1 text-[#FCD34D]">untrusted</span>
          )}
          {data.node.external && (
            <span className="rounded bg-[#E2B96F]/20 px-1 text-[#E2B96F]">external</span>
          )}
          {data.department && (
            <span className="rounded bg-white/[0.08] px-1 text-[#D4D4D8]">{data.department}</span>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !bg-[#E2B96F]" />
    </div>
  );
}

const STUDIO_NODE_TYPES = { studioNode: StudioNode };

function computeLayeredPositions(graph: GraphResponse): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  const compact = graph.nodes.length > 60;
  const colGap = compact ? 175 : 230;
  const rowGap = compact ? 48 : 84;
  const buckets = new Map<NodeType, GraphNode[]>();
  NODE_TYPES_ORDER.forEach((t) => buckets.set(t, []));
  for (const n of graph.nodes) {
    buckets.get(n.type)?.push(n);
  }
  NODE_TYPES_ORDER.forEach((t, colIdx) => {
    const list = (buckets.get(t) ?? []).sort((a, b) => a.id.localeCompare(b.id));
    const maxRows = compact ? 18 : 10;
    list.forEach((node, idx) => {
      const subCol = Math.floor(idx / maxRows);
      const row = idx % maxRows;
      pos.set(node.id, { x: colIdx * colGap + subCol * 155, y: row * rowGap });
    });
  });
  return pos;
}

interface OrganisationStudioViewProps {
  connectionState: ConnectionState;
  graphSource: GraphSourceResponse | null;
  selectedOrgId: string;
  selectedVersionId: string;
  onSelectOrg: (orgId: string) => void;
  onSelectVersion: (versionId: string) => void;
  onActivated: () => Promise<void>;
  onJumpToSimulation: (orgId: string, versionId: string) => void;
}

function StudioInner({
  connectionState,
  graphSource,
  selectedOrgId,
  selectedVersionId,
  onSelectOrg: setSelectedOrgId,
  onSelectVersion: setSelectedVersionId,
  onActivated,
  onJumpToSimulation,
}: OrganisationStudioViewProps) {
  const { fitView } = useReactFlow();
  const connected = connectionState === "connected";
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastVersionRef = useRef<string>(selectedVersionId);
  const measuredRef = useRef<Map<string, { width: number; height: number }>>(new Map());
  const prevCompactRef = useRef<boolean>(false);
  const prevOrgRef = useRef<string>(selectedOrgId);

  const [orgs, setOrgs] = useState<OrganisationSummary[]>([]);
  const [orgDetail, setOrgDetail] = useState<OrganisationDetail | null>(null);

  // Shared canonical draft state for Visual <-> JSON bidirectional sync.
  const [draftGraph, setDraftGraph] = useState<GraphResponse>({ nodes: [], edges: [] });
  const [draftJson, setDraftJson] = useState<string>('{\n  "nodes": [],\n  "edges": []\n}');
  const [jsonDirtyInvalid, setJsonDirtyInvalid] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [historyPast, setHistoryPast] = useState<GraphResponse[]>([]);
  const [historyFuture, setHistoryFuture] = useState<GraphResponse[]>([]);

  const [editorMode, setEditorMode] = useState<"visual" | "json">("visual");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<Set<NodeType>>(new Set(NODE_TYPES_ORDER));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgePair, setSelectedEdgePair] = useState<[string, string] | null>(null);

  const [validation, setValidation] = useState<StudioValidationResult | null>(null);
  const [analysis, setAnalysis] = useState<StudioAnalysis | null>(null);
  const [preview, setPreview] = useState<RemediationPreview | null>(null);
  const [approveChecked, setApproveChecked] = useState(false);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgDesc, setNewOrgDesc] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [saveSummary, setSaveSummary] = useState("");
  const [newDeptName, setNewDeptName] = useState("");
  const [showAnalysisPanel, setShowAnalysisPanel] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const isVersionUsedInApp = useCallback(
    (graphLabel: string | undefined) =>
      Boolean(
        graphLabel &&
          graphSource &&
          graphSource.mode === "uploaded" &&
          graphSource.label === graphLabel,
      ),
    [graphSource],
  );

  const loadOrgs = useCallback(async (preferOrgId?: string) => {
    const list = await studioApi.listOrgs();
    setOrgs(list);
    if (list.length === 0) {
      setOrgDetail(null);
      return;
    }
    const target =
      preferOrgId && list.some((o) => o.organisation_id === preferOrgId)
        ? preferOrgId
        : list.some((o) => o.organisation_id === selectedOrgId)
          ? selectedOrgId
          : list[0].organisation_id;
    setSelectedOrgId(target);
  }, [selectedOrgId, setSelectedOrgId]);

  const loadOrgDetail = useCallback(async (orgId: string, versionId?: string) => {
    const detail = await studioApi.getOrg(orgId);
    setOrgDetail(detail);
    const chosenVerId =
      versionId && detail.versions.some((v) => v.graph_version_id === versionId)
        ? versionId
        : detail.active_version_id ?? detail.versions[detail.versions.length - 1]?.graph_version_id ?? "";
    lastVersionRef.current = chosenVerId;
    setSelectedVersionId(chosenVerId);
    if (chosenVerId) {
      const ver = await studioApi.getVersion(orgId, chosenVerId);
      setDraftGraph(ver.graph);
      setDraftJson(JSON.stringify(ver.graph, null, 2));
      setDirty(false);
      setJsonDirtyInvalid(false);
      setHistoryPast([]);
      setHistoryFuture([]);
      setValidation(null);
      setPreview(null);
      setApproveChecked(false);
      try {
        const an = await studioApi.analyzeVersion(orgId, chosenVerId);
        setAnalysis(an);
      } catch {
        setAnalysis(null);
      }
    } else {
      const empty = { nodes: [], edges: [] };
      setDraftGraph(empty);
      setDraftJson(JSON.stringify(empty, null, 2));
      setDirty(false);
      setAnalysis(null);
    }
  }, [setSelectedVersionId]);

  useEffect(() => {
    if (!connected) return;
    void loadOrgs().catch((err) => setErrorMsg(err instanceof Error ? err.message : "Failed to load organisations"));
  }, [connected, loadOrgs]);

  useEffect(() => {
    if (!connected || !selectedOrgId) return;
    void loadOrgDetail(selectedOrgId, lastVersionRef.current || undefined).catch((err) =>
      setErrorMsg(err instanceof Error ? err.message : "Failed to load organisation"),
    );
  }, [connected, selectedOrgId, loadOrgDetail]);

  const commitDraftGraph = useCallback(
    (next: GraphResponse) => {
      setHistoryPast((prev) => [...prev.slice(-24), draftGraph]);
      setHistoryFuture([]);
      setDraftGraph(next);
      setDraftJson(JSON.stringify(next, null, 2));
      setDirty(true);
      setJsonDirtyInvalid(false);
      setValidation(null);
    },
    [draftGraph],
  );

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [draftGraph, ...f.slice(0, 24)]);
    setDraftGraph(previous);
    setDraftJson(JSON.stringify(previous, null, 2));
    setDirty(true);
    setJsonDirtyInvalid(false);
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-24), draftGraph]);
    setDraftGraph(next);
    setDraftJson(JSON.stringify(next, null, 2));
    setDirty(true);
    setJsonDirtyInvalid(false);
  };

  const handleJsonChange = (text: string) => {
    setDraftJson(text);
    setDirty(true);
    try {
      const parsed = JSON.parse(text) as unknown;
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        Array.isArray((parsed as { nodes?: unknown }).nodes) &&
        Array.isArray((parsed as { edges?: unknown }).edges)
      ) {
        setDraftGraph(parsed as GraphResponse);
        setJsonDirtyInvalid(false);
      } else {
        setJsonDirtyInvalid(true);
      }
    } catch {
      setJsonDirtyInvalid(true);
    }
  };

  const handleAddNode = (type: NodeType) => {
    let idx = draftGraph.nodes.length + 1;
    let id = `${type}_${idx}`;
    const existing = new Set(draftGraph.nodes.map((n) => n.id));
    while (existing.has(id)) {
      idx += 1;
      id = `${type}_${idx}`;
    }
    const newNode: GraphNode = {
      id,
      label: `${TYPE_META[type].label} ${idx}`,
      type,
      ...(type === "secret" ? { sensitivity: "medium" } : {}),
      ...(type === "tool" ? { untrusted_input: true, external: true, private_data: true, allow: [] } : {}),
    };
    commitDraftGraph({ nodes: [...draftGraph.nodes, newNode], edges: draftGraph.edges });
    setSelectedNodeId(id);
    setSelectedEdgePair(null);
  };

  const handleUpdateNode = (oldId: string, patch: Partial<GraphNode>) => {
    const newId = patch.id !== undefined ? patch.id.trim() : oldId;
    const nodes = draftGraph.nodes.map((n) => (n.id === oldId ? { ...n, ...patch, id: newId } : n));
    const edges =
      newId !== oldId
        ? draftGraph.edges.map((e) => ({
            ...e,
            source: e.source === oldId ? newId : e.source,
            target: e.target === oldId ? newId : e.target,
          }))
        : draftGraph.edges;
    commitDraftGraph({ nodes, edges });
    if (newId !== oldId) setSelectedNodeId(newId);
  };

  const handleDeleteNode = (nodeId: string) => {
    commitDraftGraph({
      nodes: draftGraph.nodes.filter((n) => n.id !== nodeId),
      edges: draftGraph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
    });
    setSelectedNodeId(null);
  };

  const handleConnect = (conn: Connection) => {
    if (!conn.source || !conn.target) return;
    if (draftGraph.edges.some((e) => e.source === conn.source && e.target === conn.target)) {
      setErrorMsg(`Edge '${conn.source}' → '${conn.target}' already exists.`);
      return;
    }
    commitDraftGraph({
      nodes: draftGraph.nodes,
      edges: [...draftGraph.edges, { source: conn.source, target: conn.target, revocable: true }],
    });
  };

  const handleUpdateEdge = (
    source: string,
    target: string,
    patch: { revocable?: boolean; required?: boolean },
  ) => {
    commitDraftGraph({
      nodes: draftGraph.nodes,
      edges: draftGraph.edges.map((e) =>
        e.source === source && e.target === target ? { ...e, ...patch } : e,
      ),
    });
  };

  const handleDeleteEdge = (source: string, target: string) => {
    commitDraftGraph({
      nodes: draftGraph.nodes,
      edges: draftGraph.edges.filter((e) => !(e.source === source && e.target === target)),
    });
    setSelectedEdgePair(null);
  };

  const handleValidate = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await studioApi.validate(
        editorMode === "json" ? { raw_text: draftJson } : { graph: draftGraph },
      );
      setValidation(res);
      if (res.valid) {
        setStatusMsg(`Valid graph (${res.nodes} nodes, ${res.edges} edges, hash ${res.canonical_graph_hash?.slice(0, 8)}).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Validation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveVersion = async () => {
    if (!orgDetail) return;
    if (jsonDirtyInvalid) {
      setErrorMsg("Fix JSON syntax errors before saving a new graph version.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const val = await studioApi.validate({ raw_text: draftJson });
      setValidation(val);
      if (!val.valid) {
        setErrorMsg(val.error ?? "Graph validation failed");
        return;
      }
      const saved = await studioApi.saveVersion(orgDetail.organisation_id, {
        graph: JSON.parse(draftJson) as GraphResponse,
        parent_version_id: selectedVersionId || null,
        change_summary: saveSummary.trim() || "Saved draft from My Organisation.",
      });
      setSaveSummary("");
      setStatusMsg(`Saved version v${saved.version_number} (${saved.canonical_graph_hash.slice(0, 8)}).`);
      await loadOrgs(orgDetail.organisation_id);
      await loadOrgDetail(orgDetail.organisation_id, saved.graph_version_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save version");
    } finally {
      setBusy(false);
    }
  };

  const handleActivate = async () => {
    if (!orgDetail || !selectedVersionId) return;
    if (dirty) {
      setErrorMsg("Save your draft as a new version before activating.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await studioApi.activateVersion(orgDetail.organisation_id, selectedVersionId);
      setStatusMsg(`Activated ${res.graph_label} (${res.canonical_graph_hash.slice(0, 8)}) for both Test Lab and Guard.`);
      await onActivated();
      await loadOrgs(orgDetail.organisation_id);
      await loadOrgDetail(orgDetail.organisation_id, selectedVersionId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Activation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrg = async () => {
    if (!newOrgName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const starter: GraphResponse = {
        nodes: [
          { id: "agent_1", label: "Starter Agent", type: "agent" },
          { id: "tool_ticket", label: "Read Ticket", type: "tool", untrusted_input: true, external: false, private_data: false },
        ],
        edges: [{ source: "agent_1", target: "tool_ticket", revocable: true }],
      };
      const created = await studioApi.createOrg({
        name: newOrgName.trim(),
        description: newOrgDesc.trim(),
        initial_graph: starter,
      });
      setCreateOpen(false);
      setNewOrgName("");
      setNewOrgDesc("");
      setStatusMsg(`Created organisation '${created.name}'.`);
      lastVersionRef.current = created.active_version_id ?? "";
      setSelectedVersionId(created.active_version_id ?? "");
      await loadOrgs(created.organisation_id);
      await loadOrgDetail(created.organisation_id, created.active_version_id ?? undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create organisation");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOrg = async () => {
    if (!orgDetail) return;
    setBusy(true);
    try {
      await studioApi.deleteOrg(orgDetail.organisation_id);
      setDeleteOpen(false);
      lastVersionRef.current = "";
      setSelectedVersionId("");
      setStatusMsg(`Deleted organisation '${orgDetail.name}'. Audit evidence preserved.`);
      await loadOrgs();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAddDepartment = async () => {
    if (!orgDetail || !newDeptName.trim()) return;
    const nextDepts: DepartmentMeta[] = [
      ...orgDetail.departments,
      { id: `dept_${Date.now()}`, name: newDeptName.trim(), node_ids: [] },
    ];
    try {
      const updated = await studioApi.updateMetadata(orgDetail.organisation_id, {
        departments: nextDepts,
      });
      setOrgDetail(updated);
      setNewDeptName("");
      setStatusMsg("Added department visual grouping (canonical graph hash unchanged).");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to add department");
    }
  };

  const handleToggleNodeDept = async (nodeId: string, deptId: string) => {
    if (!orgDetail) return;
    const nextDepts = orgDetail.departments.map((d) => {
      const has = d.node_ids.includes(nodeId);
      if (d.id === deptId) {
        return {
          ...d,
          node_ids: has ? d.node_ids.filter((x) => x !== nodeId) : [...d.node_ids, nodeId],
        };
      }
      return d;
    });
    try {
      const updated = await studioApi.updateMetadata(orgDetail.organisation_id, {
        departments: nextDepts,
      });
      setOrgDetail(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update department");
    }
  };

  const handlePreviewRemediation = async (edges?: [string, string][]) => {
    if (!orgDetail || !selectedVersionId) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const pv = await studioApi.previewRemediation(
        orgDetail.organisation_id,
        selectedVersionId,
        edges ? { edges } : {},
      );
      setPreview(pv);
      setApproveChecked(false);
      setShowAnalysisPanel(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyRemediation = async () => {
    if (!orgDetail || !selectedVersionId || !preview || !approveChecked) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await studioApi.applyRemediation(
        orgDetail.organisation_id,
        selectedVersionId,
        { edges: preview.proposed_edges, approved: true, activate: true },
      );
      setStatusMsg(
        `Applied approved remediation -> new version v${res.after_version.version_number} (${res.after_version.canonical_graph_hash.slice(0, 8)}). Previous version preserved.`,
      );
      setPreview(null);
      setApproveChecked(false);
      await onActivated();
      await loadOrgs(orgDetail.organisation_id);
      await loadOrgDetail(orgDetail.organisation_id, res.after_version.graph_version_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Apply remediation failed");
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([draftJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${orgDetail?.name.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "org"}_graph.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleJsonChange(text);
    setEditorMode("json");
    e.target.value = "";
  };

  const nodeDeptMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of orgDetail?.departments ?? []) {
      for (const nid of d.node_ids) map.set(nid, d.name);
    }
    return map;
  }, [orgDetail]);

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    for (const ch of changes) {
      if (
        ch.type === "dimensions" &&
        ch.dimensions &&
        ch.dimensions.width > 0 &&
        ch.dimensions.height > 0
      ) {
        measuredRef.current.set(ch.id, {
          width: ch.dimensions.width,
          height: ch.dimensions.height,
        });
      }
    }
  }, []);

  const rfElements = useMemo(() => {
    const q = search.trim().toLowerCase();
    const compact = draftGraph.nodes.length > 60;
    if (prevCompactRef.current !== compact || prevOrgRef.current !== selectedOrgId) {
      measuredRef.current.clear();
      prevCompactRef.current = compact;
      prevOrgRef.current = selectedOrgId;
    }
    const positions = computeLayeredPositions(draftGraph);
    const visibleNodes = draftGraph.nodes.filter(
      (n) =>
        typeFilter.has(n.type) &&
        (!q || n.id.toLowerCase().includes(q) || (n.label ?? "").toLowerCase().includes(q)),
    );
    const visIds = new Set(visibleNodes.map((n) => n.id));
    const nodes: Node<BuilderNodeData>[] = visibleNodes.map((n) => {
      const measured = measuredRef.current.get(n.id);
      return {
        id: n.id,
        type: "studioNode",
        position: positions.get(n.id) ?? { x: 0, y: 0 },
        initialWidth: compact ? 148 : 204,
        initialHeight: compact ? 36 : 58,
        ...(measured ? { measured } : {}),
        data: {
          node: n,
          compact,
          department: nodeDeptMap.get(n.id),
          selectedNode: n.id === selectedNodeId,
        },
      };
    });
    const edges: Edge[] = draftGraph.edges
      .filter((e) => visIds.has(e.source) && visIds.has(e.target))
      .map((e) => {
        const isSel = selectedEdgePair?.[0] === e.source && selectedEdgePair?.[1] === e.target;
        const edgeColor = isSel
          ? "#E2B96F"
          : !e.revocable
            ? "#EF4444"
            : e.required
              ? "#F59E0B"
              : "#71717A";
        return {
          id: `${e.source}->${e.target}`,
          source: e.source,
          target: e.target,
          markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: edgeColor },
          style: {
            stroke: edgeColor,
            strokeWidth: isSel ? 2.4 : e.required ? 2 : 1.4,
            strokeDasharray: e.revocable ? "5 3" : undefined,
          },
        };
      });
    return { nodes, edges };
  }, [draftGraph, search, typeFilter, selectedNodeId, selectedEdgePair, nodeDeptMap, selectedOrgId]);

  const selectedNode = draftGraph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge =
    selectedEdgePair
      ? draftGraph.edges.find(
          (e) => e.source === selectedEdgePair[0] && e.target === selectedEdgePair[1],
        ) ?? null
      : null;

  useEffect(() => {
    if (editorMode !== "visual" || rfElements.nodes.length === 0) return;
    let inner = 0;
    const raf = window.requestAnimationFrame(() => {
      inner = window.setTimeout(() => {
        void fitView({ padding: 0.06, duration: 150 });
      }, 60);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(inner);
    };
  }, [editorMode, selectedOrgId, selectedVersionId, rfElements.nodes.length, inspectorOpen, fitView]);

  if (!connected) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-[13px] text-[#9E9EA9]">
        {connectionState === "unauthorized"
          ? "AegisGraph is running, but this tab has no access code. Open the link shown in the terminal where you ran python start.py."
          : "Backend disconnected. Start Uvicorn to open My Organisation."}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#09090B]">
      {/* Top Studio Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#25252B] bg-[#0C0C0F] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Building2 className="h-4 w-4 text-[#E2B96F]" />
          <select
            aria-label="Select organisation"
            value={selectedOrgId}
            onChange={(e) => {
              lastVersionRef.current = "";
              setSelectedVersionId("");
              setSelectedOrgId(e.target.value);
            }}
            className="h-8 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 text-[12px] font-medium text-[#FAFAFA] focus:border-[#E2B96F] focus:outline-none"
          >
            {orgs.map((o) => (
              <option key={o.organisation_id} value={o.organisation_id}>
                {o.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 text-[12px] text-[#E2B96F] hover:bg-[#1E1E24]"
          >
            <Plus className="h-3.5 w-3.5" />
            New org
          </button>
          <select
            aria-label="Select graph version"
            value={selectedVersionId}
            onChange={(e) => {
              lastVersionRef.current = e.target.value;
              setSelectedVersionId(e.target.value);
              if (orgDetail) void loadOrgDetail(orgDetail.organisation_id, e.target.value);
            }}
            className="h-8 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 font-mono text-[11px] text-[#D4D4D8] focus:border-[#E2B96F] focus:outline-none"
          >
            {(orgDetail?.versions ?? []).map((v) => {
              const usedInApp = isVersionUsedInApp(v.graph_label);
              const isOrgDefault = v.graph_version_id === orgDetail?.active_version_id;
              const tag = usedInApp
                ? " (active)"
                : isOrgDefault
                  ? " (saved default)"
                  : " (older version)";
              return (
                <option key={v.graph_version_id} value={v.graph_version_id}>
                  v{v.version_number} · {v.canonical_graph_hash.slice(0, 8)}
                  {tag}
                </option>
              );
            })}
          </select>
          {orgDetail && (
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              aria-label="Delete organisation"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#9E9EA9] hover:border-[#EF4444]/60 hover:text-[#FCA5A5]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-lg border border-[#25252B] bg-[#16161A] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setEditorMode("visual")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                editorMode === "visual" ? "bg-[#E2B96F] text-[#140F05]" : "text-[#9E9EA9] hover:text-[#FAFAFA]"
              }`}
            >
              <GitBranch className="h-3 w-3" />
              Visual
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("json")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                editorMode === "json" ? "bg-[#E2B96F] text-[#140F05]" : "text-[#9E9EA9] hover:text-[#FAFAFA]"
              }`}
            >
              <Code2 className="h-3 w-3" />
              JSON
            </button>
          </div>

          <button
            type="button"
            disabled={historyPast.length === 0}
            onClick={handleUndo}
            aria-label="Undo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#D4D4D8] disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={historyFuture.length === 0}
            onClick={handleRedo}
            aria-label="Redo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#25252B] bg-[#16161A] text-[#D4D4D8] disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleValidate()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#25252B] bg-[#16161A] px-2.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1E1E24] disabled:opacity-45"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E]" />
            Validate
          </button>
          <button
            type="button"
            disabled={busy || !orgDetail}
            onClick={() => void handleSaveVersion()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2B96F]/50 bg-[#E2B96F]/10 px-2.5 text-[12px] font-medium text-[#E2B96F] hover:bg-[#E2B96F]/20 disabled:opacity-45"
          >
            <Save className="h-3.5 w-3.5" />
            Save version
          </button>
          <button
            type="button"
            disabled={busy || !selectedVersionId || dirty}
            onClick={() => void handleActivate()}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#E2B96F] px-3 text-[12px] font-semibold text-[#140F05] hover:opacity-90 disabled:opacity-45"
          >
            <Zap className="h-3.5 w-3.5" />
            Activate
          </button>
          <button
            type="button"
            onClick={() => {
              if (inspectorOpen && showAnalysisPanel) {
                setInspectorOpen(false);
                setShowAnalysisPanel(false);
              } else {
                setInspectorOpen(true);
                setShowAnalysisPanel(true);
              }
            }}
            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] hover:bg-[#1E1E24] ${
              inspectorOpen && showAnalysisPanel
                ? "border-[#E2B96F]/60 bg-[#E2B96F]/15 text-[#F5DFB0]"
                : "border-[#25252B] bg-[#16161A] text-[#D4D4D8]"
            }`}
          >
            <Scissors className="h-3.5 w-3.5 text-[#E2B96F]" />
            Analysis
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAnalysisPanel(false);
              setInspectorOpen((v) => !v);
            }}
            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] hover:bg-[#1E1E24] ${
              inspectorOpen && !showAnalysisPanel
                ? "border-[#E2B96F]/60 bg-[#E2B96F]/15 text-[#F5DFB0]"
                : "border-[#25252B] bg-[#16161A] text-[#D4D4D8]"
            }`}
          >
            Details
          </button>
        </div>
      </header>

      {(errorMsg || statusMsg) && (
        <div
          className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-[12px] ${
            errorMsg
              ? "border-[#EF4444]/40 bg-[#2C1116] text-[#FCA5A5]"
              : "border-[#22C55E]/30 bg-[#0D1A15] text-[#86EFAC]"
          }`}
        >
          <span>{errorMsg ?? statusMsg}</span>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className="text-[11px] opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {/* Left Palette & Departments */}
        <aside className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-b border-[#25252B] bg-[#0C0C0F] p-2.5 md:w-[172px] md:border-b-0 md:border-r">
          <div>
            <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-[#9E9EA9]">
              Add node
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {NODE_TYPES_ORDER.map((type) => {
                const meta = TYPE_META[type];
                const Icon = meta.icon;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleAddNode(type)}
                    className="flex items-center gap-1.5 rounded-md border border-[#25252B] bg-[#16161A] px-2 py-1.5 text-[11px] text-[#E4E4E7] hover:border-[#E2B96F]/60"
                  >
                    <Icon className="h-3 w-3 shrink-0" style={{ color: meta.color }} />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-[#9E9EA9]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search nodes…"
                className="w-full rounded-md border border-[#25252B] bg-[#16161A] py-1.5 pl-7 pr-2 text-[11px] text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E2B96F] focus:outline-none"
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-1">
              {NODE_TYPES_ORDER.map((t) => {
                const on = typeFilter.has(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() =>
                      setTypeFilter((prev) => {
                        const next = new Set(prev);
                        if (next.has(t)) next.delete(t);
                        else next.add(t);
                        return next;
                      })
                    }
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      on ? "bg-white/[0.1] text-[#FAFAFA]" : "bg-white/[0.02] text-[#71717A]"
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#25252B] pt-3">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#9E9EA9]">
              Departments (visual only)
            </div>
            <p className="mt-0.5 text-[10px] leading-3.5 text-[#71717A]">
              Grouping metadata only — never creates permissions or alters graph hash.
            </p>
            <div className="mt-2 flex gap-1">
              <input
                type="text"
                value={newDeptName}
                onChange={(e) => setNewDeptName(e.target.value)}
                placeholder="Dept name"
                className="min-w-0 flex-1 rounded-md border border-[#25252B] bg-[#16161A] px-2 py-1 text-[11px] text-[#F4F4F5]"
              />
              <button
                type="button"
                onClick={() => void handleAddDepartment()}
                className="rounded-md bg-[#1E1E24] px-2 text-[11px] text-[#E2B96F] hover:bg-[#27272A]"
              >
                Add
              </button>
            </div>
            <div className="mt-2 space-y-1">
              {(orgDetail?.departments ?? []).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded border border-[#25252B] bg-[#16161A] px-2 py-1 text-[11px]"
                >
                  <span className="truncate text-[#E4E4E7]">{d.name}</span>
                  <span className="font-mono text-[10px] text-[#9E9EA9]">{d.node_ids.length}</span>
                </div>
              ))}
            </div>
          </div>

          {selectedVersionId && orgDetail && (
            <button
              type="button"
              onClick={() => onJumpToSimulation(orgDetail.organisation_id, selectedVersionId)}
              className="mt-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2B96F]/40 bg-[#E2B96F]/10 px-2.5 py-2 text-[11px] font-medium text-[#E2B96F] hover:bg-[#E2B96F]/20"
            >
              <Zap className="h-3.5 w-3.5" />
              Simulate in Lab
            </button>
          )}
        </aside>

        {/* Center Canvas or JSON Editor */}
        <div className="relative min-h-[360px] min-w-0 flex-1">
          {editorMode === "visual" ? (
            <ReactFlow
              nodes={rfElements.nodes}
              edges={rfElements.edges}
              nodeTypes={STUDIO_NODE_TYPES}
              onNodesChange={handleNodesChange}
              fitView
              fitViewOptions={{ padding: 0.06 }}
              minZoom={0.2}
              onNodeClick={(_e, node) => {
                setSelectedNodeId(node.id);
                setSelectedEdgePair(null);
                setShowAnalysisPanel(false);
                setInspectorOpen(true);
              }}
              onEdgeClick={(_e, edge) => {
                setSelectedEdgePair([edge.source, edge.target]);
                setSelectedNodeId(null);
                setShowAnalysisPanel(false);
                setInspectorOpen(true);
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgePair(null);
                setInspectorOpen(false);
              }}
              onConnect={handleConnect}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="rgba(255,255,255,0.06)" />
              <Controls showInteractive={false} />
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                bgColor="#0C0C0F"
                maskColor="rgba(9,9,11,0.72)"
                style={{ width: 132, height: 88 }}
              />
            </ReactFlow>
          ) : (
            <div className="flex h-full flex-col bg-[#09090B] p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#E4E4E7]">
                  Shared canonical graph JSON (synchronised with Visual builder)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        setDraftJson(JSON.stringify(JSON.parse(draftJson), null, 2));
                        setErrorMsg(null);
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : "Cannot format invalid JSON");
                      }
                    }}
                    className="rounded border border-[#25252B] bg-[#16161A] px-2.5 py-1 text-[11px] text-[#E4E4E7] hover:bg-[#1E1E24]"
                  >
                    Format
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => void handleImportFile(e)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded border border-[#25252B] bg-[#16161A] px-2.5 py-1 text-[11px] text-[#E4E4E7] hover:bg-[#1E1E24]"
                  >
                    <Upload className="h-3 w-3" />
                    Import JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1 rounded border border-[#25252B] bg-[#16161A] px-2.5 py-1 text-[11px] text-[#E4E4E7] hover:bg-[#1E1E24]"
                  >
                    <Download className="h-3 w-3" />
                    Export JSON
                  </button>
                </div>
              </div>
              <textarea
                aria-label="Organisation graph JSON editor"
                value={draftJson}
                onChange={(e) => handleJsonChange(e.target.value)}
                spellCheck={false}
                className="min-h-0 flex-1 resize-none rounded-xl border border-[#25252B] bg-[#101013] p-4 font-mono text-[12px] leading-5 text-[#F4F4F5] focus:border-[#E2B96F] focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Right Properties / Analysis Panel (collapsible for spacious 1366x768 canvas) */}
        {inspectorOpen && (
        <aside className="flex max-h-[42vh] w-full shrink-0 flex-col gap-3 overflow-y-auto border-t border-[#25252B] bg-[#0C0C0F] p-4 text-[12px] md:max-h-none md:w-[296px] md:border-l md:border-t-0">
          <div className="flex items-center justify-between border-b border-[#25252B] pb-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#9E9EA9]">
              {showAnalysisPanel ? "Map analysis" : "Details"}
            </span>
            <button
              type="button"
              aria-label="Close inspector"
              onClick={() => setInspectorOpen(false)}
              className="rounded px-1.5 py-0.5 text-[11px] text-[#9E9EA9] hover:bg-white/[0.08] hover:text-[#FAFAFA]"
            >
              Close
            </button>
          </div>
          {validation && !validation.valid && (
            <div className="rounded-lg border border-[#EF4444]/50 bg-[#2C1116] p-3 text-[#FCA5A5]">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                {validation.category ?? "validation_error"}
              </div>
              <p className="mt-1 break-words text-[11px]">{validation.error}</p>
              {validation.target && (
                <p className="mt-1 font-mono text-[10px] text-[#FCD34D]">
                  Target: {validation.target}
                </p>
              )}
              {validation.line !== null && (
                <p className="font-mono text-[10px] text-[#FCD34D]">
                  Line {validation.line}, Column {validation.column}
                </p>
              )}
              {validation.suggestion && (
                <p className="mt-1 text-[11px] text-[#E4E4E7]">{validation.suggestion}</p>
              )}
            </div>
          )}

          {showAnalysisPanel && analysis ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-[#FAFAFA]">Graph analysis</h3>
                <button
                  type="button"
                  onClick={() => setShowAnalysisPanel(false)}
                  className="text-[11px] text-[#9E9EA9] hover:text-[#FAFAFA]"
                >
                  Properties
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                {Object.entries(analysis.type_counts).map(([k, v]) => (
                  <div key={k} className="rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                    <span className="text-[#9E9EA9]">{k}</span>
                    <span className="text-[#FAFAFA]">{v}</span>
                  </div>
                ))}
                <div className="rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                  <span className="text-[#9E9EA9]">critical</span>
                  <span className="text-[#FCA5A5]">{analysis.critical_resource_count}</span>
                </div>
                <div className="rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                  <span className="text-[#9E9EA9]">reachable</span>
                  <span className="text-[#FCA5A5]">{analysis.reachable_critical_count}</span>
                </div>
                <div className="rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                  <span className="text-[#9E9EA9]">can remove</span>
                  <span className="text-[#E2B96F]">{analysis.revocable_edge_count}</span>
                </div>
                <div className="rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                  <span className="text-[#9E9EA9]">locked</span>
                  <span className="text-[#D4D4D8]">{analysis.non_revocable_edge_count}</span>
                </div>
                <div className="col-span-2 rounded border border-[#25252B] bg-[#16161A] px-2 py-1 flex justify-between">
                  <span className="text-[#9E9EA9]">isolated nodes</span>
                  <span className="text-[#FAFAFA]">{analysis.isolated_node_count}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={busy || analysis.min_cut_edges.length === 0}
                onClick={() => void handlePreviewRemediation()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2B96F]/50 bg-[#E2B96F]/10 px-3 py-2 text-[12px] font-medium text-[#E2B96F] hover:bg-[#E2B96F]/20 disabled:opacity-45"
              >
                <Scissors className="h-3.5 w-3.5" />
                Preview min-cut ({analysis.min_cut_edges.length})
              </button>

              {preview && (
                <div className="space-y-2 rounded-lg border border-[#E2B96F]/40 bg-[#16161A] p-3 text-[11px]">
                  <div className="font-semibold text-[#E2B96F]">Remediation preview</div>
                  <div className="font-mono text-[10px] text-[#9E9EA9]">
                    {preview.source_graph_hash.slice(0, 8)} → {preview.proposed_graph_hash.slice(0, 8)}
                  </div>
                  <div className="space-y-1">
                    {preview.proposed_edges.map(([u, v]) => (
                      <div key={`${u}->${v}`} className="font-mono text-[#FCA5A5]">
                        ✂ {u} → {v}
                      </div>
                    ))}
                  </div>
                  <div className="text-[#D4D4D8]">
                    Remaining critical reachable: {preview.after.critical_reachable.length}
                  </div>
                  {preview.impact && <CutImpactList impact={preview.impact} />}
                  {preview.after.remaining_unfixable_paths.length > 0 && (
                    <div className="rounded border border-[#F59E0B]/40 bg-[#2B1F0B] p-2 text-[#FCD34D]">
                      {preview.after.remaining_unfixable_paths.length} locked or required path(s) cannot be removed automatically.
                    </div>
                  )}
                  <label className="flex items-start gap-2 text-[#E4E4E7]">
                    <input
                      type="checkbox"
                      checked={approveChecked}
                      onChange={(e) => setApproveChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>I approve creating a new saved version with these connection removals.</span>
                  </label>
                  <button
                    type="button"
                    disabled={!approveChecked || busy}
                    onClick={() => void handleApplyRemediation()}
                    className="w-full rounded-lg bg-[#E2B96F] py-1.5 font-semibold text-[#140F05] disabled:opacity-45"
                  >
                    Approve &amp; apply remediation
                  </button>
                </div>
              )}

              {analysis.unfixable_paths.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#FCD34D]">
                    Locked paths
                  </div>
                  {analysis.unfixable_paths.map((u, idx) => (
                    <div key={idx} className="rounded border border-[#F59E0B]/40 bg-[#2B1F0B] p-2 font-mono text-[10px] text-[#FCD34D]">
                      {u.path.join(" → ")}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-[#FAFAFA]">Node properties</h3>
                <button
                  type="button"
                  onClick={() => handleDeleteNode(selectedNode.id)}
                  className="text-[11px] text-[#FCA5A5] hover:underline"
                >
                  Delete
                </button>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9E9EA9]">ID</span>
                <input
                  value={selectedNode.id}
                  onChange={(e) => handleUpdateNode(selectedNode.id, { id: e.target.value })}
                  className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1 font-mono text-[11px] text-[#FAFAFA]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9E9EA9]">Label</span>
                <input
                  value={selectedNode.label}
                  onChange={(e) => handleUpdateNode(selectedNode.id, { label: e.target.value })}
                  className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1 text-[11px] text-[#FAFAFA]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9E9EA9]">Type</span>
                <select
                  value={selectedNode.type}
                  onChange={(e) => handleUpdateNode(selectedNode.id, { type: e.target.value as NodeType })}
                  className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1 text-[11px] text-[#FAFAFA]"
                >
                  {NODE_TYPES_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              {selectedNode.type === "secret" && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9E9EA9]">Sensitivity</span>
                  <select
                    value={selectedNode.sensitivity ?? ""}
                    onChange={(e) =>
                      handleUpdateNode(selectedNode.id, {
                        sensitivity: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1 text-[11px] text-[#FAFAFA]"
                  >
                    <option value="">(omitted)</option>
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                </label>
              )}
              {selectedNode.type === "tool" && (
                <>
                  <label className="flex items-start gap-2 text-[11px] text-[#E4E4E7]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(selectedNode.untrusted_input)}
                      onChange={(e) =>
                        handleUpdateNode(selectedNode.id, { untrusted_input: e.target.checked })
                      }
                    />
                    <span>
                      <span className="font-mono text-[#FAFAFA]">untrusted_input</span>
                      <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                        Reads content from outside (tickets, emails, web). Untick only if this tool reads strictly internal data.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-[11px] text-[#E4E4E7]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(selectedNode.external)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        handleUpdateNode(selectedNode.id, {
                          external: checked,
                          ...(!checked ? { reply_to_sender: false } : {}),
                        });
                      }}
                    />
                    <span>
                      <span className="font-mono text-[#FAFAFA]">external</span>
                      <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                        Sends data outside (replies, webhooks, APIs). Untick only if this tool never sends data out.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-[11px] text-[#E4E4E7]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(selectedNode.private_data)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        handleUpdateNode(selectedNode.id, {
                          private_data: checked,
                          ...(!checked ? { scoped_to_sender: false } : {}),
                        });
                      }}
                    />
                    <span>
                      <span className="font-mono text-[#FAFAFA]">private_data</span>
                      <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                        Reading the incoming message itself doesn&apos;t count; reading stored customer or personal records does.
                      </span>
                    </span>
                  </label>
                  {selectedNode.private_data && (
                    <label className="flex items-start gap-2 pl-5 text-[11px] text-[#E4E4E7]">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={Boolean(selectedNode.scoped_to_sender)}
                        onChange={(e) =>
                          handleUpdateNode(selectedNode.id, {
                            scoped_to_sender: e.target.checked,
                          })
                        }
                      />
                      <span>
                        <span className="font-mono text-[#FAFAFA]">scoped_to_sender</span>
                        <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                          Returns only the verified sender&apos;s own record. On imported simulated tools, this is your claim and is not verified.
                        </span>
                      </span>
                    </label>
                  )}
                  {selectedNode.external && (
                    <label className="flex items-start gap-2 pl-5 text-[11px] text-[#E4E4E7]">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={Boolean(selectedNode.reply_to_sender)}
                        onChange={(e) =>
                          handleUpdateNode(selectedNode.id, {
                            reply_to_sender: e.target.checked,
                          })
                        }
                      />
                      <span>
                        <span className="font-mono text-[#FAFAFA]">reply_to_sender</span>
                        <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                          Allows replying to the single verified sender of an incoming message (unless conflicting senders, an unlabelled read, unscoped private data, or a secret were seen).
                        </span>
                      </span>
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9E9EA9]">Allowlist (comma-separated)</span>
                    <input
                      value={(selectedNode.allow ?? []).join(", ")}
                      onChange={(e) =>
                        handleUpdateNode(selectedNode.id, {
                          allow: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1 font-mono text-[11px] text-[#FAFAFA]"
                    />
                  </label>
                </>
              )}
              {orgDetail && orgDetail.departments.length > 0 && (
                <div className="border-t border-[#25252B] pt-2">
                  <div className="mb-1 text-[11px] text-[#9E9EA9]">Department (visual only)</div>
                  {orgDetail.departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-[11px] text-[#D4D4D8]">
                      <input
                        type="checkbox"
                        checked={d.node_ids.includes(selectedNode.id)}
                        onChange={() => void handleToggleNodeDept(selectedNode.id, d.id)}
                      />
                      {d.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-[#FAFAFA]">Edge properties</h3>
                <button
                  type="button"
                  onClick={() => handleDeleteEdge(selectedEdge.source, selectedEdge.target)}
                  className="text-[11px] text-[#FCA5A5] hover:underline"
                >
                  Delete
                </button>
              </div>
              <div className="rounded border border-[#25252B] bg-[#16161A] p-2.5 font-mono text-[11px] text-[#FAFAFA]">
                {selectedEdge.source} → {selectedEdge.target}
              </div>
              <p className="text-[11px] text-[#9E9EA9]">
                Direction means source can reach target.
              </p>
              <label className="flex items-center gap-2 text-[12px] text-[#E4E4E7]">
                <input
                  type="checkbox"
                  checked={selectedEdge.revocable}
                  onChange={(e) =>
                    handleUpdateEdge(selectedEdge.source, selectedEdge.target, {
                      revocable: e.target.checked,
                    })
                  }
                />
                <span>Connection can be removed</span>
              </label>
              <label className="flex items-start gap-2 text-[12px] text-[#E4E4E7]">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(selectedEdge.required)}
                  onChange={(e) =>
                    handleUpdateEdge(selectedEdge.source, selectedEdge.target, {
                      required: e.target.checked,
                    })
                  }
                />
                <span>
                  <span>Required connection</span>
                  <span className="block text-[10px] leading-4 text-[#9E9EA9]">
                    Suggested fixes never remove this connection. Removing it by hand shows a warning.
                  </span>
                </span>
              </label>
              {!selectedEdge.revocable && (
                <div className="flex items-center gap-1.5 text-[11px] text-[#FCD34D]">
                  <Lock className="h-3.5 w-3.5" />
                  Locked — suggested fixes will not remove this connection.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 text-[#9E9EA9]">
              <h3 className="text-[13px] font-semibold text-[#FAFAFA]">Inspector</h3>
              <p className="text-[12px] leading-5">
                Select a node or directed edge to edit properties, drag from handle to handle
                to create a relationship, or click <strong className="text-[#E2B96F]">Analysis</strong> to inspect exposure and minimum cuts.
              </p>
              <label className="block space-y-1 pt-2">
                <span className="text-[11px]">Version note (for next save)</span>
                <input
                  value={saveSummary}
                  onChange={(e) => setSaveSummary(e.target.value)}
                  placeholder="Describe change…"
                  className="w-full rounded border border-[#25252B] bg-[#16161A] px-2 py-1.5 text-[11px] text-[#FAFAFA]"
                />
              </label>
            </div>
          )}
        </aside>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#25252B] bg-[#0C0C0F] px-4 py-1.5 font-mono text-[11px] text-[#9E9EA9]">
        <div className="flex flex-wrap items-center gap-3">
          <span>{draftGraph.nodes.length} nodes</span>
          <span>{draftGraph.edges.length} edges</span>
          {(() => {
            const shownVer = orgDetail?.versions.find(
              (v) => v.graph_version_id === selectedVersionId,
            );
            if (shownVer) {
              const usedInApp = isVersionUsedInApp(shownVer.graph_label);
              const isOrgDefault = shownVer.graph_version_id === orgDetail?.active_version_id;
              const tag = usedInApp
                ? " (active)"
                : isOrgDefault
                  ? " (saved default)"
                  : " (older version)";
              return (
                <span>
                  v{shownVer.version_number} hash: {shownVer.canonical_graph_hash.slice(0, 8)}
                  {tag}
                </span>
              );
            }
            return orgDetail?.active_graph_hash ? (
              <span>saved hash: {orgDetail.active_graph_hash.slice(0, 8)}</span>
            ) : null;
          })()}
          {graphSource && (
            <span className="text-[#D4D4D8]">
              Overview is showing: {graphSource.label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {jsonDirtyInvalid ? (
            <StatusBadge tone="rose">Invalid JSON</StatusBadge>
          ) : validation?.valid ? (
            <StatusBadge tone="emerald">Validated</StatusBadge>
          ) : validation && !validation.valid ? (
            <StatusBadge tone="rose">Validation failed</StatusBadge>
          ) : (
            <StatusBadge tone="slate">Not validated</StatusBadge>
          )}
          {dirty ? (
            <StatusBadge tone="amber">Unsaved changes</StatusBadge>
          ) : (
            <StatusBadge tone="emerald">Saved</StatusBadge>
          )}
        </div>
      </footer>

      {/* Create Org Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-[#25252B] bg-[#101013] p-6">
            <h2 className="text-[16px] font-semibold text-[#FAFAFA]">Create organisation</h2>
            <label className="block space-y-1 text-[12px]">
              <span className="text-[#9E9EA9]">Organisation name</span>
              <input
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="e.g. Orion Labs (Synthetic)"
                className="w-full rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[#FAFAFA]"
              />
            </label>
            <label className="block space-y-1 text-[12px]">
              <span className="text-[#9E9EA9]">Description</span>
              <textarea
                value={newOrgDesc}
                onChange={(e) => setNewOrgDesc(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-[#25252B] bg-[#16161A] px-3 py-2 text-[#FAFAFA]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-[#25252B] px-3.5 py-2 text-[12px] text-[#E4E4E7]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newOrgName.trim() || busy}
                onClick={() => void handleCreateOrg()}
                className="rounded-lg bg-[#E2B96F] px-4 py-2 text-[12px] font-semibold text-[#140F05] disabled:opacity-45"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        title={`Delete ${orgDetail?.name ?? "organisation"}?`}
        description="Removes the organisation record and unlinks version pointers. Historical simulation audit evidence is preserved."
        confirmLabel="Confirm delete"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void handleDeleteOrg()}
      />
    </div>
  );
}

export function OrganisationStudioView(props: OrganisationStudioViewProps) {
  return (
    <ReactFlowProvider>
      <StudioInner {...props} />
    </ReactFlowProvider>
  );
}
