import type { GraphEdge, GraphNode, GraphResponse, NodeType } from "../types/api";
import { validateBackendCompatibility } from "./blastmapAdapter";

export const EXPOSURE_SOURCE_TYPES = new Set<NodeType>(["agent", "user", "device"]);

export type RiskTier = "Contained" | "Low" | "Moderate" | "High" | "Critical";
export type FixViewMode = "before" | "after";

export interface BlastAnalysis {
  scope: "org" | "node";
  compromisedNodeId: string | null;
  sources: string[];
  /** All sensitive assets (type === "secret") reachable before the minimum fix */
  reachableAssets: string[];
  /** Subset of reachableAssets with sensitivity === "critical" */
  criticalAssets: string[];
  /** Shortest deterministic directed paths from sources to reachableAssets */
  paths: string[][];
  /** Minimum-cardinality revocable edge cut */
  revocations: [string, string][];
  /** Assets reachable BEFORE the fix that become UNREACHABLE after revocations */
  containedAssets: string[];
  /** Assets that remain reachable AFTER the fix (e.g. via non-revocable paths) */
  stillReachableAssets: string[];
  /** Reachable paths that survive after applying the fix */
  stillReachablePaths: string[][];
  /** Critical subset still reachable after fix */
  stillReachableCritical: string[];
  /** Reachable external tools from sources (before fix) */
  externalToolsReachable: string[];
  /** Reachable untrusted-input tools from sources (before fix) */
  untrustedToolsReachable: string[];
  /** 0-100 deterministic score before applying the minimum fix */
  scoreBefore: number;
  /** 0-100 deterministic score after applying the minimum fix */
  scoreAfter: number;
  tierBefore: RiskTier;
  tierAfter: RiskTier;
  /** Optional explanation if some assets cannot be cut by revocable edges */
  message: string | null;
  /** Previously revoked edges relative to a baseline graph, if tracked */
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
): { revocations: [string, string][]; uncuttable: string[] } {
  const uniqueSources = [...new Set(sources)].sort();
  const uniqueTargets = [...new Set(targets)].sort();
  if (uniqueSources.length === 0 || uniqueTargets.length === 0) {
    return { revocations: [], uncuttable: [] };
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
    return { revocations: [], uncuttable };
  }

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const superSource = uniqueTempId(nodeIds, "__SRC");
  nodeIds.add(superSource);
  const superSink = uniqueTempId(nodeIds, "__SINK");
  nodeIds.add(superSink);

  const INF = Math.max(1000, graph.edges.length + 100);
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

  // Edmonds-Karp BFS augmenting path loop
  let guard = 0;
  const maxIter = graph.edges.length + 50;
  while (guard < maxIter) {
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

  return { revocations, uncuttable };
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
  const noun = stillReachableCount === 1 ? "asset" : "assets";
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

  const total = analysis.reachableAssets.length;
  if (total === 0) {
    return analysis.scope === "node"
      ? `0 assets reachable from ${analysis.compromisedNodeId}.`
      : "0 assets reachable from agents, users, or devices.";
  }

  const crit = analysis.criticalAssets.length;
  const cuts = analysis.revocations.length;
  const assetWord = total === 1 ? "asset" : "assets";
  const pathWord = analysis.paths.length === 1 ? "path" : "paths";
  const cutWord = cuts === 1 ? "cut" : "cuts";
  if (cuts === 0 && analysis.stillReachableAssets.length > 0) {
    return `${total} ${assetWord} reachable (${crit} critical) via non-revocable edges only.`;
  }
  return `${total} ${assetWord} reachable (${crit} critical) via ${analysis.paths.length} ${pathWord}; ${cuts} minimum ${cutWord} contain${cuts === 1 ? "s" : ""} exposure.`;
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

  const reachableAssets = [...reachableNodes]
    .filter((id) => nodeById.get(id)?.type === "secret")
    .sort();
  const criticalAssets = reachableAssets.filter(
    (id) => nodeById.get(id)?.sensitivity === "critical",
  );
  const externalToolsReachable = [...reachableNodes]
    .filter((id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.external)
    .sort();
  const untrustedToolsReachable = [...reachableNodes]
    .filter(
      (id) => nodeById.get(id)?.type === "tool" && nodeById.get(id)?.untrusted_input,
    )
    .sort();

  const paths = findBestPaths(adj, sources, reachableAssets);
  const { revocations, uncuttable } = computeMinCut(graph, sources, reachableAssets);

  // Verify the exact post-fix state by simulating removal of recommended revocations.
  const cutSet = new Set(revocations.map(([u, v]) => `${u}->${v}`));
  const postFixEdges = graph.edges.filter((e) => !cutSet.has(`${e.source}->${e.target}`));
  const postFixAdj = buildAdjacency(postFixEdges);
  const postFixReachable = bfsDescendants(postFixAdj, sources);

  const stillReachableAssets = reachableAssets.filter((id) => postFixReachable.has(id));
  const stillReachableSet = new Set(stillReachableAssets);
  const containedAssets = reachableAssets.filter((id) => !stillReachableSet.has(id));
  const stillReachableCritical = stillReachableAssets.filter(
    (id) => nodeById.get(id)?.sensitivity === "critical",
  );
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
    reachableCount: reachableAssets.length,
    criticalCount: criticalAssets.length,
    externalReachableCount: externalToolsReachable.length,
    untrustedReachableCount: untrustedToolsReachable.length,
    shortestPathLen: minPathBefore,
    revocationCount: revocations.length,
    hasUncuttable: uncuttable.length > 0,
  });

  const scoreAfter = computeScore({
    reachableCount: stillReachableAssets.length,
    criticalCount: stillReachableCritical.length,
    externalReachableCount: postFixExternal.length,
    untrustedReachableCount: postFixUntrusted.length,
    shortestPathLen: minPathAfter,
    revocationCount: 0,
    hasUncuttable: stillReachableAssets.length > 0,
  });

  let message: string | null = null;
  if (uncuttable.length > 0) {
    if (containedAssets.length > 0) {
      message = `No revocable cut exists for: ${uncuttable.join(", ")}. Computed minimum revocations for remaining asset(s): ${containedAssets.join(", ")}.`;
    } else {
      message = `No revocable cut exists for: ${uncuttable.join(", ")}.`;
    }
  }

  const activeEdgeKeys = new Set(graph.edges.map((e) => `${e.source}->${e.target}`));
  const baselineRevokedEdges: [string, string][] = baselineGraph
    ? baselineGraph.edges
        .filter((e) => !activeEdgeKeys.has(`${e.source}->${e.target}`))
        .map((e) => [e.source, e.target] as [string, string])
        .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    : [];

  return {
    scope,
    compromisedNodeId: hasValidCompromise ? compromisedNodeId : null,
    sources,
    reachableAssets,
    criticalAssets,
    paths,
    revocations,
    containedAssets,
    stillReachableAssets,
    stillReachablePaths,
    stillReachableCritical,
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

  const compatErrors = validateBackendCompatibility(graph);
  const lines: string[] = [
    "# BlastMap Remediation Checklist",
    "",
    `- **Generated:** \`${generatedAt}\``,
    `- **Scope:** ${scopeLabel}`,
    `- **Graph size:** ${graph.nodes.length} nodes, ${graph.edges.length} edges`,
    `- **Backend schema compatible:** ${compatErrors.length === 0 ? "Yes" : `No (${compatErrors.length} issue(s))`}`,
    "",
    "## Score Summary",
    "",
    `| State | Blast-Radius Score | Risk Tier | Summary |`,
    `| --- | --- | --- | --- |`,
    `| Before fix | **${analysis.scoreBefore} / 100** | ${analysis.tierBefore} | ${formatWhyThisScore(analysis, "before")} |`,
    `| After fix | **${analysis.scoreAfter} / 100** | ${analysis.tierAfter} | ${afterSummary} |`,
    "",
    `> **After fix outcome:** ${afterSummary}`,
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
