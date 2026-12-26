import { useEffect, useMemo, useState } from "react";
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
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  Upload,
  User,
  Wrench,
} from "lucide-react";
import type {
  GraphEdge,
  GraphNode,
  GraphResponse,
  OverviewResponse,
  SimulateResponse,
} from "../types/api";
import { StatusBadge } from "./StatusBadge";

interface CustomNodeData {
  node: GraphNode;
  isSelected: boolean;
  isCompromised: boolean;
  isCriticalTarget: boolean;
  onAttackPath: boolean;
  inCount: number;
  outCount: number;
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

const MINIMAP_COLORS: Record<GraphNode["type"], string> = {
  user: "#146C43",
  device: "#52524E",
  agent: "#354BFF",
  token: "#9A5800",
  tool: "#171717",
  secret: "#C92A2A",
};

const TYPE_STYLE: Record<GraphNode["type"], { accentBar: string; icon: string; tag: string }> = {
  user: {
    accentBar: "border-l-[#146C43]",
    icon: "bg-[#E6F4EC] text-[#146C43] border-[#146C43]/30",
    tag: "text-[#146C43] bg-[#E6F4EC]",
  },
  device: {
    accentBar: "border-l-[#52524E]",
    icon: "bg-[#EFEFE7] text-[#171717] border-[#171717]/20",
    tag: "text-[#52524E] bg-[#EFEFE7]",
  },
  agent: {
    accentBar: "border-l-[#354BFF]",
    icon: "bg-[#354BFF] text-[#FFFFFF] border-[#354BFF]",
    tag: "text-[#2438E0] bg-[#EAEDFF]",
  },
  token: {
    accentBar: "border-l-[#9A5800]",
    icon: "bg-[#FEF3C7] text-[#9A5800] border-[#9A5800]/30",
    tag: "text-[#9A5800] bg-[#FEF3C7]",
  },
  tool: {
    accentBar: "border-l-[#171717]",
    icon: "bg-[#171717] text-[#F7F7F2] border-[#171717]",
    tag: "text-[#171717] bg-[#EFEFE7]",
  },
  secret: {
    accentBar: "border-l-[#171717]",
    icon: "bg-[#EFEFE7] text-[#171717] border-[#171717]/30",
    tag: "text-[#171717] bg-[#EFEFE7]",
  },
};

function AegisNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const { node, isSelected, isCompromised, isCriticalTarget, onAttackPath } = data;
  const Icon = isCriticalTarget ? ShieldAlert : NODE_ICON[node.type];
  const base = TYPE_STYLE[node.type];

  let containerClass = `border-[#171717]/35 border-l-[3px] ${base.accentBar} bg-[#FFFFFF]`;
  let iconClass = base.icon;
  let idClass = "text-[#171717]";

  if (isCriticalTarget || isCompromised) {
    containerClass =
      "border-[#C92A2A] border-l-[4px] border-l-[#C92A2A] bg-[#FDECEC] shadow-[4px_4px_0_rgba(201,42,42,0.18)]";
    iconClass = "bg-[#C92A2A] text-[#FFFFFF] border-[#C92A2A]";
    idClass = "text-[#7F1D1D]";
  } else if (onAttackPath) {
    containerClass =
      "border-[#C92A2A]/80 border-l-[4px] border-l-[#C92A2A] bg-[#FFFFFF] shadow-[3px_3px_0_rgba(201,42,42,0.12)]";
    iconClass = "bg-[#FDECEC] text-[#C92A2A] border-[#C92A2A]/40";
  } else if (isSelected) {
    containerClass =
      "border-[#354BFF] border-l-[4px] border-l-[#354BFF] bg-[#FFFFFF] shadow-[4px_4px_0_rgba(53,75,255,0.2)]";
    iconClass = "bg-[#354BFF] text-[#FFFFFF] border-[#354BFF]";
    idClass = "text-[#2438E0]";
  } else if (node.type === "secret" && node.sensitivity === "critical") {
    containerClass = "border-[#C92A2A]/60 border-l-[3px] border-l-[#C92A2A] bg-[#FFF8F8]";
    iconClass = "bg-[#FDECEC] text-[#C92A2A] border-[#C92A2A]/35";
  } else if (node.untrusted_input) {
    containerClass = "border-[#9A5800]/55 border-l-[3px] border-l-[#9A5800] bg-[#FFFDF5]";
  }

