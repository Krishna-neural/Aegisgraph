import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  useStore,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileJson,
  Globe,
  Info,
  KeyRound,
  Laptop,
  Lock,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Upload,
  User,
  Wrench,
  X,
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

export type DimMode = "none" | "soft" | "strong";

const LARGE_GRAPH_THRESHOLD = 60;
const COMPACT_ZOOM_THRESHOLD = 0.6;
const CATEGORY_ORDER: GraphNode["type"][] = [
  "user",
  "device",
  "agent",
  "token",
  "tool",
  "secret",
];

const TYPE_STYLE: Record<
  GraphNode["type"],
  {
    label: string;
    hex: string;
    chipClass: string;
    chipIconClass: string;
  }
> = {
  user: {
    label: "User",
    hex: "#60A5FA",
    chipClass: "border-[#60A5FA]/55 bg-[#101826]",
    chipIconClass: "bg-[#60A5FA]/18 text-[#93C5FD]",
  },
  device: {
    label: "Device",
    hex: "#94A3B8",
    chipClass: "border-[#94A3B8]/55 bg-[#15181F]",
    chipIconClass: "bg-[#94A3B8]/18 text-[#CBD5E1]",
  },
  agent: {
    label: "Agent",
    hex: "#E2B96F",
    chipClass: "border-[#E2B96F]/60 bg-[#1C170F]",
    chipIconClass: "bg-[#E2B96F]/20 text-[#F5DFB0]",
  },
  token: {
    label: "Token",
    hex: "#C084FC",
    chipClass: "border-[#C084FC]/55 bg-[#191224]",
    chipIconClass: "bg-[#C084FC]/18 text-[#D8B4FE]",
  },
  tool: {
    label: "Tool",
    hex: "#2DD4BF",
    chipClass: "border-[#2DD4BF]/55 bg-[#0D1E1D]",
    chipIconClass: "bg-[#2DD4BF]/18 text-[#5EEAD4]",
  },
  secret: {
    label: "Secret",
    hex: "#F87171",
    chipClass: "border-[#F87171]/60 bg-[#201215]",
    chipIconClass: "bg-[#F87171]/18 text-[#FCA5A5]",
  },
};

