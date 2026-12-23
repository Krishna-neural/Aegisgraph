import type {
  GraphEdge,
  GraphNode,
  GraphResponse,
  NodeType,
  OverviewResponse,
  SimulateResponse,
} from "../types/api";
import { validateBackendCompatibility } from "./blastmapAdapter";

export const EXPOSURE_SOURCE_TYPES = new Set<NodeType>(["agent", "user", "device"]);

export type RiskTier = "Contained" | "Low" | "Moderate" | "High" | "Critical";
export type FixViewMode = "before" | "after";
export type AnalysisSource = "backend" | "local_sandbox";

export interface BlastAnalysis {
  source: AnalysisSource;
  scope: "org" | "node";
  compromisedNodeId: string | null;
  sources: string[];
  /** Critical secrets (type === "secret" && sensitivity === "critical") targeted by min-cut */
  reachableAssets: string[];
  /** Subset matching backend critical-secret semantics (same IDs as reachableAssets) */
  criticalAssets: string[];
  /** Reachable non-critical secrets (informational only; excluded from min-cut to match backend) */
  nonCriticalReachable: string[];
  /** Shortest deterministic directed paths from sources to critical secrets */
  paths: string[][];
  /** Minimum-cardinality revocable edge cut (from backend in live mode) */
  revocations: [string, string][];
  /** Critical secrets reachable BEFORE the fix that become UNREACHABLE after revocations */
  containedAssets: string[];
  /** Critical secrets that remain reachable AFTER the fix (e.g. via non-revocable paths) */
  stillReachableAssets: string[];
  /** Reachable paths that survive after applying the fix */
  stillReachablePaths: string[][];
  /** Critical subset still reachable after fix */
  stillReachableCritical: string[];
  /** Reachable external tools from sources (before fix) */
  externalToolsReachable: string[];
  /** Reachable untrusted-input tools from sources (before fix) */
  untrustedToolsReachable: string[];
  /** 0-100 display risk estimate before applying the minimum fix */
  scoreBefore: number;
  /** 0-100 display risk estimate after applying the minimum fix */
  scoreAfter: number;
  tierBefore: RiskTier;
  tierAfter: RiskTier;
  /** Optional explanation if some critical secrets cannot be cut by revocable edges */
  message: string | null;
  /** Previously revoked edges relative to baseline / backend overview */
  baselineRevokedEdges: [string, string][];
}

function buildAdjacency(edges: GraphEdge[]): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    let list = adj.get(edge.source);
    if (!list) {
      list = [];
      adj.set(edge.source, list);
    }
    list.push(edge.target);
  }
  for (const [, list] of adj) {
    list.sort();
  }
  return adj;
}

function bfsDescendants(adj: Map<string, string[]>, starts: string[]): Set<string> {
  const startSet = new Set(starts);
  const visited = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  for (const s of startSet) {
    visited.delete(s);
  }
  return visited;
}