  return (
    <div
      className={`min-w-[206px] max-w-[232px] rounded-sm border px-3.5 py-2.5 text-left transition-all duration-150 ${containerClass}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !rounded-full !border-2 !border-[#F7F7F2] !bg-[#171717]"
      />
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border ${iconClass}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-medium text-[#52524E]">
            {node.label}
          </div>
          <div className={`truncate font-mono text-[12px] font-semibold ${idClass}`}>
            {node.id}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1">
        <span className={`rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${base.tag}`}>
          {node.type}
        </span>
        {node.sensitivity === "critical" && (
          <span className="inline-flex items-center gap-0.5 rounded-sm bg-[#C92A2A] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#FFFFFF]">
            <ShieldAlert className="h-2.5 w-2.5" />
            critical
          </span>
        )}
        {node.sensitivity && node.sensitivity !== "critical" && (
          <span className="rounded-sm border border-[#171717]/20 bg-[#F7F7F2] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#52524E]">
            {node.sensitivity}
          </span>
        )}
        {node.untrusted_input && (
          <span className="inline-flex items-center gap-0.5 rounded-sm bg-[#FEF3C7] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#9A5800]">
            <AlertTriangle className="h-2.5 w-2.5" />
            untrusted
          </span>
        )}
        {node.external && (
          <span className="inline-flex items-center gap-0.5 rounded-sm bg-[#D7F36A] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#171717]">
            <Globe className="h-2.5 w-2.5" />
            external
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !rounded-full !border-2 !border-[#F7F7F2] !bg-[#171717]"
      />
    </div>
  );
}

const NODE_TYPES = { aegis: AegisNode };
const SOURCE_TYPES = new Set<GraphNode["type"]>(["agent", "user", "device"]);

export function findPathsToTarget(graph: GraphResponse, targetId: string): string[][] {
  const incoming = new Map<string, string[]>();
  for (const node of graph.nodes) incoming.set(node.id, []);
  for (const edge of graph.edges) incoming.get(edge.target)?.push(edge.source);
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const paths: string[][] = [];

  function dfs(current: string, reversedPath: string[], visited: Set<string>) {
    if (paths.length >= 24) return;
    const node = nodeById.get(current);
    if (current !== targetId && node && SOURCE_TYPES.has(node.type)) {
      paths.push([...reversedPath].reverse());
    }
    for (const pred of [...(incoming.get(current) ?? [])].sort()) {
      if (visited.has(pred)) continue;
      visited.add(pred);
      reversedPath.push(pred);
      dfs(pred, reversedPath, visited);
      reversedPath.pop();
      visited.delete(pred);
    }
  }

  dfs(targetId, [targetId], new Set([targetId]));
  return paths.sort((a, b) => a.length - b.length || a.join(",").localeCompare(b.join(",")));
}

function computeLayeredPositions(
  graph: GraphResponse,
  revokedEdges: [string, string][],
): Map<string, { x: number; y: number }> {
  const allEdges = [
    ...graph.edges.map((e) => ({ source: e.source, target: e.target })),
    ...revokedEdges.map(([source, target]) => ({ source, target })),
  ];
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of graph.nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of allEdges) {
    if (!inDegree.has(edge.source) || !inDegree.has(edge.target)) continue;
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)?.push(edge.target);
  }

  const layer = new Map<string, number>();
  const roots = graph.nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .map((n) => n.id)
    .sort();
  const queue = roots.length > 0 ? [...roots] : graph.nodes.map((n) => n.id).sort();
  for (const id of queue) layer.set(id, 0);

  let guard = 0;
  while (queue.length > 0 && guard < 2000) {
    guard += 1;
    const current = queue.shift()!;
    const currentLayer = layer.get(current) ?? 0;
    for (const next of [...new Set(outgoing.get(current) ?? [])].sort()) {
      const candidate = currentLayer + 1;
      if (candidate > (layer.get(next) ?? -1) && candidate <= graph.nodes.length) {
        layer.set(next, candidate);
        queue.push(next);
      }
    }
  }

  const buckets = new Map<number, GraphNode[]>();
  for (const node of graph.nodes) {
    const col = layer.get(node.id) ?? 0;
    const list = buckets.get(col) ?? [];
    list.push(node);
    buckets.set(col, list);
  }

  const positions = new Map<string, { x: number; y: number }>();
  for (const [col, bucket] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    const sorted = [...bucket].sort((a, b) => a.id.localeCompare(b.id));
    const totalHeight = (sorted.length - 1) * 124;
    sorted.forEach((node, idx) => {
      positions.set(node.id, {
        x: col * 304 + 40,
        y: idx * 124 - totalHeight / 2 + 270,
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
  overview: OverviewResponse | null;
  selectedNodeId: string | null;
  selectedEdge: SelectedEdgeInfo | null;
  compromisedNodeId: string | null;
  simulation: SimulateResponse | null;
  busy: boolean;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edge: SelectedEdgeInfo) => void;
  onClearSelection?: () => void;
  onRefresh: () => void;
  onOpenImport?: () => void;
}

function BlastGraphInner({
  graph,
  overview,
  selectedNodeId,
  selectedEdge,
  compromisedNodeId,
  simulation,
  busy,
  onSelectNode,
  onSelectEdge,
  onClearSelection,
  onRefresh,
  onOpenImport,
}: BlastGraphInnerProps) {
  const { fitView } = useReactFlow();
  const [hoveredNode, setHoveredNode] = useState<{
    node: GraphNode;
    inCount: number;
    outCount: number;
  } | null>(null);
  const revokedEdges = overview?.revoked_edges ?? [];

  const { nodes, edges, edgeLookup, hasAttackPaths, cutCount, pathCount, criticalCount } = useMemo(() => {
    const positions = computeLayeredPositions(graph, revokedEdges);
    const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

    const inCounts = new Map<string, number>();
    const outCounts = new Map<string, number>();
    for (const edge of graph.edges) {
      outCounts.set(edge.source, (outCounts.get(edge.source) ?? 0) + 1);
      inCounts.set(edge.target, (inCounts.get(edge.target) ?? 0) + 1);
    }

    const activePaths = simulation
      ? simulation.paths
      : selectedNode?.type === "secret"
        ? findPathsToTarget(graph, selectedNode.id)
        : (overview?.paths ?? []);
    const activeCritical = simulation
      ? simulation.critical
      : selectedNode?.type === "secret"
        ? [selectedNode.id]
        : (overview?.critical ?? []);
    const activeCuts = simulation
      ? simulation.revocations
      : selectedNode?.type === "secret"
        ? []
        : (overview?.revocations ?? []);

    const criticalSet = new Set(activeCritical);
    const attackNodes = new Set<string>();
    const attackEdges = new Set<string>();
    for (const path of activePaths) {
      for (const n of path) attackNodes.add(n);
      for (let i = 0; i < path.length - 1; i += 1) {
        attackEdges.add(`${path[i]}->${path[i + 1]}`);
      }
    }
    const cutEdges = new Set(activeCuts.map(([u, v]) => `${u}->${v}`));
    const hasHighlight = activePaths.length > 0 || cutEdges.size > 0;
    const lookup = new Map<string, SelectedEdgeInfo>();

    const flowNodes: Node<CustomNodeData>[] = graph.nodes.map((node) => ({
      id: node.id,
      type: "aegis",
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      draggable: true,
      data: {
        node,
        isSelected: node.id === selectedNodeId,
        isCompromised:
          node.id === compromisedNodeId && (simulation?.critical.length ?? 0) > 0,
        isCriticalTarget: criticalSet.has(node.id),
        onAttackPath: attackNodes.has(node.id),
        inCount: inCounts.get(node.id) ?? 0,
        outCount: outCounts.get(node.id) ?? 0,
      },
    }));

    const activeFlowEdges: Edge[] = graph.edges.map((edge: GraphEdge) => {
      const key = `${edge.source}->${edge.target}`;
      const isCut = cutEdges.has(key);
      const isAttack = attackEdges.has(key);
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

      let stroke = edge.revocable ? "#1D32C9" : "#52524E";
      let strokeWidth = edge.revocable ? 2.4 : 1.8;
      let strokeDasharray: string | undefined = edge.revocable ? "7 4" : undefined;
      let label: string | undefined;
      let className: string | undefined;

      if (isEdgeSelected) {
        stroke = "#354BFF";
        strokeWidth = 3;
      } else if (isCut) {
        stroke = "#C92A2A";
        strokeWidth = 2.6;
        strokeDasharray = "6 5";
        label = "CUT HERE";
        className = "cut-edge-dash";
      } else if (isAttack) {
        stroke = "#C92A2A";
        strokeWidth = 2.3;
        strokeDasharray = "8 6";
        className = "attack-edge-dash";
      }

      return {
        id: key,
        source: edge.source,
        target: edge.target,
        animated: false,
        className,
        label,
        labelStyle: { fill: "#FFFFFF", fontSize: 10, fontWeight: 700 },
        labelBgStyle: {
          fill: "#C92A2A",
          fillOpacity: 1,
          stroke: "#171717",
          strokeWidth: 1,
        },
        labelBgPadding: [7, 3] as [number, number],
        labelBgBorderRadius: 2,
        interactionWidth: 16,
        style: {
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity: isEdgeSelected || isAttack || isCut || !hasHighlight ? 1 : 0.62,
          cursor: "pointer",
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke, width: 16, height: 16 },
      };
    });

    const nodeIds = new Set(graph.nodes.map((n) => n.id));
    const revokedFlowEdges: Edge[] = revokedEdges
      .filter(([source, target]) => nodeIds.has(source) && nodeIds.has(target))
      .map(([source, target]) => {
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
          label: "REVOKED",
          labelStyle: { fill: "#52524E", fontSize: 9, fontWeight: 600 },
          labelBgStyle: {
            fill: "#EFEFE7",
            fillOpacity: 1,
            stroke: isEdgeSelected ? "#354BFF" : "#171717",
            strokeOpacity: isEdgeSelected ? 1 : 0.35,
          },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 2,
          interactionWidth: 16,
          style: {
            stroke: isEdgeSelected ? "#354BFF" : "#787872",
            strokeWidth: isEdgeSelected ? 2.4 : 1.4,
            strokeDasharray: "2 5",
            opacity: 0.75,
            cursor: "pointer",
          },
        };
      });

    return {
      nodes: flowNodes,
      edges: [...activeFlowEdges, ...revokedFlowEdges],
      edgeLookup: lookup,
      hasAttackPaths: activePaths.length > 0,
      cutCount: activeCuts.length,
      pathCount: activePaths.length,
      criticalCount: activeCritical.length,
    };
  }, [graph, overview, revokedEdges, selectedNodeId, selectedEdge, compromisedNodeId, simulation]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.06, duration: 280 });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [graph.nodes.length, graph.edges.length, revokedEdges.length, fitView]);

  return (
    <div className="relative h-full w-full bg-[#F7F7F2]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodeClick={(_evt, node) => onSelectNode(node.id)}
        onNodeMouseEnter={(_evt, node) => {
          const d = node.data as CustomNodeData;
          setHoveredNode({ node: d.node, inCount: d.inCount, outCount: d.outCount });
        }}
        onNodeMouseLeave={() => setHoveredNode(null)}
        onEdgeClick={(_evt, edge) => {
          const info = edgeLookup.get(edge.id);
          if (info) onSelectEdge(info);
        }}
        onPaneClick={() => onClearSelection?.()}
        fitView
        fitViewOptions={{ padding: 0.06 }}
        minZoom={0.28}
        maxZoom={1.7}
        panOnDrag
        zoomOnScroll
      >
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.2} color="rgba(23,23,23,0.16)" />
        <Controls showInteractive={false} />
        <MiniMap
          className="!hidden md:!block"
          pannable
          zoomable
          bgColor="#EFEFE7"
          nodeStrokeColor="#171717"
          nodeStrokeWidth={1.5}
          nodeColor={(node) => {
            const d = node.data as CustomNodeData | undefined;
            if (d?.isCriticalTarget || d?.isCompromised) return "#C92A2A";
            if (d?.onAttackPath) return "#E03131";
            return d ? (MINIMAP_COLORS[d.node.type] ?? "#52524E") : "#52524E";
          }}
          maskColor="rgba(23, 23, 23, 0.1)"
        />
      </ReactFlow>

      {/* Top Editorial Canvas Masthead */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto border border-[#171717] bg-[#FFFFFF]/95 px-4 py-3 backdrop-blur-sm">
          <div className="neo-kicker text-[#354BFF]">01 / Blast-Radius Graph</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h1 className="neo-display text-[22px] font-bold leading-none text-[#171717] sm:text-[26px]">
              {hasAttackPaths
                ? `${criticalCount} critical exposure${criticalCount === 1 ? "" : "s"} mapped`
                : "Surface isolated"}
            </h1>
            <span className="font-mono text-[11px] text-[#52524E]">
              {graph.nodes.length} nodes · {graph.edges.length} edges · {pathCount} path{pathCount === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {hasAttackPaths ? (
            <StatusBadge tone="rose" dot pulse>
              <ShieldAlert className="h-3 w-3" />
              {cutCount} cut{cutCount === 1 ? "" : "s"} needed
            </StatusBadge>
          ) : (
            <StatusBadge tone="lime" dot>
              <Lock className="h-3 w-3" />
              Contained
            </StatusBadge>
          )}
          {onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              disabled={busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-[#354BFF] px-3 font-mono text-[11px] font-semibold text-[#FFFFFF] transition-colors hover:bg-[#2438E0] disabled:opacity-50"
            >
              <Upload className="h-3 w-3" />
              <span>Import JSON</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.06, duration: 280 })}
            aria-label="Fit graph to view"
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[#171717] bg-[#FFFFFF] px-2.5 font-mono text-[11px] font-medium text-[#171717] transition-colors hover:bg-[#171717] hover:text-[#F7F7F2]"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">Fit</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[#171717] bg-[#FFFFFF] px-2.5 font-mono text-[11px] font-medium text-[#171717] transition-colors hover:bg-[#171717] hover:text-[#F7F7F2] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Hover Tooltip */}
      {hoveredNode && (
        <div className="animate-modal-in pointer-events-none absolute left-4 top-[96px] z-20 w-64 border border-[#171717] bg-[#FFFFFF] p-3.5 shadow-[5px_5px_0_rgba(23,23,23,0.1)]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[13px] font-semibold text-[#171717]">
              {hoveredNode.node.label}
            </span>
            <StatusBadge tone="blue">{hoveredNode.node.type}</StatusBadge>
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-[#354BFF]">
            {hoveredNode.node.id}
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-[#171717]/15 pt-2 font-mono text-[10px] text-[#52524E]">
            <span>{hoveredNode.inCount} incoming</span>
            <span>{hoveredNode.outCount} outgoing</span>
          </div>
          <div className="mt-1 text-[10px] text-[#787872]">Click to inspect or simulate compromise</div>
        </div>
      )}

      {/* Minimal Editorial Legend */}
      <div className="pointer-events-none absolute bottom-4 left-14 right-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border border-[#171717]/20 bg-[#FFFFFF]/95 px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.04em] text-[#52524E] md:right-[15rem]">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#146C43]" />User</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#354BFF]" />Agent</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#9A5800]" />Token</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#171717]" />Tool</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#C92A2A]" />Critical</span>
        <span className="hidden text-[#171717]/25 sm:inline">|</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-[2.5px] border-dashed border-[#C92A2A]" />Attack / cut</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-[2.5px] border-dashed border-[#1D32C9]" />Revocable</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#52524E]" />Locked</span>
      </div>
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
