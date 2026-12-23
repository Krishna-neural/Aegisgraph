import { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Bot,
  CheckCircle2,
  FileJson,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Upload,
  User,
  Wrench,
} from "lucide-react";
import type {
  GraphEdge,
  GraphNode,
  GraphResponse,
  GraphSourceResponse,
  NodeReachResponse,
  ReversePathsResponse,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";

export type FixViewMode = "before" | "after";

export interface BackendGraphAnalysis {
  scope: "org" | "node";
  compromisedNodeId: string | null;
  sources: string[];
  critical: string[];
  paths: string[][];
  revocations: [string, string][];
  revokedEdges: [string, string][];
  alsoAffected: { node: string; loses: string[] }[];
  message: string | null;
}

export type GraphDisplayMode = "paths" | "full";

export type ReachRole = "none" | "selected" | "both" | "downstream" | "upstream";

interface CustomNodeData {
  node: GraphNode;
  isSelected: boolean;
  isCompromised: boolean;
  isExposedAsset: boolean;
  isContainedAsset: boolean;
  onAttackPath: boolean;
  reachRole: ReachRole;
  dimmed: boolean;
  [key: string]: unknown;
}

const NODE_ICON: Record<GraphNode["type"], typeof Bot> = {
  user: User,
  device: Laptop,
  agent: Bot,
  token: KeyRound,
  tool: Wrench,
  secret: Lock,
};

/** Calm, low-noise node card inspired by Wiz / Linear. Max one subtle status cue. */
function AegisNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const {
    node,
    isSelected,
    isCompromised,
    isExposedAsset,
    isContainedAsset,
    onAttackPath,
    reachRole,
    dimmed,
  } = data;

  const Icon = isExposedAsset
    ? ShieldAlert
    : isContainedAsset
      ? CheckCircle2
      : NODE_ICON[node.type];

  let containerClass = "border-white/[0.09] bg-[#121216]";
  let iconClass = "bg-white/[0.05] text-[#9E9EA9]";
  let statusDot: { color: string; label: string } | null = null;

  // Overlap priority: selected > both (cycle) > downstream > upstream.
  if (reachRole === "selected" || isSelected) {
    containerClass =
      "border-[#E2B96F]/90 bg-[#1A1610] shadow-[0_0_24px_rgba(226,185,111,0.18)]";
    iconClass = "bg-[#E2B96F]/20 text-[#F5DFB0]";
  } else if (reachRole === "both") {
    containerClass =
      "border-[#A855F7]/85 bg-[#191122] shadow-[0_0_20px_rgba(168,85,247,0.18)]";
    iconClass = "bg-[#A855F7]/20 text-[#D8B4FE]";
    statusDot = { color: "bg-[#A855F7]", label: "Both" };
  } else if (reachRole === "downstream") {
    containerClass =
      "border-[#38BDF8]/80 bg-[#0D1822] shadow-[0_0_18px_rgba(56,189,248,0.14)]";
    iconClass = "bg-[#38BDF8]/15 text-[#7DD3FC]";
    statusDot = { color: "bg-[#38BDF8]", label: "Downstream" };
  } else if (reachRole === "upstream") {
    containerClass =
      "border-[#F59E0B]/80 bg-[#1E170B] shadow-[0_0_18px_rgba(245,158,11,0.14)]";
    iconClass = "bg-[#F59E0B]/15 text-[#FCD34D]";
    statusDot = { color: "bg-[#F59E0B]", label: "Upstream" };
  } else if (isExposedAsset || isCompromised) {
    containerClass =
      "border-[#EF4444]/70 bg-[#1B1013] shadow-[0_0_24px_rgba(239,68,68,0.16)]";
    iconClass = "bg-[#EF4444]/15 text-[#FCA5A5]";
    statusDot = {
      color: "bg-[#EF4444]",
      label: isCompromised ? "Compromised" : "Exposed",
    };
  } else if (isContainedAsset) {
    containerClass = "border-[#22C55E]/60 bg-[#0D1A15]";
    iconClass = "bg-[#22C55E]/15 text-[#86EFAC]";
    statusDot = { color: "bg-[#22C55E]", label: "Contained" };
  } else if (onAttackPath) {
    containerClass = "border-[#EF4444]/40 bg-[#161316]";
    iconClass = "bg-[#EF4444]/10 text-[#FCA5A5]";
  } else if (node.type === "secret" && node.sensitivity === "critical") {
    statusDot = { color: "bg-[#EF4444]/80", label: "Critical" };
  } else if (node.untrusted_input) {
    statusDot = { color: "bg-[#F59E0B]", label: "Untrusted" };
  } else if (node.external) {
    statusDot = { color: "bg-[#E2B96F]", label: "External" };
  }

  // Keep critical secrets visibly marked even while highlighted in a reach route.
  if (
    node.type === "secret" &&
    node.sensitivity === "critical" &&
    !isContainedAsset &&
    reachRole !== "none"
  ) {
    statusDot = { color: "bg-[#EF4444]", label: "Critical" };
  }

  return (
    <div
      className={`w-[248px] rounded-xl border px-3.5 py-3 text-left transition-all duration-150 ${containerClass} ${
        dimmed ? "opacity-25" : "opacity-100"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-[#09090B] !bg-[#3F3F46]"
      />

      <div className="flex items-center gap-2.5">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconClass}`}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium leading-tight text-[#FAFAFA]">
            {node.label}
          </div>
          <div className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
            {node.id}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px]">
        <span className="capitalize text-[#71717A]">{node.type}</span>
        {statusDot ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-[#D4D4D8]">
            <span className={`h-1.5 w-1.5 rounded-full ${statusDot.color}`} />
            {statusDot.label}
          </span>
        ) : null}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-[#09090B] !bg-[#3F3F46]"
      />
    </div>
  );
}

const NODE_TYPES = { aegis: AegisNode };

const TYPE_RANK: Record<GraphNode["type"], number> = {
  device: 0,
  user: 1,
  agent: 2,
  token: 3,
  tool: 4,
  secret: 5,
};

function computeLayeredPositions(
  nodes: GraphNode[],
  edges: { source: string; target: string }[],
  focusedLayout: boolean,
): Map<string, { x: number; y: number }> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const colMap = new Map<string, number>();

  if (focusedLayout) {
    // Clean horizontal progression strictly by hop distance inside the active paths.
    const inDeg = new Map<string, number>();
    const out = new Map<string, string[]>();
    for (const n of nodes) {
      inDeg.set(n.id, 0);
      out.set(n.id, []);
    }
    for (const e of edges) {
      if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
      out.get(e.source)!.push(e.target);
      inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
    }
    const queue = nodes
      .filter((n) => (inDeg.get(n.id) ?? 0) === 0)
      .map((n) => n.id)
      .sort();
    for (const id of queue) colMap.set(id, 0);
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const currCol = colMap.get(curr) ?? 0;
      for (const next of [...(out.get(curr) ?? [])].sort()) {
        if ((colMap.get(next) ?? -1) < currCol + 1 && currCol < 12) {
          colMap.set(next, currCol + 1);
        }
        inDeg.set(next, (inDeg.get(next) ?? 1) - 1);
        if ((inDeg.get(next) ?? 0) === 0) queue.push(next);
      }
    }
    for (const n of nodes) {
      if (!colMap.has(n.id)) colMap.set(n.id, TYPE_RANK[n.type]);
    }
  } else {
    for (const n of nodes) colMap.set(n.id, TYPE_RANK[n.type]);
  }

  const buckets = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const c = colMap.get(n.id) ?? 0;
    const list = buckets.get(c) ?? [];
    list.push(n);
    buckets.set(c, list);
  }

  const xGap = focusedLayout ? 324 : 310;
  const yGap = focusedLayout ? 148 : 118;
  const positions = new Map<string, { x: number; y: number }>();
  for (const [col, bucket] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    const sorted = [...bucket].sort((a, b) => a.id.localeCompare(b.id));
    const totalHeight = (sorted.length - 1) * yGap;
    sorted.forEach((node, idx) => {
      positions.set(node.id, {
        x: col * xGap + 40,
        y: idx * yGap - totalHeight / 2 + 240,
      });
    });
  }
  return positions;
}

