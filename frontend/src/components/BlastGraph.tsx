import { useEffect, useMemo } from "react";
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
  AlertTriangle,
  Bot,
  Globe,
  KeyRound,
  Laptop,
  Lock,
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

function AegisNode({ data }: NodeProps<Node<CustomNodeData>>) {
  const { node, isSelected, isCompromised, isCriticalTarget, onAttackPath } = data;
  const Icon = isCriticalTarget ? ShieldAlert : NODE_ICON[node.type];

  let borderClass = "border-[#25252B] bg-[#16161A]";
  let iconClass = "border-[#25252B] bg-[#1E1E24] text-[#9E9EA9]";
  let idClass = "text-[#F4F4F5]";

  if (isCriticalTarget || isCompromised) {
    borderClass =
      "border-[#EF4444] bg-[#2C1116] shadow-[0_0_24px_rgba(239,68,68,0.28)]";
    iconClass = "border-[#EF4444]/60 bg-[#EF4444]/15 text-[#FCA5A5]";
    idClass = "text-[#FAFAFA]";
  } else if (onAttackPath) {
    borderClass =
      "border-[#EF4444]/85 bg-[#1E1E24] shadow-[0_0_16px_rgba(239,68,68,0.18)]";
    iconClass = "border-[#EF4444]/40 bg-[#2C1116] text-[#FCA5A5]";
  } else if (isSelected) {
    borderClass =
      "border-[#E2B96F] bg-[#1E1E24] shadow-[0_0_18px_rgba(226,185,111,0.18)]";
    iconClass = "border-[#E2B96F] bg-[#261F12] text-[#E2B96F]";
    idClass = "text-[#F5DFB0]";
  } else if (node.type === "secret" && node.sensitivity === "critical") {
    borderClass = "border-[#EF4444]/55 bg-[#2C1116]/75";
    iconClass = "border-[#EF4444]/40 bg-[#2C1116] text-[#FCA5A5]";
  } else if (node.untrusted_input) {
    borderClass = "border-[#F59E0B]/55 bg-[#2B1F0B]/55";
    iconClass = "border-[#F59E0B]/50 bg-[#2B1F0B] text-[#FCD34D]";
  } else if (node.external) {
    borderClass = "border-[#E2B96F]/50 bg-[#261F12]/55";
    iconClass = "border-[#E2B96F]/50 bg-[#261F12] text-[#E2B96F]";
  }

  return (
    <div
      className={`min-w-[192px] max-w-[220px] rounded-lg border px-3.5 py-2.5 text-left transition-colors duration-150 ${borderClass}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-[#09090B] !bg-[#52525E]"
      />
      <div className="flex items-start gap-2.5">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${iconClass}`}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-medium text-[#9E9EA9]">
            {node.label}
          </div>
          <div className={`truncate font-mono text-[12px] font-medium ${idClass}`}>
            {node.id}
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1">
        <span className="rounded border border-[#25252B] bg-[#101013] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#9E9EA9]">
          {node.type}
        </span>
        {node.sensitivity === "critical" && (
          <span className="inline-flex items-center gap-0.5 rounded border border-[#EF4444]/60 bg-[#2C1116] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#FCA5A5]">
            <ShieldAlert className="h-2.5 w-2.5" />
            critical
          </span>
        )}
        {node.sensitivity && node.sensitivity !== "critical" && (
          <span className="rounded border border-[#52525E]/60 bg-[#1E1E24] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#F4F4F5]">
            {node.sensitivity}
          </span>
        )}
        {node.untrusted_input && (
          <span className="inline-flex items-center gap-0.5 rounded border border-[#F59E0B]/60 bg-[#2B1F0B] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#FCD34D]">
            <AlertTriangle className="h-2.5 w-2.5" />
            untrusted
          </span>
        )}
        {node.external && (
          <span className="inline-flex items-center gap-0.5 rounded border border-[#E2B96F]/60 bg-[#261F12] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#F5DFB0]">
            <Globe className="h-2.5 w-2.5" />
            external
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-[#09090B] !bg-[#52525E]"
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
    const totalHeight = (sorted.length - 1) * 116;
    sorted.forEach((node, idx) => {
      positions.set(node.id, {
        x: col * 282 + 32,
        y: idx * 116 - totalHeight / 2 + 260,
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
  const revokedEdges = overview?.revoked_edges ?? [];

  const { nodes, edges, edgeLookup, hasAttackPaths } = useMemo(() => {
    const positions = computeLayeredPositions(graph, revokedEdges);
    const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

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

      let stroke = edge.revocable ? "#E2B96F" : "#52525E";
      let strokeWidth = edge.revocable ? 1.8 : 1.5;
      let strokeDasharray: string | undefined = edge.revocable ? "5 4" : undefined;
      let label: string | undefined;

      if (isEdgeSelected) {
        stroke = "#E2B96F";
        strokeWidth = 3;
      } else if (isCut) {
        stroke = "#EF4444";
        strokeWidth = 2.6;
        strokeDasharray = "6 4";
        label = "Revocable cut";
      } else if (isAttack) {
        stroke = "#EF4444";
        strokeWidth = 2.4;
        strokeDasharray = undefined;
      }

      return {
        id: key,
        source: edge.source,
        target: edge.target,
        animated: isCut || isAttack,
        className: isAttack || isCut ? "attack-glow" : undefined,
        label,
        labelStyle: { fill: "#FCA5A5", fontSize: 10, fontWeight: 500 },
        labelBgStyle: {
          fill: "#2C1116",
          fillOpacity: 0.96,
          stroke: "#EF4444",
          strokeOpacity: 0.85,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 4,
        interactionWidth: 16,
        style: {
          stroke,
          strokeWidth,
          strokeDasharray,
          opacity: isEdgeSelected || isAttack || isCut || !hasHighlight ? 1 : 0.32,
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
          labelStyle: { fill: "#9E9EA9", fontSize: 10, fontWeight: 500 },
          labelBgStyle: {
            fill: "#101013",
            fillOpacity: 0.95,
            stroke: isEdgeSelected ? "#E2B96F" : "#52525E",
            strokeOpacity: 0.85,
          },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 4,
          interactionWidth: 16,
          style: {
            stroke: isEdgeSelected ? "#E2B96F" : "#71717A",
            strokeWidth: isEdgeSelected ? 2.6 : 1.6,
            strokeDasharray: "2 5",
            opacity: 0.8,
            cursor: "pointer",
          },
        };
      });

    return {
      nodes: flowNodes,
      edges: [...activeFlowEdges, ...revokedFlowEdges],
      edgeLookup: lookup,
      hasAttackPaths: activePaths.length > 0,
    };
  }, [graph, overview, revokedEdges, selectedNodeId, selectedEdge, compromisedNodeId, simulation]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.18, duration: 240 });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [graph.nodes.length, graph.edges.length, revokedEdges.length, fitView]);

  return (
    <div className="relative h-full w-full bg-[#09090B]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodeClick={(_evt, node) => onSelectNode(node.id)}
        onEdgeClick={(_evt, edge) => {
          const info = edgeLookup.get(edge.id);
          if (info) onSelectEdge(info);
        }}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.3}
        maxZoom={1.6}
        panOnDrag
        zoomOnScroll
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#25252B" />
        <Controls showInteractive={false} />
      </ReactFlow>

      {/* Top Floating Status & Refresh Bar (Stitch graph layout) */}
      <div className="pointer-events-none absolute left-4 right-4 top-4 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[#25252B] bg-[#101013]/95 px-3 py-1.5 text-[12px] text-[#9E9EA9] backdrop-blur">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#EF4444]" />
            Active attack path
          </span>
          <span className="text-[#25252B]">|</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#E2B96F]" />
            Revocable / external
          </span>
          <span className="hidden text-[#25252B] sm:inline">|</span>
          <span className="hidden sm:inline">Click any node or edge to inspect</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {hasAttackPaths ? (
            <StatusBadge tone="rose">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Attack path active
            </StatusBadge>
          ) : (
            <StatusBadge tone="emerald">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Paths isolated
            </StatusBadge>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252B] bg-[#101013]/95 px-3 py-1.5 text-[12px] font-medium text-[#F4F4F5] backdrop-blur transition-colors duration-150 hover:bg-[#1E1E24] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#9E9EA9] ${busy ? "animate-spin text-[#E2B96F]" : ""}`} />
            Refresh graph
          </button>
        </div>
      </div>

      {/* Bottom Legend Bar */}
      <div className="pointer-events-none absolute bottom-4 left-14 right-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-[#25252B] bg-[#101013]/95 px-3.5 py-2 text-[11px] text-[#9E9EA9] backdrop-blur">
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#EF4444]" />Attack / reachable path</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#EF4444]" />Recommended cut</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dotted border-[#71717A]" />Revoked edge</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[#52525E]" />Locked edge</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-[#E2B96F]" />Revocable edge</span>
        <span className="inline-flex items-center gap-1 text-[#FCA5A5]"><ShieldAlert className="h-3 w-3 text-[#EF4444]" />Critical secret</span>
        <span className="inline-flex items-center gap-1 text-[#FCD34D]"><AlertTriangle className="h-3 w-3 text-[#F59E0B]" />Untrusted input</span>
        <span className="inline-flex items-center gap-1 text-[#F5DFB0]"><Globe className="h-3 w-3 text-[#E2B96F]" />External tool</span>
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