function shortestPath(
  adj: Map<string, string[]>,
  source: string,
  target: string,
): string[] | null {
  if (source === target) return [source];
  const parent = new Map<string, string | null>([[source, null]]);
  const queue: string[] = [source];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adj.get(current) ?? []) {
      if (parent.has(next)) continue;
      parent.set(next, current);
      if (next === target) {
        const path: string[] = [];
        let cursor: string | null = target;
        while (cursor !== null) {
          path.push(cursor);
          cursor = parent.get(cursor) ?? null;
        }
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

function uniqueTempId(existing: Set<string>, base: string): string {
  let candidate = base;
  while (existing.has(candidate)) {
    candidate = `_${candidate}`;
  }
  return candidate;
}

/**
 * Compute a deterministic minimum-cardinality revocable edge cut using
 * Edmonds-Karp max-flow. Revocable edges have capacity 1; non-revocable
 * edges have effectively infinite capacity.
 */
function computeMinCut(
  graph: GraphResponse,
  sources: string[],
  targets: string[],
): { revocations: [string, string][]; uncuttable: string[]; incomplete: boolean } {
  const uniqueSources = [...new Set(sources)].sort();
  const uniqueTargets = [...new Set(targets)].sort();
  if (uniqueSources.length === 0 || uniqueTargets.length === 0) {
    return { revocations: [], uncuttable: [], incomplete: false };
  }

  // Find nodes reachable from any source solely along non-revocable edges.
  const lockedAdj = buildAdjacency(graph.edges.filter((e) => !e.revocable));
  const unbounded = new Set<string>(uniqueSources);
  const lockQueue = [...uniqueSources];
  while (lockQueue.length > 0) {
    const current = lockQueue.shift()!;
    for (const next of lockedAdj.get(current) ?? []) {
      if (!unbounded.has(next)) {
        unbounded.add(next);
        lockQueue.push(next);
      }
    }
  }

  const uncuttable = uniqueTargets.filter((t) => unbounded.has(t));
  const cuttable = uniqueTargets.filter((t) => !unbounded.has(t));
  if (cuttable.length === 0) {
    return { revocations: [], uncuttable, incomplete: false };
  }

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const superSource = uniqueTempId(nodeIds, "__SRC");
  nodeIds.add(superSource);
  const superSink = uniqueTempId(nodeIds, "__SINK");
  nodeIds.add(superSink);

  const INF = graph.edges.length + uniqueSources.length + cuttable.length + 10;
  const residual = new Map<string, Map<string, number>>();
  const neighbors = new Map<string, Set<string>>();

  const ensureNode = (id: string) => {
    if (!residual.has(id)) residual.set(id, new Map());
    if (!neighbors.has(id)) neighbors.set(id, new Set());
  };

  const addEdge = (u: string, v: string, cap: number) => {
    ensureNode(u);
    ensureNode(v);
    const uMap = residual.get(u)!;
    const vMap = residual.get(v)!;
    uMap.set(v, (uMap.get(v) ?? 0) + cap);
    if (!vMap.has(u)) vMap.set(u, 0);
    neighbors.get(u)!.add(v);
    neighbors.get(v)!.add(u);
  };

  for (const src of uniqueSources) {
    addEdge(superSource, src, INF);
  }
  for (const tgt of cuttable) {
    addEdge(tgt, superSink, INF);
  }
  for (const edge of graph.edges) {
    addEdge(edge.source, edge.target, edge.revocable ? 1 : INF);
  }

  // Sorted neighbor lists for deterministic tie-breaking.
  const sortedNeighbors = new Map<string, string[]>();
  for (const [id, set] of neighbors) {
    sortedNeighbors.set(id, [...set].sort());
  }

  // Edmonds-Karp BFS augmenting path loop (bounded by O(V * E) upper bound).
  const totalDirectedEdges =
    2 * (graph.edges.length + uniqueSources.length + cuttable.length);
  const maxIter = Math.max(100, nodeIds.size * totalDirectedEdges + 10);
  let guard = 0;
  let incomplete = false;
  while (true) {
    if (guard >= maxIter) {
      incomplete = true;
      break;
    }
    guard += 1;
    const parent = new Map<string, string | null>([[superSource, null]]);
    const queue: string[] = [superSource];
    let found = false;

    while (queue.length > 0 && !found) {
      const current = queue.shift()!;
      const capMap = residual.get(current);
      if (!capMap) continue;
      for (const next of sortedNeighbors.get(current) ?? []) {
        if (parent.has(next)) continue;
        const cap = capMap.get(next) ?? 0;
        if (cap > 0) {
          parent.set(next, current);
          if (next === superSink) {
            found = true;
            break;
          }
          queue.push(next);
        }
      }
    }

    if (!found) break;

    let bottleneck = INF;
    let cursor = superSink;
    while (cursor !== superSource) {
      const prev = parent.get(cursor)!;
      const cap = residual.get(prev)?.get(cursor) ?? 0;
      if (cap < bottleneck) bottleneck = cap;
      cursor = prev;
    }

    if (bottleneck <= 0 || bottleneck >= INF) break;

    cursor = superSink;
    while (cursor !== superSource) {
      const prev = parent.get(cursor)!;
      const prevMap = residual.get(prev)!;
      const currMap = residual.get(cursor)!;
      prevMap.set(cursor, (prevMap.get(cursor) ?? 0) - bottleneck);
      currMap.set(prev, (currMap.get(prev) ?? 0) + bottleneck);
      cursor = prev;
    }
  }

  // Nodes still reachable from superSource in the residual graph form part A.
  const partA = new Set<string>([superSource]);
  const rQueue: string[] = [superSource];
  while (rQueue.length > 0) {
    const current = rQueue.shift()!;
    const capMap = residual.get(current);
    if (!capMap) continue;
    for (const next of sortedNeighbors.get(current) ?? []) {
      if (!partA.has(next) && (capMap.get(next) ?? 0) > 0) {
        partA.add(next);
        rQueue.push(next);
      }
    }
  }

  const revocations: [string, string][] = graph.edges
    .filter((edge) => edge.revocable && partA.has(edge.source) && !partA.has(edge.target))
    .map((edge) => [edge.source, edge.target] as [string, string])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

  return { revocations, uncuttable, incomplete };
}

export function scoreToRiskTier(score: number): RiskTier {
  if (score <= 0) return "Contained";
  if (score <= 25) return "Low";
  if (score <= 50) return "Moderate";
  if (score <= 75) return "High";
  return "Critical";
}

function computeScore(params: {
  reachableCount: number;
  criticalCount: number;
  externalReachableCount: number;
  untrustedReachableCount: number;
  shortestPathLen: number | null;
  revocationCount: number;
  hasUncuttable: boolean;
}): number {
  const {
    reachableCount,
    criticalCount,
    externalReachableCount,
    untrustedReachableCount,
    shortestPathLen,
    revocationCount,
    hasUncuttable,
  } = params;

  if (reachableCount === 0) return 0;

  const nonCriticalCount = Math.max(0, reachableCount - criticalCount);
  const criticalPoints = Math.min(55, criticalCount * 28);
  const nonCriticalPoints = Math.min(20, nonCriticalCount * 10);
  const shortPathBonus =
    shortestPathLen !== null ? Math.min(5, Math.max(0, 6 - shortestPathLen)) : 0;
  const exposurePoints = Math.min(
    15,
    externalReachableCount * 5 + (untrustedReachableCount > 0 ? 5 : 0) + shortPathBonus,
  );
  const remediationPoints = hasUncuttable ? 10 : Math.min(10, revocationCount * 4);

  return Math.max(
    1,
    Math.min(100, Math.round(criticalPoints + nonCriticalPoints + exposurePoints + remediationPoints)),
  );
}

/**
 * Single shared formatter for the After-fix summary wording so the right
 * sidebar UI and exported .md remediation checklist can never contradict.
 */
export function formatAfterFixSummary(
  stillReachableCount: number,
  containedCount: number,
): string {
  const noun = stillReachableCount === 1 ? "critical secret" : "critical secrets";
  return `${stillReachableCount} ${noun} still reachable after the fix (${containedCount} contained by fix)`;
}

/**
 * Single-line "Why this score?" summary matching the active Before / After view.
 */
export function formatWhyThisScore(
  analysis: BlastAnalysis,
  viewMode: FixViewMode,
): string {
  if (viewMode === "after") {
    return formatAfterFixSummary(
      analysis.stillReachableAssets.length,
      analysis.containedAssets.length,
    );
  }

  const total = analysis.criticalAssets.length;
  if (total === 0) {
    return analysis.scope === "node"
      ? `0 critical secrets reachable from ${analysis.compromisedNodeId}.`
      : "0 critical secrets reachable from agents, users, or devices.";
  }

  const cuts = analysis.revocations.length;
  const assetWord = total === 1 ? "critical secret" : "critical secrets";
  const pathWord = analysis.paths.length === 1 ? "path" : "paths";
  const cutWord = cuts === 1 ? "cut" : "cuts";
  if (cuts === 0 && analysis.stillReachableAssets.length > 0) {
    return `${total} ${assetWord} reachable via non-revocable edges only.`;
  }
  return `${total} ${assetWord} reachable via ${analysis.paths.length} ${pathWord}; ${cuts} minimum ${cutWord} contain${cuts === 1 ? "s" : ""} exposure.`;
}

function findBestPaths(
  adj: Map<string, string[]>,
  sources: string[],
  targets: string[],
): string[][] {
  const paths: string[][] = [];
  for (const target of targets) {
    let best: string[] | null = null;
    for (const src of sources) {
      const candidate = shortestPath(adj, src, target);
      if (!candidate || candidate.length <= 1) continue;
      if (
        best === null ||
        candidate.length < best.length ||
        (candidate.length === best.length &&
          candidate.join("\0").localeCompare(best.join("\0")) < 0)
      ) {
        best = candidate;
      }
    }
    if (best) paths.push(best);
  }
  return paths;
}

function buildPostFixPreview(params: {
  source: AnalysisSource;
  scope: "org" | "node";
  compromisedNodeId: string | null;
  sources: string[];
  graph: GraphResponse;
  criticalAssets: string[];
  nonCriticalReachable: string[];
  paths: string[][];
  revocations: [string, string][];
  message: string | null;
  baselineRevokedEdges: [string, string][];
  hasUncuttable: boolean;
}): BlastAnalysis {
  const {
    source,
    scope,
    compromisedNodeId,
    sources,
    graph,
    criticalAssets,
    nonCriticalReachable,
    paths,
    revocations,
    message,
    baselineRevokedEdges,
    hasUncuttable,
  } = params;

  const nodeById = new Map<string, GraphNode>(graph.nodes.map((n) => [n.id, n]));
  const adj = buildAdjacency(graph.edges);
  const reachableNodes = bfsDescendants(adj, sources);

  const externalToolsReachable = [...reachableNodes]
    .filter((id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.external)
    .sort();
  const untrustedToolsReachable = [...reachableNodes]
    .filter(
      (id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.untrusted_input,
    )
    .sort();

  // Read-only preview of graph reachability after applying the cut edges.
  const cutSet = new Set(revocations.map(([u, v]) => `${u}->${v}`));
  const postFixEdges = graph.edges.filter((e) => !cutSet.has(`${e.source}->${e.target}`));
  const postFixAdj = buildAdjacency(postFixEdges);
  const postFixReachable = bfsDescendants(postFixAdj, sources);

  const stillReachableAssets = criticalAssets.filter((id) => postFixReachable.has(id));
  const stillReachableSet = new Set(stillReachableAssets);
  const containedAssets = criticalAssets.filter((id) => !stillReachableSet.has(id));
  const stillReachablePaths = findBestPaths(postFixAdj, sources, stillReachableAssets);
  const postFixExternal = [...postFixReachable].filter(
    (id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.external,
  );
  const postFixUntrusted = [...postFixReachable].filter(
    (id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.untrusted_input,
  );

  const minPathBefore =
    paths.length > 0 ? Math.min(...paths.map((p) => p.length)) : null;
  const minPathAfter =
    stillReachablePaths.length > 0
      ? Math.min(...stillReachablePaths.map((p) => p.length))
      : null;

  const scoreBefore = computeScore({
    reachableCount: criticalAssets.length,
    criticalCount: criticalAssets.length,
    externalReachableCount: externalToolsReachable.length,
    untrustedReachableCount: untrustedToolsReachable.length,
    shortestPathLen: minPathBefore,
    revocationCount: revocations.length,
    hasUncuttable,
  });

  const scoreAfter = computeScore({
    reachableCount: stillReachableAssets.length,
    criticalCount: stillReachableAssets.length,
    externalReachableCount: postFixExternal.length,
    untrustedReachableCount: postFixUntrusted.length,
    shortestPathLen: minPathAfter,
    revocationCount: 0,
    hasUncuttable: stillReachableAssets.length > 0,
  });

  return {
    source,
    scope,
    compromisedNodeId,
    sources,
    reachableAssets: criticalAssets,
    criticalAssets,
    nonCriticalReachable,
    paths,
    revocations,
    containedAssets,
    stillReachableAssets,
    stillReachablePaths,
    stillReachableCritical: stillReachableAssets,
    externalToolsReachable,
    untrustedToolsReachable,
    scoreBefore,
    scoreAfter,
    tierBefore: scoreToRiskTier(scoreBefore),
    tierAfter: scoreToRiskTier(scoreAfter),
    message,
    baselineRevokedEdges,
  };
}

/**
 * Live-mode adapter backed strictly by authoritative backend responses
 * (GET /overview or POST /simulate/compromise/{node_id}). Does NOT run
 * any minimum-cut solver in the browser.
 */
export function buildBackendBlastAnalysis(
  graph: GraphResponse,
  overview: OverviewResponse | null,
  compromisedNodeId: string | null,
  simulation: SimulateResponse | null,
): BlastAnalysis {
  const nodeById = new Map<string, GraphNode>(graph.nodes.map((n) => [n.id, n]));
  const hasSim = Boolean(
    compromisedNodeId && nodeById.has(compromisedNodeId) && simulation,
  );
  const scope: "org" | "node" = hasSim ? "node" : "org";
  const sources = hasSim
    ? [compromisedNodeId!]
    : [...(overview?.sources ?? [])].sort();

  const activeData = hasSim ? simulation! : overview;
  const criticalAssets = [...(activeData?.critical ?? [])].sort();
  const paths = [...(activeData?.paths ?? [])];
  const revocations = [...(activeData?.revocations ?? [])];
  const message = activeData?.message ?? null;
  const baselineRevokedEdges: [string, string][] = [...(overview?.revoked_edges ?? [])].sort(
    (a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]),
  );

  const adj = buildAdjacency(graph.edges);
  const reachableNodes = bfsDescendants(adj, sources);
  const nonCriticalReachable = [...reachableNodes]
    .filter(
      (id) =>
        nodeById.get(id)?.type === "secret" &&
        nodeById.get(id)?.sensitivity !== "critical",
    )
    .sort();

  return buildPostFixPreview({
    source: "backend",
    scope,
    compromisedNodeId: hasSim ? compromisedNodeId : null,
    sources,
    graph,
    criticalAssets,
    nonCriticalReachable,
    paths,
    revocations,
    message,
    baselineRevokedEdges,
    hasUncuttable: Boolean(message && criticalAssets.length > 0 && revocations.length === 0),
  });
}

/**
 * Local-sandbox analysis (used ONLY when the user explicitly enters local
 * sandbox via Edit map, Import JSON, or offline sample mode). Targets critical
 * secrets to match backend/graph_engine.py semantics.
 */
export function analyzeBlastRadius(
  graph: GraphResponse,
  compromisedNodeId: string | null,
  baselineGraph?: GraphResponse | null,
): BlastAnalysis {
  const nodeById = new Map<string, GraphNode>(graph.nodes.map((n) => [n.id, n]));
  const hasValidCompromise =
    compromisedNodeId !== null && nodeById.has(compromisedNodeId);
  const scope: "org" | "node" = hasValidCompromise ? "node" : "org";

  const sources = hasValidCompromise
    ? [compromisedNodeId!]
    : graph.nodes
        .filter((n) => EXPOSURE_SOURCE_TYPES.has(n.type))
        .map((n) => n.id)
        .sort();

  const adj = buildAdjacency(graph.edges);
  const reachableNodes = bfsDescendants(adj, sources);

  const criticalAssets = [...reachableNodes]
    .filter(
      (id) =>
        nodeById.get(id)?.type === "secret" &&
        nodeById.get(id)?.sensitivity === "critical",
    )
    .sort();
  const nonCriticalReachable = [...reachableNodes]
    .filter(
      (id) =>
        nodeById.get(id)?.type === "secret" &&
        nodeById.get(id)?.sensitivity !== "critical",
    )
    .sort();

  const paths = findBestPaths(adj, sources, criticalAssets);
  const { revocations, uncuttable, incomplete } = computeMinCut(
    graph,
    sources,
    criticalAssets,
  );

  const activeEdgeKeys = new Set(graph.edges.map((e) => `${e.source}->${e.target}`));
  const baselineRevokedEdges: [string, string][] = baselineGraph
    ? baselineGraph.edges
        .filter((e) => !activeEdgeKeys.has(`${e.source}->${e.target}`))
        .map((e) => [e.source, e.target] as [string, string])
        .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    : [];

  const uncuttableSet = new Set(uncuttable);
  const containedCount = criticalAssets.filter((id) => !uncuttableSet.has(id)).length;
  let message: string | null = null;
  if (incomplete) {
    message =
      "Min-cut solver reached its safety iteration bound; result may be incomplete.";
  } else if (uncuttable.length > 0) {
    if (containedCount > 0) {
      message = `No revocable cut exists for: ${uncuttable.join(", ")}. Computed minimum revocations for remaining critical secret(s).`;
    } else {
      message = `No revocable cut exists for: ${uncuttable.join(", ")}.`;
    }
  }

  return buildPostFixPreview({
    source: "local_sandbox",
    scope,
    compromisedNodeId: hasValidCompromise ? compromisedNodeId : null,
    sources,
    graph,
    criticalAssets,
    nonCriticalReachable,
    paths,
    revocations,
    message,
    baselineRevokedEdges,
    hasUncuttable: uncuttable.length > 0 || incomplete,
  });
}

export function generateRemediationMarkdown(
  analysis: BlastAnalysis,
  graph: GraphResponse,
  generatedAt: string = new Date().toISOString(),
): string {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const formatNode = (id: string) => {
    const node = nodeById.get(id);
    if (!node) return `\`${id}\``;
    const sens = node.sensitivity ? ` (${node.sensitivity})` : "";
    return `**${node.label}** (\`${node.id}\`)${sens}`;
  };

  const afterSummary = formatAfterFixSummary(
    analysis.stillReachableAssets.length,
    analysis.containedAssets.length,
  );
  const scopeLabel =
    analysis.scope === "node" && analysis.compromisedNodeId
      ? `Single-node compromise: ${formatNode(analysis.compromisedNodeId)}`
      : `Organization-wide (${analysis.sources.length} source node${analysis.sources.length === 1 ? "" : "s"}: agents, users, devices)`;

  const sourceText =
    analysis.source === "backend"
      ? "Live AegisGraph backend (authoritative min-cut)"
      : "Local sandbox (client-side simulation — not enforced by backend)";
  const compatErrors = validateBackendCompatibility(graph);
  const lines: string[] = [
    "# BlastMap Remediation Checklist",
    "",
    `- **Generated:** \`${generatedAt}\``,
    `- **Analysis source:** ${sourceText}`,
    `- **Scope:** ${scopeLabel}`,
    `- **Graph size:** ${graph.nodes.length} nodes, ${graph.edges.length} edges`,
    `- **Backend schema compatible:** ${compatErrors.length === 0 ? "Yes" : `No (${compatErrors.length} issue(s))`}`,
    "",
    "## Score Summary",
    "",
    `| State | Estimated Risk Score | Risk Tier | Summary |`,
    `| --- | --- | --- | --- |`,
    `| Before fix | **${analysis.scoreBefore} / 100** | ${analysis.tierBefore} | ${formatWhyThisScore(analysis, "before")} |`,
    `| After fix | **${analysis.scoreAfter} / 100** | ${analysis.tierAfter} | ${afterSummary} |`,
    "",
    `> **After fix outcome:** ${afterSummary}`,
    "> *Note: the 0–100 score is a display heuristic only; enforcement is governed by deterministic rules `R0`–`R5`.*",
    "",
    "## Minimum Fix Revocations",
    "",
  ];

  if (analysis.revocations.length === 0) {
    lines.push("- No revocable edges required for containment.");
  } else {
    for (const [src, tgt] of analysis.revocations) {
      lines.push(`- [ ] Revoke edge \`${src}\` -> \`${tgt}\``);
    }
  }

  lines.push("", `## Cut off by the fix (${analysis.containedAssets.length})`, "");
  if (analysis.containedAssets.length === 0) {
    lines.push("- None — no reachable assets would be disconnected by revocable edges.");
  } else {
    for (const assetId of analysis.containedAssets) {
      lines.push(`- [x] Contained: ${formatNode(assetId)}`);
    }
  }

  lines.push("", `## Still reachable after the fix (${analysis.stillReachableAssets.length})`, "");
  if (analysis.stillReachableAssets.length === 0) {
    lines.push(`- ${afterSummary}.`);
  } else {
    for (const assetId of analysis.stillReachableAssets) {
      lines.push(`- [ ] Unresolved (non-revocable path): ${formatNode(assetId)}`);
    }
  }

  if (analysis.paths.length > 0) {
    lines.push("", "## Attack Paths (Before Fix)", "");
    for (const path of analysis.paths) {
      lines.push(`- \`${path.join(" -> ")}\``);
    }
  }

  lines.push(
    "",
    "## Verification Checklist",
    "",
    "- [ ] Confirm revoked permissions are removed in your identity/tool provider.",
    "- [ ] Re-run BlastMap simulation in **After fix** mode and confirm expected containment.",
    "- [ ] Keep AegisGraph Runtime Guard (`R0`–`R5`) enabled for live tool-call enforcement.",
    "",
  );

  return lines.join("\n");
}
