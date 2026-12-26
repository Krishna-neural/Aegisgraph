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
  user: "#10B981",
  device: "#64748B",
  agent: "#22D3EE",
  token: "#F59E0B",
  tool: "#8B5CF6",
  secret: "#EF4444",
};

const TYPE_STYLE: Record<
  GraphNode["type"],
  { border: string; icon: string; badge: string }
> = {
  user: {
    border: "border-[#10B981]/35 bg-[#0B1722]/95",
    icon: "border-[#10B981]/45 bg-[#06281E]/90 text-[#6EE7B7]",
    badge: "text-[#6EE7B7] border-[#10B981]/30 bg-[#06281E]/70",
  },
  device: {
    border: "border-[#475569]/55 bg-[#0F172A]/95",
    icon: "border-[#475569]/60 bg-[#1E293B]/90 text-[#CBD5E1]",
    badge: "text-[#CBD5E1] border-[#334155] bg-[#0F172A]",
  },
  agent: {
    border: "border-[#22D3EE]/45 bg-[#082032]/95",
    icon: "border-[#22D3EE]/55 bg-[#083344]/95 text-[#67E8F9]",
    badge: "text-[#A5F3FC] border-[#22D3EE]/35 bg-[#083344]/80",
  },
  token: {
    border: "border-[#F59E0B]/40 bg-[#1A1510]/95",
    icon: "border-[#F59E0B]/50 bg-[#2D1A06]/90 text-[#FCD34D]",
    badge: "text-[#FCD34D] border-[#F59E0B]/35 bg-[#2D1A06]/80",
  },
  tool: {
    border: "border-[#8B5CF6]/45 bg-[#15122B]/95",
    icon: "border-[#8B5CF6]/55 bg-[#2E1065]/85 text-[#DDD6FE]",
    badge: "text-[#DDD6FE] border-[#8B5CF6]/35 bg-[#2E1065]/70",
  },
  secret: {
    border: "border-[#64748B]/45 bg-[#121626]/95",
    icon: "border-[#64748B]/55 bg-[#1E293B] text-[#CBD5E1]",
    badge: "text-[#CBD5E1] border-[#475569]/50 bg-[#1E293B]/80",
  },
};

function AegisNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const { node, isSelected, isCompromised, isCriticalTarget, onAttackPath } = data;
  const Icon = isCriticalTarget ? ShieldAlert : NODE_ICON[node.type];
  const base = TYPE_STYLE[node.type];

  let borderClass = base.border;
  let iconClass = base.icon;
  let idClass = "text-[#F1F5F9]";

  if (isCriticalTarget || isCompromised) {
    borderClass =
      "border-[#EF4444] bg-[#2C0F14]/95 shadow-[0_0_24px_-4px_rgba(239,68,68,0.45)]";
    iconClass = "border-[#EF4444]/70 bg-[#EF4444]/20 text-[#FCA5A5]";
    idClass = "text-[#FFFFFF]";
  } else if (onAttackPath) {
    borderClass =
      "border-[#EF4444]/85 bg-[#1C121B]/95 shadow-[0_0_18px_-6px_rgba(239,68,68,0.38)]";
    iconClass = "border-[#EF4444]/55 bg-[#2C0F14] text-[#FCA5A5]";
  } else if (isSelected) {
    borderClass =
      "border-[#22D3EE] bg-[#0B2235]/95 shadow-[0_0_22px_-4px_rgba(34,211,238,0.42)]";
    iconClass = "border-[#22D3EE] bg-[#083344] text-[#67E8F9]";
    idClass = "text-[#CFFAFE]";
  } else if (node.type === "secret" && node.sensitivity === "critical") {
    borderClass = "border-[#EF4444]/60 bg-[#231119]/95";
    iconClass = "border-[#EF4444]/50 bg-[#2C0F14] text-[#FCA5A5]";
  } else if (node.untrusted_input) {
    borderClass = "border-[#F59E0B]/60 bg-[#1D160B]/95";
  }

  return (
    <div
      className={`min-w-[200px] max-w-[228px] rounded-xl border px-3.5 py-2.5 text-left backdrop-blur-md transition-all duration-150 ${borderClass}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-[#050914] !bg-[#475569] hover:!bg-[#22D3EE]"
      />
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${iconClass}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-medium text-[#94A3B8]">
            {node.label}
          </div>
          <div className={`truncate font-mono text-[12px] font-semibold ${idClass}`}>
            {node.id}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1">
        <span className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider ${base.badge}`}>
          {node.type}
        </span>
        {node.sensitivity === "critical" && (
          <span className="inline-flex items-center gap-0.5 rounded-md border border-[#EF4444]/55 bg-[#2C0F14] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#FCA5A5]">
            <ShieldAlert className="h-2.5 w-2.5" />
            critical
          </span>
        )}
        {node.sensitivity && node.sensitivity !== "critical" && (
          <span className="rounded-md border border-[#475569]/60 bg-[#0F172A] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#CBD5E1]">
            {node.sensitivity}
          </span>
        )}
        {node.untrusted_input && (
          <span className="inline-flex items-center gap-0.5 rounded-md border border-[#F59E0B]/55 bg-[#2D1A06] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#FCD34D]">
            <AlertTriangle className="h-2.5 w-2.5" />
            untrusted
          </span>
        )}
        {node.external && (
          <span className="inline-flex items-center gap-0.5 rounded-md border border-[#22D3EE]/50 bg-[#083344] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#A5F3FC]">
            <Globe className="h-2.5 w-2.5" />
            external
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-[#050914] !bg-[#475569] hover:!bg-[#22D3EE]"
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
        x: col * 296 + 40,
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
  onRefresh: () => void;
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
  onRefresh,
}: BlastGraphInnerProps) {
  const { fitView } = useReactFlow();
  const [hoveredNode, setHoveredNode] = useState<{ node: GraphNode; inCount: number; outCount: number } | null>(null);
  const revokedEdges = overview?.revoked_edges ?? [];

  const { nodes, edges, edgeLookup, hasAttackPaths, cutCount, pathCount } = useMemo(() => {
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

      let stroke = edge.revocable ? "#22D3EE" : "#475569";
      let strokeWidth = edge.revocable ? 1.8 : 1.5;
      let strokeDasharray: string | undefined = edge.revocable ? "5 4" : undefined;
      let label: string | undefined;
      let className: string | undefined;

      if (isEdgeSelected) {
        stroke = "#22D3EE";
        strokeWidth = 3;
      } else if (isCut) {
        stroke = "#F43F5E";
        strokeWidth = 2.6;
        strokeDasharray = "6 5";
        label = "Recommended cut";
        className = "attack-glow cut-edge-dash";
      } else if (isAttack) {
        stroke = "#EF4444";
        strokeWidth = 2.4;
        strokeDasharray = "8 6";
        className = "attack-glow attack-edge-dash";
      }

      return {
        id: key,
        source: edge.source,
        target: edge.target,
        animated: false,
        className,
        label,
        labelStyle: { fill: "#FECDD3", fontSize: 10, fontWeight: 600 },
        labelBgStyle: {
          fill: "#2C0F14",
          fillOpacity: 0.96,
          stroke: "#EF4444",
          strokeOpacity: 0.85,
        },
        labelBgPadding: [7, 3] as [number, number],
        labelBgBorderRadius: 6,
        interactionWidth: 16,
        style: {
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity: isEdgeSelected || isAttack || isCut || !hasHighlight ? 1 : 0.28,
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
          label: "Revoked",
          labelStyle: { fill: "#94A3B8", fontSize: 10, fontWeight: 500 },
          labelBgStyle: {
            fill: "#0B1120",
            fillOpacity: 0.95,
            stroke: isEdgeSelected ? "#22D3EE" : "#475569",
            strokeOpacity: 0.85,
          },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
          interactionWidth: 16,
          style: {
            stroke: isEdgeSelected ? "#22D3EE" : "#64748B",
            strokeWidth: isEdgeSelected ? 2.6 : 1.5,
            strokeDasharray: "2 5",
            opacity: 0.72,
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
    };
  }, [graph, overview, revokedEdges, selectedNodeId, selectedEdge, compromisedNodeId, simulation]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.2, duration: 280 });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [graph.nodes.length, graph.edges.length, revokedEdges.length, fitView]);

  return (
    <div className="relative h-full w-full bg-[#050914]">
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
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.28}
        maxZoom={1.7}
        panOnDrag
        zoomOnScroll
      >
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.2} color="#1E293B" />
        <Controls showInteractive={false} />
        <MiniMap
          className="!hidden md:!block"
          pannable
          zoomable
          nodeColor={(node) => {
            const d = node.data as CustomNodeData | undefined;
            if (d?.isCriticalTarget || d?.isCompromised) return "#EF4444";
            if (d?.onAttackPath) return "#F87171";
            return d ? (MINIMAP_COLORS[d.node.type] ?? "#64748B") : "#64748B";
          }}
          maskColor="rgba(5, 9, 20, 0.72)"
        />
      </ReactFlow>

      {/* Top Floating HUD */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 flex flex-wrap items-center justify-between gap-2">
        <div className="aegis-panel-glass pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl px-3.5 py-2 text-[12px] text-[#94A3B8]">
          <span className="font-mono text-[#F1F5F9]">
            {graph.nodes.length} nodes · {graph.edges.length} edges
          </span>
          <span className="text-[#334155]">|</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#EF4444]" />
            {pathCount} active path{pathCount === 1 ? "" : "s"}
          </span>
          {cutCount > 0 && (
            <>
              <span className="hidden text-[#334155] sm:inline">|</span>
              <span className="hidden items-center gap-1.5 text-[#FCA5A5] sm:inline-flex">
                {cutCount} cut{cutCount === 1 ? "" : "s"} recommended
              </span>
            </>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {hasAttackPaths ? (
            <StatusBadge tone="rose" dot pulse>
              <ShieldAlert className="h-3 w-3" aria-hidden="true" />
              Blast path live
            </StatusBadge>
          ) : (
            <StatusBadge tone="emerald" dot>
              <Lock className="h-3 w-3" aria-hidden="true" />
              Isolated
            </StatusBadge>
          )}
          <button
            type="button"
            onClick={() => void fitView({ padding: 0.2, duration: 280 })}
            aria-label="Fit graph to view"
            className="aegis-panel-glass inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[12px] font-medium text-[#E2E8F0] transition-colors hover:border-[#22D3EE]/50"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#94A3B8]" />
            <span className="hidden sm:inline">Fit</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            className="aegis-panel-glass inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-[12px] font-medium text-[#F1F5F9] transition-colors hover:border-[#22D3EE]/50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin text-[#22D3EE]" : "text-[#94A3B8]"}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Hover Node Tooltip */}
      {hoveredNode && (
        <div className="animate-modal-in aegis-panel-glass pointer-events-none absolute left-4 top-16 z-20 w-64 rounded-xl p-3.5 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-[#F1F5F9]">{hoveredNode.node.label}</span>
            <StatusBadge tone="cyan">{hoveredNode.node.type}</StatusBadge>
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-[#22D3EE]">
            {hoveredNode.node.id}
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-[#1E293B] pt-2 font-mono text-[10px] text-[#94A3B8]">
            <span>{hoveredNode.inCount} incoming</span>
            <span>{hoveredNode.outCount} outgoing</span>
          </div>
          <div className="mt-1 text-[10px] text-[#64748B]">Click to inspect &amp; simulate compromise</div>
        </div>
      )}

      {/* Bottom Legend Bar */}
      <div className="aegis-panel-glass pointer-events-none absolute bottom-4 left-14 right-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl px-3.5 py-2 text-[11px] text-[#94A3B8] md:right-[15rem]">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#10B981]" />User</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#22D3EE]" />Agent</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#F59E0B]" />Token</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#8B5CF6]" />Tool</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#EF4444]" />Critical secret</span>
        <span className="hidden text-[#334155] sm:inline">|</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#EF4444]" />Attack / cut</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#22D3EE]" />Revocable</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#475569]" />Locked</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dotted border-[#64748B]" />Revoked</span>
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