interface CustomNodeData {
  node: GraphNode;
  isSelected: boolean;
  isCompromised: boolean;
  isExposedAsset: boolean;
  isContainedAsset: boolean;
  onAttackPath: boolean;
  reachRole: ReachRole;
  dimMode: DimMode;
  compact: boolean;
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

function opacityClassForDim(dimMode: DimMode): string {
  if (dimMode === "strong") return "opacity-25";
  if (dimMode === "soft") return "opacity-40";
  return "opacity-100";
}

function shortChipLabel(label: string): string {
  return label.length > 22 ? `${label.slice(0, 20)}…` : label;
}

/** Calm, low-noise node card (and compact chip for large/zoomed-out graphs). */
const AegisNode = memo(function AegisNode({
  data,
}: NodeProps<Node<CustomNodeData>>) {
  const {
    node,
    isSelected,
    isCompromised,
    isExposedAsset,
    isContainedAsset,
    onAttackPath,
    reachRole,
    dimMode,
    compact,
  } = data;

  const isCriticalSecret = node.type === "secret" && node.sensitivity === "critical";
  const Icon = isExposedAsset
    ? ShieldAlert
    : isContainedAsset
      ? CheckCircle2
      : NODE_ICON[node.type];
  const opacityClass = opacityClassForDim(dimMode);

  // Compact chip mode for >60 nodes when zoomed out (<0.6), except promoted nodes.
  if (compact) {
    const typeStyle = TYPE_STYLE[node.type];
    let chipContainer = `${typeStyle.chipClass}`;
    let chipIcon = typeStyle.chipIconClass;
    if (onAttackPath) {
      chipContainer = "border-[#EF4444]/85 bg-[#1C1013] shadow-[0_0_16px_rgba(239,68,68,0.22)]";
      chipIcon = "bg-[#EF4444]/20 text-[#FCA5A5]";
    }
    return (
      <div
        title={`${node.label} (${node.id})`}
        className={`flex h-[52px] w-[208px] items-center gap-2 rounded-full border px-3 text-left transition-opacity duration-150 ${chipContainer} ${opacityClass}`}
      >
        <Handle
          type="target"
          position={Position.Left}
          className="!h-1.5 !w-1.5 !border-[#09090B] !bg-[#52525E]"
        />
        <div
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${chipIcon}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-tight text-[#FAFAFA]">
          {shortChipLabel(node.label)}
        </div>
        {(isCriticalSecret || node.untrusted_input || node.external) && (
          <div className="flex shrink-0 items-center gap-1">
            {isCriticalSecret && (
              <span
                title="Critical secret"
                className="h-2.5 w-2.5 rounded-full bg-[#EF4444] ring-2 ring-[#EF4444]/30"
              />
            )}
            {node.untrusted_input && (
              <span
                title="Untrusted input"
                className="h-2.5 w-2.5 rounded-full bg-[#F59E0B] ring-2 ring-[#F59E0B]/30"
              />
            )}
            {node.external && (
              <Globe
                aria-label="External tool"
                className="h-3.5 w-3.5 text-[#E2B96F]"
              />
            )}
          </div>
        )}
        <Handle
          type="source"
          position={Position.Right}
          className="!h-1.5 !w-1.5 !border-[#09090B] !bg-[#52525E]"
        />
      </div>
    );
  }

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
      "border-[#EF4444]/85 bg-[#1E0E12] shadow-[0_0_28px_rgba(239,68,68,0.28)]";
    iconClass = "bg-[#EF4444]/20 text-[#FCA5A5]";
    statusDot = {
      color: "bg-[#EF4444]",
      label: isCompromised ? "Compromised" : "Exposed",
    };
  } else if (isContainedAsset) {
    containerClass = "border-[#22C55E]/70 bg-[#0D1A15] shadow-[0_0_18px_rgba(34,197,94,0.15)]";
    iconClass = "bg-[#22C55E]/15 text-[#86EFAC]";
    statusDot = { color: "bg-[#22C55E]", label: "Contained" };
  } else if (onAttackPath) {
    containerClass = "border-[#EF4444]/55 bg-[#181115] shadow-[0_0_14px_rgba(239,68,68,0.14)]";
    iconClass = "bg-[#EF4444]/15 text-[#FCA5A5]";
  } else if (isCriticalSecret) {
    statusDot = { color: "bg-[#EF4444]/80", label: "Critical" };
  } else if (node.untrusted_input) {
    statusDot = { color: "bg-[#F59E0B]", label: "Untrusted" };
  } else if (node.external) {
    statusDot = { color: "bg-[#E2B96F]", label: "External" };
  }

  // Keep critical secrets visibly marked even while highlighted in a reach route.
  if (isCriticalSecret && !isContainedAsset && reachRole !== "none") {
    statusDot = { color: "bg-[#EF4444]", label: "Critical" };
  }

  return (
    <div
      className={`w-[248px] rounded-xl border px-3.5 py-3 text-left transition-opacity duration-150 ${containerClass} ${opacityClass}`}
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
});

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
  multiColumn: boolean,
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

  const positions = new Map<string, { x: number; y: number }>();

  // Multi-column sub-wrapping for large graphs so chips avoid huge vertical towers
  // AND full cards (248x85) never overlap when zooming in past 0.6.
  if (multiColumn) {
    const cellW = 268;
    const cellH = 100;
    const bandGap = 112;
    const orderedBuckets = [...buckets.entries()].sort((a, b) => a[0] - b[0]);

    const subColCount = (len: number) =>
      len <= 12 ? 1 : len <= 55 ? 2 : Math.min(3, Math.ceil(len / 38));

    let maxRows = 1;
    for (const [, bucket] of orderedBuckets) {
      const sc = subColCount(bucket.length);
      maxRows = Math.max(maxRows, Math.ceil(bucket.length / sc));
    }
    const maxHeight = (maxRows - 1) * cellH;

    let cursorX = 40;
    for (const [, bucket] of orderedBuckets) {
      const sc = subColCount(bucket.length);
      const rows = Math.ceil(bucket.length / sc);
      const sorted = [...bucket].sort((a, b) => {
        const aCrit = a.type === "secret" && a.sensitivity === "critical" ? 0 : 1;
        const bCrit = b.type === "secret" && b.sensitivity === "critical" ? 0 : 1;
        return aCrit - bCrit || a.id.localeCompare(b.id);
      });
      const bandHeight = (rows - 1) * cellH;
      const offsetY = (maxHeight - bandHeight) / 2 + 40;
      sorted.forEach((node, idx) => {
        const subCol = Math.floor(idx / rows);
        const row = idx % rows;
        positions.set(node.id, {
          x: cursorX + subCol * cellW,
          y: offsetY + row * cellH,
        });
      });
      cursorX += sc * cellW + bandGap;
    }
    return positions;
  }

  const xGap = focusedLayout ? 324 : 310;
  const yGap = focusedLayout ? 148 : 118;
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
  required?: boolean;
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
  inspectorOpen: boolean;
  onToggleInspector: () => void;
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
  inspectorOpen,
  onToggleInspector,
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
  const { fitView, setCenter, getZoom } = useReactFlow();
  const isZoomedOut = useStore((s) => s.transform[2] < COMPACT_ZOOM_THRESHOLD);

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dimUnrelated, setDimUnrelated] = useState(false);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [hiddenCategories, setHiddenCategories] = useState<Set<GraphNode["type"]>>(
    () => new Set(),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLDivElement | null>(null);
  const skipNextFitRef = useRef(false);
  const pendingCenterNodeRef = useRef<string | null>(null);

  const isLargeGraph = graph.nodes.length > LARGE_GRAPH_THRESHOLD;
  const hasAnyPaths =
    analysis.paths.length > 0 || analysis.revokedEdges.length > 0;
  // Default to focused Attack Paths when paths exist so the screen reads in 1 second.
  const [displayMode, setDisplayMode] = useState<GraphDisplayMode>(
    hasAnyPaths ? "paths" : "full",
  );

  // Close overflow menu and search dropdown on outside click.
  useEffect(() => {
    if (!menuOpen && !searchOpen) return;
    function onDocClick(evt: MouseEvent) {
      const target = evt.target as globalThis.Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (searchOpen && searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen, searchOpen]);

  const effectiveDisplayMode: GraphDisplayMode =
    displayMode === "paths" && !hasAnyPaths && !compromisedNodeId ? "full" : displayMode;

  const categoryCounts = useMemo(() => {
    const counts: Record<GraphNode["type"], number> = {
      user: 0,
      device: 0,
      agent: 0,
      token: 0,
      tool: 0,
      secret: 0,
    };
    for (const n of graph.nodes) counts[n.type] += 1;
    return counts;
  }, [graph.nodes]);

  const hiddenNodeCount = useMemo(() => {
    if (hiddenCategories.size === 0) return 0;
    let total = 0;
    for (const n of graph.nodes) {
      if (hiddenCategories.has(n.type)) total += 1;
    }
    return total;
  }, [graph.nodes, hiddenCategories]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: GraphNode[] = [];
    for (const n of graph.nodes) {
      if (
        n.id.toLowerCase().includes(q) ||
        n.label.toLowerCase().includes(q)
      ) {
        matches.push(n);
      }
    }
    matches.sort((a, b) => {
      const aExact = a.id.toLowerCase() === q || a.label.toLowerCase() === q ? 0 : 1;
      const bExact = b.id.toLowerCase() === q || b.label.toLowerCase() === q ? 0 : 1;
      const aPrefix =
        a.id.toLowerCase().startsWith(q) || a.label.toLowerCase().startsWith(q) ? 0 : 1;
      const bPrefix =
        b.id.toLowerCase().startsWith(q) || b.label.toLowerCase().startsWith(q) ? 0 : 1;
      return aExact - bExact || aPrefix - bPrefix || a.id.localeCompare(b.id);
    });
    return matches.slice(0, 14);
  }, [graph.nodes, searchQuery]);

  // Layout & analysis state (independent of edge hover and zoom float).
  const layout = useMemo(() => {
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
    const baseVisibleNodes = useFocused
      ? graph.nodes.filter((n) => focusNodes.has(n.id))
      : graph.nodes;
    // Apply display-only category filters (analysis/counts/panel keep full graph).
    const visibleNodes =
      hiddenCategories.size === 0
        ? baseVisibleNodes
        : baseVisibleNodes.filter((n) => !hiddenCategories.has(n.type));
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
    const visibleActiveEdges = useFocused
      ? graph.edges.filter(
          (e) =>
            focusEdges.has(`${e.source}->${e.target}`) &&
            visibleNodeIds.has(e.source) &&
            visibleNodeIds.has(e.target),
        )
      : graph.edges.filter(
          (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target),
        );
    const visibleRevoked = revokedEdges.filter(
      ([u, v]) => visibleNodeIds.has(u) && visibleNodeIds.has(v),
    );

    const allLayoutEdges = [
      ...visibleActiveEdges.map((e) => ({ source: e.source, target: e.target })),
      ...visibleRevoked.map(([source, target]) => ({ source, target })),
    ];
    const useMultiColumn = visibleNodes.length > LARGE_GRAPH_THRESHOLD;
    const positions = computeLayeredPositions(
      visibleNodes,
      allLayoutEdges,
      useFocused && !useMultiColumn,
      useMultiColumn,
    );
    const hasHighlight =
      Boolean(activeReach) ||
      activePaths.length > 0 ||
      cutEdges.size > 0 ||
      containedSet.size > 0;

    const lookup = new Map<string, SelectedEdgeInfo>();
    for (const edge of visibleActiveEdges) {
      const key = `${edge.source}->${edge.target}`;
      lookup.set(key, {
        source: edge.source,
        target: edge.target,
        revocable: edge.revocable,
        required: Boolean(edge.required),
        revoked: false,
        recommendedCut: cutEdges.has(key),
      });
    }
    for (const [source, target] of visibleRevoked) {
      const key = `revoked:${source}->${target}`;
      lookup.set(key, {
        source,
        target,
        revocable: true,
        revoked: true,
        recommendedCut: false,
      });
    }

    return {
      visibleNodes,
      visibleActiveEdges,
      visibleRevoked,
      positions,
      edgeLookup: lookup,
      hasActivePaths: activePaths.length > 0,
      hasHighlight,
      useFocused,
      activeReach,
      reachDownNodes,
      reachUpNodes,
      reachBothNodes,
      reachDownEdges,
      reachUpEdges,
      cutEdges,
      exposedSet,
      containedSet,
      activeAttackNodes,
      activeAttackEdges,
    };
  }, [
    graph,
    analysis,
    reversePaths,
    nodeReach,
    viewMode,
    effectiveDisplayMode,
    selectedNodeId,
    compromisedNodeId,
    hiddenCategories,
  ]);

  const nodes = useMemo<Node<CustomNodeData>[]>(() => {
    const {
      visibleNodes,
      positions,
      hasHighlight,
      activeReach,
      reachDownNodes,
      reachUpNodes,
      reachBothNodes,
      exposedSet,
      containedSet,
      activeAttackNodes,
    } = layout;

    // On >60 nodes when zoomed out (<0.6), render compact chips except promoted nodes.
    // On <=60 nodes (e.g. 18-node sample graph) always render unchanged full cards.
    const chipsEnabled = isLargeGraph && isZoomedOut;

    return visibleNodes.map((node) => {
      // Overlap priority: selected > both (cycle) > downstream > upstream.
      let reachRole: ReachRole = "none";
      if (activeReach) {
        if (node.id === activeReach.node_id) reachRole = "selected";
        else if (reachBothNodes.has(node.id)) reachRole = "both";
        else if (reachDownNodes.has(node.id)) reachRole = "downstream";
        else if (reachUpNodes.has(node.id)) reachRole = "upstream";
      }
      const inReach = reachRole !== "none";
      const isSelected = node.id === selectedNodeId;
      const isCompromised = node.id === compromisedNodeId;
      const isExposedAsset = exposedSet.has(node.id);
      const isContainedAsset = containedSet.has(node.id);
      const isCriticalSecret = node.type === "secret" && node.sensitivity === "critical";

      // Dimming rule:
      // - Default (dimUnrelated OFF): never dim when nothing is selected; when a node is
      //   selected, dim only non-route nodes to "soft" (40% opacity, never lower).
      // - Toggle ON (dimUnrelated ON): apply old stronger 25% dimming outside relevant set.
      let dimMode: DimMode = "none";
      if (dimUnrelated) {
        const relevant = activeReach
          ? inReach
          : !hasHighlight ||
            activeAttackNodes.has(node.id) ||
            isContainedAsset ||
            isExposedAsset ||
            isSelected ||
            isCompromised;
        if (!relevant) dimMode = "strong";
      } else if (activeReach && !inReach) {
        dimMode = "soft";
      }

      const promoted =
        isSelected ||
        isCompromised ||
        isExposedAsset ||
        isContainedAsset ||
        isCriticalSecret ||
        inReach;
      const compact = chipsEnabled && !promoted;

      return {
        id: node.id,
        type: "aegis",
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        draggable: true,
        initialWidth: compact ? 208 : 248,
        initialHeight: compact ? 52 : 85,
        data: {
          node,
          isSelected,
          isCompromised,
          isExposedAsset,
          isContainedAsset,
          onAttackPath: activeAttackNodes.has(node.id),
          reachRole,
          dimMode,
          compact,
        },
      };
    });
  }, [layout, isLargeGraph, isZoomedOut, selectedNodeId, compromisedNodeId, dimUnrelated]);

  const edges = useMemo<Edge[]>(() => {
    const {
      visibleActiveEdges,
      visibleRevoked,
      hasHighlight,
      useFocused,
      activeReach,
      reachDownEdges,
      reachUpEdges,
      cutEdges,
      activeAttackEdges,
    } = layout;

    const activeFlowEdges: Edge[] = visibleActiveEdges.map((edge: GraphEdge) => {
      const key = `${edge.source}->${edge.target}`;
      const isCut = cutEdges.has(key);
      const isAttack = activeAttackEdges.has(key);
      const inDown = reachDownEdges.has(key);
      const inUp = reachUpEdges.has(key);
      const inBoth = inDown && inUp;
      const isHovered = hoveredEdgeId === key;
      const isEdgeSelected =
        selectedEdge !== null &&
        !selectedEdge.revoked &&
        selectedEdge.source === edge.source &&
        selectedEdge.target === edge.target;

      // Dense large graphs use thinner edges with lower base alpha so areas stay readable;
      // normal graphs use bolder, sharper lines (hand-ported from puspita-Aegisgraph).
      let stroke = isLargeGraph
        ? edge.revocable
          ? "rgba(226,185,111,0.34)"
          : "rgba(148,163,184,0.24)"
        : edge.revocable
          ? "#E2B96F"
          : "#8E8E99";
      let strokeWidth = isLargeGraph ? 1.15 : edge.revocable ? 2.2 : 1.7;
      let strokeDasharray: string | undefined = edge.revocable ? "7 4" : undefined;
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
      let zIndex = 0;
      let markerSize = isLargeGraph ? 11 : 16;

      // Opacity rule:
      // - Default (dimUnrelated OFF): never below 0.4; full 1.0 when nothing is selected.
      // - Toggle ON (dimUnrelated ON): keep background edges legible (0.62 outside active reach).
      let opacity = 1;
      if (isEdgeSelected || isHovered || isAttack || isCut || inDown || inUp) {
        opacity = 1;
      } else if (dimUnrelated) {
        opacity = activeReach ? 0.25 : hasHighlight && !useFocused ? 0.62 : 1;
      } else if (activeReach) {
        opacity = 0.45;
      }

      if (isEdgeSelected) {
        stroke = "#E2B96F";
        strokeWidth = 2.6;
        markerSize = 14;
        zIndex = 30;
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
        markerSize = 14;
        zIndex = 20;
      } else if (activeReach && inBoth) {
        // Both (cycle) beats downstream and upstream; keep revocable dash distinct.
        stroke = "#A855F7";
        strokeWidth = 2.4;
        markerSize = 14;
        zIndex = 25;
      } else if (activeReach && inDown) {
        stroke = "#38BDF8";
        strokeWidth = 2.2;
        markerSize = 14;
        zIndex = 22;
      } else if (activeReach && inUp) {
        stroke = "#F59E0B";
        strokeWidth = 2.2;
        markerSize = 14;
        zIndex = 21;
      } else if (isCut && viewMode === "before") {
        stroke = "#EF4444";
        strokeWidth = 2.2;
        strokeDasharray = "5 4";
        label = "Cut";
        animated = true;
        className = "attack-glow";
        markerSize = 14;
        zIndex = 20;
      } else if (isAttack && !activeReach) {
        stroke = "#EF4444";
        strokeWidth = 2;
        strokeDasharray = undefined;
        animated = true;
        className = "attack-glow";
        markerSize = 14;
        zIndex = 18;
      } else if (isHovered) {
        stroke = edge.revocable ? "#F5DFB0" : "#E4E4E7";
        strokeWidth = 2.2;
        markerSize = 14;
        zIndex = 26;
      } else if (dimUnrelated && viewMode === "after" && useFocused && !activeReach) {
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
        zIndex,
        style: {
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity,
          cursor: "pointer",
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: markerSize,
          height: markerSize,
        },
      };
    });

    const revokedFlowEdges: Edge[] = visibleRevoked.map(([source, target]) => {
      const key = `revoked:${source}->${target}`;
      const isHovered = hoveredEdgeId === key;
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
        zIndex: isEdgeSelected || isHovered ? 24 : 10,
        style: {
          stroke: isEdgeSelected ? "#E2B96F" : isHovered ? "#A1A1AA" : "#52525E",
          strokeWidth: isEdgeSelected || isHovered ? 2.4 : 1.5,
          strokeDasharray: "2 5",
          opacity: isEdgeSelected || isHovered ? 1 : 0.78,
          cursor: "pointer",
        },
      };
    });

    return [...activeFlowEdges, ...revokedFlowEdges];
  }, [layout, isLargeGraph, hoveredEdgeId, selectedEdge, dimUnrelated, viewMode]);

  const visibleNodeKey = layout.visibleNodes.map((n) => n.id).join(",");
  const fitPadding = isLargeGraph ? 0.08 : 0.06;
  const positionsRef = useRef(layout.positions);
  positionsRef.current = layout.positions;

  useEffect(() => {
    if (pendingCenterNodeRef.current) {
      const targetId = pendingCenterNodeRef.current;
      const pos = positionsRef.current.get(targetId);
      if (pos) {
        pendingCenterNodeRef.current = null;
        const targetZoom = Math.max(getZoom(), 0.78);
        window.requestAnimationFrame(() => {
          void setCenter(pos.x + 124, pos.y + 42, {
            zoom: targetZoom,
            duration: 300,
          });
        });
        return;
      }
    }
    if (skipNextFitRef.current) {
      skipNextFitRef.current = false;
      return;
    }
    let innerTimer = 0;
    const raf = window.requestAnimationFrame(() => {
      innerTimer = window.setTimeout(() => {
        void fitView({ padding: fitPadding, duration: 220 });
      }, 60);
    });
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(innerTimer);
    };
  }, [
    effectiveDisplayMode,
    visibleNodeKey,
    layout.visibleActiveEdges.length,
    compromisedNodeId,
    fitPadding,
    fitView,
    setCenter,
    getZoom,
  ]);