export interface SelectedEdgeInfo {
  source: string;
  target: string;
  revocable: boolean;
  revoked: boolean;
  recommendedCut: boolean;
}

interface BlastGraphInnerProps {
  graph: GraphResponse;
  graphSource: GraphSourceResponse | null;
  analysis: BackendGraphAnalysis;
  reversePaths?: ReversePathsResponse | null;
  nodeReach?: NodeReachResponse | null;
  viewMode: FixViewMode;
  selectedNodeId: string | null;
  selectedEdge: SelectedEdgeInfo | null;
  compromisedNodeId: string | null;
  backendConnected: boolean;
  busy: boolean;
  onChangeViewMode: (mode: FixViewMode) => void;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edge: SelectedEdgeInfo) => void;
  onClearSelection: () => void;
  onAssumeCompromised: (nodeId: string | null) => void;
  onOpenImportJson: () => void;
  onResetBackend: () => void;
  onRestoreDefaultGraph: () => void;
  onRefresh: () => void;
}

function BlastGraphInner({
  graph,
  graphSource,
  analysis,
  reversePaths,
  nodeReach,
  viewMode,
  selectedNodeId,
  selectedEdge,
  compromisedNodeId,
  backendConnected,
  busy,
  onChangeViewMode,
  onSelectNode,
  onSelectEdge,
  onClearSelection,
  onAssumeCompromised,
  onOpenImportJson,
  onResetBackend,
  onRestoreDefaultGraph,
  onRefresh,
}: BlastGraphInnerProps) {
  const { fitView } = useReactFlow();
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const hasAnyPaths =
    analysis.paths.length > 0 || analysis.revokedEdges.length > 0;
  // Default to focused Attack Paths when paths exist so the screen reads in 1 second.
  const [displayMode, setDisplayMode] = useState<GraphDisplayMode>(
    hasAnyPaths ? "paths" : "full",
  );

  // Close overflow menu on outside click.
  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(evt: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(evt.target as globalThis.Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  const effectiveDisplayMode: GraphDisplayMode =
    displayMode === "paths" && !hasAnyPaths && !compromisedNodeId ? "full" : displayMode;

  const { nodes, edges, edgeLookup, hasActivePaths } = useMemo(() => {
    const revokedEdges = analysis.revokedEdges;
    const beforePaths = analysis.paths;
    const cutEdges = new Set(analysis.revocations.map(([u, v]) => `${u}->${v}`));
    const pathBrokenByCut = (path: string[]) => {
      for (let i = 0; i < path.length - 1; i += 1) {
        if (cutEdges.has(`${path[i]}->${path[i + 1]}`)) return true;
      }
      return false;
    };
    const activeReach =
      nodeReach && selectedNodeId && nodeReach.node_id === selectedNodeId
        ? nodeReach
        : null;
    const reachDownNodes = new Set(
      activeReach ? activeReach.downstream.nodes.map((n) => n.id) : [],
    );
    const reachUpNodes = new Set(
      activeReach ? activeReach.upstream.nodes.map((n) => n.id) : [],
    );
    const reachBothNodes = new Set(activeReach ? activeReach.both : []);
    const reachDownEdges = new Set(
      activeReach
        ? activeReach.downstream.edges.map((e) => `${e.source}->${e.target}`)
        : [],
    );
    const reachUpEdges = new Set(
      activeReach
        ? activeReach.upstream.edges.map((e) => `${e.source}->${e.target}`)
        : [],
    );

    const activePaths =
      reversePaths && reversePaths.paths.length > 0 && !compromisedNodeId
        ? reversePaths.paths.map((p) => p.path)
        : viewMode === "after"
          ? beforePaths.filter((p) => !pathBrokenByCut(p))
          : beforePaths;

    const exposedSet = new Set(
      viewMode === "after"
        ? activePaths.map((p) => p[p.length - 1])
        : analysis.critical,
    );
    const containedSet = new Set(
      viewMode === "after"
        ? analysis.critical.filter((id) => !exposedSet.has(id))
        : [],
    );

    const activeAttackNodes = new Set<string>();
    const activeAttackEdges = new Set<string>();
    for (const path of activePaths) {
      for (const n of path) activeAttackNodes.add(n);
      for (let i = 0; i < path.length - 1; i += 1) {
        activeAttackEdges.add(`${path[i]}->${path[i + 1]}`);
      }
    }

    // In focused "Attack paths" view, keep the full before-fix chains visible
    // even when toggled to "After fix" so the user watches the cut sever the path!
    // Also include the entire reach of any selected node so its route is never hidden.
    const focusNodes = new Set<string>();
    const focusEdges = new Set<string>();
    for (const path of beforePaths) {
      for (const n of path) focusNodes.add(n);
      for (let i = 0; i < path.length - 1; i += 1) {
        focusEdges.add(`${path[i]}->${path[i + 1]}`);
      }
    }
    if (reversePaths && !compromisedNodeId) {
      for (const entry of reversePaths.paths) {
        for (const n of entry.path) focusNodes.add(n);
        for (let i = 0; i < entry.path.length - 1; i += 1) {
          focusEdges.add(`${entry.path[i]}->${entry.path[i + 1]}`);
        }
      }
    }
    if (activeReach) {
      focusNodes.add(activeReach.node_id);
      for (const n of reachDownNodes) focusNodes.add(n);
      for (const n of reachUpNodes) focusNodes.add(n);
      for (const key of reachDownEdges) focusEdges.add(key);
      for (const key of reachUpEdges) focusEdges.add(key);
    }
    for (const [u, v] of analysis.revocations) {
      focusNodes.add(u);
      focusNodes.add(v);
      focusEdges.add(`${u}->${v}`);
    }
    for (const [u, v] of revokedEdges) {
      focusNodes.add(u);
      focusNodes.add(v);
    }
    if (compromisedNodeId) focusNodes.add(compromisedNodeId);
    if (selectedNodeId) focusNodes.add(selectedNodeId);

    const useFocused = effectiveDisplayMode === "paths" && focusNodes.size > 0;
    const visibleNodes = useFocused
      ? graph.nodes.filter((n) => focusNodes.has(n.id))
      : graph.nodes;
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
    const visibleActiveEdges = useFocused
      ? graph.edges.filter(
          (e) =>
            focusEdges.has(`${e.source}->${e.target}`) &&
            visibleNodeIds.has(e.source) &&
            visibleNodeIds.has(e.target),
        )
      : graph.edges;
    const visibleRevoked = revokedEdges.filter(
      ([u, v]) => visibleNodeIds.has(u) && visibleNodeIds.has(v),
    );

    const allLayoutEdges = [
      ...visibleActiveEdges.map((e) => ({ source: e.source, target: e.target })),
      ...visibleRevoked.map(([source, target]) => ({ source, target })),
    ];
    const positions = computeLayeredPositions(visibleNodes, allLayoutEdges, useFocused);
    const hasHighlight =
      Boolean(activeReach) ||
      activePaths.length > 0 ||
      cutEdges.size > 0 ||
      containedSet.size > 0;
    const lookup = new Map<string, SelectedEdgeInfo>();

    const flowNodes: Node<CustomNodeData>[] = visibleNodes.map((node) => {
      // Overlap priority: selected > both (cycle) > downstream > upstream.
      let reachRole: ReachRole = "none";
      if (activeReach) {
        if (node.id === activeReach.node_id) reachRole = "selected";
        else if (reachBothNodes.has(node.id)) reachRole = "both";
        else if (reachDownNodes.has(node.id)) reachRole = "downstream";
        else if (reachUpNodes.has(node.id)) reachRole = "upstream";
      }
      const inReach = reachRole !== "none";
      const relevant = activeReach
        ? inReach
        : !hasHighlight ||
          activeAttackNodes.has(node.id) ||
          containedSet.has(node.id) ||
          exposedSet.has(node.id) ||
          node.id === selectedNodeId ||
          node.id === compromisedNodeId;
      return {
        id: node.id,
        type: "aegis",
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        draggable: true,
        initialWidth: 248,
        initialHeight: 85,
        data: {
          node,
          isSelected: node.id === selectedNodeId,
          isCompromised: node.id === compromisedNodeId,
          isExposedAsset: exposedSet.has(node.id),
          isContainedAsset: containedSet.has(node.id),
          onAttackPath: activeAttackNodes.has(node.id),
          reachRole,
          dimmed: !relevant,
        },
      };
    });

    const activeFlowEdges: Edge[] = visibleActiveEdges.map((edge: GraphEdge) => {
      const key = `${edge.source}->${edge.target}`;
      const isCut = cutEdges.has(key);
      const isAttack = activeAttackEdges.has(key);
      const inDown = reachDownEdges.has(key);
      const inUp = reachUpEdges.has(key);
      const inBoth = inDown && inUp;
      const isEdgeSelected =
        selectedEdge !== null &&
        !selectedEdge.revoked &&
        selectedEdge.source === edge.source &&
        selectedEdge.target === edge.target;

      lookup.set(key, {
        source: edge.source,
        target: edge.target,
        revocable: edge.revocable,
        revoked: false,
        recommendedCut: isCut,
      });

      let stroke = edge.revocable ? "rgba(226,185,111,0.55)" : "rgba(113,113,122,0.45)";
      let strokeWidth = 1.5;
      let strokeDasharray: string | undefined = edge.revocable ? "5 4" : undefined;
      let label: string | undefined;
      let labelStyle = { fill: "#FCA5A5", fontSize: 10, fontWeight: 500 };
      let labelBgStyle = {
        fill: "#1B1013",
        fillOpacity: 0.96,
        stroke: "rgba(239,68,68,0.55)",
        strokeOpacity: 1,
      };
      let animated = false;
      let className: string | undefined;
      let opacity = activeReach
        ? inDown || inUp || isEdgeSelected
          ? 1
          : 0.2
        : isEdgeSelected || isAttack || isCut || useFocused || !hasHighlight
          ? 1
          : 0.35;

      if (isEdgeSelected) {
        stroke = "#E2B96F";
        strokeWidth = 2.6;
        opacity = 1;
      } else if (isCut && viewMode === "after") {
        stroke = "#22C55E";
        strokeWidth = 2;
        strokeDasharray = "4 5";
        label = "Removed";
        labelStyle = { fill: "#86EFAC", fontSize: 10, fontWeight: 500 };
        labelBgStyle = {
          fill: "#0D1A15",
          fillOpacity: 0.96,
          stroke: "rgba(34,197,94,0.55)",
          strokeOpacity: 1,
        };
      } else if (activeReach && inBoth) {
        // Both (cycle) beats downstream and upstream; keep revocable dash distinct.
        stroke = "#A855F7";
        strokeWidth = 2.4;
        opacity = 1;
      } else if (activeReach && inDown) {
        stroke = "#38BDF8";
        strokeWidth = 2.2;
        opacity = 1;
      } else if (activeReach && inUp) {
        stroke = "#F59E0B";
        strokeWidth = 2.2;
        opacity = 1;
      } else if (isCut && viewMode === "before") {
        stroke = "#EF4444";
        strokeWidth = 2.2;
        strokeDasharray = "5 4";
        label = "Cut";
        animated = true;
        className = "attack-glow";
      } else if (isAttack && !activeReach) {
        stroke = "#EF4444";
        strokeWidth = 2;
        strokeDasharray = undefined;
        animated = true;
        className = "attack-glow";
      } else if (viewMode === "after" && useFocused && !activeReach) {
        stroke = "rgba(113,113,122,0.4)";
        opacity = 0.45;
      }

      return {
        id: key,
        source: edge.source,
        target: edge.target,
        animated,
        className,
        label,
        labelStyle,
        labelBgStyle,
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
        interactionWidth: 18,
        style: {
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity,
          cursor: "pointer",
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 14, height: 14 },
      };
    });

    const revokedFlowEdges: Edge[] = visibleRevoked.map(([source, target]) => {
      const key = `revoked:${source}->${target}`;
      lookup.set(key, {
        source,
        target,
        revocable: true,
        revoked: true,
        recommendedCut: false,
      });
      const isEdgeSelected =
        selectedEdge !== null &&
        selectedEdge.revoked &&
        selectedEdge.source === source &&
        selectedEdge.target === target;
      return {
        id: key,
        source,
        target,
        animated: false,
        label: "Revoked",
        labelStyle: { fill: "#9E9EA9", fontSize: 10, fontWeight: 500 },
        labelBgStyle: {
          fill: "#111114",
          fillOpacity: 0.96,
          stroke: isEdgeSelected ? "#E2B96F" : "rgba(255,255,255,0.14)",
          strokeOpacity: 1,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
        interactionWidth: 18,
        style: {
          stroke: isEdgeSelected ? "#E2B96F" : "#52525E",
          strokeWidth: isEdgeSelected ? 2.4 : 1.5,
          strokeDasharray: "2 5",
          opacity: 0.78,
          cursor: "pointer",
        },
      };
    });

    return {
      nodes: flowNodes,
      edges: [...activeFlowEdges, ...revokedFlowEdges],
      edgeLookup: lookup,
      hasActivePaths: activePaths.length > 0,
    };
  }, [
    graph,
    analysis,
    reversePaths,
    nodeReach,
    viewMode,
    effectiveDisplayMode,
    selectedNodeId,
    selectedEdge,
    compromisedNodeId,
  ]);

  const visibleNodeKey = nodes.map((n) => n.id).join(",");

  useEffect(() => {
    let innerTimer = 0;
    const raf = window.requestAnimationFrame(() => {
      innerTimer = window.setTimeout(() => {
        void fitView({ padding: 0.22, duration: 220 });
      }, 60);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(innerTimer);
    };
  }, [
    effectiveDisplayMode,
    visibleNodeKey,
    edges.length,
    compromisedNodeId,
    fitView,
  ]);

  const sortedNodes = useMemo(
    () =>
      [...graph.nodes].sort(
        (a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
      ),
    [graph.nodes],
  );

  return (
    <div className="flex h-full w-full flex-col bg-[#09090B]">
      {/* Calm, Minimal Single-Row Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#0C0C0F] px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {/* Focus Toggle: Attack Paths vs Full Graph */}
          <div
            role="group"
            aria-label="Graph view mode"
            className="inline-flex rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-inset ring-white/[0.06]"
          >
            <button
              type="button"
              aria-pressed={effectiveDisplayMode === "paths"}
              onClick={() => setDisplayMode("paths")}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                effectiveDisplayMode === "paths"
                  ? "bg-white/[0.1] text-[#FAFAFA]"
                  : "text-[#71717A] hover:text-[#D4D4D8]"
              }`}
            >
              Attack paths
            </button>
            <button
              type="button"
              aria-pressed={effectiveDisplayMode === "full"}
              onClick={() => setDisplayMode("full")}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                effectiveDisplayMode === "full"
                  ? "bg-white/[0.1] text-[#FAFAFA]"
                  : "text-[#71717A] hover:text-[#D4D4D8]"
              }`}
            >
              Full graph
            </button>
          </div>

          {/* Before / After Fix Preview right on the canvas */}
          <div
            role="group"
            aria-label="Preview before or after recommended fix"
            className="inline-flex rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-inset ring-white/[0.06]"
          >
            <button
              type="button"
              aria-pressed={viewMode === "before"}
              onClick={() => onChangeViewMode("before")}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                viewMode === "before"
                  ? "bg-[#EF4444]/15 text-[#FCA5A5]"
                  : "text-[#71717A] hover:text-[#D4D4D8]"
              }`}
            >
              Before fix
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "after"}
              onClick={() => onChangeViewMode("after")}
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                viewMode === "after"
                  ? "bg-[#22C55E]/15 text-[#86EFAC]"
                  : "text-[#71717A] hover:text-[#D4D4D8]"
              }`}
            >
              After fix
            </button>
          </div>

          {graphSource && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                graphSource.mode === "uploaded"
                  ? "bg-[#E2B96F]/10 text-[#F5DFB0] ring-[#E2B96F]/30"
                  : "bg-white/[0.04] text-[#9E9EA9] ring-white/[0.08]"
              }`}
            >
              {graphSource.mode === "uploaded"
                ? `Uploaded: ${graphSource.label}`
                : `Graph: ${graphSource.label}`}
            </span>
          )}
        </div>

          {/* Right: Upload JSON + Assume compromised + Overflow Menu */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenImportJson}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[12px] font-medium text-[#E4E4E7] transition-colors hover:border-[#E2B96F]/60 hover:bg-white/[0.07]"
          >
            <Upload className="h-3.5 w-3.5 text-[#E2B96F]" />
            Upload JSON
          </button>

          <select
            aria-label="Assume compromised node"
            value={compromisedNodeId ?? ""}
            disabled={busy}
            onChange={(e) => onAssumeCompromised(e.target.value || null)}
            className="h-8 max-w-[190px] rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[12px] text-[#D4D4D8] focus:border-[#E2B96F]/70 focus:outline-none disabled:opacity-50"
          >
            <option value="" className="bg-[#111114] text-[#F4F4F5]">
              Scope: All sources
            </option>
            {sortedNodes.map((n) => (
              <option key={n.id} value={n.id} className="bg-[#111114] text-[#F4F4F5]">
                {n.id} ({n.type})
              </option>
            ))}
          </select>

          {/* Compact More Menu (tucks secondary & destructive actions cleanly out of sight) */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              aria-label="Graph actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9E9EA9] transition-colors hover:bg-white/[0.07] hover:text-[#FAFAFA]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-10 z-40 w-52 rounded-xl border border-white/[0.1] bg-[#141418] p-1.5 shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenImportJson();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#E4E4E7] hover:bg-white/[0.06]"
                >
                  <FileJson className="h-3.5 w-3.5 text-[#E2B96F]" />
                  Upload graph JSON
                </button>
                {backendConnected && graphSource?.mode === "uploaded" && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      onRestoreDefaultGraph();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#F5DFB0] hover:bg-white/[0.06] disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#E2B96F]" />
                    Restore sample_org.json
                  </button>
                )}
                {backendConnected && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      onRefresh();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#E4E4E7] hover:bg-white/[0.06] disabled:opacity-45"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#9E9EA9]" />
                    Refresh from backend
                  </button>
                )}
                <div className="my-1 border-t border-white/[0.06]" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy || !backendConnected}
                  onClick={() => {
                    setMenuOpen(false);
                    setConfirmResetOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCA5A5] hover:bg-[#EF4444]/10 disabled:opacity-45"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset backend state…
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Spacious Canvas */}
      <div className="relative min-h-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodeClick={(_evt, node) => onSelectNode(node.id)}
          onEdgeClick={(_evt, edge) => {
            const info = edgeLookup.get(edge.id);
            if (info) onSelectEdge(info);
          }}
          onPaneClick={() => onClearSelection()}
          fitView
          fitViewOptions={{ padding: 0.22 }}
          minZoom={0.28}
          maxZoom={1.6}
          panOnDrag
          zoomOnScroll
        >
          <Background variant={BackgroundVariant.Dots} gap={26} size={1} color="rgba(255,255,255,0.06)" />
          <Controls showInteractive={false} />
        </ReactFlow>

        {/* Quiet top-left state hint */}
        <div className="pointer-events-none absolute left-4 top-3">
          {hasActivePaths ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1B1013]/95 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] ring-1 ring-inset ring-[#EF4444]/35 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
              {viewMode === "after" ? "Locked path remains" : "Active attack path"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D1A15]/95 px-2.5 py-1 text-[11px] font-medium text-[#86EFAC] ring-1 ring-inset ring-[#22C55E]/35 backdrop-blur">
              <CheckCircle2 className="h-3 w-3 text-[#22C55E]" />
              {viewMode === "after" ? "Contained after fix" : "No critical path"}
            </span>
          )}
        </div>

        {/* Minimal Floating Legend */}
        <div className="pointer-events-none absolute bottom-3 left-1/2 flex max-w-[96%] -translate-x-1/2 flex-col items-center gap-1 rounded-xl border border-white/[0.08] bg-[#111114]/92 px-3.5 py-1.5 text-[10px] text-[#9E9EA9] shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E2B96F]" />
              Selected
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded bg-[#A855F7]" />
              Both (cycle)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded bg-[#38BDF8]" />
              Downstream
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded bg-[#F59E0B]" />
              Upstream
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded bg-[#EF4444]" />
              Attack path
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-[1.5px] border-dashed border-[#EF4444]" />
              Cut
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-[1.5px] border-dashed border-[#22C55E]" />
              Removed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-3.5 border-t-[1.5px] border-dotted border-[#71717A]" />
              Revoked
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
              Critical
            </span>
            {effectiveDisplayMode === "full" && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                  Untrusted
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Globe className="h-3 w-3 text-[#E2B96F]" />
                  External
                </span>
              </>
            )}
          </div>
          <div className="text-[10px] text-[#71717A]">
            Priority: Selected &gt; Both &gt; Downstream &gt; Upstream · Dashed = revocable edge, Solid = locked
          </div>
        </div>
      </div>

      {/* Confirm Backend Reset Dialog */}
      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset backend demo state?"
        description="Restores the baseline permission graph, clears all sessions, webhook inbox, replies, and audit logs, and turns Runtime Guard ON."
        confirmLabel="Reset backend"
        confirmTone="rose"
        busy={busy}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setConfirmResetOpen(false);
          onResetBackend();
        }}
      />
    </div>
  );
}

export function BlastGraph(props: BlastGraphInnerProps) {
  return (
    <ReactFlowProvider>
      <BlastGraphInner {...props} />
    </ReactFlowProvider>
  );
}
