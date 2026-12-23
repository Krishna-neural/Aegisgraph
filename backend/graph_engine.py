"""Graph loading, validation, reachability, minimum-cut, revocation, and reset."""

from __future__ import annotations

import copy
import json
from collections import deque
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import networkx as nx

VALID_NODE_TYPES: frozenset[str] = frozenset(
    {"user", "device", "agent", "token", "tool", "secret"}
)
EXPOSURE_SOURCE_TYPES: frozenset[str] = frozenset({"agent", "user", "device"})


def _require_non_empty_str(value: Any, field: str, context: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{context}: '{field}' must be a non-empty string")
    return value


def _validate_target_ids(targets: Iterable[str]) -> list[str]:
    if isinstance(targets, (str, bytes)):
        raise ValueError("'targets' must be an iterable of node IDs, not a string")
    result: list[str] = []
    for item in targets:
        result.append(_require_non_empty_str(item, "target", "targets"))
    return sorted(set(result))


def build_graph(raw: Any) -> nx.DiGraph:
    """Validate a raw JSON graph object and build a NetworkX DiGraph."""
    if not isinstance(raw, dict):
        raise ValueError("Graph JSON must be an object with 'nodes' and 'edges' lists")
    if "nodes" not in raw or "edges" not in raw:
        raise ValueError("Graph JSON must contain both 'nodes' and 'edges'")

    nodes = raw["nodes"]
    edges = raw["edges"]
    if not isinstance(nodes, list):
        raise ValueError("'nodes' must be a list")
    if not isinstance(edges, list):
        raise ValueError("'edges' must be a list")

    graph = nx.DiGraph()
    seen_ids: set[str] = set()

    for idx, node in enumerate(nodes):
        ctx = f"node[{idx}]"
        if not isinstance(node, dict):
            raise ValueError(f"{ctx} must be an object")

        node_id = _require_non_empty_str(node.get("id"), "id", ctx)
        if node_id in seen_ids:
            raise ValueError(f"Duplicate node id: '{node_id}'")
        seen_ids.add(node_id)

        node_type = _require_non_empty_str(node.get("type"), "type", f"node '{node_id}'")
        if node_type not in VALID_NODE_TYPES:
            raise ValueError(
                f"node '{node_id}': unknown type '{node_type}' "
                f"(allowed: {sorted(VALID_NODE_TYPES)})"
            )

        attrs: dict[str, Any] = {"type": node_type}

        if "label" in node:
            attrs["label"] = _require_non_empty_str(
                node["label"], "label", f"node '{node_id}'"
            )
        else:
            attrs["label"] = node_id

        if "sensitivity" in node:
            sensitivity = node["sensitivity"]
            if not isinstance(sensitivity, str) or not sensitivity.strip():
                raise ValueError(
                    f"node '{node_id}': 'sensitivity' must be a non-empty string"
                )
            attrs["sensitivity"] = sensitivity

        for bool_field in ("untrusted_input", "external"):
            if bool_field in node:
                val = node[bool_field]
                if not isinstance(val, bool):
                    raise ValueError(
                        f"node '{node_id}': '{bool_field}' must be a boolean"
                    )
                attrs[bool_field] = val

        if "allow" in node:
            allow = node["allow"]
            if not isinstance(allow, list) or not all(
                isinstance(item, str) and bool(item.strip()) for item in allow
            ):
                raise ValueError(
                    f"node '{node_id}': 'allow' must be a list of non-empty strings"
                )
            attrs["allow"] = list(allow)

        graph.add_node(node_id, **attrs)

    seen_edges: set[tuple[str, str]] = set()
    for idx, edge in enumerate(edges):
        ctx = f"edge[{idx}]"
        if not isinstance(edge, dict):
            raise ValueError(f"{ctx} must be an object")

        source = _require_non_empty_str(edge.get("source"), "source", ctx)
        target = _require_non_empty_str(edge.get("target"), "target", ctx)

        if source not in graph:
            raise ValueError(f"{ctx}: unknown source node '{source}'")
        if target not in graph:
            raise ValueError(f"{ctx}: unknown target node '{target}'")

        pair = (source, target)
        if pair in seen_edges:
            raise ValueError(f"Duplicate edge: '{source}' -> '{target}'")
        seen_edges.add(pair)

        revocable = edge.get("revocable", True)
        if not isinstance(revocable, bool):
            raise ValueError(
                f"{ctx} ('{source}' -> '{target}'): 'revocable' must be a boolean"
            )

        graph.add_edge(source, target, revocable=revocable)

    return graph


def load_graph(path: str | Path) -> nx.DiGraph:
    """Load and validate a graph JSON file from disk."""
    graph_path = Path(path)
    try:
        with graph_path.open("r", encoding="utf-8") as handle:
            raw = json.load(handle)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Malformed graph JSON in '{graph_path}': {exc}") from exc
    return build_graph(raw)


def serialize_graph(graph: nx.DiGraph) -> dict[str, list[dict[str, Any]]]:
    """Serialize a NetworkX DiGraph deterministically to the API JSON format."""
    nodes = [
        {"id": node_id, **graph.nodes[node_id]}
        for node_id in sorted(graph.nodes)
    ]
    edges = [
        {
            "source": source,
            "target": target,
            "revocable": bool(graph.edges[source, target].get("revocable", True)),
        }
        for source, target in sorted(graph.edges)
    ]
    return {"nodes": nodes, "edges": edges}


def tool_reaches_secret(graph: nx.DiGraph, tool: str) -> bool:
    """Return True if a secret is reachable from the tool at any depth."""
    if tool not in graph:
        return False
    return any(
        graph.nodes[node].get("type") == "secret"
        for node in nx.descendants(graph, tool)
    )


def tool_grants_resource(graph: nx.DiGraph, tool: str, resource: str) -> bool:
    """Direct edge, or a secret the tool reaches through intermediate nodes."""
    if resource not in graph or resource == tool:
        return False
    if graph.has_edge(tool, resource):
        return True
    return graph.nodes[resource].get("type") == "secret" and nx.has_path(
        graph, tool, resource
    )


def reachable_critical(graph: nx.DiGraph, node_id: str) -> list[str]:
    """Return sorted IDs of critical secrets reachable from node_id.

    Uses arbitrary-depth directed reachability (nx.descendants), which excludes
    node_id itself. Raises KeyError if node_id is not in graph.
    """
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")
    return sorted(
        node
        for node in nx.descendants(graph, node_id)
        if graph.nodes[node].get("type") == "secret"
        and graph.nodes[node].get("sensitivity") == "critical"
    )


def shortest_path(graph: nx.DiGraph, source: str, target: str) -> list[str] | None:
    """Return the shortest directed path from source to target, or None if unreachable.

    Tie-breaking: BFS explores outgoing neighbors in sorted (lexicographical)
    order, so when multiple shortest paths exist the lexicographically smallest
    node-ID sequence is returned deterministically.
    """
    if source not in graph:
        raise KeyError(f"Unknown node: '{source}'")
    if target not in graph:
        raise KeyError(f"Unknown node: '{target}'")
    if source == target:
        return [source]

    queue: deque[str] = deque([source])
    parent: dict[str, str | None] = {source: None}

    while queue:
        current = queue.popleft()
        for neighbor in sorted(graph.successors(current)):
            if neighbor in parent:
                continue
            parent[neighbor] = current
            if neighbor == target:
                path: list[str] = []
                cursor: str | None = target
                while cursor is not None:
                    path.append(cursor)
                    cursor = parent[cursor]
                path.reverse()
                return path
            queue.append(neighbor)

    return None


def node_reach(graph: nx.DiGraph, node_id: str) -> dict[str, Any]:
    """Return full downstream and upstream reachability for node_id.

    The selected node has depth 0 and is excluded from both node arrays.
    All active edges whose endpoints both belong to {node_id} + side nodes are
    included (not only shortest-path edges). Nodes sort by (depth, id); edges
    sort by (source, target).
    """
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")

    def _side(directed: nx.DiGraph) -> tuple[dict[str, int], list[tuple[str, str]]]:
        depths = dict(nx.single_source_shortest_path_length(directed, node_id))
        depths.pop(node_id, None)
        keep = set(depths) | {node_id}
        edges = [(u, v) for u, v in directed.edges if u in keep and v in keep]
        return depths, edges

    down_depths, down_pairs = _side(graph)
    up_depths, up_rev_pairs = _side(graph.reverse(copy=False))
    up_pairs = [(v, u) for u, v in up_rev_pairs]

    down_nodes = [
        {"id": nid, "depth": depth}
        for nid, depth in sorted(
            down_depths.items(), key=lambda item: (item[1], item[0])
        )
    ]
    up_nodes = [
        {"id": nid, "depth": depth}
        for nid, depth in sorted(
            up_depths.items(), key=lambda item: (item[1], item[0])
        )
    ]
    down_edges = [
        {
            "source": u,
            "target": v,
            "revocable": bool(graph.edges[u, v].get("revocable", True)),
        }
        for u, v in sorted(down_pairs)
    ]
    up_edges = [
        {
            "source": u,
            "target": v,
            "revocable": bool(graph.edges[u, v].get("revocable", True)),
        }
        for u, v in sorted(up_pairs)
    ]
    both = sorted(set(down_depths) & set(up_depths))
    critical_downstream = sorted(
        nid
        for nid in down_depths
        if graph.nodes[nid].get("sensitivity") == "critical"
    )
    return {
        "node_id": node_id,
        "downstream": {"nodes": down_nodes, "edges": down_edges},
        "upstream": {"nodes": up_nodes, "edges": up_edges},
        "both": both,
        "critical_downstream": critical_downstream,
        "counts": {
            "downstream_nodes": len(down_nodes),
            "upstream_nodes": len(up_nodes),
            "downstream_edges": len(down_edges),
            "upstream_edges": len(up_edges),
        },
    }


def paths_to_node(
    graph: nx.DiGraph,
    node_id: str,
    limit: int = 10,
) -> dict[str, Any]:
    """Return upstream origin nodes and shortest directed paths reaching node_id."""
    if node_id not in graph:
        raise KeyError(f"Unknown node: '{node_id}'")
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 1 or limit > 50:
        raise ValueError("limit must be an integer between 1 and 50")

    origins = sorted(
        node
        for node in nx.ancestors(graph, node_id)
        if graph.nodes[node].get("type") in EXPOSURE_SOURCE_TYPES
    )
    all_paths: list[list[str]] = []
    for origin in origins:
        path = shortest_path(graph, origin, node_id)
        if path is not None:
            all_paths.append(path)
    all_paths.sort(key=lambda p: (len(p), p))

    bounded = all_paths[:limit]
    return {
        "target": node_id,
        "limit": limit,
        "total_origins": len(all_paths),
        "truncated": len(all_paths) > limit,
        "direct_predecessors": sorted(graph.predecessors(node_id)),
        "paths": [
            {
                "origin": path[0],
                "origin_type": graph.nodes[path[0]].get("type"),
                "hops": len(path) - 1,
                "direct": len(path) == 2,
                "path": path,
            }
            for path in bounded
        ],
    }


def compute_path(
    graph: nx.DiGraph,
    agent: str,
    tool: str,
    resource: str | None = None,
) -> list[str]:
    """Return deterministic shortest agent -> tool (optionally -> resource) path, or []."""
    if agent not in graph or tool not in graph:
        return []
    path = shortest_path(graph, agent, tool)
    if path is None:
        return []
    if resource and tool_grants_resource(graph, tool, resource):
        path.extend(shortest_path(graph, tool, resource)[1:])
    return path


def _non_revocable_reachable(graph: nx.DiGraph, source: str) -> set[str]:
    """Return nodes reachable from source using only non-revocable edges."""
    non_revocable = nx.DiGraph()
    non_revocable.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if not data.get("revocable", True):
            non_revocable.add_edge(u, v)
    return {source, *nx.descendants(non_revocable, source)}


def _unique_sink_id(graph: nx.DiGraph) -> str:
    return _unique_temp_id(graph, "_SINK")


def _unique_temp_id(graph: nx.DiGraph, base: str, avoid: set[str] | None = None) -> str:
    reserved = avoid or set()
    candidate = base
    while candidate in graph or candidate in reserved:
        candidate = f"_{candidate}"
    return candidate


def _multi_source_min_revocations(
    graph: nx.DiGraph,
    sources: Iterable[str],
    targets: Iterable[str],
) -> tuple[list[tuple[str, str]], str | None]:
    """Compute ONE minimum-cardinality revocable cut across multiple sources and targets.

    Connects a virtual super-source to all starting nodes with uncapacitated
    edges, and all cuttable targets to a virtual super-sink with uncapacitated
    edges. Does not merge separate per-agent cuts.
    """
    unique_sources = sorted(set(sources))
    unique_targets = _validate_target_ids(targets)
    for src in unique_sources:
        if src not in graph:
            raise KeyError(f"Unknown node: '{src}'")
    for target in unique_targets:
        if target not in graph:
            raise KeyError(f"Unknown node: '{target}'")

    if not unique_sources or not unique_targets:
        return [], None

    # Nodes reachable from ANY source strictly along non-revocable edges.
    non_revocable = nx.DiGraph()
    non_revocable.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if not data.get("revocable", True):
            non_revocable.add_edge(u, v)

    unbounded_nodes: set[str] = set()
    for src in unique_sources:
        unbounded_nodes.add(src)
        unbounded_nodes.update(nx.descendants(non_revocable, src))

    uncuttable = [t for t in unique_targets if t in unbounded_nodes]
    cuttable = [t for t in unique_targets if t not in unbounded_nodes]

    if not cuttable:
        return [], f"No revocable cut exists for: {', '.join(uncuttable)}."

    flow_graph = nx.DiGraph()
    flow_graph.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if data.get("revocable", True):
            flow_graph.add_edge(u, v, capacity=1)
        else:
            flow_graph.add_edge(u, v)  # uncapacitated = infinite capacity

    super_source = _unique_temp_id(graph, "_SOURCE")
    super_sink = _unique_temp_id(graph, "_SINK", avoid={super_source})
    for src in unique_sources:
        flow_graph.add_edge(super_source, src)  # uncapacitated
    for target in cuttable:
        flow_graph.add_edge(target, super_sink)  # uncapacitated

    try:
        _, (part_a, part_b) = nx.minimum_cut(flow_graph, super_source, super_sink)
    except nx.NetworkXUnbounded:
        all_targets = sorted(uncuttable + cuttable)
        return [], f"No revocable cut exists for: {', '.join(all_targets)}."

    revocations = sorted(
        (u, v) for u, v in graph.edges() if u in part_a and v in part_b
    )

    message: str | None = None
    if uncuttable:
        message = (
            f"No revocable cut exists for: {', '.join(uncuttable)}. "
            "Computed minimum revocations for remaining target(s): "
            f"{', '.join(cuttable)}."
        )
    return revocations, message


def min_revocations(
    graph: nx.DiGraph,
    source: str,
    targets: Iterable[str],
) -> tuple[list[tuple[str, str]], str | None]:
    """Compute a single minimum-cardinality revocable edge cut to a virtual super-sink.

    Every revocable edge has unit capacity (1); non-revocable edges are
    uncapacitated (infinite capacity). Targets that cannot be disconnected by
    any revocable edge are reported in the returned message while a single cut
    is still computed for the remaining targets.
    """
    if source not in graph:
        raise KeyError(f"Unknown node: '{source}'")

    unique_targets = _validate_target_ids(targets)
    for target in unique_targets:
        if target not in graph:
            raise KeyError(f"Unknown node: '{target}'")

    if not unique_targets:
        return [], None

    # A target has no finite revocable cut iff it is reachable from source
    # strictly along non-revocable edges (including target == source).
    unbounded_nodes = _non_revocable_reachable(graph, source)
    uncuttable = [t for t in unique_targets if t in unbounded_nodes]
    cuttable = [t for t in unique_targets if t not in unbounded_nodes]

    if not cuttable:
        message = f"No revocable cut exists for: {', '.join(uncuttable)}."
        return [], message

    flow_graph = nx.DiGraph()
    flow_graph.add_nodes_from(graph.nodes)
    for u, v, data in graph.edges(data=True):
        if data.get("revocable", True):
            flow_graph.add_edge(u, v, capacity=1)
        else:
            flow_graph.add_edge(u, v)  # uncapacitated = infinite capacity

    sink = _unique_sink_id(graph)
    for target in cuttable:
        flow_graph.add_edge(target, sink)  # uncapacitated virtual super-sink edge

    try:
        # Cut the reversed graph so that, among equally small cuts, we get the one
        # closest to the compromised node: other people keep their access.
        _, (_, part_a) = nx.minimum_cut(flow_graph.reverse(copy=True), sink, source)
        part_b = set(flow_graph) - part_a
    except nx.NetworkXUnbounded:
        all_targets = uncuttable + cuttable
        message = f"No revocable cut exists for: {', '.join(sorted(all_targets))}."
        return [], message

    revocations = sorted(
        (u, v) for u, v in graph.edges() if u in part_a and v in part_b
    )

    message: str | None = None
    if uncuttable:
        message = (
            f"No revocable cut exists for: {', '.join(uncuttable)}. "
            "Computed minimum revocations for remaining target(s): "
            f"{', '.join(cuttable)}."
        )
    return revocations, message


def _validate_edge_pairs(edge_pairs: Any) -> list[tuple[str, str]]:
    if isinstance(edge_pairs, (str, bytes, dict)) or not isinstance(
        edge_pairs, Iterable
    ):
        raise ValueError("edge_pairs must be a sequence of [source, target] pairs")

    validated: list[tuple[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for idx, pair in enumerate(edge_pairs):
        ctx = f"edge_pairs[{idx}]"
        if isinstance(pair, (str, bytes)) or not isinstance(pair, Sequence):
            raise ValueError(f"{ctx} must be a 2-element [source, target] pair")
        if len(pair) != 2:
            raise ValueError(f"{ctx} must contain exactly 2 node IDs")
        source = _require_non_empty_str(pair[0], "source", ctx)
        target = _require_non_empty_str(pair[1], "target", ctx)
        edge = (source, target)
        if edge not in seen:
            seen.add(edge)
            validated.append(edge)
    return validated


class GraphEngine:
    """Stateful permission graph engine shared by the simulator and runtime guard."""

    def __init__(self, graph: nx.DiGraph) -> None:
        self.imported = False
        self._baseline: nx.DiGraph = copy.deepcopy(graph)
        self.graph: nx.DiGraph = copy.deepcopy(graph)

    @classmethod
    def from_file(cls, path: str | Path) -> "GraphEngine":
        """Load a validated graph JSON file into a new GraphEngine."""
        return cls(load_graph(path))

    @classmethod
    def from_raw(cls, raw: Any) -> "GraphEngine":
        """Validate raw JSON graph data into a new GraphEngine."""
        return cls(build_graph(raw))

    @property
    def baseline(self) -> nx.DiGraph:
        """Return a defensive deep copy of the untouched baseline graph."""
        return copy.deepcopy(self._baseline)

    def serialize(self) -> dict[str, list[dict[str, Any]]]:
        """Serialize the active graph for API responses."""
        return serialize_graph(self.graph)

    def reachable_critical(self, node_id: str) -> list[str]:
        """Return sorted IDs of critical secrets reachable from node_id."""
        return reachable_critical(self.graph, node_id)

    def shortest_path(self, source: str, target: str) -> list[str] | None:
        """Return the deterministic shortest directed path from source to target."""
        return shortest_path(self.graph, source, target)

    def reverse_paths_to(self, node_id: str, limit: int = 10) -> dict[str, Any]:
        """Return upstream origin nodes and shortest paths reaching node_id."""
        return paths_to_node(self.graph, node_id, limit=limit)

    def reach(self, node_id: str) -> dict[str, Any]:
        """Return full downstream and upstream reachability for node_id."""
        return node_reach(self.graph, node_id)

    def min_revocations(
        self,
        source: str,
        targets: Iterable[str],
    ) -> tuple[list[tuple[str, str]], str | None]:
        """Compute minimum-cardinality revocable edge cut for source -> targets."""
        return min_revocations(self.graph, source, targets)

    def simulate_compromise(self, node_id: str) -> dict[str, Any]:
        """Return critical secrets, shortest paths, min revocations, and message."""
        critical = self.reachable_critical(node_id)
        paths: list[list[str]] = []
        for target in critical:
            path = self.shortest_path(node_id, target)
            if path is not None:
                paths.append(path)
        revocations, message = self.min_revocations(node_id, critical)
        # Who else loses critical access if these cuts are applied?
        after = self.graph.copy()
        after.remove_edges_from(revocations)
        also_affected = []
        for other, data in sorted(self.graph.nodes(data=True)):
            if other == node_id or data.get("type") not in EXPOSURE_SOURCE_TYPES:
                continue
            lost = sorted(
                set(reachable_critical(self.graph, other))
                - set(reachable_critical(after, other))
            )
            if lost:
                also_affected.append({"node": other, "loses": lost})
        return {
            "critical": critical,
            "paths": paths,
            **({"also_affected": also_affected} if also_affected else {}),
            "revocations": [[u, v] for u, v in revocations],
            "message": message,
        }

    def organization_exposure(self) -> dict[str, Any]:
        """Compute organization-wide exposure across all agent, user, and device nodes.

        Counts each reachable critical secret once, computes ONE combined
        minimum cut via a virtual super-source and super-sink, and reports
        revoked edges derived from baseline minus active graph.
        """
        sources = sorted(
            node_id
            for node_id, data in self.graph.nodes(data=True)
            if data.get("type") in EXPOSURE_SOURCE_TYPES
        )
        critical_set: set[str] = set()
        for src in sources:
            critical_set.update(self.reachable_critical(src))
        critical = sorted(critical_set)

        paths: list[list[str]] = []
        for target in critical:
            candidates: list[list[str]] = []
            for src in sources:
                path = self.shortest_path(src, target)
                if path is not None and len(path) > 1:
                    candidates.append(path)
            if candidates:
                best = min(candidates, key=lambda p: (len(p), p))
                paths.append(best)

        revocations, message = _multi_source_min_revocations(
            self.graph, sources, critical
        )
        revoked_edges = [
            [u, v]
            for u, v in sorted(set(self._baseline.edges()) - set(self.graph.edges()))
        ]
        return {
            "sources": sources,
            "critical": critical,
            "critical_count": len(critical),
            "paths": paths,
            "revocations": [[u, v] for u, v in revocations],
            "revoked_edges": revoked_edges,
            "message": message,
        }

    def apply_revocations(
        self,
        edge_pairs: Iterable[Sequence[str]],
    ) -> dict[str, Any]:
        """Atomically validate and remove all requested revocable edges."""
        edges = _validate_edge_pairs(edge_pairs)

        for source, target in edges:
            if not self.graph.has_edge(source, target):
                raise ValueError(f"Edge does not exist: '{source}' -> '{target}'")
            if not self.graph.edges[source, target].get("revocable", True):
                raise ValueError(f"Edge is not revocable: '{source}' -> '{target}'")

        for source, target in edges:
            self.graph.remove_edge(source, target)

        return {
            "revoked": [[source, target] for source, target in edges],
            "count": len(edges),
            "graph": self.serialize(),
        }

    def reset(self) -> dict[str, list[dict[str, Any]]]:
        """Restore the active graph from a deep copy of the baseline."""
        self.graph = copy.deepcopy(self._baseline)
        return self.serialize()