  const handleToggleCategory = useCallback((type: GraphNode["type"]) => {
    setHiddenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);

  const handleShowAllCategories = useCallback(() => {
    setHiddenCategories(new Set());
  }, []);

  const handlePickSearchNode = useCallback(
    (node: GraphNode) => {
      setSearchOpen(false);
      setSearchQuery("");
      const wasHidden = hiddenCategories.has(node.type);
      // Unhide the node's category if currently filtered out so it can be centred & viewed.
      if (wasHidden) {
        setHiddenCategories((prev) => {
          const next = new Set(prev);
          next.delete(node.type);
          return next;
        });
      }
      skipNextFitRef.current = true;
      const pos = layout.positions.get(node.id);
      if (!wasHidden && pos && effectiveDisplayMode === "full") {
        pendingCenterNodeRef.current = null;
        onSelectNode(node.id);
        const targetZoom = Math.max(getZoom(), 0.78);
        window.requestAnimationFrame(() => {
          void setCenter(pos.x + 124, pos.y + 42, {
            zoom: targetZoom,
            duration: 300,
          });
        });
        return;
      }
      pendingCenterNodeRef.current = node.id;
      onSelectNode(node.id);
      if (!wasHidden && pos) {
        const targetZoom = Math.max(getZoom(), 0.78);
        window.requestAnimationFrame(() => {
          void setCenter(pos.x + 124, pos.y + 42, {
            zoom: targetZoom,
            duration: 300,
          });
        });
      }
    },
    [
      hiddenCategories,
      onSelectNode,
      layout.positions,
      effectiveDisplayMode,
      getZoom,
      setCenter,
    ],
  );

  const miniMapNodeColor = useCallback(
    (n: Node) => {
      const d = n.data as CustomNodeData | undefined;
      if (!d?.node) return "#52525E";
      if (d.reachRole === "selected" || d.isSelected) return "#E2B96F";
      if (d.reachRole === "both") return "#A855F7";
      if (d.reachRole === "downstream") return "#38BDF8";
      if (d.reachRole === "upstream") return "#F59E0B";
      if (d.isExposedAsset || d.isCompromised) return "#EF4444";
      if (d.isContainedAsset) return "#22C55E";
      return TYPE_STYLE[d.node.type].hex;
    },
    [],
  );

  const sortedNodes = useMemo(
    () =>
      [...graph.nodes].sort(
        (a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
      ),
    [graph.nodes],
  );

  return (
    <div className="flex h-full w-full flex-col bg-[#09090B]">
      {/* Primary Toolbar (wraps cleanly instead of overlapping on narrow widths) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0C0C0F] px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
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
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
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
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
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
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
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
              className={`rounded-md px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                viewMode === "after"
                  ? "bg-[#22C55E]/15 text-[#86EFAC]"
                  : "text-[#71717A] hover:text-[#D4D4D8]"
              }`}
            >
              After fix
            </button>
          </div>

          {/* Dim Unrelated Nodes Toggle (default OFF) */}
          <button
            type="button"
            aria-pressed={dimUnrelated}
            onClick={() => setDimUnrelated((prev) => !prev)}
            title="Apply stronger dimming to nodes and edges outside the active highlight"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
              dimUnrelated
                ? "border-[#E2B96F]/60 bg-[#E2B96F]/12 text-[#F5DFB0]"
                : "border-white/[0.08] bg-white/[0.03] text-[#9E9EA9] hover:border-white/[0.16] hover:text-[#E4E4E7]"
            }`}
          >
            {dimUnrelated ? (
              <EyeOff className="h-3.5 w-3.5 text-[#E2B96F]" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            Dim unrelated nodes
          </button>

          {graphSource && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset ${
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

        {/* Right: Fixes & details + Upload JSON + Assume compromised + Overflow Menu */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={inspectorOpen}
            onClick={onToggleInspector}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
              inspectorOpen
                ? "border-[#E2B96F]/70 bg-[#E2B96F]/15 text-[#F5DFB0]"
                : "border-white/[0.1] bg-white/[0.04] text-[#FAFAFA] hover:border-[#E2B96F]/60 hover:bg-white/[0.08]"
            }`}
          >
            <Info className="h-3.5 w-3.5 text-[#E2B96F]" />
            <span>Fixes &amp; details</span>
            {(analysis.critical.length > 0 || analysis.revocations.length > 0) && (
              <span className="rounded-full bg-[#EF4444]/20 px-1.5 py-0.2 font-mono text-[10px] text-[#FCA5A5]">
                {analysis.revocations.length > 0
                  ? `${analysis.revocations.length} fix${analysis.revocations.length === 1 ? "" : "es"}`
                  : `${analysis.critical.length}`}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenImportJson}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#E4E4E7] transition-colors hover:border-[#E2B96F]/60 hover:bg-white/[0.07]"
          >
            <Upload className="h-3.5 w-3.5 text-[#E2B96F]" />
            Upload JSON
          </button>

          <select
            aria-label="Assume compromised node"
            value={compromisedNodeId ?? ""}
            disabled={busy}
            onChange={(e) => onAssumeCompromised(e.target.value || null)}
            className="h-8 max-w-[180px] rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[12px] text-[#D4D4D8] focus:border-[#E2B96F]/70 focus:outline-none disabled:opacity-50"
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

          {/* Compact More Menu */}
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

      {/* Find & Category Filter Strip (display-only; never changes analysis/counts) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0A0A0D] px-4 py-1.5">
        <div ref={searchRef} className="relative w-full max-w-[260px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
          <input
            type="text"
            aria-label="Search nodes by id or label"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSearchOpen(false);
              } else if (e.key === "Enter" && searchResults.length > 0) {
                e.preventDefault();
                handlePickSearchNode(searchResults[0]);
              }
            }}
            placeholder="Find node by id or label…"
            className="h-7 w-full rounded-lg border border-white/[0.08] bg-white/[0.03] pl-8 pr-7 text-[12px] text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#E2B96F]/70 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchQuery("");
                setSearchOpen(false);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#E4E4E7]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          {searchOpen && searchQuery.trim() && (
            <div
              role="listbox"
              aria-label="Matching graph nodes"
              className="absolute left-0 top-8 z-40 max-h-64 w-72 overflow-y-auto rounded-xl border border-white/[0.1] bg-[#141418] p-1 shadow-2xl"
            >
              {searchResults.length === 0 ? (
                <div className="px-3 py-2 text-[12px] text-[#71717A]">
                  No nodes match “{searchQuery.trim()}”.
                </div>
              ) : (
                searchResults.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    role="option"
                    onClick={() => handlePickSearchNode(node)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.07]"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: TYPE_STYLE[node.type].hex }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium text-[#F4F4F5]">
                        {node.label}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[#71717A]">
                        {node.id} · {node.type}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter node categories">
          {CATEGORY_ORDER.map((type) => {
            const hidden = hiddenCategories.has(type);
            const count = categoryCounts[type];
            const style = TYPE_STYLE[type];
            return (
              <button
                key={type}
                type="button"
                aria-pressed={!hidden}
                onClick={() => handleToggleCategory(type)}
                className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  hidden
                    ? "border-white/[0.07] bg-transparent text-[#52525E] line-through hover:text-[#9E9EA9]"
                    : "border-white/[0.1] bg-white/[0.04] text-[#D4D4D8] hover:border-white/[0.2]"
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: style.hex,
                    opacity: hidden ? 0.3 : 1,
                  }}
                />
                <span>{style.label}</span>
                <span className="font-mono text-[10px] text-[#71717A]">{count}</span>
              </button>
            );
          })}

          {hiddenNodeCount > 0 && (
            <>
              <span className="inline-flex h-6 items-center rounded-full bg-[#F59E0B]/15 px-2 text-[11px] font-medium text-[#FCD34D] ring-1 ring-inset ring-[#F59E0B]/30">
                {hiddenNodeCount} hidden
              </span>
              <button
                type="button"
                onClick={handleShowAllCategories}
                className="inline-flex h-6 items-center rounded-full border border-[#E2B96F]/45 bg-[#E2B96F]/10 px-2 text-[11px] font-medium text-[#F5DFB0] hover:bg-[#E2B96F]/20"
              >
                Show all
              </button>
            </>
          )}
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
            const info = layout.edgeLookup.get(edge.id);
            if (info) onSelectEdge(info);
          }}
          onEdgeMouseEnter={(_evt, edge) => setHoveredEdgeId(edge.id)}
          onEdgeMouseLeave={() => setHoveredEdgeId(null)}
          onPaneClick={() => onClearSelection()}
          onlyRenderVisibleElements={isLargeGraph}
          fitView
          fitViewOptions={{ padding: fitPadding }}
          minZoom={0.05}
          maxZoom={1.7}
          panOnDrag
          zoomOnScroll
        >
          <Background variant={BackgroundVariant.Dots} gap={26} size={1} color="rgba(255,255,255,0.06)" />
          <Controls showInteractive={false} />
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={miniMapNodeColor}
            maskColor="rgba(9, 9, 11, 0.72)"
            bgColor="#0C0C0F"
            style={{ width: 148, height: 98 }}
          />
        </ReactFlow>

        {/* Quiet top-left state hint */}
        <div className="pointer-events-none absolute left-4 top-3">
          {layout.hasActivePaths ? (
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

        {/* Compact / Expandable Floating Legend */}
        <div className="absolute bottom-3 left-[56px] z-10 flex max-w-[calc(100%-70px)] flex-col items-start sm:left-[60px] sm:max-w-[calc(100%-236px)]">
          {legendOpen && (
            <div className="mb-1.5 flex w-[min(640px,calc(100vw-88px))] max-w-full flex-col gap-1.5 rounded-xl border border-white/[0.1] bg-[#111114]/95 px-3.5 py-2 text-[10px] text-[#D4D4D8] shadow-xl backdrop-blur sm:w-[min(640px,calc(100vw-320px))]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
              <div className="text-[10px] text-[#9E9EA9]">
                Priority: Selected &gt; Both &gt; Downstream &gt; Upstream · Dashed = can remove, Solid = locked · Compact chips &gt;60 nodes &amp; &lt;60% zoom
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setLegendOpen((open) => !open)}
            aria-expanded={legendOpen}
            aria-label={legendOpen ? "Collapse graph legend" : "Expand graph legend"}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-white/[0.1] bg-[#111114]/95 px-3 py-1 text-[11px] font-medium text-[#D4D4D8] shadow-lg backdrop-blur transition-colors hover:border-[#E2B96F]/50 hover:text-[#FAFAFA]"
          >
            <Info className="h-3 w-3 text-[#E2B96F]" />
            <span>Legend</span>
            <span className="hidden items-center gap-1 sm:inline-flex" aria-hidden="true">
              <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#A855F7]" />
            </span>
            {legendOpen ? (
              <ChevronDown className="h-3 w-3 text-[#9E9EA9]" />
            ) : (
              <ChevronUp className="h-3 w-3 text-[#9E9EA9]" />
            )}
          </button>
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
